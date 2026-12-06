const { getJuror, llmPrimaryFor } = require('../config/jurors');
const { getResolverContract, getResolverAsSigner, getJurorSigner, assertFunctionsExist, readAbi } = require('../config/contracts');
const { ethers } = require('ethers');
const crypto = require('crypto');
const logger = require('./logger');

/** Mirrors NyayaResolver.Ruling exactly (None=0, No=1, Yes=2). Never reorder — abi.encode writes it as
 *  this index, and the live contract's commitmentFor() must decode the same values. */
const Ruling = { None: 0, No: 1, Yes: 2 };

/** Below this confidence, the agent declines to commit for the case rather than stake on a low-conviction
 *  ruling. The evidence spend already happened (via withdrawForEvidence) and stands as a real, accepted
 *  loss regardless — no stake ever locks either way, since staking only happens at commit. Named and
 *  exported so callers (and the docs) reference one number, not a copy of "4000" scattered around. */
const CONFIDENCE_THRESHOLD_BPS = 4000; // 40%

const TINYBAR_PER_HBAR = 100_000_000;

/** A juror stops investigating (and declines) this long before the case's commit deadline. */
const COMMIT_SAFETY_MARGIN_MS = 60_000;

/** commitDeadline as epoch ms: accepts an ISO string, a Date, epoch seconds or epoch ms. null if unknown. */
function parseDeadlineMs(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  const n = typeof value === 'number' || typeof value === 'bigint' || /^\d+$/.test(String(value)) ? Number(value) : NaN;
  if (Number.isFinite(n)) return n < 1e12 ? n * 1000 : n;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Juror Agent Service
 *
 * Implements the reasoning loop for AI juror agents that:
 * - Investigate cases by calling evidence tools, every one a real x402 payment on Hedera testnet
 * - Track spend per tool call (case-tagged treasury withdrawal + x402 settlement tx id)
 * - Decide when evidence is sufficient vs too costly
 * - Generate commit-reveal commitments with fraction-scaled stakes
 *
 * LLM turns go through llmService.complete() (free-tier provider fallback chain), starting with the juror's
 * own primary provider (strategy.llmPrimary, else its persona's default). Every turn records which provider and
 * model actually answered, which provider was preferred, and whether a fallback provider answered instead. If every provider fails, the juror declines to rule and the reason
 * (with each provider's error) is recorded. No response is ever synthesised.
 */

/** Cached per-juror Hedera account id for the hot wallet paying real x402 calls (mirror-node lookup, done
 *  once per juror per process — see x402HederaClient.js's resolveHederaAccountId). */
const hotWalletAccountIdCache = new Map();

function tinybarToHbar(tinybar) {
  return Number(tinybar) / TINYBAR_PER_HBAR;
}

/**
 * Moves real HBAR from the juror's treasury to its hot wallet, tagged with this case id, via
 * NyayaResolver.withdrawForEvidence — exactly the mechanism .claude/rules/agent.md specifies for every
 * evidence call. Withdraws exactly the next call's x402 price, so the resolver's case-tagged x402Spend
 * equals what the evidence actually costs. Settlement reads a juror's spend only from these withdrawals.
 */
async function withdrawForEvidenceOnChain(jurorId, caseId, amountTinybar) {
  const juror = getJuror(jurorId);
  const jurorSigner = getJurorSigner(juror);
  const resolver = getResolverAsSigner(jurorSigner);
  const tx = await resolver.withdrawForEvidence(caseId, amountTinybar);
  const receipt = await tx.wait();
  if (receipt.status !== 1) throw new Error(`withdrawForEvidence reverted on-chain in ${tx.hash}`);
  return { txHash: tx.hash, amountTinybar: amountTinybar.toString() };
}

/**
 * Pays for and fetches one evidence call through the x402 Evidence Gateway (x402HederaGateway.js), from
 * the juror's own hot wallet. The Hedera transaction id of the payment comes from the facilitator's
 * SettleResponse, which @x402/express returns base64-encoded in the PAYMENT-RESPONSE header (legacy name
 * X-PAYMENT-RESPONSE) and @x402/fetch's decodePaymentResponseHeader decodes: `.transaction` is the Hedera
 * transaction id, `.payer` the paying account, `.success` whether settlement landed.
 */
async function executeRealX402ToolCall(toolName, args, jurorId) {
  const { createHederaPayingFetch, resolveHederaAccountId } = require('./x402HederaClient');
  const { getEvidenceRoute } = require('./x402HederaGateway');
  const { decodePaymentResponseHeader } = require('@x402/fetch');
  const env = require('../config/env');

  const route = getEvidenceRoute(toolName);
  const juror = getJuror(jurorId);
  const hotWalletPrivateKey = env[juror.hotWalletPrivateKeyEnv];
  if (!hotWalletPrivateKey) {
    throw new Error(`${juror.hotWalletPrivateKeyEnv} is not set in backend/.env — required to pay x402 evidence calls.`);
  }

  let accountId = hotWalletAccountIdCache.get(juror.hotWallet);
  if (!accountId) {
    accountId = await resolveHederaAccountId(juror.hotWallet);
    hotWalletAccountIdCache.set(juror.hotWallet, accountId);
  }

  const payingFetch = createHederaPayingFetch(accountId, hotWalletPrivateKey);
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(args || {})) {
    if (value !== undefined && value !== null) query.append(key, String(value));
  }
  const response = await payingFetch(`${env.EVIDENCE_GATEWAY_BASE_URL}${route.path}?${query.toString()}`);

  const paymentResponseHeader = response.headers.get('payment-response') || response.headers.get('x-payment-response');
  const settlement = paymentResponseHeader ? decodePaymentResponseHeader(paymentResponseHeader) : null;

  if (!response.ok) {
    const body = await response.text();
    const error = new Error(`Evidence gateway ${route.path} returned ${response.status}: ${body}`);
    error.settlement = settlement;
    throw error;
  }
  if (!settlement || !settlement.success || !settlement.transaction) {
    throw new Error(`Evidence gateway ${route.path} returned data without a successful x402 settlement receipt.`);
  }

  const result = await response.json();
  return { result, settlement, route };
}

/**
 * Records one paid evidence call on the Court ledger (HCS). The juror's hot wallet paid it, not the Court, so
 * the entry is tagged paidBy:'juror' and the ledger reports it as juror spend, separate from the Court's own
 * costs. Only cases the Court opened (a CourtCase row exists) are logged: the ledger is the Court's book, and
 * evidence on a non-Court case is still fully recorded in the juror's own reasoning trail.
 * A ledger failure is returned (and recorded in the trail by the caller) but never aborts the investigation.
 */
async function logEvidenceCost({ caseId, juror, tool, amountTinybar, txId }) {
  let courtCase;
  try {
    const prisma = require('../db');
    courtCase = await prisma.courtCase.findUnique({ where: { caseId: String(caseId) }, select: { id: true } });
  } catch (error) {
    logger.error('LEDGER_COURT_CASE_LOOKUP_FAILED', { caseId, juror: juror.id, tool, txId, message: error.message });
    return { ledger: null, ledgerError: `not logged: could not check whether case ${caseId} is a Court case: ${error.message}` };
  }
  if (!courtCase) {
    return { ledger: null, ledgerError: null, ledgerSkipped: `case ${caseId} was not opened by the Court; evidence spend is recorded in this trail only` };
  }
  try {
    const { logCost } = require('./court/ledger');
    const receipt = await logCost({ caseId: String(caseId), kind: 'evidence', amountTinybar, txId, juror: juror.address, tool, paidBy: 'juror', courtCase: true });
    return { ledger: receipt, ledgerError: null };
  } catch (error) {
    logger.error('LEDGER_LOG_COST_FAILED', { caseId, juror: juror.id, tool, txId, message: error.message });
    return { ledger: null, ledgerError: error.message };
  }
}

function parseToolArguments(rawArguments) {
  if (rawArguments && typeof rawArguments === 'object') return rawArguments;
  return JSON.parse(rawArguments || '{}');
}

/**
 * Execute one evidence tool call. Every call:
 *   1. withdraws exactly the route's x402 price from the juror's treasury, tagged with this case
 *      (NyayaResolver.withdrawForEvidence), then
 *   2. pays the x402 Evidence Gateway route for this tool from the juror's hot wallet (real HTTP 402,
 *      signed Hedera payment, Blocky402 settlement), then
 *   3. logs the settled payment as an evidence cost on the Court ledger.
 * Any failure is recorded in the returned entry (tool, error) and the investigation continues; the model
 * sees the error and may stop, and the juror may decline to rule. There is no alternative data path.
 */
async function executeToolCall(toolCall, caseId, jurorId) {
  const juror = getJuror(jurorId);
  const toolName = toolCall.function?.name;
  const entry = {
    toolName,
    tool: toolName,
    args: null,
    ok: false,
    withdrawnTinybar: '0',
    costTinybar: '0',
    cost: 0, // HBAR moved out of the treasury for this call (what the resolver counts as spend)
    txId: null,
    payer: null,
    network: null,
    withdrawal: null,
    ledger: null,
    ledgerError: null,
    error: null,
    result: null,
    at: new Date().toISOString(),
  };

  let route;
  try {
    entry.args = parseToolArguments(toolCall.function?.arguments);
    route = require('./x402HederaGateway').getEvidenceRoute(toolName);
  } catch (error) {
    entry.error = error.message;
    entry.result = { error: error.message };
    return entry;
  }

  console.log(`[${jurorId}] Executing tool: ${toolName} via ${route.path} (${route.priceTinybar} tinybar)`, entry.args);

  try {
    entry.withdrawal = await withdrawForEvidenceOnChain(jurorId, caseId, BigInt(route.priceTinybar));
    entry.withdrawnTinybar = entry.withdrawal.amountTinybar;
    entry.cost = tinybarToHbar(entry.withdrawnTinybar);
    console.log(`[${jurorId}] withdrew ${entry.withdrawnTinybar} tinybar for evidence, tx ${entry.withdrawal.txHash}`);
  } catch (error) {
    console.error(`[${jurorId}] withdrawForEvidence failed:`, error.message);
    entry.error = `withdrawForEvidence failed: ${error.message}`;
    entry.result = { error: entry.error };
    return entry;
  }

  try {
    const { result, settlement } = await executeRealX402ToolCall(toolName, entry.args, jurorId);
    entry.ok = true;
    entry.result = result;
    entry.costTinybar = settlement.amount || route.priceTinybar;
    entry.txId = settlement.transaction;
    entry.payer = settlement.payer || null;
    entry.network = settlement.network || null;
    logger.payment('EVIDENCE_X402_SETTLED', { caseId, jurorId, tool: toolName, amountTinybar: entry.costTinybar, txId: entry.txId, payer: entry.payer });
  } catch (error) {
    console.error(`[${jurorId}] x402 evidence call ${toolName} failed:`, error.message);
    entry.error = error.message;
    entry.result = { error: error.message };
    if (error.settlement) {
      entry.txId = error.settlement.transaction || null;
      entry.payer = error.settlement.payer || null;
    }
    return entry;
  }

  const { ledger, ledgerError, ledgerSkipped } = await logEvidenceCost({
    caseId, juror, tool: toolName, amountTinybar: entry.costTinybar, txId: entry.txId,
  });
  entry.ledger = ledger;
  entry.ledgerError = ledgerError;
  if (ledgerSkipped) entry.ledgerSkipped = ledgerSkipped;
  return entry;
}

/**
 * One LLM turn through llmService.complete(). Returns { message } on success, or { error } with the
 * per-provider attempts when every free provider failed. Records provider/model per turn in the trail.
 */
async function runLlmTurn(messages, tools, evidenceTrail, stopAtMs = null, preferProvider = null) {
  const { complete } = require('./llmService');
  const turn = evidenceTrail.llmTurns.length + 1;
  try {
    const deadlineMs = stopAtMs != null ? Math.max(1, stopAtMs - Date.now()) : undefined;
    const { message, provider, model, preferred, fallback, attempts } = await complete({ messages, tools, deadlineMs, preferProvider: preferProvider || undefined });
    evidenceTrail.llmTurns.push({ turn, provider, model, preferred, fallback, attempts: attempts || [], at: new Date().toISOString() });
    return { message: { role: 'assistant', content: message?.content ?? null, tool_calls: message?.tool_calls }, provider, model, preferred, fallback };
  } catch (error) {
    const attempts = error.attempts || [];
    evidenceTrail.llmTurns.push({ turn, provider: null, model: null, preferred: preferProvider || null, fallback: null, attempts, error: error.message, at: new Date().toISOString() });
    return { error, attempts };
  }
}

/** The decision-turn summary carried as `llm` on the investigation, the runner's juror notes and the case API. */
function llmSummary(turn) {
  return { provider: turn.provider, model: turn.model, preferred: turn.preferred ?? null, fallback: Boolean(turn.fallback) };
}

function priceLabel(tinybar) {
  return `${tinybarToHbar(tinybar)} HBAR`;
}

/**
 * Agent reasoning loop
 *
 * Given a case, the agent:
 * 1. Loads tools relevant to the case type (each one an x402-priced gateway route)
 * 2. Iteratively calls tools and evaluates evidence
 * 3. Decides when to stop (sufficient evidence OR not worth the cost)
 * 4. Forms a ruling with betting fraction (what fraction of their stake to bet)
 * 5. Returns verdict, betting fraction, evidence trail, total spend, and which LLM answered
 */
async function investigateCase(jurorId, caseData) {
  const juror = getJuror(jurorId);
  const { caseId, question, commitDeadline, caseType: requestedCaseType } = caseData;
  const llmPrimary = juror.llmPrimary || llmPrimaryFor(juror.strategy);
  // The agent picks its toolset from the real open case's actual type. Falls back to general-news only
  // when the caller genuinely doesn't specify one.
  const caseType = requestedCaseType || 'general-news';

  console.log(`\n[${juror.name}] Starting investigation of case ${caseId}`);
  console.log(`[${juror.name}] Question: ${question}`);
  console.log(`[${juror.name}] Case type: ${caseType}`);

  // Evidence trail tracks all tools called, every LLM turn, and reasoning
  const evidenceTrail = {
    jurorId,
    jurorName: juror.name,
    caseId,
    question,
    caseType,
    llmPrimary,
    investigationStart: new Date().toISOString(),
    toolCalls: [],
    llmTurns: [],
    totalSpent: 0,
    totalSpentTinybar: '0',
    reasoning: [],
  };

  const tools = getToolsForCaseType(caseType);
  console.log(`[${juror.name}] offered tools for case type "${caseType}": ${tools.map(t => t.function.name).join(', ')}`);

  const messages = [
    {
      role: 'system',
      content: juror.systemPrompt,
    },
    {
      role: 'user',
      content: `You are investigating this case:

Case ID: ${caseId}
Question: ${question}
Case Type: ${caseType}
Commit Deadline: ${commitDeadline}

Use the available evidence tools to investigate. After each tool call, explicitly decide whether you need more evidence or are ready to rule.

Remember:
- Each tool call is paid over x402 from your treasury; each tool's description states its price
- Your net profit = reward - total evidence spend (if correct) or -stake - spend (if incorrect)
- Stop when your ruling and profit-maximizing betting fraction are stable OR when more evidence won't improve them enough to justify the cost
- If a tool returns an error, the treasury withdrawal for that call already happened and still counts as spend on this case; decide whether retrying, another tool, or ruling now is worth it

When ready to rule, use this exact format:
Chosen Outcome: <Yes or No>
Betting Fraction: <number from 0.0 to 1.0>
Reasoning: <why this outcome has the best risk-adjusted expected profit>
Stop Reason: <why more paid evidence calls are not worth the expected profit improvement>

The betting fraction is the fraction of your maximum stake allocation you choose to risk. It is not a confidence percentage and does not mean you can guarantee profit.`,
    },
  ];

  let llmDeclineReason = null;
  let lastLlm = null;

  // Evidence can only be withdrawn before the commit deadline, and the commit itself has to land before it.
  // Stop investigating COMMIT_SAFETY_MARGIN_MS before the deadline (when the deadline is known) and decline.
  const commitDeadlineMs = parseDeadlineMs(commitDeadline);
  const stopAtMs = commitDeadlineMs != null ? commitDeadlineMs - COMMIT_SAFETY_MARGIN_MS : null;
  const pastStop = () => stopAtMs != null && Date.now() >= stopAtMs;
  const deadlineReason = () =>
    `Stopped investigating ${COMMIT_SAFETY_MARGIN_MS / 1000}s before the commit deadline (${new Date(commitDeadlineMs).toISOString()}) ` +
    `after ${evidenceTrail.toolCalls.length} evidence call(s), so there is no time left to rule and commit safely.`;

  function addSpend(entry) {
    evidenceTrail.toolCalls.push(entry);
    evidenceTrail.totalSpentTinybar = (BigInt(evidenceTrail.totalSpentTinybar) + BigInt(entry.withdrawnTinybar)).toString();
    evidenceTrail.totalSpent = tinybarToHbar(evidenceTrail.totalSpentTinybar);
  }

  let turn = pastStop() ? null : await runLlmTurn(messages, tools, evidenceTrail, stopAtMs, llmPrimary);
  if (!turn) {
    llmDeclineReason = deadlineReason();
  } else if (turn.error) {
    llmDeclineReason = pastStop() ? deadlineReason() : `Every free LLM provider failed before the first turn: ${turn.error.message}`;
  } else {
    lastLlm = llmSummary(turn);
  }
  let assistantMessage = turn ? turn.message : null;

  // Tool calling loop - no hard cap, agent decides when to stop
  let iteration = 0;
  const MAX_ITERATIONS = 20; // Safety backstop only

  while (!llmDeclineReason && assistantMessage.tool_calls?.length > 0 && iteration < MAX_ITERATIONS) {
    iteration++;
    console.log(`\n[${juror.name}] Iteration ${iteration} (${lastLlm.model} via ${lastLlm.provider})`);

    messages.push(assistantMessage);

    for (const toolCall of assistantMessage.tool_calls) {
      if (pastStop()) break;
      const entry = await executeToolCall(toolCall, caseId, jurorId);
      addSpend(entry);

      console.log(`[${juror.name}] Called ${entry.toolName}: ${entry.ok ? `paid ${entry.costTinybar} tinybar, tx ${entry.txId}` : `failed (${entry.error})`} ` +
        `(treasury spend total: ${evidenceTrail.totalSpentTinybar} tinybar)`);

      messages.push({
        role: 'tool',
        tool_call_id: toolCall.id,
        content: JSON.stringify(entry.result),
      });
    }

    if (pastStop()) {
      llmDeclineReason = deadlineReason();
      console.warn(`[${juror.name}] ${llmDeclineReason}`);
      break;
    }
    console.log(`[${juror.name}] Asking for next decision...`);
    turn = await runLlmTurn(messages, tools, evidenceTrail, stopAtMs, llmPrimary);
    if (turn.error) {
      llmDeclineReason = pastStop()
        ? deadlineReason()
        : `Every free LLM provider failed after ${evidenceTrail.toolCalls.length} evidence call(s): ${turn.error.message}`;
      console.error(`[ALERT][SpentWithoutRuling] ${jurorId}: ${llmDeclineReason}`);
      break;
    }
    lastLlm = llmSummary(turn);
    assistantMessage = turn.message;
  }

  if (iteration >= MAX_ITERATIONS) {
    console.warn(`[${juror.name}] Hit max iterations backstop`);
  }

  evidenceTrail.investigationEnd = new Date().toISOString();
  evidenceTrail.llm = lastLlm;

  if (llmDeclineReason) {
    // The juror declines to rule. No ruling text is produced on its behalf.
    evidenceTrail.finalAnalysis = null;
    evidenceTrail.reasoning = null;
    evidenceTrail.stopReason = llmDeclineReason;
    evidenceTrail.declined = { reason: llmDeclineReason };
    console.log(`\n[${juror.name}] Declines to rule: ${llmDeclineReason}`);
    return {
      jurorId,
      jurorName: juror.name,
      caseId,
      verdict: 'undetermined',
      selectedOutcome: 'undetermined',
      bettingFraction: 0,
      declined: { reason: llmDeclineReason },
      llm: lastLlm,
      evidenceTrail,
      totalSpent: evidenceTrail.totalSpent,
      totalSpentTinybar: evidenceTrail.totalSpentTinybar,
    };
  }

  messages.push(assistantMessage);
  evidenceTrail.finalAnalysis = assistantMessage.content;

  console.log(`\n[${juror.name}] Investigation complete (decided with ${lastLlm.model} via ${lastLlm.provider}${lastLlm.fallback ? `, fallback from preferred ${lastLlm.preferred}` : ''})`);
  console.log(`[${juror.name}] Tool calls made: ${evidenceTrail.toolCalls.length}`);
  console.log(`[${juror.name}] Total spent: ${evidenceTrail.totalSpentTinybar} tinybar`);
  console.log(`\n[${juror.name}] Final analysis:\n${assistantMessage.content}\n`);

  // Parse verdict, betting fraction, reasoning and stop reason from final response. The reasoning trail
  // needs "why it stopped" and "why confidence stayed low" as structured fields.
  const { verdict, bettingFraction, reasoning, stopReason } = parseVerdict(assistantMessage.content);
  evidenceTrail.reasoning = reasoning;
  evidenceTrail.stopReason = stopReason;

  return {
    jurorId,
    jurorName: juror.name,
    caseId,
    verdict,
    selectedOutcome: verdict,
    bettingFraction,
    declined: null,
    llm: lastLlm,
    evidenceTrail,
    totalSpent: evidenceTrail.totalSpent,
    totalSpentTinybar: evidenceTrail.totalSpentTinybar,
  };
}

/**
 * Parse verdict, betting fraction, reasoning and stop reason from agent's final response
 */
function parseVerdict(content) {
  // A real failure mode, not hypothetical: an LLM response can come back with tool_calls empty/absent AND
  // content null (no usable text at all), which used to crash here with "Cannot read properties of null".
  // Treat it the same as parseVerdict finding no recognizable fields: undetermined verdict, zero betting
  // fraction — which correctly routes to a decline via the confidence threshold, rather than crashing the
  // whole investigation (and, in a multi-juror Promise.all, every other juror's already-real on-chain
  // evidence withdrawals along with it).
  if (!content) {
    return { verdict: 'undetermined', selectedOutcome: 'undetermined', bettingFraction: 0, reasoning: null, stopReason: 'Model returned no content.' };
  }

  // A real bug, caught after it had already changed a real on-chain stake: the model often wraps field
  // labels in markdown emphasis ("**Betting Fraction:** 0.97"), and every regex below assumed the label is
  // followed immediately by ":"/whitespace. The "**" between the label and ":" silently defeated the match,
  // which fell through to the 0.5 default — recorded and staked as 5000bps for a juror that had actually
  // said 9700bps. Stripping markdown emphasis once, up front, fixes every field's parsing at the same root
  // cause rather than patching each regex separately.
  content = content.replace(/[*_]{1,2}/g, '');

  // Extract betting fraction (0.0 to 1.0). No parseable fraction means no stated conviction: 0, so the
  // juror falls below CONFIDENCE_THRESHOLD_BPS and declines, rather than staking an invented 50%.
  let bettingFraction = 0;
  const bettingFractionMatch = content.match(/betting fraction[:\s]+(\d+\.?\d*)(\s*%)?/i) ||
                               content.match(/fraction[:\s]+(\d+\.?\d*)(\s*%)?/i) ||
                               content.match(/bet[:\s]+(\d+\.?\d*)(\s*%)?/i);
  if (bettingFractionMatch) {
    let fraction = parseFloat(bettingFractionMatch[1]);
    // "85%" -> 0.85. A bare number is out of the asked-for 0.0-1.0 range in two ways: 1 < x < 2 (e.g. "1.5") is an
    // over-shoot and clamps to 1; 2..100 (e.g. "40") is a percentage written without the sign -> /100. Neither
    // turns a cautious "40" into a max stake nor a "1.5" into 1.5%. Above 100 is meaningless -> declined (0).
    if (bettingFractionMatch[2] || (fraction >= 2 && fraction <= 100)) fraction = fraction / 100;
    else if (fraction > 100) fraction = 0;
    bettingFraction = Math.max(0, Math.min(1, fraction));
  }

  const outcomeMatch = content.match(/chosen outcome[:\s]+(.+)/i) ||
                       content.match(/selected outcome[:\s]+(.+)/i);
  const selectedOutcome = outcomeMatch ? outcomeMatch[1].split(/\r?\n/)[0].trim() : 'undetermined';

  const reasoningMatch = content.match(/reasoning[:\s]+(.+?)(?:\r?\n(?:stop reason|chosen outcome|betting fraction)[:\s]|$)/is);
  const reasoning = reasoningMatch ? reasoningMatch[1].trim() : null;

  const stopReasonMatch = content.match(/stop reason[:\s]+(.+?)(?:\r?\n(?:reasoning|chosen outcome|betting fraction)[:\s]|$)/is);
  const stopReason = stopReasonMatch ? stopReasonMatch[1].trim() : null;

  return { verdict: selectedOutcome, selectedOutcome, bettingFraction, reasoning, stopReason };
}

const abiCoder = ethers.AbiCoder.defaultAbiCoder();

/**
 * Commitment = keccak256(abi.encode(caseId, juror, ruling, confidenceBps, salt)), matching
 * .claude/rules/contracts.md and NyayaResolver.commitmentFor() exactly:
 *   - caseId:       uint256
 *   - juror:        address
 *   - ruling:       uint8  (the Ruling enum's index — 0=None, 1=No, 2=Yes; never a text label)
 *   - confidenceBps: uint16 (basis points, 0-10000 — never a percentage string)
 *   - salt:         bytes32
 *
 * Verified against the live resolver's own commitmentFor() with real matching inputs in
 * verifyCommitmentAgainstResolver() below; this is the same encoding, not a re-implementation that merely
 * looks similar.
 */
function generateCommitment(caseId, jurorAddress, ruling, confidenceBps, salt) {
  if (!Number.isInteger(ruling) || ruling < Ruling.None || ruling > Ruling.Yes) {
    throw new Error(`ruling must be the Ruling enum's numeric index (0-2), got ${ruling}`);
  }
  if (!Number.isInteger(confidenceBps) || confidenceBps < 0 || confidenceBps > 10000) {
    throw new Error(`confidenceBps must be an integer 0-10000, got ${confidenceBps}`);
  }
  const encoded = abiCoder.encode(
    ['uint256', 'address', 'uint8', 'uint16', 'bytes32'],
    [caseId, jurorAddress, ruling, confidenceBps, salt],
  );
  return ethers.keccak256(encoded);
}

/**
 * Maps the agent's free-text verdict onto the binary Ruling enum the contract actually uses. The current
 * investigation prompt still asks for a "Chosen Outcome" label (a holdover from the discarded multi-option
 * betting design — see docs/TESTNET-EVIDENCE.md's audit notes); every real case type in the guide
 * (rocket launch, flight delay, GitHub stars) is a yes/no question underneath, so this maps onto that.
 * Anything that isn't recognizably yes/no returns Ruling.None, which the contract can never accept as a
 * reveal — the caller must treat that the same as low confidence: spend was real, but the juror does not
 * commit.
 */
function mapVerdictToRuling(verdictText) {
  // Whole-word, anchored match only. A substring test once mapped "undetermined" to No and "not met" to Yes
  // (it contains "met"), i.e. it invented a ruling the model never gave. Anything that does not START with
  // the word yes/no (e.g. "undetermined", "not met", "Outcome: Yes" with the label still attached) is
  // Ruling.None, so the juror declines instead of committing a guess.
  const text = String(verdictText || '');
  if (/^\s*yes\b/i.test(text)) return Ruling.Yes;
  if (/^\s*no\b/i.test(text)) return Ruling.No;
  return Ruling.None;
}

/**
 * Confirms generateCommitment() produces exactly what the live resolver's own commitmentFor() would —
 * the real check, not a read-through comparison. Throws on any mismatch.
 */
async function verifyCommitmentAgainstResolver({ caseId, jurorAddress, ruling, confidenceBps, salt }) {
  const resolverAbi = readAbi('NyayaResolver');
  assertFunctionsExist(resolverAbi, ['commitmentFor'], 'NyayaResolver');
  const resolver = getResolverContract();
  const onChain = await resolver.commitmentFor(caseId, jurorAddress, ruling, confidenceBps, salt);
  const local = generateCommitment(caseId, jurorAddress, ruling, confidenceBps, salt);
  if (onChain.toLowerCase() !== local.toLowerCase()) {
    throw new Error(`Commitment mismatch: local ${local} != on-chain commitmentFor() ${onChain}`);
  }
  return { local, onChain, matches: true };
}

/**
 * Generate a random salt for commit-reveal
 */
function generateSalt() {
  return `0x${crypto.randomBytes(32).toString('hex')}`;
}

/**
 * Calculate stake based on betting fraction (Kelly-style sizing)
 *
 * This is an agent policy, not enforced by contract.
 * Higher betting fraction = larger stake.
 */
function calculateStake(bettingFraction, treasuryBalance) {
  // Simple linear scaling: stake = bettingFraction * maxStake
  // where maxStake = 20% of treasury (conservative Kelly)
  const maxStakeFraction = 0.20;
  const stake = bettingFraction * maxStakeFraction * treasuryBalance;
  return Math.max(0.1, stake); // Minimum 0.1 HBAR
}

const NEWS_TOOL = {
  type: 'function',
  function: {
    name: 'search_news',
    description: 'Search NewsData.io latest English news. Use exact, carefully ordered keywords; a poor keyword order can return nothing. Only q, qInTitle, or qInMeta may be provided.',
    parameters: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Exact ordered keywords across article content.' },
        qInTitle: { type: 'string', description: 'Exact ordered keywords in the title.' },
        qInMeta: { type: 'string', description: 'Exact ordered keywords in metadata.' },
      },
      additionalProperties: false,
    },
  },
};

