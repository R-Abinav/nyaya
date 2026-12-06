/**
 * Every NyayaResolver event since deployment, read from the public Hedera mirror node
 * (`/api/v1/contracts/{address}/results/logs`, paged), decoded with the real compiled ABI.
 *
 * Why not eth_getLogs: Hashio caps a ranged eth_getLogs at ~7 days, so a fixed 200k-block lookback silently
 * dropped every case older than that (all ETHOnline history), which made old cases read "question not found" and
 * jurors read "0 cases judged" next to a non-zero on-chain return. The mirror node has no range cap.
 *
 * The full log set is cached in-process and extended incrementally (only logs after the last seen timestamp are
 * fetched), so repeated reads cost one small mirror call. Errors are thrown, never replaced with an empty list.
 */
const { ethers } = require('ethers');
const env = require('./env');
const { readAbi, requireContractAddress } = require('./contracts');

const REFRESH_MS = 10_000;
const PAGE_LIMIT = 100;
const MAX_PAGES_PER_REFRESH = 200;

const state = { address: null, logs: [], cursor: null, refreshedAt: 0, inflight: null };

function mirrorBase() {
  return (env.HEDERA_MIRROR_NODE || 'https://testnet.mirrornode.hedera.com').replace(/\/$/, '');
}

function decode(iface, raw) {
  let parsed;
  try {
    parsed = iface.parseLog({ topics: raw.topics, data: raw.data });
  } catch {
    return null; // not a NyayaResolver event (e.g. an HTS precompile log); skip it
  }
  if (!parsed) return null;
  return {
    eventName: parsed.name,
    args: parsed.args,
    blockNumber: Number(raw.block_number),
    transactionHash: raw.transaction_hash,
    index: raw.index,
    timestamp: raw.timestamp,
  };
}

async function refresh() {
  const address = requireContractAddress('NyayaResolver').toLowerCase();
  if (state.address !== address) Object.assign(state, { address, logs: [], cursor: null });
  const iface = new ethers.Interface(readAbi('NyayaResolver'));
  let url = state.cursor
    ? `${mirrorBase()}/api/v1/contracts/${address}/results/logs?order=asc&limit=${PAGE_LIMIT}&timestamp=gt:${state.cursor}`
    : `${mirrorBase()}/api/v1/contracts/${address}/results/logs?order=asc&limit=${PAGE_LIMIT}`;
  const fresh = [];
  for (let page = 0; url && page < MAX_PAGES_PER_REFRESH; page++) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Mirror node logs for NyayaResolver ${address} failed: HTTP ${res.status}`);
    const body = await res.json();
    for (const raw of body.logs || []) fresh.push(raw);
    url = body.links && body.links.next ? `${mirrorBase()}${body.links.next}` : null;
  }
  // Only advance past fully-seen timestamps: a page boundary can split logs sharing one consensus timestamp.
  if (fresh.length) {
    const lastTs = fresh[fresh.length - 1].timestamp;
    const complete = url ? fresh.filter(l => l.timestamp !== lastTs) : fresh;
    for (const raw of complete) {
      const decoded = decode(iface, raw);
      if (decoded) state.logs.push(decoded);
    }
    if (complete.length) state.cursor = complete[complete.length - 1].timestamp;
  }
  state.refreshedAt = Date.now();
}

/** All decoded resolver events, oldest first (refreshed at most every REFRESH_MS). */
async function allResolverEvents({ force = false } = {}) {
  if (force || Date.now() - state.refreshedAt > REFRESH_MS || state.address === null) {
    if (!state.inflight) state.inflight = refresh().finally(() => { state.inflight = null; });
    await state.inflight;
  }
  return state.logs;
}

function argMatches(actual, expected) {
  if (expected === undefined || expected === null) return true;
  if (typeof actual === 'string' && typeof expected === 'string') return actual.toLowerCase() === expected.toLowerCase();
  try {
    return BigInt(actual) === BigInt(expected);
  } catch {
    return String(actual) === String(expected);
  }
}

/**
 * Events named `eventName` whose args match every key in `where` (e.g. { caseId: 10n, juror: '0x…' }),
 * oldest first. Shape mirrors an ethers EventLog: { eventName, args, blockNumber, transactionHash, index, timestamp }.
 */
async function queryResolverEvents(eventName, where = {}, { refreshIfEmpty = false } = {}) {
  const match = logs => logs.filter(l => l.eventName === eventName && Object.entries(where).every(([k, v]) => argMatches(l.args[k], v)));
  let found = match(await allResolverEvents());
  // A just-opened case may postdate the cache: one forced refresh before reporting "none".
  if (!found.length && refreshIfEmpty) found = match(await allResolverEvents({ force: true }));
  return found;
}

module.exports = { allResolverEvents, queryResolverEvents };
