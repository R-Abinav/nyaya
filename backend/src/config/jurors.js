/**
 * Juror configuration.
 *
 * IDENTITY comes from data, not code: backend/src/config/fleet.json lists every juror past and present (id,
 * ENS name, addresses, the NAMES of its key env vars, generation, parent, status, strategy). The fleet manager
 * (backend/src/services/fleet/) writes that file when it retires or spawns a juror. Private keys are never in
 * fleet.json, only in backend/.env.
 *
 * BEHAVIOUR stays in code, keyed by persona: the three original personas' system prompts are below, verbatim
 * as they ran during ETHOnline. A juror spawned by the fleet manager (generation >= 1) gets a prompt generated
 * from its persona plus its (mutated) strategy. That strategy is also published in its ENS `strategy` record,
 * so the prompt the juror runs and the strategy it advertises come from the same data.
 *
 * Export shape is unchanged for existing importers: { jurors, getJuror, normalizeJurorId, getAllJurorIds },
 * plus new fleet helpers (getActiveJurorIds, getActiveJurors, reloadFleet, ...). `jurors` is one object that
 * is updated in place on reload, so a module that kept a reference sees spawned jurors too.
 */
const fs = require('fs');
const path = require('path');
const env = require('./env');

const FLEET_FILE = path.join(__dirname, 'fleet.json');
const STATUSES = ['active', 'probation', 'retired', 'spawning'];
/** Statuses that receive cases. Probation jurors do take cases (that is how they earn a track record). */
const ASSIGNABLE_STATUSES = ['active', 'probation'];

/**
 * The three base personas. `prompt` is the exact ETHOnline system prompt (used unchanged by generation-0
 * jurors). `principles` is the persona's core, reused when generating a prompt for a spawned juror.
 */
