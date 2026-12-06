/**
 * The automatic case runner (plan task P0-5). On start and every RUNNER_TICK_MS (default 20 s):
 *   1. scan new CaseOpened events on NyayaResolver (Hedera testnet JSON-RPC) -> RunnerCase rows
 *      (last scanned block in RunnerState), and
 *   2. advance every unfinished case one pass (runner/lifecycle.js): investigate + commit, reveal + HCS verdict
 *      log, resolution checker + submitOutcome + settle (or cancel), fleet hook, Sepolia anchor + ENS relay.
 *
 * Each case advances in its own promise (never two passes of one case at once), so a slow relay or a long juror
 * investigation never stalls scanning or other cases. Single-process by design (in-process locks).
 *
 * getRunnerStatus() / getStatus() feed GET /health (routes/courtRoutes.js).
 */
const logger = require('../logger');
const { getResolverContract } = require('../../config/contracts');
const { prisma } = require('./store');
const { scanOnce } = require('./scanner');
const { chainNow } = require('./chain');
const { advanceCase, jurorTaskCount } = require('./lifecycle');
const { errorMessage } = require('./util');

const TICK_MS = Number(process.env.RUNNER_TICK_MS || 20_000);
/** API-only processes treat the shared runner as alive while its heartbeat is this fresh (a slow tick can take ~1 min). */
const REMOTE_HEARTBEAT_FRESH_MS = Math.max(3 * 60_000, 6 * TICK_MS);

const state = {
  enabled: null, // set by startRunner / markDisabled
  running: false,
  startedAt: null,
  timer: null,
  ticking: false,
  tickCount: 0,
  lastTickAt: null,
  lastTickDurationMs: null,
  lastScan: null,
  lastError: null,
  casesBusy: new Set(),
};

function recordError(scope, error, extra = {}) {
  const message = errorMessage(error);
  state.lastError = { scope, message, at: new Date().toISOString(), ...extra };
  logger.error('RUNNER_ERROR', { scope, message, ...extra });
}

function launchCase(row, now) {
  if (state.casesBusy.has(row.id)) return;
  state.casesBusy.add(row.id);
  advanceCase(row.id, now)
    .then(result => {
      if (result.errors.length) recordError('case', new Error(result.errors.join(' | ')), { caseId: row.caseId });
    })
    .catch(error => recordError('case', error, { caseId: row.caseId }))
    .finally(() => state.casesBusy.delete(row.id));
}

async function tick() {
  if (state.ticking) return;
  state.ticking = true;
  const started = Date.now();
  try {
    try {
      state.lastScan = { ...(await scanOnce()), at: new Date().toISOString() };
    } catch (error) {
      recordError('scan', error);
    }

    let now = null;
    try {
      now = await chainNow();
    } catch (error) {
      recordError('chain_time', error);
    }
    if (now) {
      const resolver = String(getResolverContract().target).toLowerCase();
      const rows = await prisma.runnerCase.findMany({ where: { resolver, finished: false }, orderBy: { openBlock: 'asc' } });
      for (const row of rows) {
        if (row.nextAttemptAt && row.nextAttemptAt.getTime() > Date.now()) continue;
        launchCase(row, now);
      }
    }

    state.tickCount += 1;
    state.lastTickAt = new Date();
    state.lastTickDurationMs = Date.now() - started;
    await prisma.runnerState.update({ where: { id: 'singleton' }, data: { lastTickAt: state.lastTickAt } })
      .catch(error => recordError('tick_state', error));
  } catch (error) {
    recordError('tick', error);
  } finally {
    state.ticking = false;
  }
}

function scheduleNext() {
  if (!state.running) return;
  state.timer = setTimeout(async () => {
    await tick();
    scheduleNext();
  }, TICK_MS);
  if (state.timer.unref) state.timer.unref();
}

/** Starts the loop (idempotent): one tick now, then every TICK_MS after the previous tick finishes. */
function startRunner() {
  if (state.running) return;
  state.enabled = true;
  state.running = true;
  state.startedAt = new Date();
  logger.server('RUNNER_STARTED', { tickMs: TICK_MS });
  tick().finally(scheduleNext);
}

function stopRunner() {
  state.running = false;
  if (state.timer) clearTimeout(state.timer);
  state.timer = null;
}

