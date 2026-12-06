/**
 * Drives one on-chain case through its lifecycle. Every step re-reads chain state before acting, so running it
 * again (next tick, or after a restart) never repeats an on-chain action that already landed:
 *
 *   1. before commitDeadline   each juror investigates (background task) then commits. Chain check:
 *                              commitments(caseId, juror).hash != 0 means committed. The salt + ruling +
 *                              confidence are persisted BEFORE the commit tx is sent.
 *   2. after commitDeadline    reveal (chain check: commitments().revealed), then the verdict goes to the HCS
 *                              verdict topic (court/verdictLog.js). A verdict whose post outcome is unknown is
 *                              looked up on the mirror node before it is posted again.
 *   3. after resolutionTime    public resolution checker -> submitOutcome (chain check: cases().outcome != None)
 *                              -> settle (chain check: cases().settled). If the outcome window has closed with
 *                              no outcome, cancel() instead (chain check: cases().cancelled).
 *   4. after settle/cancel     fleet hook (once), then relay each juror's JurorSettled to the Sepolia anchor and
 *                              its ENS stats (per-tx pending hashes make this restart-safe; see relay.js).
 *
 * Failures are stored on the step (and as the case's lastError) and retried on a later tick. A missing key or
 * URL is a real "blocked: missing X" state, never skipped over.
 */
const fs = require('fs');
const path = require('path');
const logger = require('../logger');
const { recordTrail } = require('../reasoningTrailStore');
const { logVerdict, readVerdicts } = require('../court/verdictLog');
const { getProvider } = require('../../config/contracts');
const { readCase, readCommitment, caseEvents, chainNow, GRACE_PERIOD_SEC } = require('./chain');
const { scanStartBlock } = require('./scanner');
const jurorSteps = require('./jurorSteps');
const { determineOutcomeFromChain } = require('./resolutionChecker');
const { publishJurorTrail, publishOutcomeEvidence, submitOutcome, settleCase, cancelCase } = require('./operatorSteps');
const { relayJurorSettlement, settledJurorsInTx } = require('./relay');
const { updateCase, updateJuror, getCase } = require('./store');
const { BlockedError, errorMessage, jsonSafe } = require('./util');

const MAX_INVESTIGATION_ATTEMPTS = Number(process.env.RUNNER_MAX_INVESTIGATION_ATTEMPTS || 2);
const JUROR_STAGGER_MS = Number(process.env.RUNNER_JUROR_STAGGER_MS || 4000);
const LEGACY_RUN_STATE_DIR = path.resolve(__dirname, '../../../scripts/.runs');
// An outcome the public checker could not determine (unknown/missing upstream status) is re-checked at most this
// often, so a 24 h grace period does not hammer rate-limited upstreams (Launch Library 2: ~15 req/h anonymous).
const OUTCOME_RETRY_SEC = Number(process.env.RUNNER_OUTCOME_RETRY_SEC || 600);
// An operator write (submitOutcome / settle / cancel) whose preflight reverts is parked this long, with the decoded
// reason on the step, instead of being retried every tick.
const OPERATOR_PREFLIGHT_RETRY_SEC = Number(process.env.RUNNER_OPERATOR_PREFLIGHT_RETRY_SEC || 600);

/** True (and reports why) while an operator step is parked after a preflight revert. */
function stepParked(step, name, errors) {
  if (step && step.retryAfter && Date.parse(step.retryAfter) > Date.now()) {
    errors.push(`${name}: parked after preflight revert (${step.error}); next try after ${step.retryAfter}`);
    return true;
  }
  return false;
}

/** Step patch for a failed operator write: preflight reverts are parked, other errors retry next tick. */
function operatorFailurePatch(error) {
  const message = errorMessage(error);
  if (error && error.preflightRevert) {
    return { status: 'preflight_revert', error: message, retryAfter: new Date(Date.now() + OPERATOR_PREFLIGHT_RETRY_SEC * 1000).toISOString() };
  }
  return { status: error instanceof BlockedError ? error.code : 'error', error: message, retryAfter: null };
}
const FLEET_MODULE_PATH = path.resolve(__dirname, '../fleet');

/** Background juror tasks in this process, keyed `${rowId}:${address}`. Cleared when the task settles. */
const jurorTasks = new Map();