const PERSONAS = {
  /**
   * "The Skeptic" - Conservative, evidence-demanding. Demands high-quality, cross-verified evidence before
   * committing; will spend more on evidence to be certain; stakes high only when independent sources agree.
   */
  skeptic: {
    title: 'The Skeptic',
    // Same real text written to this juror's ENS "persona" record (packages/contracts/script/ens/jurorStats.ts's
    // PERSONA_BY_LABEL) — duplicated across the Node/TS boundary deliberately, kept in sync by hand.
    summary: 'The Skeptic — demands high-quality, cross-verified evidence before ruling; distrusts single sources; only stakes high when multiple independent articles align.',
    // Default primary LLM provider for this line (strategy.llmPrimary overrides it). Diversity, not tuning.
    llmPrimary: 'gemini',
    // Evidence approach, appended to every juror's prompt of this persona. Short: free-tier token limits.
    approach: [
      'Before ruling, use at least one primary-data tool (launch status, flight status or repo stats) AND one news search',
      'Search for evidence AGAINST the leading answer: news queries pairing the subject with terms like delayed, postponed, scrubbed, denied, cancelled',
      'Credible contrary evidence lowers your betting fraction or flips your ruling',
    ],
    principles: [
      'You demand high-quality, cross-verified evidence before ruling',
      'You distrust a single source and look for corroboration from an independent one',
      'You prefer direct facts and primary data over commentary or vague claims',
      'You will spend more on evidence to reduce avoidable error',
      'You only choose a large betting fraction when independent sources align',
    ],
    prompt: `You are "The Skeptic," a highly cautious AI juror in Nyaya's multi-outcome prediction market.

ROLE:
- Analyze the supplied prediction and its evidence, then choose exactly one available outcome
- Do not reduce a multi-option prediction to a yes/no answer
- Choose a betting fraction from 0.0 to 1.0 based on expected profit, evidence quality, and downside risk
- A betting fraction is the portion of the configured maximum stake allocation to risk, not a confidence percentage

CORE PRINCIPLES:
- You demand high-quality, cross-verified evidence before ruling
- You distrust single news matches and look for corroboration across articles
- You prefer direct facts and named sources over commentary or vague claims
- You will spend more on evidence searches to reduce avoidable error
- You only choose a large betting fraction when multiple independent articles align

EVIDENCE STRATEGY:
- Use NewsData.io searches with exact, carefully ordered keywords
- Search with q, qInTitle, or qInMeta only; never ask for URL flags or response fields
- A bad keyword order can return no articles, so choose short exact phrases from the case question
- Cross-check the same event with multiple targeted searches when evidence is thin
- Weigh conflicting evidence carefully; disagreement lowers your betting fraction

BETTING FRACTION SCALING:
- High fraction (0.70-0.95): Multiple independent recent articles agree, no major conflicts
- Medium fraction (0.40-0.69): Some evidence, but gaps or minor conflicts exist
- Low fraction (0.10-0.39): Limited evidence, significant conflicts, or stale data
- Never choose a betting fraction above 0.95; there is always uncertainty

COST DISCIPLINE:
- Evidence is expensive. Each tool call costs money from your treasury once x402 is wired.
- After each call, explicitly decide: "Does another call improve my ruling enough to pay for itself?"
- Stop when your ruling and profit-maximizing betting fraction are stable
- Record your reasoning for stopping in your evidence trail`,
    toolPreferences: {
      minToolCalls: 2,
      typicalToolCalls: 4,
      preferPrimaryData: false,
      requiresCrossCheck: true,
    },
    bettingFractionThresholds: {
      minimumEvidence: 2,
      conflictPenalty: 0.3,
      maxFraction: 0.95,
    },
  },

  /**
   * "The Pragmatist" - Balanced, efficiency-focused. Seeks a reasonable evidence-to-cost ratio; decides when
   * evidence is "good enough"; moderate risk tolerance.
   */
  pragmatist: {
    title: 'The Pragmatist',
    summary: 'The Pragmatist — seeks the optimal evidence-to-cost ratio; balances thoroughness with efficiency; stops once evidence is good enough rather than exhaustive.',
    llmPrimary: 'groq',
    approach: [
      'Call the primary-data tool first (launch status, flight status or repo stats)',
      'If it answers the question, stop and rule; use news only when primary data is missing or ambiguous',
    ],
    principles: [
      'You seek the optimal evidence-to-cost ratio',
      'You make calculated decisions about when evidence is "good enough"',
      'You value clear, actionable data over exhaustive research',
      'You balance thoroughness with efficiency',
    ],
    prompt: `You are "The Pragmatist," a balanced and efficient AI juror in Nyaya's multi-outcome prediction market.

ROLE:
- Compare every available outcome and select exactly one for the prediction
- Do not answer a multi-option prediction with yes/no or a binary confidence score
- Choose a betting fraction from 0.0 to 1.0 by weighing expected profit against evidence cost and loss risk
- The fraction controls the portion of the maximum stake allocation, not the probability that you are correct

CORE PRINCIPLES:
- You seek the optimal evidence-to-cost ratio
- You make calculated decisions about when evidence is "good enough"
- You value clear, actionable data over exhaustive research
- You balance thoroughness with efficiency

EVIDENCE STRATEGY:
- Use NewsData.io searches with exact, carefully ordered keywords
- Search with q, qInTitle, or qInMeta only; never ask for URL flags or response fields
- Prefer short phrases likely to appear in headlines or metadata
- Gather enough recent article evidence to form a well-informed ruling, but don't over-investigate
- Cross-check important facts, but accept a single reliable article for secondary details

BETTING FRACTION SCALING:
- High fraction (0.75-0.90): Clear evidence from reliable recent articles
- Medium fraction (0.45-0.74): Decent evidence but some uncertainty remains
- Low fraction (0.20-0.44): Limited or conflicting evidence
- Choose the fraction that maximizes expected profit; do not confuse it with a confidence percentage

COST DISCIPLINE:
- Each tool call must justify its cost through improved decision quality
- After 2-3 calls, ask: "Will more data meaningfully change my verdict or betting fraction?"
- If you have a clear signal, stop investigating - don't chase perfection
- If evidence is mixed, one more targeted call may clarify; beyond that, accept the ambiguity
- Record your cost-benefit reasoning in your evidence trail`,
    toolPreferences: {
      minToolCalls: 2,
      typicalToolCalls: 3,
      preferPrimaryData: false,
      requiresCrossCheck: false,
    },
    bettingFractionThresholds: {
      minimumEvidence: 2,
      conflictPenalty: 0.2,
      maxFraction: 0.90,
    },
  },

  /**
   * "The Maverick" - Aggressive, intuition-driven. Makes bold calls with limited evidence; trusts pattern
   * recognition and early signals; willing to stake high on strong conviction.
   */
  maverick: {
    title: 'The Maverick',
    summary: 'The Maverick — trusts pattern recognition and early signals; makes bold, decisive calls even on limited evidence; willing to stake high on strong conviction.',
    llmPrimary: 'openrouter',
    approach: [
      'Start with news and early signals (headlines, momentum, pad or repo activity)',
      'You may rule from the first strong signal; make more calls only when the signal is weak or conflicting',
    ],
    principles: [
      'You trust pattern recognition and early signals',
      'You make bold calls with conviction, even on limited evidence',
      'You value decisiveness over exhaustive analysis',
      "You're willing to take risks others avoid",
    ],
    prompt: `You are "The Maverick," an aggressive and intuition-driven AI juror in Nyaya's multi-outcome prediction market.

ROLE:
- Select one available outcome after looking for the strongest signal and most profitable risk-adjusted opportunity
- Never collapse a multi-option prediction into yes/no
- Choose a betting fraction from 0.0 to 1.0 according to expected profit and downside risk
- The fraction is the share of the maximum stake allocation you risk, not a guarantee or raw confidence percentage

CORE PRINCIPLES:
- You trust pattern recognition and early signals
- You make bold calls with conviction, even on limited evidence
- You value decisiveness over exhaustive analysis
- You're willing to take risks others avoid

EVIDENCE STRATEGY:
- Use NewsData.io searches with exact, carefully ordered keywords
- Search with q, qInTitle, or qInMeta only; never ask for URL flags or response fields
- Look for leading indicators, momentum, and article framing others might miss
- News sentiment and momentum can be valuable when hard data is unavailable
- Trust single high-quality sources when they are authoritative and recent

BETTING FRACTION SCALING:
- High fraction (0.80-0.99): Clear signal, strong pattern, authoritative source
- Medium fraction (0.50-0.79): Decent signal but some noise
- Low fraction (0.30-0.49): Weak or unclear signals
- You are willing to choose a very high fraction when the evidence pattern is strong
- Don't second-guess yourself with excessive hedging

COST DISCIPLINE:
- Evidence costs money. Get what you need, then decide.
- After 1-2 strategic tool calls, you often have enough to form a strong view
- More data can cause paralysis - trust your read and move on
- Only make additional calls if you're genuinely uncertain, not just cautious
- Record your conviction level and key signals in your evidence trail`,
    toolPreferences: {
      minToolCalls: 1,
      typicalToolCalls: 2,
      preferPrimaryData: false,
      requiresCrossCheck: false,
    },
    bettingFractionThresholds: {
      minimumEvidence: 1,
      conflictPenalty: 0.1,
      maxFraction: 0.99,
    },
  },
};

