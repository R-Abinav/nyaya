/**
 * The Court's revenue and cost ledger, kept on HCS (HCS_LEDGER_TOPIC_ID).
 *
 * Writes: one compact JSON message per entry, `{ v:1, t:'revenue'|'cost', ... }`, signed by the Court, plus a
 * Postgres cache row carrying the HCS sequence number.
 * Reads: readLedger() rebuilds everything from the mirror node. The database is never the source of truth.
 *
 * Amounts are tinybar strings. Free-tier inference is logged as cost 0 with the provider/model that answered.
 *
 * Who pays: every cost entry carries `paidBy`. 'court' = the Court's own HBAR (bounty, gas, inference);
 * 'juror' = a juror hot wallet (evidence calls over x402). Court margin = revenue - Court costs only; juror
 * evidence spend is reported as its own total. Entries written before `paidBy` existed are classified by kind.
 *
 * Gas: openCase gas and the HCS fees of a case's opening messages are logged as one 'gas' entry per case,
 * measured from the mirror node's charged_tx_fee (or, if the mirror node cannot be read, from the openCase
 * receipt's gasUsed x effectiveGasPrice). What is not measured is listed in `excludes`, never estimated.
 */
const env = require('../../config/env');
const prisma = require('../../db');
const { submitJson, readTopic, topicUrl, messageUrl, txUrl, mirrorGet } = require('./hcs');
const { requireCourtEnv, CourtNotConfiguredError } = require('./courtSigner');

const COST_KINDS = ['bounty', 'evidence', 'inference', 'gas'];
const COURT_COST_KINDS = ['bounty', 'gas', 'inference'];
const PAID_BY = { bounty: 'court', gas: 'court', inference: 'court', evidence: 'juror' };
const WEIBAR_PER_TINYBAR = 10_000_000_000n; // Hedera JSON-RPC reports gas prices in weibar: 1 tinybar = 1e10 weibar

/** Court costs the ledger does not (yet) measure. Reported by readLedger so nobody reads the margin as complete. */
const EXCLUDES = [
  'HCS submit fees of evidence-cost, gas and verdict-log messages (only the revenue/bounty/inference messages of each case are measured)',
  'TransactionGetRecord query fees paid after each HCS submit',
  'runner transactions sent with the operator key (submitOutcome, settle, relay to Sepolia): not paid by the Court account',
];

/** Writing needs the Court key and the topic; reading (mirror node, public) needs only the topic. */
function requireLedgerTopic({ write }) {
  if (write) requireCourtEnv(['HCS_LEDGER_TOPIC_ID']);
  else if (!env.HCS_LEDGER_TOPIC_ID) throw new CourtNotConfiguredError(['HCS_LEDGER_TOPIC_ID']);
  return env.HCS_LEDGER_TOPIC_ID;
}

function asTinybarString(value, field) {
  const s = typeof value === 'bigint' ? value.toString() : String(value ?? '');
  if (!/^\d+$/.test(s)) throw new TypeError(`${field} must be a non-negative integer tinybar amount, got "${s}"`);
  return s;
}

function stripUndefined(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== null));
}

async function cacheRow(result, fields) {
  // The HCS message is already final; a cache write failure must not hide that, so it is reported, not thrown.
  try {
    await prisma.courtLedgerEntry.create({
      data: {
        topicId: result.topicId,
        sequenceNumber: BigInt(result.sequenceNumber),
        consensusTimestamp: result.consensusTimestamp,
        type: fields.t,
        kind: fields.kind ?? null,
        caseId: fields.caseId ?? null,
        amountTinybar: BigInt(fields.amount),
        txId: fields.txId ?? null,
        payer: fields.payer ?? null,
        juror: fields.juror ?? null,
        tool: fields.tool ?? null,
        provider: fields.provider ?? null,
        model: fields.model ?? null,
      },
    });
    return null;
  } catch (error) {
    return `ledger cache write failed: ${error.message}`;
  }
}

