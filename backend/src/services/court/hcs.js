/**
 * Hedera Consensus Service: write JSON messages as the Court, read them back from the public mirror node.
 *
 * Writes go through @hashgraph/sdk TopicMessageSubmitTransaction. Messages over 1 KB are split into chunks by
 * the SDK; each chunk gets its own sequence number. The message's canonical sequence number here is the one of
 * its LAST chunk, because that is the point at which the whole message exists on the topic.
 *
 * Reads go to the mirror node (/api/v1/topics/{id}/messages) and reassemble chunked messages by their
 * chunk_info.initial_transaction_id, so a reader sees exactly the JSON that was submitted.
 */
const { TopicMessageSubmitTransaction, TopicId } = require('@hashgraph/sdk');
const env = require('../../config/env');
const { getCourtClient } = require('./courtSigner');

const HASHSCAN_BASE = 'https://hashscan.io/testnet';
const MAX_CHUNKS = 60; // 60 KB ceiling; evidence trails are a few KB

function topicUrl(topicId) {
  return `${HASHSCAN_BASE}/topic/${topicId}`;
}

/**
 * HashScan has no /topic/<id>/message/<seq> page (it 404s). A topic message is shown on its transaction page,
 * addressed by consensus timestamp. Without a timestamp, fall back to the topic's message list.
 * For a chunked message this is the chunk with that timestamp; GET /hcs/:topicId/:seq returns the reassembled whole.
 */
function messageUrl(topicId, sequenceNumber, consensusTimestamp) {
  if (consensusTimestamp) return `${HASHSCAN_BASE}/transaction/${consensusTimestamp}`;
  return `${HASHSCAN_BASE}/topic/${topicId}`;
}

function mirrorMessageUrl(topicId, sequenceNumber) {
  return `${env.HEDERA_MIRROR_NODE}/api/v1/topics/${topicId}/messages/${sequenceNumber}`;
}

function txUrl(txId) {
  if (!txId) return null;
  if (/^0x[0-9a-fA-F]{64}$/.test(txId)) return `${HASHSCAN_BASE}/transaction/${txId}`;
  // Hedera transaction id "0.0.x@seconds.nanos" -> HashScan path form "0.0.x-seconds-nanos".
  const m = String(txId).match(/^(\d+\.\d+\.\d+)@(\d+)\.(\d+)$/);
  if (m) return `${HASHSCAN_BASE}/transaction/${m[1]}-${m[2]}-${m[3]}`;
  return `${HASHSCAN_BASE}/transaction/${encodeURIComponent(txId)}`;
}

function timestampToString(ts) {
  if (!ts) return null;
  // @hashgraph/sdk Timestamp -> "seconds.nanos" (mirror-node format, nanos zero-padded to 9 digits)
  return `${ts.seconds.toString()}.${String(ts.nanos.toString()).padStart(9, '0')}`;
}

/**
 * Submit `payload` (object) as compact JSON to `topicId`, signed and paid by the Court.
 * @returns {Promise<{ topicId, sequenceNumber, consensusTimestamp, transactionId, chunks }>}
 */
async function submitJson(topicId, payload) {
  if (!topicId) throw new Error('submitJson needs a topic id');
  const client = getCourtClient();
  const message = JSON.stringify(payload);
  const tx = new TopicMessageSubmitTransaction()
    .setTopicId(TopicId.fromString(topicId))
    .setMessage(message)
    .setMaxChunks(MAX_CHUNKS);
  const responses = await tx.executeAll(client);
  const last = responses[responses.length - 1];
  const record = await last.getRecord(client); // also confirms consensus (throws on a failed receipt)
  const receipt = record.receipt;
  if (receipt.status.toString() !== 'SUCCESS') {
    throw new Error(`HCS submit to ${topicId} finished with status ${receipt.status.toString()}`);
  }
  return {
    topicId,
    sequenceNumber: receipt.topicSequenceNumber.toString(),
    consensusTimestamp: timestampToString(record.consensusTimestamp),
    transactionId: last.transactionId.toString(),
    chunks: responses.length,
  };
}

// --- mirror-node reader --------------------------------------------------------------------------------------

function chunkGroupKey(chunkInfo) {
  const id = chunkInfo.initial_transaction_id || {};
  return `${id.account_id}|${id.transaction_valid_start}|${id.nonce ?? 0}|${id.scheduled ?? false}`;
}