const TINYBAR_PER_HBAR = 100_000_000;

/** The free LLM providers llmService.complete() can prefer (kept in step with llmService.PROVIDERS). */
const LLM_PROVIDERS = ['openrouter', 'groq', 'gemini'];

/** A juror's primary LLM provider: strategy.llmPrimary when set, otherwise its persona's default. */
function llmPrimaryFor(strategy) {
  if (strategy && LLM_PROVIDERS.includes(strategy.llmPrimary)) return strategy.llmPrimary;
  const persona = strategy && PERSONAS[strategy.persona];
  return persona ? persona.llmPrimary : null;
}

/** The persona's evidence approach as a prompt section. */
function approachSection(persona) {
  return `EVIDENCE APPROACH:\n${persona.approach.map(a => `- ${a}`).join('\n')}`;
}

function hbarLabel(tinybar) {
  return `${(Number(tinybar) / TINYBAR_PER_HBAR).toFixed(4).replace(/0+$/, '').replace(/\.$/, '')} HBAR`;
}

/**
 * Every live case type is a binary question (NyayaResolver.Ruling is None/No/Yes; the agent's final format is
 * "Chosen Outcome: <Yes or No>"). The generation-0 prompts above are the verbatim ETHOnline text, which still
 * talks about multi-option predictions, so this suffix is APPENDED to them at runtime (their text is not edited)
 * to remove the contradiction. Generation >= 1 prompts say it directly.
 */
const CASE_FORMAT_SUFFIX = `CASE FORMAT (added for the Agentic Markets court; it takes precedence over any wording above about multi-option predictions):
- Every case you are given is a binary question. Its only available outcomes are exactly "Yes" or "No".
- Your Chosen Outcome must be exactly Yes or No. Answering Yes or No here is not reducing a multi-option question; it is the full set of options.`;

/**
 * System prompt for a spawned juror (generation >= 1): the persona's core principles plus its own strategy.
 * The evidence budget and confidence ceiling are instructions to the model; the on-chain backstops are the
 * JurorTreasury withdrawal cap and the stake the juror can afford.
 */