/** Revenue: a fee paid to the Court over x402. */
async function logRevenue({ caseId, quoteId, payer, amountTinybar, txId }) {
  const topicId = requireLedgerTopic({ write: true });
  if (!payer) throw new TypeError('logRevenue needs the payer account');
  if (!txId) throw new TypeError('logRevenue needs the payment transaction id');
  const fields = stripUndefined({
    v: 1,
    t: 'revenue',
    caseId: caseId != null ? String(caseId) : undefined,
    quoteId: quoteId != null ? String(quoteId) : undefined,
    amount: asTinybarString(amountTinybar, 'amountTinybar'),
    txId: String(txId),
    payer: String(payer),
  });
  const result = await submitJson(topicId, fields);
  const cacheError = await cacheRow(result, fields);
  return receiptOf(result, cacheError);
}

function receiptOf(result, cacheError) {
  return {
    sequenceNumber: result.sequenceNumber,
    topicId: result.topicId,
    consensusTimestamp: result.consensusTimestamp,
    transactionIds: result.transactionIds || (result.transactionId ? [result.transactionId] : []),
    ...(cacheError ? { cacheError } : {}),
  };
}

/** Links a revenue entry's Postgres cache row to the case it paid for, once openCase has returned. */
async function linkRevenueCache({ topicId, sequenceNumber, caseId }) {
  await prisma.courtLedgerEntry.updateMany({
    where: { topicId, sequenceNumber: BigInt(sequenceNumber) },
    data: { caseId: String(caseId) },
  });
}

/** Cost: something the Court (or a juror working a Court case) paid for its inputs. */
async function logCost({ caseId, quoteId, kind, amountTinybar, txId, juror, tool, provider, model, paidBy, courtCase, breakdown }) {
  const topicId = requireLedgerTopic({ write: true });
  if (!COST_KINDS.includes(kind)) throw new TypeError(`logCost kind must be one of ${COST_KINDS.join(', ')}`);
  if (kind !== 'inference' && !txId) throw new TypeError(`logCost(${kind}) needs the real transaction id`);
  const payerSide = paidBy || PAID_BY[kind];
  if (payerSide !== PAID_BY[kind]) throw new TypeError(`logCost(${kind}) is paid by the ${PAID_BY[kind]}, not "${payerSide}"`);
  const fields = stripUndefined({
    v: 1,
    t: 'cost',
    kind,
    paidBy: payerSide,
    caseId: caseId != null ? String(caseId) : undefined,
    quoteId: quoteId != null ? String(quoteId) : undefined,
    courtCase: typeof courtCase === 'boolean' ? courtCase : undefined,
    amount: asTinybarString(amountTinybar, 'amountTinybar'),
    txId: txId ? String(txId) : undefined,
    juror,
    tool,
    provider,
    model,
    breakdown,
    note: kind === 'inference' && String(amountTinybar) === '0' ? 'free tier' : undefined,
  });
  const result = await submitJson(topicId, fields);
  const cacheError = await cacheRow(result, fields);
  return receiptOf(result, cacheError);
}

// --- gas measurement -------------------------------------------------------------------------------------------

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Mirror-node read with retries: a fresh transaction takes a few seconds to appear. */
async function mirrorGetEventually(path, { tries = 6, delayMs = 4000 } = {}) {
  let lastError;
  for (let i = 0; i < tries; i++) {
    try {
      return await mirrorGet(path);
    } catch (error) {
      lastError = error;
      if (error.status && error.status !== 404) throw error;
      await sleep(delayMs);
    }
  }
  throw lastError;
}

