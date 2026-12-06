/**
 * The juror side of a case, as importable steps. One implementation shared by the automatic runner
 * (runner/lifecycle.js) and the manual CLI (scripts/runFullCase.js):
 *
 *   investigateJuror  real LLM reasoning + real x402 evidence calls (jurorAgent.investigateCase), then the
 *                     commit/decline decision against CONFIDENCE_THRESHOLD_BPS
 *   prepareCommit     confidence-scaled stake from the live treasury balance, fresh salt, commitment hash.
 *                     The caller MUST persist the result durably before calling sendCommit.
 *   sendCommit        NyayaResolver.commit from the juror's own key
 *   buildRevealTrail  the evidence trail published (only after the commit deadline) and referenced by the reveal
 *   sendReveal        NyayaResolver.reveal from the juror's own key
 *
 * No step fakes anything: missing keys throw "X is not set", reverts throw with the tx hash.
 */
const env = require('../../config/env');
const {
  Ruling,
  investigateCase,
  generateCommitment,
  mapVerdictToRuling,
  generateSalt,
  calculateStake,
  CONFIDENCE_THRESHOLD_BPS,
} = require('../jurorAgent');
const jurorsConfig = require('../../config/jurors');
const { getTreasuryContract, getJurorSigner } = require('../../config/contracts');
const { sendResolverTx } = require('./chain');
const { jsonSafe } = require('./util');

const TINYBAR_PER_HBAR = 100_000_000;

/** Jurors that get new cases: active + probation when the fleet config provides it, otherwise every juror. */
function caseJurorIds() {
  if (typeof jurorsConfig.getActiveJurorIds === 'function') return jurorsConfig.getActiveJurorIds();
  return jurorsConfig.getAllJurorIds();
}

function getJuror(jurorId) {
  return jurorsConfig.getJuror(jurorId);
}

/**
 * Everything a juror needs to act on-chain and pay x402, checked up front so a juror without keys never spends
 * on evidence it could not then commit on. Returns the list of missing env names (empty = ready).
 */
function missingJurorKeys(juror) {
  const missing = [];
  if (!env[juror.privateKeyEnv]) missing.push(juror.privateKeyEnv);
  if (!env[juror.hotWalletPrivateKeyEnv]) missing.push(juror.hotWalletPrivateKeyEnv);
  if (missing.length === 0) getJurorSigner(juror); // throws if the key derives a different address
  return missing;
}

/**
 * Investigates one case as one juror and returns a JSON-safe decision:
 *   { jurorId, jurorName, address, ruling, confidenceBps, bettingFraction, declined, declineReason, llm,
 *     totalSpentTinybar, selectedOutcome, evidenceTrail }
 * A juror whose free LLM providers all failed comes back declined with that reason (jurorAgent's design).
 */
async function investigateJuror({ jurorId, caseId, question, caseType, commitDeadlineSec }) {
  const juror = getJuror(jurorId);
  const investigation = await investigateCase(jurorId, {
    caseId: BigInt(caseId),
    question,
    caseType,
    commitDeadline: new Date(Number(commitDeadlineSec) * 1000).toISOString(),
  });
  const selectedOutcome = investigation.selectedOutcome || investigation.verdict;
  const ruling = mapVerdictToRuling(selectedOutcome);
  const confidenceBps = Math.round(investigation.bettingFraction * 10000);
  let declineReason = null;
  if (investigation.declined) declineReason = investigation.declined.reason;
  else if (confidenceBps < CONFIDENCE_THRESHOLD_BPS) declineReason = `Confidence ${confidenceBps}bps is below the ${CONFIDENCE_THRESHOLD_BPS}bps commit threshold.`;
  else if (ruling === Ruling.None) declineReason = `Ruling "${selectedOutcome}" is not a recognisable Yes/No.`;

  return jsonSafe({
    jurorId,
    jurorName: investigation.jurorName || juror.name,
    address: juror.address,
    ruling,
    confidenceBps,
    bettingFraction: investigation.bettingFraction,
    declined: declineReason !== null,
    declineReason,
    llmUnavailable: Boolean(investigation.declined),
    llm: investigation.llm || null,
    totalSpent: investigation.totalSpent,
    totalSpentTinybar: investigation.totalSpentTinybar,
    selectedOutcome,
    evidenceTrail: investigation.evidenceTrail,
  });
}

