/**
 * Relays one juror's already-public Hedera settlement to Sepolia: NyayaAnchor.recordVerdict +
 * recordReturnCheckpoint, then the juror's ENS stats (casesJudged / cumulativeReturnBps / lastCaseId). Ported
 * from packages/contracts/script/anchor/relaySettlement.ts and script/ens/jurorStats.ts (those CLIs stay).
 * One operator key relaying public results. Not a bridge.
 *
 * Restart safety without Sepolia log queries: every Sepolia tx is preflighted (eth_estimateGas), then signed, its
 * hash + nonce handed to `persist` BEFORE broadcast. On the next attempt a stored pending tx is resolved first
 * (mined ok -> done; still pending -> same-nonce replacement; dropped -> same nonce if still unused), so two
 * copies can never both land. A preflight revert (e.g. ENS writes after nyaya.eth expired) parks the juror's relay
 * as `blocked` with the decoded reason for RUNNER_RELAY_PREFLIGHT_RETRY_SEC; nothing is broadcast while parked
 * and nothing after it unless a fresh preflight passes. Reads come from the settle/cancel tx receipt, never a
 * ranged eth_getLogs (Hashio's 7-day cap), exactly as relaySettlement.ts does.
 *
 * Behaviour change vs relaySettlement.ts, deliberately: when a later settled/cancelled case already moved this
 * juror's cumulative totals, the TS script refuses the whole relay; here the Verdict (case-specific data, still
 * correct) is relayed and only the checkpoint is skipped with that reason recorded.
 */
const fs = require('fs');
const path = require('path');
const { ethers } = require('ethers');
const env = require('../../config/env');
const jurorsConfig = require('../../config/jurors');
const { CONTRACTS_ROOT, readAbi, assertFunctionsExist, getProvider, getResolverContract, getJurorOnChainStats } = require('../../config/contracts');
const { BlockedError, KeyedMutex, errorMessage } = require('./util');
const { normalizeKey } = require('./chain');
const { readParentState } = require('../fleet/ens');

const sepoliaLock = new KeyedMutex();
/** How long a preflight revert parks a relay step before the next (read-only) preflight. Nothing is broadcast
 *  while parked, and nothing is broadcast after it unless that preflight passes. */
const PREFLIGHT_RETRY_SEC = Number(process.env.RUNNER_RELAY_PREFLIGHT_RETRY_SEC || 1800);
const PENDING_WAIT_MS = 180_000;
const GAS_HEADROOM_PCT = 125n; // estimateGas x 1.25 (+10k): the estimate is for the current state, leave margin
const FEE_BUMP_PCT = 112n; // a same-nonce replacement must outbid the pending tx (geth needs >= +10%)

function requireSepoliaConfig() {
  const missing = ['SEPOLIA_RPC_URL', 'OPERATOR_PRIVATE_KEY'].filter(name => !process.env[name] && !env[name]);
  if (missing.length) throw new BlockedError('relay_blocked', missing);
}

let cachedSepolia;
function sepolia() {
  requireSepoliaConfig();
  const url = process.env.SEPOLIA_RPC_URL;
  if (!cachedSepolia || cachedSepolia.url !== url) {
    const provider = new ethers.JsonRpcProvider(url);
    cachedSepolia = { url, provider, operator: new ethers.Wallet(normalizeKey(env.OPERATOR_PRIVATE_KEY), provider) };
  }
  return cachedSepolia;
}

