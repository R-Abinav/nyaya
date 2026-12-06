/**
 * Scans NyayaResolver for new CaseOpened events and records each one as a RunnerCase row. The last scanned
 * block lives in RunnerState (singleton), together with the resolver address it belongs to. A fresh scan starts
 * at scanStartBlock() (RUNNER_START_BLOCK, else DEFAULT_START_BLOCK below, never before the resolver's deploy
 * block) and catches up in Hashio-sized chunks. Cases opened before scanStartBlock() are prior (ETHOnline) work:
 * the runner never acts on them (lifecycle.js marks any such row finished + historical without touching chain).
 */
const { getProvider, getResolverContract } = require('../../config/contracts');
const { prisma } = require('./store');
const { LOG_CHUNK_BLOCKS, resolverDeployBlock } = require('./chain');
const { jsonSafe } = require('./util');

const MAX_CHUNKS_PER_TICK = Number(process.env.RUNNER_MAX_SCAN_CHUNKS_PER_TICK || 10);

/**
 * First Hedera testnet block at/after 2026-12-05 00:00:00 UTC (unix 1796428800), the start of this event's work.
 * Obtained live from the public mirror node:
 *   curl 'https://testnet.mirrornode.hedera.com/api/v1/blocks?timestamp=gte:1796428800&order=asc&limit=1'
 *   -> block 43940348, timestamp window 1796428798.403288580 .. 1796428800.443037104 (contains 00:00:00).
 * Override with RUNNER_START_BLOCK.
 */
const DEFAULT_START_BLOCK = 43_940_348;

/** The first block the runner acts on. Cases opened earlier are historical and never driven. */
function scanStartBlock() {
  const raw = process.env.RUNNER_START_BLOCK;
  if (raw === undefined || String(raw).trim() === '') return { block: DEFAULT_START_BLOCK, source: 'DEFAULT_START_BLOCK (first block at/after 2026-12-05 00:00 UTC, mirror node)' };
  const block = Number(raw);
  if (!Number.isInteger(block) || block < 0) throw new Error(`RUNNER_START_BLOCK must be a non-negative integer, got "${raw}"`);
  return { block, source: 'RUNNER_START_BLOCK' };
}

async function loadState(resolverAddress) {
  const state = await prisma.runnerState.findUnique({ where: { id: 'singleton' } });
  const data = (state && state.data) || {};
  const configured = scanStartBlock();
  if (state && data.resolver === resolverAddress && state.lastScanBlock > 0n) {
    // A state saved by an earlier, wider scan (e.g. from the resolver deploy block) jumps forward to the
    // configured start; it is never moved backwards.
    if (Number(state.lastScanBlock) >= configured.block - 1) {
      // Report the cutoff the runner acts from (older rows from a wider scan are historical, see lifecycle.js).
      const reported = Number(data.startBlock) >= configured.block ? data : { ...data, startBlock: configured.block, startBlockSource: configured.source, earlierScanFrom: data.startBlock };
      return { lastScanBlock: Number(state.lastScanBlock), data: reported };
    }
  }
  const deployBlock = await resolverDeployBlock();
  const startBlock = Math.max(configured.block, deployBlock);
  const fresh = { resolver: resolverAddress, startBlock, startBlockSource: startBlock === configured.block ? configured.source : 'resolver deploy block (mirror node), later than the configured start' };
  await prisma.runnerState.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', lastScanBlock: BigInt(startBlock - 1), data: fresh },
    update: { lastScanBlock: BigInt(startBlock - 1), data: fresh },
  });
  return { lastScanBlock: startBlock - 1, data: fresh };
}

/** One scan step. Returns { fromBlock, toBlock, latestBlock, found, caughtUp, resolver }. */
async function scanOnce() {
  const resolver = getResolverContract();
  const resolverAddress = String(resolver.target).toLowerCase();
  const provider = getProvider();
  const latestBlock = await provider.getBlockNumber();
  const { lastScanBlock, data } = await loadState(resolverAddress);

  let from = lastScanBlock + 1;
  let found = 0;
  let chunks = 0;
  const firstFrom = from;
  while (from <= latestBlock && chunks < MAX_CHUNKS_PER_TICK) {
    const to = Math.min(latestBlock, from + LOG_CHUNK_BLOCKS - 1);
    const logs = await resolver.queryFilter(resolver.filters.CaseOpened(), from, to);
    for (const log of logs) {
      const a = log.args;
      await prisma.runnerCase.upsert({
        where: { resolver_caseId: { resolver: resolverAddress, caseId: a.caseId.toString() } },
        create: {
          resolver: resolverAddress,
          caseId: a.caseId.toString(),
          openBlock: log.blockNumber,
          openTx: log.transactionHash,
          opener: a.opener,
          caseType: a.caseType,
          question: a.question,
          bountyTinybar: BigInt(a.bounty),
          commitDeadline: new Date(Number(a.commitDeadline) * 1000),
          resolutionTime: new Date(Number(a.resolutionTime) * 1000),
        },
        update: {},
      });
      found += 1;
    }
    await prisma.runnerState.update({
      where: { id: 'singleton' },
      data: {
        lastScanBlock: BigInt(to),
        data: jsonSafe({ ...data, resolver: resolverAddress }),
      },
    });
    from = to + 1;
    chunks += 1;
  }
  return { resolver: resolverAddress, fromBlock: firstFrom, toBlock: from - 1, latestBlock, found, caughtUp: from > latestBlock };
}

module.exports = { scanOnce, scanStartBlock, DEFAULT_START_BLOCK };