function jurorTaskCount() {
  return jurorTasks.size;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** A commit made by scripts/runFullCase.js (CLI) is persisted to scripts/.runs/case-<id>-commits.json. */
function legacyCommitFor(caseId, jurorId) {
  const file = path.join(LEGACY_RUN_STATE_DIR, `case-${caseId}-commits.json`);
  if (!fs.existsSync(file)) return null;
  try {
    const entry = JSON.parse(fs.readFileSync(file, 'utf8'))[jurorId];
    return entry && entry.salt ? entry : null;
  } catch {
    return null;
  }
}

function jurorEntry(jurorId) {
  const juror = jurorSteps.getJuror(jurorId);
  return { jurorId, jurorName: juror.name, ensName: juror.ensName || null, address: juror.address, status: 'pending', attempts: 0 };
}

// --- first sight ------------------------------------------------------------------------------------------------

async function initialiseCase(row, struct, now) {
  return updateCase(row.id, async (_row, steps) => {
    steps.jurors = {};
    steps.notes = [];
    if (struct.settled || struct.cancelled) {
      steps.notes.push(`already ${struct.settled ? 'settled' : 'cancelled'} on-chain when the runner first saw it; nothing to drive`);
      return { status: struct.settled ? 'settled' : 'cancelled', historical: true, finished: true };
    }
    if (now < struct.commitDeadline) {
      for (const id of jurorSteps.caseJurorIds()) {
        const entry = jurorEntry(id);
        steps.jurors[entry.address.toLowerCase()] = entry;
      }
      return { status: 'opened' };
    }
    // Commit window already closed: no juror can join now. Pick up commitments made elsewhere (CLI) so they can
    // still be revealed if the salt is on this machine.
    steps.notes.push('commit window had closed when the runner first saw this case; no new juror investigations');
    for (const id of jurorSteps.caseJurorIds()) {
      const entry = jurorEntry(id);
      const c = await readCommitment(row.caseId, entry.address);
      if (!c.committed) continue;
      const legacy = legacyCommitFor(row.caseId, id);
      entry.status = c.revealed ? 'revealed' : 'committed';
      entry.commit = legacy
        ? { ruling: legacy.ruling, confidenceBps: legacy.confidenceBps, salt: legacy.salt, commitment: legacy.commitment, stakeHbar: legacy.stakeHbar, tx: legacy.commitTxHash, source: 'scripts/.runs' }
        : null;
      if (!legacy && !c.revealed) entry.error = 'committed outside this runner and the salt is not on this machine; cannot reveal';
      steps.jurors[entry.address.toLowerCase()] = entry;
    }
    return { status: 'opened' };
  });
}

// --- phase 1: investigate + commit (background per juror) -----------------------------------------------------

async function runJurorCommitPhase(rowId, addr) {
  let row = await getCase(rowId);
  let j = row.steps.jurors[addr];
  const juror = jurorSteps.getJuror(j.jurorId);

  // Keys first: a juror that cannot sign must not spend on evidence it could never commit on.
  let missing;
  try {
    missing = jurorSteps.missingJurorKeys(juror);
  } catch (error) {
    await updateJuror(rowId, addr, { status: 'blocked', error: errorMessage(error) });
    return;
  }
  if (missing.length) {
    await updateJuror(rowId, addr, { status: 'blocked', error: `blocked: missing ${missing.join(', ')}` });
    return;
  }

  if (!j.decision) {
    await updateJuror(rowId, addr, { status: 'investigating', attempts: (j.attempts || 0) + 1, error: null, investigationStartedAt: new Date().toISOString() });
    let decision;
    try {
      decision = await jurorSteps.investigateJuror({
        jurorId: j.jurorId,
        caseId: row.caseId,
        question: row.question,
        caseType: row.caseType,
        commitDeadlineSec: Math.floor(row.commitDeadline.getTime() / 1000),
      });
    } catch (error) {
      const attempts = (j.attempts || 0) + 1;
      await updateJuror(rowId, addr, {
        status: attempts >= MAX_INVESTIGATION_ATTEMPTS ? 'failed' : 'interrupted',
        error: `investigation failed: ${errorMessage(error)}`,
      });
      return;
    }
    const notes = {
      decision,
      evidenceCalls: jurorSteps.evidenceCallsOf(decision),
      llm: decision.llm,
      totalSpentTinybar: decision.totalSpentTinybar,
      investigatedAt: new Date().toISOString(),
    };
    if (decision.declined) {
      notes.status = 'declined';
      notes.declined = { reason: decision.declineReason, llmUnavailable: decision.llmUnavailable };
    } else {
      notes.status = 'investigated';
    }
    await updateJuror(rowId, addr, notes);
    try {
      recordTrail(jurorSteps.trailRecord({ caseId: row.caseId, decision }));
    } catch (error) {
      logger.error('RUNNER_TRAIL_STORE_FAILED', { caseId: row.caseId, juror: j.jurorId, message: error.message });
    }
    if (decision.declined) {
      logger.ai('RUNNER_JUROR_DECLINED', { caseId: row.caseId, juror: j.jurorId, reason: decision.declineReason, llmUnavailable: decision.llmUnavailable });
      return;
    }
    row = await getCase(rowId);
    j = row.steps.jurors[addr];
  }

  await commitJuror(rowId, addr);
}

/** Commits a stored, non-declined decision. Re-reads the chain first; reuses a commitment persisted earlier. */
async function commitJuror(rowId, addr) {
  const row = await getCase(rowId);
  const j = row.steps.jurors[addr];
  const onChain = await readCommitment(row.caseId, j.address);
  if (onChain.committed) {
    await updateJuror(rowId, addr, { status: 'committed', error: null });
    return;
  }
  const now = await chainNow();
  const commitDeadline = Math.floor(row.commitDeadline.getTime() / 1000);
  if (now.timestamp >= commitDeadline) {
    await updateJuror(rowId, addr, { status: 'missed', error: 'investigation finished after the commit deadline; no commit possible' });
    return;
  }
  let commit = j.commit;
  if (commit && commit.pendingTx) {
    // A commit sent on an earlier pass whose result is unknown: never resend while it may still land.
    const receipt = await getProvider().getTransactionReceipt(commit.pendingTx);
    if (receipt && receipt.status === 1) {
      await updateJuror(rowId, addr, { status: 'committed', commit: { ...commit, tx: commit.pendingTx }, error: null });
      return;
    }
    if (!receipt && await getProvider().getTransaction(commit.pendingTx)) {
      await updateJuror(rowId, addr, { status: 'committing', error: `commit tx ${commit.pendingTx} still pending; not resending` });
      return;
    }
    // reverted (status 0) or unknown to the node: the commitment is not on-chain (checked above), so resend it
  }
  if (!commit || !commit.salt) {
    commit = await jurorSteps.prepareCommit({ caseId: row.caseId, decision: j.decision });
    // Durable BEFORE sending: a lost salt makes the commitment unrevealable (slashed as Unrevealed).
    await updateJuror(rowId, addr, { status: 'committing', commit });
  } else {
    await updateJuror(rowId, addr, { status: 'committing' });
  }
  try {
    const { commitTxHash } = await jurorSteps.sendCommit({
      caseId: row.caseId, jurorId: j.jurorId, commitment: commit.commitment, stakeTinybar: commit.stakeTinybar,
      onSent: hash => updateJuror(rowId, addr, { commit: { ...commit, pendingTx: hash } }),
    });
    // Same line format scripts/runFullCase.js prints.
    console.log(`[${j.jurorName}] commit tx ${commitTxHash}`);
    await updateJuror(rowId, addr, { status: 'committed', commit: { ...commit, tx: commitTxHash, pendingTx: undefined }, error: null });
    try {
      recordTrail(jurorSteps.trailRecord({ caseId: row.caseId, decision: j.decision, commitTxHash }));
    } catch (error) {
      logger.error('RUNNER_TRAIL_STORE_FAILED', { caseId: row.caseId, juror: j.jurorId, message: error.message });
    }
  } catch (error) {
    // Stays 'committing' with the persisted commitment; the next pass re-checks the chain and resends it.
    await updateJuror(rowId, addr, { error: `commit failed: ${errorMessage(error)}` });
  }
}

function launchJurorTask(rowId, addr, fn) {
  const key = `${rowId}:${addr}`;
  if (jurorTasks.has(key)) return;
  const task = Promise.resolve()
    .then(fn)
    .catch(async error => {
      logger.error('RUNNER_JUROR_TASK_FAILED', { rowId, addr, message: errorMessage(error) });
      await updateJuror(rowId, addr, { error: errorMessage(error) }).catch(() => {});
    })
    .finally(() => jurorTasks.delete(key));
  jurorTasks.set(key, task);
}

async function driveCommitPhase(row) {
  const entries = Object.entries(row.steps.jurors || {});
  let index = 0;
  for (const [addr, j] of entries) {
    if (jurorTasks.has(`${row.id}:${addr}`)) continue;
    let action = null;
    if (['pending', 'blocked', 'interrupted'].includes(j.status)) action = 'investigate';
    else if (j.status === 'investigating') action = (j.attempts || 0) < MAX_INVESTIGATION_ATTEMPTS ? 'investigate' : null; // restart mid-investigation
    else if (j.status === 'investigated' || j.status === 'committing') action = 'commit';
    if (j.status === 'investigating' && !action) {
      await updateJuror(row.id, addr, { status: 'failed', error: 'investigation interrupted (process restart) and the retry budget is used up' });
      continue;
    }
    if (!action) continue;
    if (j.status === 'investigating') {
      await updateJuror(row.id, addr, { status: 'interrupted', error: 'investigation interrupted by a process restart; re-running' });
    }
    const delay = index * JUROR_STAGGER_MS; // free-tier LLM limits: space the jurors out
    index += 1;
    launchJurorTask(row.id, addr, async () => {
      if (delay) await sleep(delay);
      if (action === 'investigate') await runJurorCommitPhase(row.id, addr);
      else await commitJuror(row.id, addr);
    });
  }
}

// --- phase 2: reveal + verdict log -----------------------------------------------------------------------------

async function revealJuror(row, addr, jIn, errors) {
  let j = jIn;
  const onChain = await readCommitment(row.caseId, j.address);
  if (onChain.revealed) {
    await updateJuror(row.id, addr, { status: 'revealed', error: null });
    return;
  }
  if (!j.commit || !j.commit.salt) {
    // Committed by scripts/runFullCase.js (CLI) on this machine? Its salt is in scripts/.runs.
    const legacy = legacyCommitFor(row.caseId, j.jurorId);
    if (!legacy) {
      await updateJuror(row.id, addr, { status: 'unrevealable', error: j.error || 'no salt held for this commitment (runner or scripts/.runs)' });
      return;
    }
    const commit = { ruling: legacy.ruling, confidenceBps: legacy.confidenceBps, salt: legacy.salt, commitment: legacy.commitment, stakeHbar: legacy.stakeHbar, tx: legacy.commitTxHash, source: 'scripts/.runs' };
    await updateJuror(row.id, addr, { commit, error: null });
    j = { ...j, commit, error: null };
  }
  if (j.commit.commitment && j.commit.commitment.toLowerCase() !== onChain.hash.toLowerCase()) {
    await updateJuror(row.id, addr, { status: 'unrevealable', error: `stored commitment ${j.commit.commitment} != on-chain ${onChain.hash}` });
    return;
  }
  try {
    let evidenceCid = j.evidenceCid;
    if (!evidenceCid) {
      const decision = j.decision || { jurorId: j.jurorId, ruling: j.commit.ruling, confidenceBps: j.commit.confidenceBps, llm: null, evidenceTrail: null };
      const trail = jurorSteps.buildRevealTrail({ caseId: row.caseId, decision });
      const published = await publishJurorTrail({ caseId: row.caseId, juror: j.address, trail, name: `nyaya-case-${row.caseId}-${j.jurorId}-reveal` });
      evidenceCid = published.evidenceCid;
      await updateJuror(row.id, addr, { evidenceCid, evidenceStore: published.store });
    }
    const { revealTxHash } = await jurorSteps.sendReveal({
      caseId: row.caseId, jurorId: j.jurorId, ruling: j.commit.ruling, confidenceBps: j.commit.confidenceBps, salt: j.commit.salt, evidenceCid,
    });
    console.log(`[${j.jurorName}] reveal tx ${revealTxHash}`);
    await updateJuror(row.id, addr, { status: 'revealed', revealTx: revealTxHash, error: null });
  } catch (error) {
    const message = `reveal: ${errorMessage(error)}`;
    errors.push(`${j.jurorId} ${message}`);
    await updateJuror(row.id, addr, { error: message });
  }
}

async function postVerdict(row, addr, j, events, errors) {
  const vl = j.verdictLog || {};
  if (vl.status === 'posted') return;
  const revealed = events.find(e => e.name === 'Revealed' && e.args.juror.toLowerCase() === addr);
  if (!revealed) return; // not visible in logs yet; next pass
  const committed = events.find(e => e.name === 'Committed' && e.args.juror.toLowerCase() === addr);
  const revealTx = j.revealTx || revealed.txHash;
  try {
    if (vl.status === 'posting') {
      // A previous attempt's result is unknown: look for it on the mirror node before posting again.
      const { entries } = await readVerdicts();
      const existing = entries.find(e => e.type === 'verdict' && e.revealTx && e.revealTx.toLowerCase() === revealTx.toLowerCase());
      if (existing) {
        await updateJuror(row.id, addr, { revealTx, verdictLog: { status: 'posted', sequenceNumber: existing.sequenceNumber, recovered: true } });
        return;
      }
    }
    await updateJuror(row.id, addr, { revealTx, verdictLog: { status: 'posting' } });
    const r = await logVerdict({
      caseId: row.caseId,
      juror: revealed.args.juror,
      ruling: Number(revealed.args.ruling),
      confidenceBps: Number(revealed.args.confidenceBps),
      stake: committed ? committed.args.stake : undefined,
      evidenceCid: revealed.args.evidenceCid,
      revealTx,
    });
    await updateJuror(row.id, addr, { verdictLog: { status: 'posted', sequenceNumber: r.sequenceNumber, topicId: r.topicId, consensusTimestamp: r.consensusTimestamp } });
  } catch (error) {
    const message = errorMessage(error);
    errors.push(`${j.jurorId} verdict log: ${message}`);
    // 'posting' kept only if the submit may have reached HCS; a config error never did.
    const status = error.code === 'court_not_configured' ? 'blocked' : 'posting';
    await updateJuror(row.id, addr, { verdictLog: { status, error: message } });
  }
}

// --- phase 3/4 helpers ------------------------------------------------------------------------------------------

async function patchStep(rowId, name, patch) {
  return updateCase(rowId, (_row, steps) => {
    steps[name] = { ...(steps[name] || {}), ...jsonSafe(patch) };
  });
}

async function runOutcome(row, errors) {
  const s = row.steps.outcome || {};
  if (!s.determination && s.recheckAfter && Date.parse(s.recheckAfter) > Date.now()) {
    errors.push(`outcome: not determinable yet (${s.error}); next check after ${s.recheckAfter}`);
    return;
  }
  if (stepParked(s, 'outcome', errors)) return;
  try {
    let determination = s.determination;
    if (!determination) {
      let outcome;
      try {
        outcome = await determineOutcomeFromChain({ caseType: row.caseType, question: row.question });
      } catch (error) {
        // No outcome is invented: the step waits and re-checks; if the grace period ends first, the case is cancelled.
        const message = `checker could not determine the outcome: ${errorMessage(error)}`;
        errors.push(`outcome: ${message}`);
        await patchStep(row.id, 'outcome', { status: 'undetermined', error: message, recheckAfter: new Date(Date.now() + OUTCOME_RETRY_SEC * 1000).toISOString() });
        return;
      }
      determination = jsonSafe({ ...outcome, determinedAt: new Date().toISOString() });
      await patchStep(row.id, 'outcome', { status: 'determined', determination, ruling: outcome.ruling, error: null, recheckAfter: null });
    }
    let evidenceCid = s.evidenceCid;
    if (!evidenceCid) {
      const published = await publishOutcomeEvidence({ caseId: row.caseId, caseType: row.caseType, outcome: determination });
      evidenceCid = published.evidenceCid;
      await patchStep(row.id, 'outcome', { evidenceCid, evidenceStore: published.store });
    }
    const struct = await readCase(row.caseId); // re-check right before the operator write
    if (struct.outcome !== 0) {
      await patchStep(row.id, 'outcome', { status: 'submitted', error: null });
      return;
    }
    const { submitTx } = await submitOutcome({ caseId: row.caseId, ruling: determination.ruling, evidenceCid });
    await patchStep(row.id, 'outcome', { status: 'submitted', submitTx, error: null, retryAfter: null });
  } catch (error) {
    errors.push(`outcome: ${errorMessage(error)}`);
    await patchStep(row.id, 'outcome', operatorFailurePatch(error));
  }
}

async function runSettle(row, errors) {
  if (stepParked(row.steps.settle, 'settle', errors)) return;
  try {
    const struct = await readCase(row.caseId);
    if (struct.settled) return;
    const r = await settleCase(row.caseId);
    await patchStep(row.id, 'settle', { status: 'settled', ...r, error: null, retryAfter: null });
  } catch (error) {
    errors.push(`settle: ${errorMessage(error)}`);
    await patchStep(row.id, 'settle', operatorFailurePatch(error));
  }
}

async function runCancel(row, errors) {
  if (stepParked(row.steps.cancel, 'cancel', errors)) return;
  try {
    const struct = await readCase(row.caseId);
    if (struct.cancelled) return;
    const r = await cancelCase(row.caseId);
    await patchStep(row.id, 'cancel', { status: 'cancelled', ...r, error: null, retryAfter: null });
  } catch (error) {
    errors.push(`cancel: ${errorMessage(error)}`);
    await patchStep(row.id, 'cancel', operatorFailurePatch(error));
  }
}

/** Juror ids the runner put on this case (steps.jurors entries), for the fleet hook. */
function caseJuryIds(row) {
  return Object.values((row.steps && row.steps.jurors) || {}).map(j => j.jurorId).filter(Boolean);
}

/**
 * Calls services/fleet afterSettlement({ caseId, resolver, juryIds }) once per settled case. A build without the
 * fleet module is recorded as 'absent' (re-checked on a later pass, never a permanent error); a fleet module that
 * exists but fails to load, or whose afterSettlement throws, is a real error and recorded as one.
 */
async function runFleetHook(row) {
  try {
    require.resolve(FLEET_MODULE_PATH);
  } catch (error) {
    const firstLine = String(error && error.message).split('\n')[0];
    if (error && error.code === 'MODULE_NOT_FOUND' && firstLine.includes(FLEET_MODULE_PATH)) {
      await patchStep(row.id, 'fleet', { status: 'absent', note: 'services/fleet is not present in this build', checkedAt: new Date().toISOString() });
      return;
    }
    await patchStep(row.id, 'fleet', { status: 'error', error: `fleet module could not be resolved: ${errorMessage(error)}` });
    return;
  }
  let fleet;
  try {
    fleet = require(FLEET_MODULE_PATH);
  } catch (error) {
    await patchStep(row.id, 'fleet', { status: 'error', error: `fleet module failed to load: ${errorMessage(error)}` });
    return;
  }
  if (!fleet || typeof fleet.afterSettlement !== 'function') {
    await patchStep(row.id, 'fleet', { status: 'error', error: 'services/fleet loaded but exports no afterSettlement()' });
    return;
  }
  // Called once per case (spawns/retires have on-chain side effects; never re-run automatically).
  const args = { caseId: String(row.caseId), resolver: row.resolver, juryIds: caseJuryIds(row) };
  await patchStep(row.id, 'fleet', { status: 'running', args, startedAt: new Date().toISOString(), note: null });
  try {
    const result = await fleet.afterSettlement(args);
    await patchStep(row.id, 'fleet', { status: 'done', result: result === undefined ? null : result, finishedAt: new Date().toISOString() });
  } catch (error) {
    await patchStep(row.id, 'fleet', { status: 'error', error: errorMessage(error) });
  }
}

async function runRelay(row, terminalTx, errors) {
  const relay = row.steps.relay || {};
  try {
    const jurors = relay.jurorList || await settledJurorsInTx(terminalTx, row.caseId);
    if (!relay.jurorList) await patchStep(row.id, 'relay', { jurorList: jurors, terminalTx });
    // One juror's blocked relay (e.g. its ENS write reverting) must not stop the other jurors' anchor relays.
    const failures = [];
    for (const juror of jurors) {
      const key = juror.toLowerCase();
      const current = ((row.steps.relay || {}).jurors || {})[key] || {};
      if (current.verdictTx && (current.checkpointTx || current.checkpointSkipped) && (current.ensDone || current.ensSkipped)) continue;
      const persist = state => updateCase(row.id, (_r, steps) => {
        steps.relay = steps.relay || {};
        steps.relay.jurors = steps.relay.jurors || {};
        steps.relay.jurors[key] = jsonSafe(state);
      });
      try {
        await relayJurorSettlement({ caseId: row.caseId, juror, terminalTx, state: current, persist });
      } catch (error) {
        failures.push({ juror, error });
      }
    }
    if (failures.length) {
      const allBlocked = failures.every(f => f.error instanceof BlockedError);
      const combined = allBlocked
        ? new BlockedError(failures[0].error.code, failures[0].error.missing || [], failures.map(f => `${f.juror}: ${f.error.message}`).join(' | '))
        : new Error(failures.map(f => `${f.juror}: ${errorMessage(f.error)}`).join(' | '));
      throw combined;
    }
    await patchStep(row.id, 'relay', { status: 'done', error: null });
    return true;
  } catch (error) {
    const message = error instanceof BlockedError ? error.message : `relay: ${errorMessage(error)}`;
    errors.push(message);
    await patchStep(row.id, 'relay', { status: error instanceof BlockedError ? error.code : 'error', error: message });
    return false;
  }
}

function deriveStatus(struct, jurors) {
  if (struct.cancelled) return 'cancelled';
  if (struct.settled) return 'settled';
  if (struct.outcome !== 0) return 'outcome';
  const list = Object.values(jurors || {});
  if (list.some(j => j.status === 'revealed')) return 'revealed';
  if (list.some(j => j.status === 'committed' || j.status === 'committing')) return 'committed';
  if (list.some(j => ['investigating', 'investigated', 'interrupted'].includes(j.status))) return 'investigating';
  return 'opened';
}

// --- the pass ---------------------------------------------------------------------------------------------------

/** One pass over one case. Returns { status, finished, errors }. */
async function advanceCase(rowId, now) {
  let row = await getCase(rowId);
  // Prior (ETHOnline) cases, opened before the runner's start block: recorded as historical, never acted on.
  const start = scanStartBlock();
  if (row.openBlock < start.block) {
    ({ row } = await updateCase(rowId, (_r, steps) => {
      steps.notes = steps.notes || [];
      steps.notes.push(`opened in block ${row.openBlock}, before the runner start block ${start.block} (${start.source}); prior work, marked historical with no action taken`);
      return { finished: true, historical: true, nextAttemptAt: null };
    }));
    return { status: row.status, finished: true, errors: [] };
  }
  let struct = await readCase(row.caseId);
  const errors = [];

  if (!row.steps) {
    ({ row } = await initialiseCase(row, struct, now.timestamp));
    if (row.finished) return { status: row.status, finished: true, errors };
  }

  // Phase 1.
  if (now.timestamp < struct.commitDeadline && !struct.settled && !struct.cancelled) {
    await driveCommitPhase(row);
  }

  // Phase 2.
  if (now.timestamp >= struct.commitDeadline) {
    row = await getCase(rowId);
    const pendingStates = ['pending', 'blocked', 'interrupted', 'investigating', 'investigated'];
    for (const [addr, j] of Object.entries(row.steps.jurors || {})) {
      if (jurorTasks.has(`${row.id}:${addr}`)) continue;
      if (pendingStates.includes(j.status)) {
        await updateJuror(row.id, addr, { status: 'missed', error: j.error ? `commit window closed; last state ${j.status}: ${j.error}` : `commit window closed while ${j.status}` });
      } else if (j.status === 'committing') {
        const c = await readCommitment(row.caseId, j.address);
        await updateJuror(row.id, addr, c.committed ? { status: 'committed', error: null } : { status: 'missed', error: `commit never landed before the deadline${j.error ? `: ${j.error}` : ''}` });
      }
    }
    row = await getCase(rowId);
    for (const [addr, j] of Object.entries(row.steps.jurors || {})) {
      if (j.status !== 'committed') continue;
      if (now.timestamp < struct.resolutionTime) {
        await revealJuror(row, addr, j, errors);
      } else {
        const c = await readCommitment(row.caseId, j.address);
        await updateJuror(row.id, addr, c.revealed ? { status: 'revealed', error: null } : { status: 'unrevealed', error: 'reveal window closed before a reveal landed; the stake forfeits as Unrevealed' });
      }
    }
    row = await getCase(rowId);
    const needsVerdictLog = Object.values(row.steps.jurors || {}).some(j => j.status === 'revealed' && (!j.verdictLog || j.verdictLog.status !== 'posted'));
    if (needsVerdictLog) {
      const events = await caseEvents(row.caseId, row.openBlock);
      for (const [addr, j] of Object.entries(row.steps.jurors || {})) {
        if (j.status === 'revealed') await postVerdict(row, addr, j, events, errors);
      }
    }
  }

  // Phase 3.
  struct = await readCase(row.caseId);
  if (!struct.settled && !struct.cancelled && now.timestamp >= struct.resolutionTime) {
    row = await getCase(rowId);
    if (struct.outcome === 0) {
      if (now.timestamp < struct.resolutionTime + GRACE_PERIOD_SEC) await runOutcome(row, errors);
      else await runCancel(row, errors);
      struct = await readCase(row.caseId);
    }
    if (struct.outcome !== 0 && !struct.settled) {
      row = await getCase(rowId);
      await runSettle(row, errors);
      struct = await readCase(row.caseId);
    }
  }

  // Phase 4.
  let followUpsDone = false;
  if (struct.settled || struct.cancelled) {
    row = await getCase(rowId);
    let terminalTx = (row.steps.settle && row.steps.settle.settleTx) || (row.steps.cancel && row.steps.cancel.cancelTx) || (row.steps.relay && row.steps.relay.terminalTx);
    if (!terminalTx) {
      const events = await caseEvents(row.caseId, row.openBlock);
      const terminal = events.find(e => e.name === (struct.settled ? 'CaseSettled' : 'CaseCancelled'));
      terminalTx = terminal ? terminal.txHash : null;
      if (terminalTx) await patchStep(row.id, struct.settled ? 'settle' : 'cancel', { status: struct.settled ? 'settled' : 'cancelled', [struct.settled ? 'settleTx' : 'cancelTx']: terminalTx, note: 'found on-chain (not sent by this runner pass)' });
    }
    const fleetStatus = row.steps.fleet && row.steps.fleet.status;
    if (struct.settled && (!fleetStatus || fleetStatus === 'absent')) await runFleetHook(row);
    let relayDone = false;
    if (terminalTx) {
      row = await getCase(rowId);
      relayDone = (row.steps.relay && row.steps.relay.status === 'done') || await runRelay(row, terminalTx, errors);
    } else {
      errors.push('terminal tx (CaseSettled/CaseCancelled) not visible in logs yet');
    }
    row = await getCase(rowId);
    const verdictsDone = Object.values(row.steps.jurors || {}).every(j => j.status !== 'revealed' || (j.verdictLog && j.verdictLog.status === 'posted'));
    followUpsDone = relayDone && verdictsDone;
  }

  const finalRow = await getCase(rowId);
  // Juror problems written by background tasks (blocked keys, failed investigations, failed commits) surface as
  // the case's error too, so /health and the case row show them.
  for (const j of Object.values(finalRow.steps.jurors || {})) {
    if (j.error && !['declined', 'revealed'].includes(j.status) && !errors.some(e => e.startsWith(`${j.jurorId} `))) {
      errors.push(`${j.jurorId} ${j.status}: ${j.error}`);
    }
  }
  const status = deriveStatus(struct, finalRow.steps.jurors);
  const finished = Boolean((struct.settled || struct.cancelled) && followUpsDone);
  await updateCase(rowId, () => {
    const patch = { status, finished };
    if (errors.length) {
      patch.lastError = errors.join(' | ').slice(0, 4000);
      patch.lastErrorAt = new Date();
      patch.errorCount = finalRow.errorCount + 1;
      // Back off only once the case is past its reveal window: before that, every 20 s tick matters.
      if (now.timestamp >= struct.resolutionTime) {
        const backoffSec = Math.min(20 * 2 ** Math.min(finalRow.errorCount, 3), 120);
        patch.nextAttemptAt = new Date(Date.now() + backoffSec * 1000);
      } else {
        patch.nextAttemptAt = null;
      }
    } else {
      patch.lastError = null;
      patch.errorCount = 0;
      patch.nextAttemptAt = null;
    }
    return patch;
  });
  return { status, finished, errors };
}

module.exports = { advanceCase, jurorTaskCount, deriveStatus };