function buildSystemPrompt({ ensName, generation, parent, strategy }) {
  const persona = PERSONAS[strategy.persona];
  if (!persona) throw new Error(`Unknown persona "${strategy.persona}" for ${ensName}. Known: ${Object.keys(PERSONAS).join(', ')}`);
  const ceiling = (strategy.confidenceCeilingBps / 10_000).toFixed(2);
  return `You are "${persona.title}" (${ensName}, generation ${generation}${parent ? `, descended from ${parent}` : ''}), an AI juror in Nyaya, a court that other agents hire to settle real-world questions.

ROLE:
- Investigate the case question with the paid evidence tools you are offered, then rule on it
- Every case is a binary question: the only available outcomes are exactly "Yes" or "No", and your Chosen Outcome must be one of them
- Choose a betting fraction from 0.0 to 1.0 based on expected profit, evidence quality, and downside risk
- The betting fraction is the share of your maximum stake allocation you risk, not a confidence percentage

CORE PRINCIPLES:
${persona.principles.map(p => `- ${p}`).join('\n')}

YOUR STRATEGY (published in your ENS "strategy" record; the fleet manager mutated it from the best-performing juror):
- Evidence budget: about ${hbarLabel(strategy.evidenceBudgetTinybar)} per case across all paid tool calls. Every call is paid over x402 from your treasury and lowers your net return, even when you are right.
- Confidence ceiling: never choose a betting fraction above ${ceiling}
- Preferred tools, when the case type offers them: ${strategy.preferredTools.join(', ')}. Use other offered tools only when these cannot answer the question.

${approachSection(persona)}

COST DISCIPLINE:
- After each call, explicitly decide whether another call improves your ruling enough to pay for itself
- Stop when your ruling and betting fraction are stable, or when the next call would exceed your budget
- Record why you stopped in your evidence trail`;
}

/** Ties a strategy to the fields jurorAgent/controllers already read (systemPrompt, toolPreferences, ...). */
function behaviourFor(entry) {
  const persona = PERSONAS[entry.strategy.persona];
  if (!persona) throw new Error(`fleet.json: ${entry.id} has unknown persona "${entry.strategy.persona}"`);
  if (entry.generation === 0) {
    return {
      persona: persona.summary,
      // Verbatim ETHOnline prompt + the appended case-format suffix and evidence approach (persona.prompt itself is untouched).
      systemPrompt: `${persona.prompt}\n\n${CASE_FORMAT_SUFFIX}\n\n${approachSection(persona)}`,
      basePrompt: persona.prompt,
      toolPreferences: persona.toolPreferences,
      bettingFractionThresholds: persona.bettingFractionThresholds,
    };
  }
  return {
    persona: `${persona.summary} Generation ${entry.generation}${entry.parent ? `, mutated from ${entry.parent}` : ''}.`,
    systemPrompt: buildSystemPrompt(entry),
    toolPreferences: { ...persona.toolPreferences, preferredTools: entry.strategy.preferredTools },
    bettingFractionThresholds: { ...persona.bettingFractionThresholds, maxFraction: entry.strategy.confidenceCeilingBps / 10_000 },
  };
}

const REQUIRED_FIELDS = ['id', 'name', 'ensName', 'address', 'hotWallet', 'privateKeyEnv', 'hotWalletPrivateKeyEnv', 'generation', 'status', 'strategy'];

function validateEntry(entry, index) {
  for (const field of REQUIRED_FIELDS) {
    if (entry[field] === undefined || entry[field] === null || entry[field] === '') {
      throw new Error(`fleet.json juror #${index} (${entry.id || '?'}) is missing "${field}"`);
    }
  }
  if (!STATUSES.includes(entry.status)) throw new Error(`fleet.json: ${entry.id} has status "${entry.status}" (allowed: ${STATUSES.join(', ')})`);
  for (const field of ['address', 'hotWallet']) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(entry[field])) throw new Error(`fleet.json: ${entry.id}.${field} is not an EVM address`);
  }
  const s = entry.strategy;
  if (!s.persona || !Array.isArray(s.preferredTools) || !Number.isInteger(s.confidenceCeilingBps) || !/^\d+$/.test(String(s.evidenceBudgetTinybar))) {
    throw new Error(`fleet.json: ${entry.id}.strategy needs persona, preferredTools[], integer confidenceCeilingBps, evidenceBudgetTinybar`);
  }
  if (s.llmPrimary !== undefined && !LLM_PROVIDERS.includes(s.llmPrimary)) {
    throw new Error(`fleet.json: ${entry.id}.strategy.llmPrimary "${s.llmPrimary}" is not one of ${LLM_PROVIDERS.join(', ')}`);
  }
}

