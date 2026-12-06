/**
 * Keeps a juror's ruling sealed until the commit window has closed on-chain.
 *
 * reasoningTrailStore holds each juror's trail from the moment its investigation finishes, which is before the
 * commit (and well before the commit deadline). Serving the ruling, confidence or the model's analysis then would
 * leak the verdict while other jurors can still commit, defeating commit-reveal. So until the chain's own
 * block.timestamp reaches NyayaResolver.cases(caseId).commitDeadline, only the investigation's public half (tool
 * calls, spend, which free model answered) is served; every field that carries or hints at the ruling is withheld.
 *
 * Fails closed: if the deadline or chain time cannot be read, the caller gets an error, never the trail.
 */
const { readCase, chainNow } = require('./chain');

/** Fields that never carry the ruling. Everything else (selectedOutcome, confidenceBps, bettingFraction,
 *  finalAnalysis, reasoning, stopReason, declineReason, ...) is withheld while sealed. Whitelist, not blacklist,
 *  so a field added to the trail later stays sealed by default. llmTurns entries hold provider/model/attempts only. */
const PUBLIC_WHILE_SEALED = ['caseId', 'jurorId', 'jurorName', 'llm', 'llmTurns', 'toolCalls', 'totalSpent', 'totalSpentTinybar', 'commitTxHash', 'recordedAt'];

/** commitDeadline is immutable once a case is opened, so it is cached per case id (0 = no such case, not cached). */
const deadlineCache = new Map();

class SealCheckError extends Error {
  constructor(message, status = 503) {
    super(message);
    this.name = 'SealCheckError';
    this.status = status;
  }
}

/**
 * { sealed, commitDeadline, chainTime } for a case. A case id the current resolver has never opened
 * (commitDeadline 0) has no commit window to protect: such trails come from an earlier resolver deployment.
 */
async function sealStateFor(caseId) {
  const id = String(caseId);
  if (!/^\d+$/.test(id)) throw new SealCheckError(`caseId must be a non-negative integer, got "${id}"`, 400);
  let commitDeadline = deadlineCache.get(id);
  if (commitDeadline === undefined) {
    try {
      commitDeadline = (await readCase(id)).commitDeadline;
    } catch (error) {
      throw new SealCheckError(`could not read case ${id}'s commit deadline from NyayaResolver: ${error.shortMessage || error.message}`);
    }
    if (commitDeadline > 0) deadlineCache.set(id, commitDeadline);
  }
  if (!commitDeadline) return { sealed: false, commitDeadline: null, chainTime: null };
  let now;
  try {
    now = await chainNow();
  } catch (error) {
    throw new SealCheckError(`could not read Hedera chain time to check case ${id}'s commit deadline: ${error.shortMessage || error.message}`);
  }
  return { sealed: now.timestamp < commitDeadline, commitDeadline, chainTime: now.timestamp };
}

function redactTrail(trail, seal) {
  if (!trail || !seal.sealed) return trail;
  const out = {};
  for (const key of PUBLIC_WHILE_SEALED) if (trail[key] !== undefined) out[key] = trail[key];
  out.sealed = true;
  out.sealedUntil = new Date(seal.commitDeadline * 1000).toISOString();
  out.sealedNote = 'Ruling, confidence and the model\'s analysis are withheld until the on-chain commit deadline passes (commit-reveal).';
  return out;
}

module.exports = { sealStateFor, redactTrail, SealCheckError, PUBLIC_WHILE_SEALED };
