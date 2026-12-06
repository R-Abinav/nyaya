/**
 * Hedera-side chain reads and operator writes the runner needs. Everything is read live from the NyayaResolver
 * at the address in packages/contracts/deployments/hedera.json, with the compiled artifact ABI (the deployed
 * resolver's `cases()` returns the current 8-field struct; checked live against case 10).
 */
const { ethers } = require('ethers');
const env = require('../../config/env');
const { getProvider, getResolverContract, getResolverAsSigner, readAbi, assertFunctionsExist } = require('../../config/contracts');
const { BlockedError, KeyedMutex } = require('./util');

/** Hashio refuses eth_getLogs whose block range spans more than 7 days of timestamps. 150k blocks is ~3.5 days
 *  at Hedera's ~2 s blocks (200k was checked to work; 300k was refused). */
const LOG_CHUNK_BLOCKS = Number(process.env.RUNNER_SCAN_CHUNK_BLOCKS || 150_000);
const GRACE_PERIOD_SEC = 24 * 3600; // NyayaResolver.GRACE_PERIOD

const sendLocks = new KeyedMutex();

/** Consensus time as the chain sees it: the latest block's timestamp (seconds). Schedule checks use this, not
 *  the local clock, because the contract compares against block.timestamp. */
async function chainNow() {
  const block = await getProvider().getBlock('latest');
  if (!block) throw new Error('Hedera JSON-RPC returned no latest block');
  return { timestamp: Number(block.timestamp), number: Number(block.number) };
}

async function readCase(caseId) {
  const s = await getResolverContract().cases(BigInt(caseId));
  return {
    opener: s.opener,
    commitDeadline: Number(s.commitDeadline),
    resolutionTime: Number(s.resolutionTime),
    bountySource: Number(s.bountySource),
    outcome: Number(s.outcome),
    settled: Boolean(s.settled),
    cancelled: Boolean(s.cancelled),
    bounty: s.bounty,
  };
}

async function readCommitment(caseId, jurorAddress) {
  const c = await getResolverContract().commitments(BigInt(caseId), jurorAddress);
  return {
    hash: c.hash,
    committed: c.hash !== ethers.ZeroHash,
    stake: c.stake,
    revealed: Boolean(c.revealed),
    ruling: Number(c.ruling),
    confidenceBps: Number(c.confidenceBps),
  };
}

/** Every resolver event whose first indexed topic is this caseId, from its open block, in Hashio-sized chunks. */
async function caseEvents(caseId, openBlock) {
  const resolver = getResolverContract();
  const provider = getProvider();
  const latest = await provider.getBlockNumber();
  const topic = ethers.zeroPadValue(ethers.toBeHex(BigInt(caseId)), 32);
  const events = [];
  for (let from = Number(openBlock); from <= latest; from += LOG_CHUNK_BLOCKS) {
    const to = Math.min(latest, from + LOG_CHUNK_BLOCKS - 1);
    const logs = await provider.getLogs({ address: resolver.target, fromBlock: from, toBlock: to, topics: [null, topic] });
    for (const log of logs) {
      let parsed = null;
      try {
        parsed = resolver.interface.parseLog(log);
      } catch {
        parsed = null;
      }
      if (parsed) events.push({ name: parsed.name, args: parsed.args, txHash: log.transactionHash, blockNumber: log.blockNumber });
    }
  }
  return events;
}

function normalizeKey(raw) {
  const trimmed = String(raw).trim();
  return trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`;
}

/** The resolver operator's Hedera wallet. Checked against the live `operator()` so a wrong key fails loudly. */
async function getHederaOperator() {
  if (!env.OPERATOR_PRIVATE_KEY) throw new BlockedError('operator_blocked', ['OPERATOR_PRIVATE_KEY']);
  const wallet = new ethers.Wallet(normalizeKey(env.OPERATOR_PRIVATE_KEY), getProvider());
  const onChainOperator = await getResolverContract().operator();
  if (onChainOperator.toLowerCase() !== wallet.address.toLowerCase()) {
    throw new Error(`OPERATOR_PRIVATE_KEY derives ${wallet.address}, but NyayaResolver.operator() is ${onChainOperator}.`);
  }
  return wallet;
}

/**
 * Sends one resolver call from `signer`, serialised per signing address (nonce safety), and waits for status 1.
 * `onSent(hash)`, if given, runs (and is awaited) after broadcast and before the wait, so a caller can persist the
 * hash and check its receipt on a later pass instead of resending blind.
 */
async function sendResolverTx(signer, fnName, args, label, { onSent } = {}) {
  assertFunctionsExist(readAbi('NyayaResolver'), [fnName], 'NyayaResolver');
  return sendLocks.run(signer.address.toLowerCase(), async () => {
    const resolver = getResolverAsSigner(signer);
    // Preflight: a call that would revert is never broadcast (no gas burned on a retry loop).
    try {
      await resolver[fnName].staticCall(...args);
    } catch (error) {
      if (error?.code !== 'CALL_EXCEPTION') throw error; // RPC/network trouble: plain retry, not a park
      const reason = error?.revert?.name || error?.reason || error?.shortMessage || error?.message || String(error);
      const err = new Error(`${label || fnName} would revert (preflight, nothing sent): ${reason}`);
      err.preflightRevert = true;
      err.cause = error;
      throw err;
    }
    const tx = await resolver[fnName](...args);
    if (onSent) await onSent(tx.hash);
    const receipt = await tx.wait();
    if (!receipt || receipt.status !== 1) throw new Error(`${label || fnName} reverted on-chain in ${tx.hash}`);
    return { txHash: tx.hash, receipt, resolver };
  });
}

/** The block the current NyayaResolver was created in, via the public mirror node (where a fresh scan starts). */
async function resolverDeployBlock() {
  const resolver = getResolverContract();
  const base = env.HEDERA_MIRROR_NODE;
  const contractRes = await fetch(`${base}/api/v1/contracts/${resolver.target}`);
  if (!contractRes.ok) throw new Error(`Mirror node contract lookup for ${resolver.target} failed: HTTP ${contractRes.status}`);
  const contract = await contractRes.json();
  if (!contract.created_timestamp) throw new Error(`Mirror node returned no created_timestamp for ${resolver.target}`);
  const blockRes = await fetch(`${base}/api/v1/blocks?timestamp=gte:${contract.created_timestamp.split('.')[0]}&limit=1&order=asc`);
  if (!blockRes.ok) throw new Error(`Mirror node block lookup failed: HTTP ${blockRes.status}`);
  const blocks = await blockRes.json();
  const block = blocks.blocks && blocks.blocks[0];
  if (!block) throw new Error(`Mirror node has no block at or after ${contract.created_timestamp}`);
  // Start one block early: the block found is the first one whose window starts at/after the create timestamp.
  return Math.max(0, Number(block.number) - 1);
}

module.exports = {
  LOG_CHUNK_BLOCKS,
  GRACE_PERIOD_SEC,
  chainNow,
  readCase,
  readCommitment,
  caseEvents,
  getHederaOperator,
  sendResolverTx,
  resolverDeployBlock,
  normalizeKey,
};