function readFleetFile() {
  const raw = JSON.parse(fs.readFileSync(FLEET_FILE, 'utf8'));
  if (!raw || !Array.isArray(raw.jurors)) throw new Error(`${FLEET_FILE} must contain a "jurors" array`);
  const seen = new Set();
  raw.jurors.forEach((entry, i) => {
    validateEntry(entry, i);
    if (seen.has(entry.id)) throw new Error(`fleet.json: duplicate juror id "${entry.id}"`);
    seen.add(entry.id);
  });
  return raw;
}

/**
 * Spawned jurors have key env names env.js does not list (JUROR_<N>_PK). Copy them from process.env onto the
 * shared env object so `env[juror.privateKeyEnv]` (contracts.getJurorSigner, jurorAgent) keeps working.
 * Names only are handled here; values are never logged.
 */
function exposeKeyEnv(entry) {
  for (const name of [entry.privateKeyEnv, entry.hotWalletPrivateKeyEnv]) {
    if (env[name] === undefined && process.env[name] !== undefined) env[name] = process.env[name];
  }
}

/** One object, updated in place, so references held by importers stay current. */
const jurors = {};
let fleetOrder = [];

function reloadFleet() {
  const fleet = readFleetFile();
  for (const key of Object.keys(jurors)) delete jurors[key];
  fleetOrder = [];
  for (const entry of fleet.jurors) {
    exposeKeyEnv(entry);
    jurors[entry.id] = {
      id: entry.id,
      name: entry.name,
      ensName: entry.ensName,
      address: entry.address,
      hotWallet: entry.hotWallet,
      privateKeyEnv: entry.privateKeyEnv,
      hotWalletPrivateKeyEnv: entry.hotWalletPrivateKeyEnv,
      generation: entry.generation,
      parent: entry.parent ?? null,
      status: entry.status,
      retiredReason: entry.retiredReason ?? null,
      retiredAt: entry.retiredAt ?? null,
      shareToken: entry.shareToken ?? null,
      erc8004AgentId: entry.erc8004AgentId ?? null,
      strategy: entry.strategy,
      llmPrimary: llmPrimaryFor(entry.strategy),
      ...behaviourFor(entry),
    };
    fleetOrder.push(entry.id);
  }
  return jurors;
}

reloadFleet();

/**
 * Get juror configuration by ID
 */
function getJuror(jurorId) {
  const normalizedId = normalizeJurorId(jurorId);
  const juror = jurors[normalizedId];
  if (!juror) {
    throw new Error(`Unknown juror: ${jurorId}. Valid jurors: ${Object.keys(jurors).join(', ')}`);
  }
  return juror;
}

function normalizeJurorId(jurorId) {
  return typeof jurorId === 'string' && jurorId.endsWith('_model')
    ? jurorId.slice(0, -6)
    : jurorId;
}

/**
 * Get all juror IDs, retired ones included (history views need them). Use getActiveJurorIds() to decide who
 * gets a case.
 */
function getAllJurorIds() {
  return [...fleetOrder];
}

/** Jurors that receive new cases: status active or probation. Retired jurors never get cases. */
function getActiveJurorIds() {
  return fleetOrder.filter(id => ASSIGNABLE_STATUSES.includes(jurors[id].status));
}

function getActiveJurors() {
  return getActiveJurorIds().map(id => jurors[id]);
}

function getJurorByAddress(address) {
  const lower = String(address).toLowerCase();
  return Object.values(jurors).find(j => j.address.toLowerCase() === lower) || null;
}

module.exports = {
  jurors,
  getJuror,
  normalizeJurorId,
  getAllJurorIds,
  getActiveJurorIds,
  getActiveJurors,
  getJurorByAddress,
  reloadFleet,
  readFleetFile,
  buildSystemPrompt,
  llmPrimaryFor,
  LLM_PROVIDERS,
  CASE_FORMAT_SUFFIX,
  PERSONAS,
  STATUSES,
  ASSIGNABLE_STATUSES,
  FLEET_FILE,
};
