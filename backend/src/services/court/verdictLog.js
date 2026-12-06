/**
 * The decision audit trail on HCS (HCS_VERDICT_TOPIC_ID): juror verdicts at reveal time, juror fleet events,
 * and full evidence trails (used as the reveal's evidenceCid, "hcs://<topicId>/<seq>", when no Pinata JWT).
 * Every message is compact JSON with `v:1` and a type tag `t`.
 */
const env = require('../../config/env');
const { submitJson, readTopic, readMessage, parseHcsUri, topicUrl, messageUrl, txUrl } = require('./hcs');
const { requireCourtEnv, CourtNotConfiguredError } = require('./courtSigner');

const FLEET_EVENT_TYPES = ['retire', 'spawn', 'probation_end'];

/** Writing needs the Court key and the topic; reading (mirror node, public) needs only the topic. */
function requireVerdictTopic({ write = true } = {}) {
  if (write) requireCourtEnv(['HCS_VERDICT_TOPIC_ID']);
  else if (!env.HCS_VERDICT_TOPIC_ID) throw new CourtNotConfiguredError(['HCS_VERDICT_TOPIC_ID']);
  return env.HCS_VERDICT_TOPIC_ID;
}

function str(value) {
  return value === undefined || value === null ? undefined : (typeof value === 'bigint' ? value.toString() : String(value));
}

function clean(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== null));
}

/** A juror's revealed verdict. `stake` is tinybar. */
async function logVerdict({ caseId, juror, ruling, confidenceBps, stake, evidenceCid, revealTx }) {
  const topicId = requireVerdictTopic();
  if (caseId == null || !juror || ruling == null || !revealTx) throw new TypeError('logVerdict needs caseId, juror, ruling and revealTx');
  const r = await submitJson(topicId, clean({
    v: 1,
    t: 'verdict',
    caseId: str(caseId),
    juror: String(juror),
    ruling: Number(ruling),
    confidenceBps: confidenceBps != null ? Number(confidenceBps) : undefined,
    stake: str(stake),
    evidenceCid: str(evidenceCid),
    revealTx: String(revealTx),
  }));
  return { sequenceNumber: r.sequenceNumber, topicId: r.topicId, consensusTimestamp: r.consensusTimestamp };
}

/** A change to the juror fleet (retire / spawn / probation end), with the txs that made it. */
async function logFleetEvent({ type, juror, ensName, reason, txs }) {
  const topicId = requireVerdictTopic();
  if (!FLEET_EVENT_TYPES.includes(type)) throw new TypeError(`logFleetEvent type must be one of ${FLEET_EVENT_TYPES.join(', ')}`);
  const r = await submitJson(topicId, clean({
    v: 1,
    t: 'fleet',
    type,
    juror: str(juror),
    ensName: str(ensName),
    reason: str(reason),
    txs: txs || undefined,
  }));
  return { sequenceNumber: r.sequenceNumber, topicId: r.topicId, consensusTimestamp: r.consensusTimestamp };
}

/**
 * Publishes a juror's full evidence trail and returns its permanent address. Call it only after the commit
 * deadline (a trail published earlier would leak the ruling).
 */
async function publishEvidenceTrail({ caseId, juror, trail }) {
  const topicId = requireVerdictTopic();
  if (caseId == null || !juror || !trail) throw new TypeError('publishEvidenceTrail needs caseId, juror and trail');
  const r = await submitJson(topicId, { v: 1, t: 'trail', caseId: str(caseId), juror: String(juror), trail });
  return { uri: `hcs://${r.topicId}/${r.sequenceNumber}`, sequenceNumber: r.sequenceNumber, topicId: r.topicId };
}

/** Fetches a trail back from its hcs:// uri via the mirror node. */
async function readEvidenceTrail(uri) {
  const parsed = parseHcsUri(uri);
  if (!parsed) throw new Error(`Not an hcs:// uri: ${uri}`);
  const m = await readMessage(parsed.topicId, parsed.sequenceNumber);
  if (!m.json || m.json.t !== 'trail') throw new Error(`${uri} is not an evidence trail message`);
  return m.json;
}

/** Verdicts and fleet events from the mirror node. Trails are listed by reference only (they are large). */
async function readVerdicts() {
  const topicId = requireVerdictTopic({ write: false });
  const { messages, incomplete, truncated } = await readTopic(topicId);
  const entries = [];
  const ignored = [];
  for (const m of messages) {
    const j = m.json;
    if (!j || j.v !== 1 || !['verdict', 'fleet', 'trail'].includes(j.t)) {
      ignored.push({ sequenceNumber: m.sequenceNumber, reason: 'not a v1 verdict-topic entry' });
      continue;
    }
    const base = { sequenceNumber: m.sequenceNumber, consensusTimestamp: m.consensusTimestamp, type: j.t, hcsUrl: messageUrl(topicId, m.sequenceNumber, m.consensusTimestamp) };
    if (j.t === 'verdict') {
      entries.push({ ...base, caseId: j.caseId, juror: j.juror, ruling: j.ruling, confidenceBps: j.confidenceBps ?? null, stakeTinybar: j.stake ?? null, evidenceCid: j.evidenceCid ?? null, revealTx: j.revealTx, revealTxUrl: txUrl(j.revealTx) });
    } else if (j.t === 'fleet') {
      entries.push({ ...base, fleetType: j.type, juror: j.juror ?? null, ensName: j.ensName ?? null, reason: j.reason ?? null, txs: j.txs ?? null });
    } else {
      entries.push({ ...base, caseId: j.caseId, juror: j.juror, uri: `hcs://${topicId}/${m.sequenceNumber}`, chunks: m.chunks });
    }
  }
  return { topicId, topicUrl: topicUrl(topicId), entries, ignored, incompleteChunks: incomplete, truncated };
}

module.exports = { logVerdict, logFleetEvent, publishEvidenceTrail, readEvidenceTrail, readVerdicts, FLEET_EVENT_TYPES };