/** "0.0.x@s.n" -> mirror-node path form "0.0.x-s-n". */
function mirrorTxId(txId) {
  const m = String(txId).match(/^(\d+\.\d+\.\d+)@(\d+)\.(\d+)$/);
  if (!m) throw new Error(`not a Hedera transaction id: ${txId}`);
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/** charged_tx_fee (tinybar) of a native Hedera transaction, from GET /api/v1/transactions/<id>. */
async function hederaTxFeeTinybar(txId) {
  const body = await mirrorGetEventually(`/api/v1/transactions/${mirrorTxId(txId)}`);
  const tx = (body.transactions || [])[0];
  if (!tx || tx.charged_tx_fee == null) throw new Error(`mirror node has no charged_tx_fee for ${txId}`);
  return BigInt(tx.charged_tx_fee);
}

/**
 * Fee of an EVM transaction (openCase over the JSON-RPC relay), in tinybar.
 * Preferred: the mirror node's charged_tx_fee for the Hedera transaction behind the EVM hash (what was actually
 * charged, which on Hedera can exceed gasUsed x price). If the mirror node cannot be read: the receipt's
 * gasUsed x effectiveGasPrice, converted from weibar. `method` says which one was used.
 */
async function evmTxFeeTinybar(evmHash, receipt) {
  try {
    const result = await mirrorGetEventually(`/api/v1/contracts/results/${evmHash}`);
    if (!result.timestamp) throw new Error(`mirror node has no timestamp for ${evmHash}`);
    const body = await mirrorGetEventually(`/api/v1/transactions?timestamp=${encodeURIComponent(result.timestamp)}&limit=1`);
    const tx = (body.transactions || [])[0];
    if (!tx || tx.charged_tx_fee == null) throw new Error(`mirror node has no charged_tx_fee at ${result.timestamp}`);
    return { tinybar: BigInt(tx.charged_tx_fee), method: 'mirror node charged_tx_fee' };
  } catch (mirrorError) {
    const gasUsed = receipt && receipt.gasUsed != null ? BigInt(receipt.gasUsed) : null;
    const price = receipt && (receipt.gasPrice ?? receipt.effectiveGasPrice);
    if (gasUsed === null || price == null) throw new Error(`openCase fee unmeasurable: ${mirrorError.message}; receipt has no gasUsed/gasPrice`);
    return { tinybar: (gasUsed * BigInt(price)) / WEIBAR_PER_TINYBAR, method: `receipt gasUsed x effectiveGasPrice (mirror node unavailable: ${mirrorError.message})` };
  }
}

/**
 * Logs one 'gas' cost entry for a case: the openCase transaction fee (if `openTx` is given) plus the HCS submit
 * fees of `hcsTxIds`. Parts that cannot be measured are left out of the amount and listed in `unmeasured`.
 * Throws only if nothing at all could be measured (then no entry is written).
 */
async function logGasForCase({ caseId, quoteId, openTx, openReceipt, hcsTxIds = [] }) {
  const breakdown = {};
  const unmeasured = [];
  let total = 0n;
  if (openTx) {
    try {
      const fee = await evmTxFeeTinybar(openTx, openReceipt);
      breakdown.openCase = { tinybar: fee.tinybar.toString(), method: fee.method };
      total += fee.tinybar;
    } catch (error) {
      unmeasured.push(`openCase ${openTx}: ${error.message}`);
    }
  }
  let hcsTotal = 0n;
  let hcsCount = 0;
  for (const id of hcsTxIds) {
    try {
      hcsTotal += await hederaTxFeeTinybar(id);
      hcsCount++;
    } catch (error) {
      unmeasured.push(`HCS ${id}: ${error.message}`);
    }
  }
  if (hcsCount) {
    breakdown.hcs = { tinybar: hcsTotal.toString(), messages: hcsCount, method: 'mirror node charged_tx_fee' };
    total += hcsTotal;
  }
  if (!openTx && !hcsCount) throw new Error(`no gas could be measured: ${unmeasured.join('; ') || 'nothing to measure'}`);
  if (unmeasured.length) breakdown.unmeasured = unmeasured;
  const txId = openTx || hcsTxIds[0];
  return logCost({ caseId, quoteId, kind: 'gas', amountTinybar: total, txId, breakdown });
}

/**
 * The full ledger, read from the mirror node. Messages that are not ours (wrong shape) are listed under
 * `ignored` rather than silently dropped, so a reader can see the topic is clean.
 */
async function readLedger() {
  const topicId = requireLedgerTopic({ write: false });
  const { messages, incomplete, truncated } = await readTopic(topicId);
  const entries = [];
  const ignored = [];
  const court = { revenue: 0n, cost: 0n, byKind: { bounty: 0n, gas: 0n, inference: 0n } };
  const jurorEvidence = { spend: 0n, calls: 0, nonCourtExcluded: 0 };
  const caseByQuote = new Map();

  for (const m of messages) {
    const j = m.json;
    const valid = j && j.v === 1 && (j.t === 'revenue' || j.t === 'cost') && /^\d+$/.test(String(j.amount ?? ''))
      && (j.t === 'revenue' || COST_KINDS.includes(j.kind));
    if (!valid) {
      ignored.push({ sequenceNumber: m.sequenceNumber, reason: 'not a v1 ledger entry' });
      continue;
    }
    const amount = BigInt(j.amount);
    const paidBy = j.t === 'cost' ? (j.paidBy || PAID_BY[j.kind]) : undefined;
    if (j.t === 'revenue') court.revenue += amount;
    else if (paidBy === 'court' && COURT_COST_KINDS.includes(j.kind)) {
      court.cost += amount;
      court.byKind[j.kind] += amount;
    } else if (j.kind === 'evidence') {
      if (j.courtCase === false) jurorEvidence.nonCourtExcluded++;
      else {
        jurorEvidence.spend += amount;
        jurorEvidence.calls++;
      }
    }
    if (j.quoteId && j.caseId) caseByQuote.set(String(j.quoteId), String(j.caseId));
    entries.push(stripUndefined({
      sequenceNumber: m.sequenceNumber,
      consensusTimestamp: m.consensusTimestamp,
      type: j.t,
      kind: j.kind,
      paidBy,
      caseId: j.caseId ?? null,
      quoteId: j.quoteId,
      courtCase: j.courtCase,
      amountTinybar: amount.toString(),
      txId: j.txId ?? null,
      txUrl: txUrl(j.txId),
      payer: j.payer,
      juror: j.juror,
      tool: j.tool,
      provider: j.provider,
      model: j.model,
      breakdown: j.breakdown,
      note: j.note,
      hcsUrl: messageUrl(topicId, m.sequenceNumber, m.consensusTimestamp),
    }));
  }
  // Revenue is logged right after settlement, before the case exists; a later entry of the same quote
  // (the bounty cost) carries the case id. Show it on the revenue entry, marked as linked.
  for (const e of entries) {
    if (e.type === 'revenue' && !e.caseId && e.quoteId && caseByQuote.has(e.quoteId)) {
      e.caseId = caseByQuote.get(e.quoteId);
      e.caseIdLinkedBy = 'quoteId';
    }
  }

  const s = v => v.toString();
  const courtTotals = {
    revenueTinybar: s(court.revenue),
    costTinybar: s(court.cost),
    marginTinybar: s(court.revenue - court.cost),
    byKind: Object.fromEntries(Object.entries(court.byKind).map(([k, v]) => [k, s(v)])),
  };
  return {
    topicId,
    topicUrl: topicUrl(topicId),
    totals: {
      // Court book: revenue, the Court's own costs (bounty + gas + inference), margin = revenue - those costs.
      revenueTinybar: courtTotals.revenueTinybar,
      costTinybar: courtTotals.costTinybar,
      marginTinybar: courtTotals.marginTinybar,
      byKind: { ...courtTotals.byKind, evidence: s(jurorEvidence.spend) },
      court: courtTotals,
      jurorEvidence: {
        spendTinybar: s(jurorEvidence.spend),
        calls: jurorEvidence.calls,
        paidBy: 'juror hot wallets (x402), not the Court',
        note: 'Not part of Court cost or margin. byKind.evidence repeats this figure for display only.',
        ...(jurorEvidence.nonCourtExcluded ? { nonCourtEntriesExcluded: jurorEvidence.nonCourtExcluded } : {}),
      },
      excludes: EXCLUDES,
    },
    entries,
    ignored,
    incompleteChunks: incomplete,
    truncated,
  };
}

module.exports = { logRevenue, logCost, logGasForCase, linkRevenueCache, readLedger, COST_KINDS, COURT_COST_KINDS, EXCLUDES };
