/**
 * The runner's Postgres state. RunnerCase holds the full per-case working state (including each juror's salt,
 * which must never leave this table before reveal). For Court-opened cases the runner also mirrors the public
 * part into CourtCase (status, lastError, steps.jurors[<address lowercased>] = evidence calls / llm / declined),
 * which is what GET /court/cases/:id reads (court/caseStatus.js).
 *
 * Every read-modify-write of one case goes through a per-case mutex, because juror investigations finish in the
 * background and write concurrently with the tick.
 */
const prisma = require('../../db');
const { jsonSafe, KeyedMutex } = require('./util');

const caseLocks = new KeyedMutex();

async function getCase(id) {
  return prisma.runnerCase.findUnique({ where: { id } });
}

/** Public, salt-free juror notes in the shape court/caseStatus.js reads. */
function publicJurorNotes(jurors = {}) {
  const out = {};
  for (const [addr, j] of Object.entries(jurors)) {
    out[addr] = jsonSafe({
      jurorId: j.jurorId,
      ensName: j.ensName || null,
      status: j.status,
      evidenceCalls: j.evidenceCalls || [],
      llm: j.llm || null,
      declined: j.declined || undefined,
      error: j.error || undefined,
      commitTx: j.commit && j.commit.tx ? j.commit.tx : undefined,
      revealTx: j.revealTx || undefined,
      evidenceCid: j.evidenceCid || undefined,
      verdictLog: j.verdictLog ? { status: j.verdictLog.status, sequenceNumber: j.verdictLog.sequenceNumber, error: j.verdictLog.error } : undefined,
    });
  }
  return out;
}

function publicRunnerSummary(row, steps) {
  const pick = s => (s ? jsonSafe({ status: s.status, error: s.error, submitTx: s.submitTx, settleTx: s.settleTx, cancelTx: s.cancelTx, ruling: s.ruling, evidenceCid: s.evidenceCid }) : undefined);
  return jsonSafe({
    status: row.status,
    finished: row.finished,
    outcome: pick(steps.outcome),
    settle: pick(steps.settle),
    cancel: pick(steps.cancel),
    relay: steps.relay ? { status: steps.relay.status, error: steps.relay.error } : undefined,
    fleet: steps.fleet ? { status: steps.fleet.status, error: steps.fleet.error } : undefined,
    updatedAt: new Date().toISOString(),
  });
}

async function mirrorToCourtCase(row) {
  const court = await prisma.courtCase.findUnique({ where: { caseId: row.caseId } });
  if (!court) return;
  const steps = row.steps || {};
  const existing = (court.steps && typeof court.steps === 'object') ? court.steps : {};
  await prisma.courtCase.update({
    where: { caseId: row.caseId },
    data: {
      status: row.status,
      lastError: row.lastError,
      steps: jsonSafe({
        ...existing,
        openBlock: existing.openBlock || row.openBlock,
        jurors: publicJurorNotes(steps.jurors),
        runner: publicRunnerSummary(row, steps),
      }),
    },
  });
}

/**
 * Applies `mutate(row, steps)` under the case lock. `mutate` edits `steps` in place and may return a patch of
 * top-level columns. Writes RunnerCase, then mirrors to CourtCase (a mirror failure is returned, not thrown).
 */
async function updateCase(id, mutate) {
  return caseLocks.run(id, async () => {
    const row = await prisma.runnerCase.findUnique({ where: { id } });
    if (!row) throw new Error(`RunnerCase ${id} not found`);
    const steps = row.steps ? JSON.parse(JSON.stringify(row.steps)) : {};
    const patch = (await mutate(row, steps)) || {};
    const updated = await prisma.runnerCase.update({ where: { id }, data: { ...patch, steps: jsonSafe(steps) } });
    let mirrorError = null;
    try {
      await mirrorToCourtCase(updated);
    } catch (error) {
      mirrorError = error.message;
    }
    return { row: updated, mirrorError };
  });
}

/** Convenience: merge a patch into steps.jurors[addr]. */
async function updateJuror(id, addr, patch) {
  return updateCase(id, (_row, steps) => {
    steps.jurors = steps.jurors || {};
    steps.jurors[addr] = { ...(steps.jurors[addr] || {}), ...jsonSafe(patch) };
  });
}

module.exports = { prisma, getCase, updateCase, updateJuror, publicJurorNotes };