function sepoliaDeployments() {
  const file = path.join(CONTRACTS_ROOT, 'deployments/sepolia.json');
  if (!fs.existsSync(file)) throw new Error(`No ${file}`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** `<label>` of `<label>.nyaya.eth` for a juror address: the juror config first, then deployments/sepolia.json. */
function ensLabelFor(address) {
  const lower = address.toLowerCase();
  for (const id of jurorsConfig.getAllJurorIds()) {
    const j = jurorsConfig.getJuror(id);
    if (j.address && j.address.toLowerCase() === lower && j.ensName && j.ensName.endsWith('.nyaya.eth')) {
      return j.ensName.slice(0, -'.nyaya.eth'.length);
    }
  }
  const d = sepoliaDeployments();
  const legacy = { jurorA: 'juror-a', jurorB: 'juror-b', jurorC: 'juror-c' };
  for (const [key, label] of Object.entries(legacy)) if (d[key] && d[key].toLowerCase() === lower) return label;
  return null;
}

/** Common revert shapes (OZ AccessControl / Ownable, ENS resolver auth) so an ENS revert reads as a reason. */
const COMMON_ERRORS = new ethers.Interface([
  'error AccessControlUnauthorizedAccount(address account, bytes32 neededRole)',
  'error OwnableUnauthorizedAccount(address account)',
  'error Unauthorized()',
  'error UnauthorizedCaller(address caller)',
  'error NotAuthorised()',
  'error Unauthorised(bytes32 node, address addr)',
]);

function revertData(error) {
  const candidates = [error && error.data, error && error.info && error.info.error && error.info.error.data, error && error.error && error.error.data];
  return candidates.find(d => typeof d === 'string' && d.startsWith('0x')) || null;
}

function isRevert(error) {
  if (!error) return false;
  if (error.code === 'CALL_EXCEPTION') return true;
  return /execution reverted/i.test(errorMessage(error)) || /execution reverted/i.test(String(error.info && error.info.error && error.info.error.message));
}

/** Human-readable revert reason: ethers' own decode, then the given interfaces, then the raw selector. */
function decodeRevert(error, ifaces = []) {
  if (error && error.revert && error.revert.name) {
    return `${error.revert.name}(${(error.revert.args || []).map(String).join(', ')})`;
  }
  const data = revertData(error);
  if (data && data.length >= 10) {
    for (const iface of [...ifaces, COMMON_ERRORS]) {
      try {
        const parsed = iface.parseError(data);
        if (parsed) return `${parsed.name}(${parsed.args.map(String).join(', ')})`;
      } catch {
        // not this interface's error
      }
    }
    return `custom error ${data.slice(0, 10)} (data ${data.length > 74 ? `${data.slice(0, 74)}...` : data})`;
  }
  if (error && error.reason) return error.reason;
  return errorMessage(error);
}

function preflightBlocked(label, reason) {
  const error = new BlockedError('blocked', [], `relay blocked: ${label} reverts in preflight (${reason}); nothing was broadcast`);
  error.preflight = { label, reason };
  return error;
}

/** A stored pending tx: { hash, nonce, maxFeePerGas, maxPriorityFeePerGas } (older rows stored the bare hash). */
function normalizePending(pending) {
  if (!pending) return null;
  if (typeof pending === 'string') return { hash: pending, nonce: null };
  if (!pending.hash) return null;
  return { ...pending, nonce: pending.nonce == null ? null : Number(pending.nonce) };
}

/**
 * Sends one operator tx to Sepolia, never blind:
 *   1. a stored pending attempt is resolved first. Mined ok -> done. Still in the mempool -> wait, then replace it
 *      with the SAME nonce at higher fees (so the two can never both land). Gone from the mempool with its nonce
 *      still unused -> re-sign on that same nonce. Its nonce consumed by something else -> it can never land.
 *   2. preflight: eth_estimateGas from the operator. A revert throws BlockedError('blocked') with the decoded
 *      reason and nothing is signed (the caller parks the step; see relayJurorSettlement).
 *   3. sign with the estimate + headroom, hand { hash, nonce, fees } to `onSigned` (which must persist it),
 *      broadcast, wait for status 1.
 */
async function sendSepolia({ label, tx, pendingTx, onSigned, decodeWith = [] }) {
  const { provider, operator } = sepolia();
  return sepoliaLock.run('sepolia-operator', async () => {
    let reuseNonce = null;
    let outbid = null;
    const pending = normalizePending(pendingTx);
    if (pending) {
      const prior = await provider.getTransactionReceipt(pending.hash);
      if (prior && prior.status === 1) return { hash: pending.hash, resumed: true };
      if (!prior) {
        const inPool = await provider.getTransaction(pending.hash);
        if (inPool) {
          let mined = null;
          try {
            mined = await provider.waitForTransaction(pending.hash, 1, PENDING_WAIT_MS);
          } catch {
            mined = null; // timeout: still pending
          }
          if (mined && mined.status === 1) return { hash: pending.hash, resumed: true };
          if (!mined) {
            reuseNonce = inPool.nonce;
            outbid = { maxFeePerGas: inPool.maxFeePerGas ?? 0n, maxPriorityFeePerGas: inPool.maxPriorityFeePerGas ?? 0n };
          }
          // mined && status 0: reverted, its nonce is used up; fall through to preflight on a fresh nonce
        } else if (pending.nonce != null) {
          const used = await provider.getTransactionCount(operator.address, 'latest');
          if (used <= pending.nonce) {
            reuseNonce = pending.nonce;
          } else {
            const late = await provider.getTransactionReceipt(pending.hash); // mined between the two reads?
            if (late && late.status === 1) return { hash: pending.hash, resumed: true };
          }
        }
        // a legacy bare-hash record that is neither mined nor in the mempool has been dropped
      }
      // prior.status === 0: reverted on-chain. The preflight below decides whether anything is sent again.
    }

    let estimate;
    try {
      estimate = await provider.estimateGas({ ...tx, from: operator.address, value: 0n });
    } catch (error) {
      if (isRevert(error)) throw preflightBlocked(label, decodeRevert(error, decodeWith));
      throw error;
    }
    const gasLimit = (estimate * GAS_HEADROOM_PCT) / 100n + 10_000n;
    const feeData = await provider.getFeeData();
    let maxFeePerGas = feeData.maxFeePerGas ?? 0n;
    let maxPriorityFeePerGas = feeData.maxPriorityFeePerGas ?? 0n;
    if (outbid) {
      const bump = v => (BigInt(v) * FEE_BUMP_PCT) / 100n + 1n;
      if (maxFeePerGas < bump(outbid.maxFeePerGas)) maxFeePerGas = bump(outbid.maxFeePerGas);
      if (maxPriorityFeePerGas < bump(outbid.maxPriorityFeePerGas)) maxPriorityFeePerGas = bump(outbid.maxPriorityFeePerGas);
    }
    const balance = await provider.getBalance(operator.address);
    const reserved = gasLimit * maxFeePerGas;
    if (balance < reserved) throw new Error(`${label}: Sepolia operator ${operator.address} holds ${balance} wei, needs ${reserved} wei`);
    const nonce = reuseNonce != null ? reuseNonce : await provider.getTransactionCount(operator.address, 'pending');
    const signed = await operator.signTransaction({
      ...tx,
      value: 0n,
      gasLimit,
      nonce,
      chainId: (await provider.getNetwork()).chainId,
      maxFeePerGas,
      maxPriorityFeePerGas,
    });
    const hash = ethers.Transaction.from(signed).hash;
    await onSigned({ hash, nonce, maxFeePerGas: maxFeePerGas.toString(), maxPriorityFeePerGas: maxPriorityFeePerGas.toString(), replaces: reuseNonce != null && pending ? pending.hash : undefined });
    await provider.broadcastTransaction(signed);
    const receipt = await provider.waitForTransaction(hash, 1, 300_000);
    if (!receipt || receipt.status !== 1) throw new Error(`${label} reverted on Sepolia: ${hash}`);
    return { hash, resumed: false };
  });
}

/** The juror's JurorSettled event out of the settle (or cancel) tx receipt on Hedera. */
async function jurorSettledFromReceipt({ terminalTx, caseId, juror }) {
  const resolver = getResolverContract();
  const receipt = await getProvider().getTransactionReceipt(terminalTx);
  if (!receipt) throw new Error(`No receipt for ${terminalTx} on Hedera`);
  for (const log of receipt.logs) {
    let parsed = null;
    try {
      parsed = resolver.interface.parseLog(log);
    } catch {
      parsed = null;
    }
    if (parsed && parsed.name === 'JurorSettled' && parsed.args.caseId === BigInt(caseId) && parsed.args.juror.toLowerCase() === juror.toLowerCase()) {
      return parsed.args;
    }
  }
  throw new Error(`${terminalTx}'s receipt has no JurorSettled event for case ${caseId}, juror ${juror}`);
}

/** Every juror with a JurorSettled event in the terminal tx (participants of the case). */
async function settledJurorsInTx(terminalTx, caseId) {
  const resolver = getResolverContract();
  const receipt = await getProvider().getTransactionReceipt(terminalTx);
  if (!receipt) throw new Error(`No receipt for ${terminalTx} on Hedera`);
  const out = [];
  for (const log of receipt.logs) {
    try {
      const parsed = resolver.interface.parseLog(log);
      if (parsed && parsed.name === 'JurorSettled' && parsed.args.caseId === BigInt(caseId)) out.push(parsed.args.juror);
    } catch {
      // not a resolver log
    }
  }
  return out;
}

/** Live cumulative totals are a valid "checkpoint after caseId" only if no later case settled/cancelled for this juror. */
async function laterSettlementFor(caseId, juror) {
  const resolver = getResolverContract();
  const count = await resolver.caseCount();
  for (let c = BigInt(caseId) + 1n; c <= count; c++) {
    const s = await resolver.cases(c);
    if (!s.settled && !s.cancelled) continue;
    // Settlement and cancellation record every participant (committed OR withdrew evidence), so a participant
    // of a later terminal case has had its totals moved by it.
    if (await resolver.isParticipant(c, juror)) return c.toString();
  }
  return null;
}

/**
 * Runs the relay for one juror, step by step, skipping steps already done. `state` is the stored per-juror relay
 * record; `persist(patch)` merges a patch into it durably. Returns the final state.
 */
async function relayJurorSettlement({ caseId, juror, terminalTx, state = {}, persist }) {
  requireSepoliaConfig();
  let current = { ...state };
  const save = async patch => {
    current = { ...current, ...patch };
    await persist(current);
  };

  // Parked after a preflight revert: no RPC at all until the retry time, then only a read-only preflight.
  if (current.blocked && current.blocked.retryAfter && Date.parse(current.blocked.retryAfter) > Date.now()) {
    const b = current.blocked;
    const error = new BlockedError('blocked', [], `relay blocked: ${b.label} reverted in preflight (${b.reason}) at ${b.at}; nothing broadcast. Next read-only preflight after ${b.retryAfter}`);
    error.parked = true;
    throw error;
  }

  try {
    await relaySteps({ caseId, juror, terminalTx, getCurrent: () => current, save });
  } catch (error) {
    if (error.preflight) {
      const at = new Date();
      await save({ blocked: { ...error.preflight, at: at.toISOString(), retryAfter: new Date(at.getTime() + PREFLIGHT_RETRY_SEC * 1000).toISOString() } });
    }
    throw error;
  }
  return current;
}

async function relaySteps({ caseId, juror, terminalTx, getCurrent, save }) {
  const anchorAbi = readAbi('NyayaAnchor');
  assertFunctionsExist(anchorAbi, ['recordVerdict', 'recordReturnCheckpoint'], 'NyayaAnchor');
  const resolverAbi = readAbi('NyayaResolver');
  assertFunctionsExist(resolverAbi, ['commitments', 'cumulativeNet', 'cumulativeCapital', 'caseCount', 'isParticipant'], 'NyayaResolver');
  const anchorIface = new ethers.Interface(anchorAbi);
  const deployments = sepoliaDeployments();
  const anchorAddress = deployments.contracts && deployments.contracts.NyayaAnchor;
  if (!anchorAddress) throw new Error('No NyayaAnchor address in deployments/sepolia.json');

  const settled = await jurorSettledFromReceipt({ terminalTx, caseId, juror });
  const resolver = getResolverContract();

  let current = getCurrent();
  if (!current.verdictTx) {
    const commitment = await resolver.commitments(BigInt(caseId), juror);
    const ruling = commitment.revealed ? commitment.ruling : 0n; // never leak an unrevealed commitment
    const sent = await sendSepolia({
      label: `recordVerdict(case ${caseId}, ${juror})`,
      tx: { to: anchorAddress, data: anchorIface.encodeFunctionData('recordVerdict', [BigInt(caseId), juror, settled.result, ruling, settled.stake, settled.x402Spend, settled.net]) },
      decodeWith: [anchorIface],
      pendingTx: current.verdictPendingTx,
      onSigned: pending => save({ verdictPendingTx: pending }),
    });
    await save({ verdictTx: sent.hash, verdictPendingTx: undefined, blocked: undefined });
    current = getCurrent();
  }

  if (!current.checkpointTx && !current.checkpointSkipped) {
    const supersededBy = await laterSettlementFor(caseId, juror);
    if (supersededBy) {
      await save({ checkpointSkipped: `case ${supersededBy} settled/cancelled for this juror after case ${caseId}; live totals no longer describe the checkpoint after case ${caseId}` });
    } else {
      const [cumulativeNet, cumulativeCapital] = await Promise.all([resolver.cumulativeNet(juror), resolver.cumulativeCapital(juror)]);
      const sent = await sendSepolia({
        label: `recordReturnCheckpoint(case ${caseId}, ${juror})`,
        tx: { to: anchorAddress, data: anchorIface.encodeFunctionData('recordReturnCheckpoint', [BigInt(caseId), juror, cumulativeNet, cumulativeCapital]) },
        decodeWith: [anchorIface],
        pendingTx: current.checkpointPendingTx,
        onSigned: pending => save({ checkpointPendingTx: pending }),
      });
      await save({ blocked: undefined, checkpointTx: sent.hash, checkpointPendingTx: undefined, cumulativeNet: cumulativeNet.toString(), cumulativeCapital: cumulativeCapital.toString() });
    }
  }

  current = getCurrent();
  if (!current.ensDone && !current.ensSkipped) {
    const label = ensLabelFor(juror);
    const ensResolver = deployments.contracts && deployments.contracts.PermissionedResolver;
    if (!label || !ensResolver) {
      await save({ ensSkipped: !label ? `no <label>.nyaya.eth recorded for ${juror}` : 'no PermissionedResolver in deployments/sepolia.json' });
    } else {
      // A lapsed nyaya.eth would let these writes land (and spend Sepolia ETH) while the name doesn't resolve:
      // check the parent live on the ETHRegistry first and park the relay if it isn't registered + unexpired.
      const parent = await readParentState();
      if (!parent.registered) {
        throw preflightBlocked(`ENS stats for ${label}.nyaya.eth`, `nyaya.eth is not registered or has expired on Sepolia (expiry ${parent.expiresAt}); run: node scripts/fleet.js ens-recover`);
      }
      const stats = await getJurorOnChainStats(juror);
      const fullName = `${label}.nyaya.eth`;
      const node = ethers.namehash(fullName);
      const iface = new ethers.Interface(['function setText(bytes32 node, string key, string value) external']);
      const records = [
        ['casesJudged', String(stats.casesJudged)],
        ['cumulativeReturnBps', stats.cumulativeReturnBps.toString()],
        ['lastCaseId', stats.lastCaseId != null ? stats.lastCaseId.toString() : ''],
      ];
      const ensTxs = { ...(current.ensTxs || {}) };
      const ensPending = { ...(current.ensPending || {}) };
      for (const [key, value] of records) {
        if (ensTxs[key]) continue;
        const sent = await sendSepolia({
          label: `setText(${fullName}, "${key}", "${value}")`,
          tx: { to: ensResolver, data: iface.encodeFunctionData('setText', [node, key, value]) },
          decodeWith: [iface],
          pendingTx: ensPending[key],
          onSigned: pending => save({ ensPending: { ...ensPending, [key]: pending } }),
        });
        ensTxs[key] = sent.hash;
        delete ensPending[key];
        await save({ ensTxs, ensPending, ensName: fullName, blocked: undefined });
      }
      await save({ ensDone: true, ensStats: { casesJudged: stats.casesJudged, cumulativeReturnBps: stats.cumulativeReturnBps.toString(), lastCaseId: stats.lastCaseId != null ? stats.lastCaseId.toString() : null } });
    }
  }
}

module.exports = { requireSepoliaConfig, relayJurorSettlement, settledJurorsInTx, ensLabelFor, decodeRevert, errorMessage };