/** Records that RUNNER_ENABLED turned the runner off, so /health says so instead of looking stalled. */
function markDisabled() {
  state.enabled = false;
}

function jurorSummary(steps) {
  const out = {};
  for (const j of Object.values((steps && steps.jurors) || {})) {
    out[j.jurorId] = j.error ? `${j.status}: ${j.error}` : j.status;
  }
  return out;
}

async function getRunnerStatus() {
  let resolver = null;
  try {
    resolver = String(getResolverContract().target).toLowerCase();
  } catch (error) {
    return { running: state.running, error: `resolver unavailable: ${errorMessage(error)}` };
  }
  const [runnerState, seen, inFlight, finishedCount] = await Promise.all([
    prisma.runnerState.findUnique({ where: { id: 'singleton' } }),
    prisma.runnerCase.count({ where: { resolver } }),
    prisma.runnerCase.findMany({ where: { resolver, finished: false }, orderBy: { openBlock: 'asc' }, take: 50 }),
    prisma.runnerCase.count({ where: { resolver, finished: true } }),
  ]);
  const lastScanBlock = runnerState && runnerState.data && runnerState.data.resolver === resolver ? runnerState.lastScanBlock.toString() : null;
  const status = {
    enabled: state.enabled !== false,
    running: state.running,
    startedAt: state.startedAt ? state.startedAt.toISOString() : null,
    tickMs: TICK_MS,
    tickCount: state.tickCount,
    lastTickAt: (state.lastTickAt || (runnerState && runnerState.lastTickAt) || null),
    lastTickDurationMs: state.lastTickDurationMs,
    resolver,
    lastScanBlock,
    lastScannedBlock: lastScanBlock,
    scanStartBlock: runnerState && runnerState.data ? runnerState.data.startBlock ?? null : null,
    latestBlock: state.lastScan ? state.lastScan.latestBlock : null,
    scanCaughtUp: state.lastScan ? state.lastScan.caughtUp : null,
    caseOpenedEventsSeen: seen,
    casesFinished: finishedCount,
    activeCases: inFlight.length,
    casesInFlight: inFlight.map(r => ({
      caseId: r.caseId,
      caseType: r.caseType,
      status: r.status,
      commitDeadline: r.commitDeadline.toISOString(),
      resolutionTime: r.resolutionTime.toISOString(),
      jurors: jurorSummary(r.steps),
      lastError: r.lastError,
      nextAttemptAt: r.nextAttemptAt ? r.nextAttemptAt.toISOString() : null,
    })),
    jurorTasksRunning: jurorTaskCount(),
    lastError: state.lastError,
  };
  if (status.lastTickAt instanceof Date) status.lastTickAt = status.lastTickAt.toISOString();
  status.runningHere = Boolean(state.running);
  if (state.enabled === false) {
    // API-only deployments (Render, RUNNER_ENABLED=false) share the runner's Postgres. One runner elsewhere writes a
    // heartbeat (RunnerState.lastTickAt) every tick; if that heartbeat is fresh, the Court's cases ARE moving, just
    // not from this process. Report that honestly instead of "degraded"; a stale heartbeat stays an error.
    const beat = runnerState && runnerState.lastTickAt ? new Date(runnerState.lastTickAt).getTime() : NaN;
    const ageMs = Date.now() - beat;
    status.lastTickAt = Number.isFinite(beat) ? new Date(beat).toISOString() : null;
    if (Number.isFinite(beat) && ageMs >= 0 && ageMs <= REMOTE_HEARTBEAT_FRESH_MS) {
      status.running = true;
      status.host = 'remote';
      status.note = `runner disabled in this process; running on the operator's machine (shared heartbeat ${Math.round(ageMs / 1000)} s ago)`;
    } else {
      status.host = 'none';
      status.error = Number.isFinite(beat)
        ? `runner disabled in this process and the shared runner heartbeat is stale (last tick ${new Date(beat).toISOString()})`
        : 'runner disabled in this process (RUNNER_ENABLED=false) and no runner heartbeat recorded';
    }
  } else {
    status.host = 'this process';
    if (!state.running) status.error = 'the case runner is not running in this process';
  }
  return status;
}

module.exports = { startRunner, stopRunner, markDisabled, tick, getRunnerStatus, getStatus: getRunnerStatus };