/**
 * Turns raw mirror-node message rows (ascending order) into whole messages. Chunks whose siblings are not all
 * in `rows` are left out (they belong to a message that straddles the window) and reported in `incomplete`.
 */
function assembleMessages(rows) {
  const out = [];
  const pending = new Map();
  for (const row of rows) {
    const info = row.chunk_info;
    if (!info || !info.total || info.total <= 1) {
      out.push(toEntry([row]));
      continue;
    }
    const key = chunkGroupKey(info);
    if (!pending.has(key)) pending.set(key, []);
    const group = pending.get(key);
    group.push(row);
    if (group.length === info.total) {
      group.sort((a, b) => a.chunk_info.number - b.chunk_info.number);
      out.push(toEntry(group));
      pending.delete(key);
    }
  }
  const incomplete = [...pending.values()].map(group => group.map(r => r.sequence_number));
  return { messages: out, incomplete };
}

function toEntry(rows) {
  const last = rows[rows.length - 1];
  const text = Buffer.concat(rows.map(r => Buffer.from(r.message, 'base64'))).toString('utf8');
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return {
    sequenceNumber: String(last.sequence_number),
    firstSequenceNumber: String(rows[0].sequence_number),
    consensusTimestamp: last.consensus_timestamp,
    payerAccountId: last.payer_account_id,
    chunks: rows.length,
    text,
    json,
  };
}

async function mirrorGet(pathAndQuery) {
  const response = await fetch(`${env.HEDERA_MIRROR_NODE}${pathAndQuery}`);
  if (!response.ok) {
    const body = (await response.text().catch(() => '')).slice(0, 200);
    const err = new Error(`Mirror node ${pathAndQuery} failed: HTTP ${response.status} ${body}`);
    err.status = response.status;
    throw err;
  }
  return response.json();
}

/**
 * Every message on a topic, oldest first, reassembled. Pages through links.next up to `maxPages` (100/page).
 * @returns {Promise<{ topicId, messages: Array, incomplete: Array, truncated: boolean }>}
 */
async function readTopic(topicId, { maxPages = 50 } = {}) {
  if (!topicId) throw new Error('readTopic needs a topic id');
  const rows = [];
  let next = `/api/v1/topics/${encodeURIComponent(topicId)}/messages?limit=100&order=asc`;
  let pages = 0;
  while (next && pages < maxPages) {
    const body = await mirrorGet(next);
    rows.push(...(body.messages || []));
    next = body.links && body.links.next ? body.links.next : null;
    pages++;
  }
  const { messages, incomplete } = assembleMessages(rows);
  return { topicId, messages, incomplete, truncated: Boolean(next) };
}

/** One whole message by the sequence number of its last chunk (the number submitJson returns). */
async function readMessage(topicId, sequenceNumber) {
  const seq = Number(sequenceNumber);
  const row = await mirrorGet(`/api/v1/topics/${encodeURIComponent(topicId)}/messages/${seq}`);
  const total = row.chunk_info ? row.chunk_info.total : 1;
  if (!total || total <= 1) return toEntry([row]);
  const from = Math.max(1, seq - total * 4);
  const body = await mirrorGet(
    `/api/v1/topics/${encodeURIComponent(topicId)}/messages?sequencenumber=gte:${from}&sequencenumber=lte:${seq}&limit=100&order=asc`,
  );
  const key = chunkGroupKey(row.chunk_info);
  const group = (body.messages || []).filter(r => r.chunk_info && chunkGroupKey(r.chunk_info) === key);
  if (group.length !== total) throw new Error(`Could not find all ${total} chunks of ${topicId} message #${seq}`);
  group.sort((a, b) => a.chunk_info.number - b.chunk_info.number);
  return toEntry(group);
}

/** Parses "hcs://<topicId>/<seq>". */
function parseHcsUri(uri) {
  const m = String(uri).match(/^hcs:\/\/(\d+\.\d+\.\d+)\/(\d+)$/);
  return m ? { topicId: m[1], sequenceNumber: m[2] } : null;
}

module.exports = {
  HASHSCAN_BASE,
  topicUrl,
  messageUrl,
  mirrorMessageUrl,
  txUrl,
  submitJson,
  readTopic,
  readMessage,
  assembleMessages,
  parseHcsUri,
};