/** Evidence calls in the shape GET /court/cases/:id shows (docs/API-COURT.md). */
function evidenceCallsOf(decision) {
  const calls = (decision.evidenceTrail && decision.evidenceTrail.toolCalls) || [];
  return calls.map(c => ({
    tool: c.tool || c.toolName,
    costTinybar: String(c.costTinybar || '0'),
    withdrawnTinybar: String(c.withdrawnTinybar || '0'),
    txId: c.txId || null,
    withdrawTx: c.withdrawal ? c.withdrawal.txHash : null,
    ok: Boolean(c.ok),
    ...(c.error ? { error: c.error } : {}),
  }));
}

async function treasuryBalanceHbar(jurorAddress) {
  const balanceTinybar = await getTreasuryContract().balanceOf(jurorAddress);
  return Number(balanceTinybar) / TINYBAR_PER_HBAR;
}

/** Stake (from the live treasury balance), salt and commitment for a non-declined decision. Persist before sending. */
async function prepareCommit({ caseId, decision }) {
  if (decision.declined) throw new Error(`${decision.jurorId} declined; nothing to commit`);
  const balanceHbar = await treasuryBalanceHbar(decision.address);
  const stakeHbar = calculateStake(decision.bettingFraction, balanceHbar);
  const stakeTinybar = BigInt(Math.round(stakeHbar * TINYBAR_PER_HBAR));
  const salt = generateSalt();
  const commitment = generateCommitment(BigInt(caseId), decision.address, decision.ruling, decision.confidenceBps, salt);
  return {
    ruling: decision.ruling,
    confidenceBps: decision.confidenceBps,
    salt,
    commitment,
    stakeHbar,
    stakeTinybar: stakeTinybar.toString(),
    treasuryBalanceHbar: balanceHbar,
  };
}

async function sendCommit({ caseId, jurorId, commitment, stakeTinybar, onSent }) {
  const signer = getJurorSigner(getJuror(jurorId));
  const { txHash } = await sendResolverTx(signer, 'commit', [BigInt(caseId), commitment, BigInt(stakeTinybar)], `commit (${jurorId})`, { onSent });
  return { commitTxHash: txHash };
}

/** The trail that is published after the commit deadline and referenced by the reveal's evidenceCid. */
function buildRevealTrail({ caseId, decision }) {
  return jsonSafe({
    caseId: String(caseId),
    jurorId: decision.jurorId,
    ruling: decision.ruling,
    confidenceBps: decision.confidenceBps,
    llm: decision.llm,
    evidenceTrail: decision.evidenceTrail,
  });
}

async function sendReveal({ caseId, jurorId, ruling, confidenceBps, salt, evidenceCid }) {
  const signer = getJurorSigner(getJuror(jurorId));
  const { txHash } = await sendResolverTx(signer, 'reveal', [BigInt(caseId), ruling, confidenceBps, salt, evidenceCid], `reveal (${jurorId})`);
  return { revealTxHash: txHash };
}

/** The record reasoningTrailStore keeps (GET /juror/reasoning/:caseId). */
function trailRecord({ caseId, decision, commitTxHash = null }) {
  const trail = decision.evidenceTrail || {};
  return {
    caseId: String(caseId),
    jurorId: decision.jurorId,
    jurorName: decision.jurorName,
    outcome: decision.declined ? 'declined' : 'committed',
    selectedOutcome: decision.selectedOutcome,
    confidenceBps: decision.confidenceBps,
    declineReason: decision.declineReason,
    llm: decision.llm,
    llmTurns: trail.llmTurns,
    totalSpent: decision.totalSpent,
    totalSpentTinybar: decision.totalSpentTinybar,
    toolCalls: trail.toolCalls,
    reasoning: trail.reasoning,
    stopReason: trail.stopReason,
    finalAnalysis: trail.finalAnalysis,
    commitTxHash,
  };
}

module.exports = {
  Ruling,
  CONFIDENCE_THRESHOLD_BPS,
  TINYBAR_PER_HBAR,
  caseJurorIds,
  getJuror,
  missingJurorKeys,
  investigateJuror,
  evidenceCallsOf,
  treasuryBalanceHbar,
  prepareCommit,
  sendCommit,
  buildRevealTrail,
  sendReveal,
  trailRecord,
};
