/**
 * The Court's revenue and cost ledger, kept on HCS (HCS_LEDGER_TOPIC_ID).
 *
 * Writes: one compact JSON message per entry, `{ v:1, t:'revenue'|'cost', ... }`, signed by the Court, plus a
 * Postgres cache row carrying the HCS sequence number.
 * Reads: readLedger() rebuilds everything from the mirror node. The database is never the source of truth.
 *
 * Amounts are tinybar strings. Free-tier inference is logged as cost 0 with the provider/model that answered.
 */
const env = require('../../config/env');
const prisma = require('../../db');
const { submitJson, readTopic, topicUrl, messageUrl, txUrl } = require('./hcs');
const { requireCourtEnv, CourtNotConfiguredError } = require('./courtSigner');

const COST_KINDS = ['bounty', 'evidence', 'inference'];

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
async function logRevenue({ caseId, payer, amountTinybar, txId }) {
  const topicId = requireLedgerTopic({ write: true });
  if (!payer) throw new TypeError('logRevenue needs the payer account');
  if (!txId) throw new TypeError('logRevenue needs the payment transaction id');
  const fields = stripUndefined({
    v: 1,
    t: 'revenue',
    caseId: caseId != null ? String(caseId) : undefined,
    amount: asTinybarString(amountTinybar, 'amountTinybar'),
    txId: String(txId),
    payer: String(payer),
  });
  const result = await submitJson(topicId, fields);
  const cacheError = await cacheRow(result, fields);
  return { sequenceNumber: result.sequenceNumber, topicId: result.topicId, consensusTimestamp: result.consensusTimestamp, ...(cacheError ? { cacheError } : {}) };
}

/** Cost: something the Court (or a juror working a Court case) paid for its inputs. */
async function logCost({ caseId, kind, amountTinybar, txId, juror, tool, provider, model }) {
  const topicId = requireLedgerTopic({ write: true });
  if (!COST_KINDS.includes(kind)) throw new TypeError(`logCost kind must be one of ${COST_KINDS.join(', ')}`);
  if (kind !== 'inference' && !txId) throw new TypeError(`logCost(${kind}) needs the real transaction id`);
  const fields = stripUndefined({
    v: 1,
    t: 'cost',
    kind,
    caseId: caseId != null ? String(caseId) : undefined,
    amount: asTinybarString(amountTinybar, 'amountTinybar'),
    txId: txId ? String(txId) : undefined,
    juror,
    tool,
    provider,
    model,
    note: kind === 'inference' && String(amountTinybar) === '0' ? 'free tier' : undefined,
  });
  const result = await submitJson(topicId, fields);
  const cacheError = await cacheRow(result, fields);
  return { sequenceNumber: result.sequenceNumber, topicId: result.topicId, consensusTimestamp: result.consensusTimestamp, ...(cacheError ? { cacheError } : {}) };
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
  const totals = { revenue: 0n, cost: 0n, byKind: { bounty: 0n, evidence: 0n, inference: 0n } };

  for (const m of messages) {
    const j = m.json;
    const valid = j && j.v === 1 && (j.t === 'revenue' || j.t === 'cost') && /^\d+$/.test(String(j.amount ?? ''))
      && (j.t === 'revenue' || COST_KINDS.includes(j.kind));
    if (!valid) {
      ignored.push({ sequenceNumber: m.sequenceNumber, reason: 'not a v1 ledger entry' });
      continue;
    }
    const amount = BigInt(j.amount);
    if (j.t === 'revenue') totals.revenue += amount;
    else {
      totals.cost += amount;
      totals.byKind[j.kind] += amount;
    }
    entries.push(stripUndefined({
      sequenceNumber: m.sequenceNumber,
      consensusTimestamp: m.consensusTimestamp,
      type: j.t,
      kind: j.kind,
      caseId: j.caseId ?? null,
      amountTinybar: amount.toString(),
      txId: j.txId ?? null,
      txUrl: txUrl(j.txId),
      payer: j.payer,
      juror: j.juror,
      tool: j.tool,
      provider: j.provider,
      model: j.model,
      note: j.note,
      hcsUrl: messageUrl(topicId, m.sequenceNumber),
    }));
  }

  return {
    topicId,
    topicUrl: topicUrl(topicId),
    totals: {
      revenueTinybar: totals.revenue.toString(),
      costTinybar: totals.cost.toString(),
      marginTinybar: (totals.revenue - totals.cost).toString(),
      byKind: Object.fromEntries(Object.entries(totals.byKind).map(([k, v]) => [k, v.toString()])),
    },
    entries,
    ignored,
    incompleteChunks: incomplete,
    truncated,
  };
}

module.exports = { logRevenue, logCost, readLedger, COST_KINDS };