/**
 * The case-type-specific toolbox. Every tool name here has a matching x402 route in
 * x402HederaGateway.js's EVIDENCE_ROUTES (getToolsForCaseType throws otherwise), whose handler calls
 * evidenceService.js's executeEvidenceTool for the live upstream.
 */
const TOOLS_BY_CASE_TYPE = {
  'rocket-launch': [
    {
      type: 'function',
      function: {
        name: 'get_launch_status',
        description: 'Get the current status of a specific rocket launch from Launch Library 2.',
        parameters: {
          type: 'object',
          properties: { launchId: { type: 'string', description: 'The Launch Library 2 launch id.' } },
          required: ['launchId'],
          additionalProperties: false,
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'get_launch_pad_history',
        description: 'Get recent launch history for a specific pad, useful for base-rate context.',
        parameters: {
          type: 'object',
          properties: {
            padId: { type: 'string', description: 'The Launch Library 2 pad id.' },
            limit: { type: 'integer', minimum: 1, maximum: 20 },
          },
          required: ['padId'],
          additionalProperties: false,
        },
      },
    },
    NEWS_TOOL,
  ],
  'flight-delay': [
    {
      type: 'function',
      function: {
        name: 'get_flight_status',
        description: 'Get live flight status from OpenSky Network by ICAO24 transponder address.',
        parameters: {
          type: 'object',
          properties: { icao24: { type: 'string', description: 'The aircraft ICAO24 transponder hex address.' } },
          required: ['icao24'],
          additionalProperties: false,
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'get_weather',
        description: 'Get current weather at a location from Open-Meteo, useful for delay context.',
        parameters: {
          type: 'object',
          properties: {
            latitude: { type: 'number' },
            longitude: { type: 'number' },
          },
          required: ['latitude', 'longitude'],
          additionalProperties: false,
        },
      },
    },
    NEWS_TOOL,
  ],
  'github-stars': [
    {
      type: 'function',
      function: {
        name: 'get_repo_stars',
        description: 'Get the current star count and related metadata for a GitHub repository.',
        parameters: {
          type: 'object',
          properties: {
            owner: { type: 'string' },
            repo: { type: 'string' },
          },
          required: ['owner', 'repo'],
          additionalProperties: false,
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'get_repo_activity',
        description: 'Get recent commit activity for a GitHub repository, useful for momentum context.',
        parameters: {
          type: 'object',
          properties: {
            owner: { type: 'string' },
            repo: { type: 'string' },
          },
          required: ['owner', 'repo'],
          additionalProperties: false,
        },
      },
    },
    NEWS_TOOL,
  ],
  'general-news': [NEWS_TOOL],
};

/**
 * The case type's toolbox, each tool's description suffixed with its live x402 price from the gateway's
 * route table, so the model weighs each call against what it actually costs. A tool with no registered
 * gateway route throws here rather than being offered unpaid.
 */
function getToolsForCaseType(caseType) {
  const { getEvidenceRoute } = require('./x402HederaGateway');
  const toolset = TOOLS_BY_CASE_TYPE[caseType] || TOOLS_BY_CASE_TYPE['general-news'];
  return toolset.map(tool => {
    const route = getEvidenceRoute(tool.function.name);
    return {
      ...tool,
      function: {
        ...tool.function,
        description: `${tool.function.description} Price: ${priceLabel(route.priceTinybar)} per call, paid over x402.`,
      },
    };
  });
}

module.exports = {
  Ruling,
  CONFIDENCE_THRESHOLD_BPS,
  investigateCase,
  generateCommitment,
  mapVerdictToRuling,
  parseVerdict,
  verifyCommitmentAgainstResolver,
  generateSalt,
  calculateStake,
};
