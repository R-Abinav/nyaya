/**
 * Sepolia side of the fleet: ENSv2 juror subnames under nyaya.eth, their Enhanced Access Control grants, their
 * text/data records, and their ERC-8004 identity. Plain ethers v6 against live Sepolia.
 *
 * Ported, not reinvented:
 *   createJurorSubname  <- packages/contracts/script/ens/5_createJurorSubnames.ts (and DeploySepolia.s.sol's
 *                          _registerAndAuthorize): UserRegistry.register(label, operator, 0x0, resolver,
 *                          SUBNAME_OWNER_BITMAP, <live nyaya.eth expiry>)
 *   configureJurorEac   <- packages/contracts/script/ens/6_configureEac.ts: authorizeTextRoles(dnsEncode(name),
 *                          key, juror, true) for exactly the juror-writable keys ("profile", "strategy")
 * Every address comes from a file in the contracts package, never typed in here:
 *   - our UserRegistry / PermissionedResolver: packages/contracts/deployments/sepolia.json
 *   - ENSv2 ETHRegistrar / MockUSDC (renew / re-register nyaya.eth, as 1_registerNyaya.ts): ensConfig.ts
 * nyaya.eth lapsed on Sepolia (expiry 2026-10-10, past its 28-day grace): ensureParentActive() renews or
 * re-registers it; every ENS write first asserts the parent (and the subname) is live and refuses otherwise.
 *   - ENSv2 ETHRegistry: packages/contracts/script/ens/ensConfig.ts (ENS_ADDRESSES, env override honoured)
 *   - ABIs: packages/contracts/script/ens/abi/*.json (compiled ABIs from ensdomains/contracts-v2)
 * Role bits are the same shifts as packages/contracts/script/ens/roles.ts and are cross-checked at load against
 * DeploySepolia.s.sol's SUBNAME_OWNER_BITMAP literal.
 *
 * ENS record keys (docs/P1-RESEARCH.md; nothing invented):
 *   ENSIP-26  agent-context            free-form context (JSON here): what the agent does, payment preferences
 *   ENSIP-26  agent-endpoint[web]      URL where the agent is reachable
 *   ENSIP-25  agent-registration[<ERC-7930 registry>][<agentId>] = "1"   link to the ERC-8004 registry entry
 *   ENSIP-31  payment-preference       ENSIP-24 DATA record (ERC-7930 entries): native HBAR on Hedera testnet.
 *                                      Written only if the operator holds ROLE_SET_DATA on our resolver.
 * Project keys already used by the ETHOnline build (roles.ts): persona, strategy (juror-writable: profile,
 * strategy). Fleet keys required by the plan: status, generation, parent.
 */
const fs = require('fs');
const path = require('path');
const { ethers } = require('ethers');
const { CONTRACTS_ROOT } = require('../../config/contracts');
const { requireEnv, settings } = require('./config');

const SEPOLIA_CHAIN_ID = 11155111n;
const NYAYA_NAME = 'nyaya.eth';
const NYAYA_LABEL = 'nyaya';
const ETHERSCAN = 'https://sepolia.etherscan.io';
const ENS_DIR = path.join(CONTRACTS_ROOT, 'script/ens');
const SEPOLIA_DEPLOYMENTS = path.join(CONTRACTS_ROOT, 'deployments/sepolia.json');

// --- role bitmaps (roles.ts, RegistryRolesLib / PermissionedResolverLib @ contracts-v2 97a57293) -------------
const adminOf = bit => bit << 128n;
const REGISTRY_ROLES = { SET_SUBREGISTRY: 1n << 20n, SET_RESOLVER: 1n << 24n, CAN_TRANSFER_ADMIN: (1n << 28n) << 128n };
const RESOLVER_ROLES = { SET_TEXT: 1n << 4n, SET_DATA: 1n << 36n };
/** roles.ts ETH_REGISTRAR_GRANTS_OWNER == DeploySepolia.s.sol SUBNAME_OWNER_BITMAP. */
const SUBNAME_OWNER_BITMAP =
  REGISTRY_ROLES.SET_SUBREGISTRY | adminOf(REGISTRY_ROLES.SET_SUBREGISTRY) |
  REGISTRY_ROLES.SET_RESOLVER | adminOf(REGISTRY_ROLES.SET_RESOLVER) |
  REGISTRY_ROLES.CAN_TRANSFER_ADMIN;
if (SUBNAME_OWNER_BITMAP !== 97_409_655_027_181_761_882_228_017_414_928_043_058_140_282_880n) {
  throw new Error('SUBNAME_OWNER_BITMAP does not match DeploySepolia.s.sol; re-check roles.ts');
}
/** roles.ts JUROR_WRITABLE_TEXT_KEYS: the only keys a juror's own key may write. */
const JUROR_WRITABLE_TEXT_KEYS = ['profile', 'strategy'];

// --- ERC-8004 / ENSIP keys (docs/P1-RESEARCH.md) ----------------------------------------------------------------
const ERC8004_IDENTITY_REGISTRY = '0x8004A818BFB912233c491871b3d84c89A494BD9e';
const ERC8004_AGENT_REGISTRY_ID = `eip155:11155111:${ERC8004_IDENTITY_REGISTRY}`;
const ERC8004_ABI = [
  'function register(string agentURI) returns (uint256 agentId)',
  'function setAgentURI(uint256 agentId, string newURI)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function tokenURI(uint256 tokenId) view returns (string)',
  'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)',
];

/** ERC-7930 interoperable address for an EVM address on Sepolia: version 0x0001, chainType 0x0000 (eip155),
 *  chainRefLen 0x03, chainRef 0xaa36a7, addrLen 0x14, address. Layout per docs/P1-RESEARCH.md. */
function erc7930Sepolia(address) {
  return `0x0001000003aa36a714${ethers.getAddress(address).slice(2).toLowerCase()}`;
}
const ENSIP25_REGISTRY = erc7930Sepolia(ERC8004_IDENTITY_REGISTRY);
const KEYS = {
  agentContext: 'agent-context',
  agentEndpointWeb: 'agent-endpoint[web]',
  agentRegistration: agentId => `agent-registration[${ENSIP25_REGISTRY}][${agentId}]`,
  paymentPreference: 'payment-preference',
  persona: 'persona',
  strategy: 'strategy',
  status: 'status',
  generation: 'generation',
  parent: 'parent',
};
/** ENSIP-31 value: one ERC-7930 entry, native asset (addrLen 0) on EVM chain 296 (Hedera testnet). Derived in
 *  docs/P1-RESEARCH.md, not checked against a reference encoder. */
const HBAR_HEDERA_TESTNET_PAYMENT_PREFERENCE = '0x0001000002012800';

function etherscanTx(hash) {
  return hash ? `${ETHERSCAN}/tx/${hash}` : null;
}

function readEnsAbi(name) {
  return JSON.parse(fs.readFileSync(path.join(ENS_DIR, 'abi', `${name}.json`), 'utf8'));
}

/** ENS_ADDRESSES.<name> from ensConfig.ts (its env override honoured), so no ENS address is typed here. */
function ensConfigAddress(name, envName) {
  if (process.env[envName]) return process.env[envName];
  const source = fs.readFileSync(path.join(ENS_DIR, 'ensConfig.ts'), 'utf8');
  const m = source.match(new RegExp(`${name}:\\s*envOrDefault\\("${envName}",\\s*"(0x[0-9a-fA-F]{40})"\\)`));
  if (!m) throw new Error(`Could not find ENS_ADDRESSES.${name} in script/ens/ensConfig.ts`);
  return m[1];
}

function readSepoliaDeployment() {
  if (!fs.existsSync(SEPOLIA_DEPLOYMENTS)) throw new Error(`No ${SEPOLIA_DEPLOYMENTS}`);
  const d = JSON.parse(fs.readFileSync(SEPOLIA_DEPLOYMENTS, 'utf8'));
  const subregistry = d.contracts && d.contracts.UserRegistry;
  const resolver = d.contracts && d.contracts.PermissionedResolver;
  if (!subregistry || !resolver) {
    throw new Error(`${SEPOLIA_DEPLOYMENTS} lacks contracts.UserRegistry / contracts.PermissionedResolver`);
  }
  // nyayaExpiry / nyayaTokenId in that file can be stale (nyaya.eth lapsed once and is re-registered by
  // ensureParentActive), so expiry is always read live from ETHRegistry, never from the file.
  return { subregistry, resolver };
}

let cachedProvider;
let cachedProviderUrl;
/** Sepolia provider. Throws "missing SEPOLIA_RPC_URL" when unset. */
function getSepoliaProvider() {
  const { SEPOLIA_RPC_URL } = requireEnv(['SEPOLIA_RPC_URL'], 'reach Sepolia (ENS, ERC-8004)');
  if (!cachedProvider || cachedProviderUrl !== SEPOLIA_RPC_URL) {
    cachedProvider = new ethers.JsonRpcProvider(SEPOLIA_RPC_URL);
    cachedProviderUrl = SEPOLIA_RPC_URL;
  }
  return cachedProvider;
}

async function assertSepolia(provider) {
  const { chainId } = await provider.getNetwork();
  if (chainId !== SEPOLIA_CHAIN_ID) throw new Error(`SEPOLIA_RPC_URL points at chain ${chainId}, expected Sepolia (11155111)`);
}

/** Operator wallet on Sepolia. Throws naming every missing env var. */
function getSepoliaOperator() {
  const { OPERATOR_PRIVATE_KEY } = requireEnv(['SEPOLIA_RPC_URL', 'OPERATOR_PRIVATE_KEY'], 'sign Sepolia (ENS) transactions as the operator');
  const key = OPERATOR_PRIVATE_KEY.trim().startsWith('0x') ? OPERATOR_PRIVATE_KEY.trim() : `0x${OPERATOR_PRIVATE_KEY.trim()}`;
  return new ethers.Wallet(key, getSepoliaProvider());
}

function contracts(runner) {
  const d = readSepoliaDeployment();
  return {
    d,
    registry: new ethers.Contract(d.subregistry, readEnsAbi('UserRegistryImpl'), runner),
    resolver: new ethers.Contract(d.resolver, readEnsAbi('PermissionedResolverImpl'), runner),
  };
}

function labelOf(ensName) {
  const suffix = `.${NYAYA_NAME}`;
  if (!ensName.endsWith(suffix)) throw new Error(`${ensName} is not under ${NYAYA_NAME}`);
  const label = ensName.slice(0, -suffix.length);
  if (!/^[a-z0-9-]+$/.test(label)) throw new Error(`Invalid juror label "${label}"`);
  return label;
}

/** Sends `data` to `to` from the Sepolia operator with estimated gas (+25%), after a balance check. */
async function sendSepolia(wallet, label, to, data) {
  const provider = wallet.provider;
  await assertSepolia(provider);
  const estimate = await provider.estimateGas({ from: wallet.address, to, data });
  const gasLimit = (estimate * 125n) / 100n;
  const fee = await provider.getFeeData();
  const maxFee = fee.maxFeePerGas ?? fee.gasPrice ?? 0n;
  const balance = await provider.getBalance(wallet.address);
  if (balance < gasLimit * maxFee) {
    throw new Error(`${label}: Sepolia operator ${wallet.address} holds ${ethers.formatEther(balance)} ETH, needs ~${ethers.formatEther(gasLimit * maxFee)} ETH. HUMAN NEEDED: Sepolia faucet.`);
  }
  const tx = await wallet.sendTransaction({ to, data, gasLimit });
  const receipt = await tx.wait();
  if (!receipt || receipt.status !== 1) throw new Error(`${label} reverted on Sepolia: ${tx.hash}`);
  return { hash: tx.hash, receipt };
}

const STATUS = { AVAILABLE: 0, RESERVED: 1, REGISTERED: 2 }; // IRegistry Status (5_createJurorSubnames.ts reads 2 = REGISTERED)
const STATUS_NAMES = ['available', 'reserved', 'registered'];
const DAY = 24n * 60n * 60n;

class EnsParentInactiveError extends Error {
  constructor(message) {
    super(`${message} Run "node backend/scripts/fleet.js ens-recover" first (re-registers/renews nyaya.eth and the juror subnames).`);
    this.name = 'EnsParentInactiveError';
    this.code = 'ens_parent_inactive';
  }
}

function labelId(label) {
  return BigInt(ethers.keccak256(ethers.toUtf8Bytes(label)));
}

function isoFrom(seconds) {
  return seconds ? new Date(Number(seconds) * 1000).toISOString() : null;
}

/** ENSv2 .eth contracts, addresses from ensConfig.ts (env overrides honoured), ABIs from script/ens/abi. */
function ethContracts(runner) {
  const addresses = {
    ethRegistry: ensConfigAddress('ETHRegistry', 'ENS_ETH_REGISTRY'),
    ethRegistrar: ensConfigAddress('ETHRegistrar', 'ENS_ETH_REGISTRAR'),
    mockUsdc: ensConfigAddress('MockUSDC', 'ENS_MOCK_USDC'),
  };
  return {
    addresses,
    ethRegistry: new ethers.Contract(addresses.ethRegistry, readEnsAbi('ETHRegistry'), runner),
    ethRegistrar: new ethers.Contract(addresses.ethRegistrar, readEnsAbi('ETHRegistrar'), runner),
    mockUsdc: new ethers.Contract(addresses.mockUsdc, readEnsAbi('MockUSDC'), runner),
  };
}

async function chainNow(provider) {
  const block = await provider.getBlock('latest');
  return BigInt(block.timestamp);
}

/**
 * Live state of nyaya.eth on the ENSv2 ETHRegistry: registration status, expiry, latest owner, whether the
 * registrar would renew it (grace) or re-register it (available), and whether it points at our subregistry
 * and resolver (deployments/sepolia.json).
 */
async function readParentState(runner = getSepoliaProvider()) {
  const provider = runner.provider || runner;
  await assertSepolia(provider);
  const { addresses, ethRegistry, ethRegistrar } = ethContracts(runner);
  const d = readSepoliaDeployment();
  const [state, isAvailable, isRenewable, graceLeft, subregistry, resolver, now] = await Promise.all([
    ethRegistry.getState(labelId(NYAYA_LABEL)),
    ethRegistrar.isAvailable(NYAYA_LABEL),
    ethRegistrar.isRenewable(NYAYA_LABEL),
    ethRegistrar.getRemainingGracePeriod(NYAYA_LABEL),
    ethRegistry.getSubregistry(NYAYA_LABEL),
    ethRegistry.getResolver(NYAYA_LABEL),
    chainNow(provider),
  ]);
  const status = Number(state.status);
  const expiry = BigInt(state.expiry);
  return {
    name: NYAYA_NAME,
    status: STATUS_NAMES[status] || `unknown(${status})`,
    registered: status === STATUS.REGISTERED && expiry > now,
    expiry: expiry.toString(),
    expiresAt: isoFrom(expiry),
    secondsLeft: Number(expiry - now),
    latestOwner: state.latestOwner,
    tokenId: state.tokenId.toString(),
    isAvailable,
    isRenewable,
    gracePeriodLeftSec: Number(graceLeft),
    subregistry,
    resolver,
    wiredToOurSubregistry: subregistry.toLowerCase() === d.subregistry.toLowerCase(),
    wiredToOurResolver: resolver.toLowerCase() === d.resolver.toLowerCase(),
    ours: { subregistry: d.subregistry, resolver: d.resolver },
    contracts: addresses,
  };
}

/** Live state of `label.nyaya.eth` in our UserRegistry. */
async function labelState(label, runner = getSepoliaProvider()) {
  const provider = runner.provider || runner;
  const { d, registry } = contracts(runner);
  const [state, resolver, now] = await Promise.all([registry.getState(labelId(label)), registry.getResolver(label), chainNow(provider)]);
  const status = Number(state.status);
  const expiry = BigInt(state.expiry);
  return {
    label,
    ensName: `${label}.${NYAYA_NAME}`,
    status: STATUS_NAMES[status] || `unknown(${status})`,
    registered: status === STATUS.REGISTERED && expiry > now,
    expiry: expiry.toString(),
    expiresAt: isoFrom(expiry),
    latestOwner: state.latestOwner,
    tokenId: state.tokenId.toString(),
    resolver,
    resolverIsOurs: resolver.toLowerCase() === d.resolver.toLowerCase(),
  };
}

/**
 * Refuses (EnsParentInactiveError) unless nyaya.eth is registered, unexpired, owned by `operatorAddress` and
 * wired to our subregistry. Called before every Sepolia ENS write. With `label`, also requires that subname to
 * be registered and unexpired.
 */
async function assertParentActive(wallet, label) {
  const parent = await readParentState(wallet);
  if (!parent.registered) {
    throw new EnsParentInactiveError(`${NYAYA_NAME} is not registered on Sepolia (status ${parent.status}, expired ${parent.expiresAt}).`);
  }
  if (parent.latestOwner.toLowerCase() !== wallet.address.toLowerCase()) {
    throw new EnsParentInactiveError(`${NYAYA_NAME} is owned by ${parent.latestOwner}, not the operator ${wallet.address}.`);
  }
  if (!parent.wiredToOurSubregistry) {
    throw new EnsParentInactiveError(`${NYAYA_NAME} points at subregistry ${parent.subregistry}, not ours (${parent.ours.subregistry}).`);
  }
  if (label) {
    const sub = await labelState(label, wallet);
    if (!sub.registered) throw new EnsParentInactiveError(`${sub.ensName} is not registered (status ${sub.status}, expiry ${sub.expiresAt}).`);
  }
  return parent;
}

/** Mints (free MockUSDC) and approves exactly what the registrar will pull. Returns tx hashes. */
async function preparePayment(wallet, amount) {
  const { addresses, mockUsdc } = ethContracts(wallet);
  const txs = {};
  const balance = await mockUsdc.balanceOf(wallet.address);
  if (balance < amount) {
    ({ hash: txs.mockUsdcMint } = await sendSepolia(wallet, 'MockUSDC.mint', addresses.mockUsdc, mockUsdc.interface.encodeFunctionData('mint', [wallet.address, amount - balance])));
  }
  const allowance = await mockUsdc.allowance(wallet.address, addresses.ethRegistrar);
  if (allowance < amount) {
    ({ hash: txs.mockUsdcApprove } = await sendSepolia(wallet, 'MockUSDC.approve', addresses.mockUsdc, mockUsdc.interface.encodeFunctionData('approve', [addresses.ethRegistrar, amount])));
  }
  return txs;
}

/**
 * Makes nyaya.eth usable again, following 1_registerNyaya.ts's registrar flow:
 *   - registered, owned by the operator, enough time left: nothing to do (beyond re-wiring if needed)
 *   - registered but expiring within FLEET_ENS_RENEW_BELOW_DAYS, or in its grace period: ETHRegistrar.renew
 *   - available (expired past grace): commit -> wait MIN_COMMITMENT_AGE -> register, binding our existing
 *     subregistry + resolver from deployments/sepolia.json in the commitment, so no rewiring step is needed
 *   - owned by someone else: throws (never picks another name)
 * Payment: the free-mint MockUSDC the Sepolia rent oracle accepts (same as 1_registerNyaya.ts).
 * Returns { action, txs, parent } where parent is the state read after the change.
 */
async function ensureParentActive({ log = () => {} } = {}) {
  const wallet = getSepoliaOperator();
  const s = settings();
  const { addresses, ethRegistry, ethRegistrar } = ethContracts(wallet);
  const d = readSepoliaDeployment();
  const before = await readParentState(wallet);
  const duration = BigInt(Math.round(s.ensRegisterDays)) * DAY;
  const txs = {};
  let action = 'none';

  if (before.registered && before.latestOwner.toLowerCase() !== wallet.address.toLowerCase()) {
    throw new Error(`${NYAYA_NAME} is registered to ${before.latestOwner}, not the operator ${wallet.address}. Not touching it.`);
  }

  if (before.registered && before.secondsLeft > s.ensRenewBelowDays * 86400) {
    action = 'none';
  } else if (before.registered || before.isRenewable) {
    action = 'renew';
    const price = await ethRegistrar.getRenewPrice(NYAYA_LABEL, duration, addresses.mockUsdc);
    Object.assign(txs, await preparePayment(wallet, price));
    log(`renewing ${NYAYA_NAME} for ${s.ensRegisterDays} days (${price} MockUSDC units)`);
    ({ hash: txs.renew } = await sendSepolia(wallet, `ETHRegistrar.renew(${NYAYA_LABEL})`, addresses.ethRegistrar, ethRegistrar.interface.encodeFunctionData('renew', [NYAYA_LABEL, duration, addresses.mockUsdc, ethers.ZeroHash])));
  } else if (before.isAvailable) {
    action = 're-register';
    const minDuration = await ethRegistrar.MIN_REGISTER_DURATION();
    const regDuration = duration < minDuration ? minDuration : duration;
    const [base, premium] = await ethRegistrar.getRegisterPrice(NYAYA_LABEL, regDuration, addresses.mockUsdc);
    const secret = ethers.hexlify(ethers.randomBytes(32)); // commitment secret; only needed until register below
    const commitment = await ethRegistrar.makeCommitment(NYAYA_LABEL, wallet.address, secret, d.subregistry, d.resolver, regDuration, ethers.ZeroHash);
    log(`committing to re-register ${NYAYA_NAME} (subregistry ${d.subregistry}, resolver ${d.resolver}, ${regDuration / DAY} days)`);
    ({ hash: txs.commit } = await sendSepolia(wallet, `ETHRegistrar.commit(${NYAYA_LABEL})`, addresses.ethRegistrar, ethRegistrar.interface.encodeFunctionData('commit', [commitment])));
    Object.assign(txs, await preparePayment(wallet, base + premium));
    // Wait on chain time, not wall-clock (1_registerNyaya.ts hit CommitmentTooNew doing the latter).
    const committedAt = await ethRegistrar.commitmentAt(commitment);
    const readyAt = committedAt + (await ethRegistrar.MIN_COMMITMENT_AGE());
    for (;;) {
      const now = await chainNow(wallet.provider);
      if (now > readyAt) break;
      const waitSec = Number(readyAt - now) + 3;
      log(`waiting ${waitSec}s for MIN_COMMITMENT_AGE`);
      await new Promise(r => setTimeout(r, waitSec * 1000));
    }
    ({ hash: txs.register } = await sendSepolia(wallet, `ETHRegistrar.register(${NYAYA_LABEL})`, addresses.ethRegistrar, ethRegistrar.interface.encodeFunctionData('register', [NYAYA_LABEL, wallet.address, secret, d.subregistry, d.resolver, regDuration, addresses.mockUsdc, ethers.ZeroHash])));
  } else {
    throw new Error(`${NYAYA_NAME} is neither registered to the operator, renewable, nor available (status ${before.status}). Not touching it.`);
  }

  // Re-wire if a renewal kept an old pointer (re-registration binds both in the commitment).
  const mid = await readParentState(wallet);
  if (mid.registered && !mid.wiredToOurSubregistry) {
    ({ hash: txs.setSubregistry } = await sendSepolia(wallet, 'ETHRegistry.setSubregistry(nyaya)', addresses.ethRegistry, ethRegistry.interface.encodeFunctionData('setSubregistry', [BigInt(mid.tokenId), d.subregistry])));
  }
  if (mid.registered && !mid.wiredToOurResolver) {
    ({ hash: txs.setResolver } = await sendSepolia(wallet, 'ETHRegistry.setResolver(nyaya)', addresses.ethRegistry, ethRegistry.interface.encodeFunctionData('setResolver', [BigInt(mid.tokenId), d.resolver])));
  }
  const parent = await readParentState(wallet);
  if (!parent.registered) throw new Error(`${NYAYA_NAME} still not registered after ${action}: status ${parent.status}`);
  return { action, txs, parent };
}

/**
 * Makes `label.nyaya.eth` registered again with an expiry matching the (live) parent expiry: registers it if
 * it lapsed (port of 5_createJurorSubnames.ts), renews it (UserRegistry.renew, operator holds RENEW at root)
 * if it is registered but would expire before the parent. Never runs while the parent is inactive.
 */
async function ensureJurorSubname(label) {
  const wallet = getSepoliaOperator();
  const parent = await assertParentActive(wallet);
  const { d, registry } = contracts(wallet);
  const parentExpiry = BigInt(parent.expiry);
  const before = await labelState(label, wallet);
  if (before.registered) {
    if (BigInt(before.expiry) >= parentExpiry) return { action: 'none', hash: null, tokenId: before.tokenId, expiry: before.expiry };
    const { hash } = await sendSepolia(wallet, `UserRegistry.renew(${label})`, d.subregistry, registry.interface.encodeFunctionData('renew', [BigInt(before.tokenId), parentExpiry]));
    return { action: 'renew', hash, tokenId: before.tokenId, expiry: parentExpiry.toString() };
  }
  const data = registry.interface.encodeFunctionData('register', [label, wallet.address, ethers.ZeroAddress, d.resolver, SUBNAME_OWNER_BITMAP, parentExpiry]);
  const { hash, receipt } = await sendSepolia(wallet, `register(${label}.${NYAYA_NAME})`, d.subregistry, data);
  let tokenId = null;
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== d.subregistry.toLowerCase()) continue;
    try {
      const parsed = registry.interface.parseLog(log);
      if (parsed && parsed.name === 'LabelRegistered') tokenId = parsed.args.tokenId.toString();
    } catch {
      // another event of this contract
    }
  }
  return { action: before.status === 'available' && before.expiry !== '0' ? 're-register' : 'register', hash, tokenId, expiry: parentExpiry.toString() };
}

/** Kept under the name the plan uses for the script-5 port; same as ensureJurorSubname. */
const createJurorSubname = ensureJurorSubname;

/** Port of 6_configureEac.ts for one juror: grants its key SET_TEXT on exactly "profile" and "strategy". */
async function configureJurorEac(label, jurorAddress, alreadyDone = {}) {
  const wallet = getSepoliaOperator();
  await assertParentActive(wallet, label);
  const { d, resolver } = contracts(wallet);
  const dnsName = ethers.dnsEncode(`${label}.${NYAYA_NAME}`);
  const txs = {};
  for (const key of JUROR_WRITABLE_TEXT_KEYS) {
    if (alreadyDone[key]) {
      txs[key] = alreadyDone[key];
      continue;
    }
    const data = resolver.interface.encodeFunctionData('authorizeTextRoles', [dnsName, key, jurorAddress, true]);
    const { hash } = await sendSepolia(wallet, `authorizeTextRoles(${label}, "${key}")`, d.resolver, data);
    txs[key] = hash;
  }
  return txs;
}


/** Whether the operator may write ENSIP-24 data records (ENSIP-31 payment-preference) on our resolver. */
async function operatorCanSetData(runner) {
  const { resolver } = contracts(runner);
  const operator = runner.address || (await getSepoliaOperator().getAddress());
  return resolver.hasRootRoles(RESOLVER_ROLES.SET_DATA, operator);
}

/**
 * Writes text records (and optionally data records) for `label.nyaya.eth` in ONE multicall tx from the operator.
 * The operator holds SET_TEXT at ROOT_RESOURCE (roles.ts), which covers every key including juror-writable ones.
 */
async function writeRecords(label, { text = {}, data = {} }) {
  const wallet = getSepoliaOperator();
  await assertParentActive(wallet, label);
  const { d, resolver } = contracts(wallet);
  const node = ethers.namehash(`${label}.${NYAYA_NAME}`);
  const calls = [];
  for (const [key, value] of Object.entries(text)) calls.push(resolver.interface.encodeFunctionData('setText', [node, key, String(value)]));
  const dataSkipped = [];
  if (Object.keys(data).length) {
    if (await operatorCanSetData(wallet)) {
      for (const [key, value] of Object.entries(data)) calls.push(resolver.interface.encodeFunctionData('setData', [node, key, value]));
    } else {
      dataSkipped.push(...Object.keys(data).map(key => ({ key, reason: `operator ${wallet.address} lacks ROLE_SET_DATA on PermissionedResolver ${d.resolver} (its root bitmap from DeploySepolia.s.sol has no SET_DATA), so the ENSIP-24 data record was not written` })));
    }
  }
  if (!calls.length) return { hash: null, written: [], dataSkipped };
  const { hash } = await sendSepolia(wallet, `records(${label}.${NYAYA_NAME})`, d.resolver, resolver.interface.encodeFunctionData('multicall', [calls]));
  return { hash, written: [...Object.keys(text), ...Object.keys(data).filter(k => !dataSkipped.some(s => s.key === k))], dataSkipped };
}

async function setStatusRecord(label, status) {
  return writeRecords(label, { text: { [KEYS.status]: status } });
}

/**
 * Reads records the way a client resolves the name through ENSv2: ETHRegistry -> nyaya.eth subregistry ->
 * this label's resolver, then text()/data() on that resolver. Each hop's address is returned so the caller can
 * see it resolved through the registries, not through an address typed in here.
 */
async function readRecords(ensName, textKeys, dataKeys = []) {
  const provider = getSepoliaProvider();
  await assertSepolia(provider);
  const label = labelOf(ensName);
  const ethRegistryAddress = ensConfigAddress('ETHRegistry', 'ENS_ETH_REGISTRY');
  const ethRegistry = new ethers.Contract(ethRegistryAddress, readEnsAbi('ETHRegistry'), provider);
  const subregistry = await ethRegistry.getSubregistry(NYAYA_LABEL);
  if (subregistry === ethers.ZeroAddress) throw new Error(`${NYAYA_NAME} has no subregistry on ETHRegistry ${ethRegistryAddress}`);
  const registry = new ethers.Contract(subregistry, readEnsAbi('UserRegistryImpl'), provider);
  const resolverAddress = await registry.getResolver(label);
  if (resolverAddress === ethers.ZeroAddress) return { ensName, resolves: false, subregistry, resolver: null, text: {}, data: {} };
  const resolver = new ethers.Contract(resolverAddress, readEnsAbi('PermissionedResolverImpl'), provider);
  const node = ethers.namehash(ensName);
  const text = {};
  const values = await Promise.all(textKeys.map(key => resolver.text(node, key)));
  textKeys.forEach((key, i) => { text[key] = values[i]; });
  const data = {};
  const dataValues = await Promise.all(dataKeys.map(key => resolver.data(node, key)));
  dataKeys.forEach((key, i) => { data[key] = dataValues[i] === '0x' ? '' : dataValues[i]; });
  return { ensName, resolves: true, ethRegistry: ethRegistryAddress, subregistry, resolver: resolverAddress, text, data };
}

// --- ERC-8004 -----------------------------------------------------------------------------------------------

/** ERC-8004 registration file (registration-v1) as a base64 data: URI (allowed by the spec for on-chain files). */
function registrationDataUri({ name, description, services, agentId }) {
  const file = {
    type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
    name,
    description,
    services,
    x402Support: true,
    active: true,
    registrations: agentId != null ? [{ agentId: Number(agentId), agentRegistry: ERC8004_AGENT_REGISTRY_ID }] : [],
    supportedTrust: ['reputation'],
  };
  return `data:application/json;base64,${Buffer.from(JSON.stringify(file)).toString('base64')}`;
}

/**
 * Registers an agent in the Sepolia ERC-8004 IdentityRegistry (owner = the operator, which runs the fleet).
 * Predicts the next agentId with a static call so the registration file can carry its own registrations entry,
 * then checks the minted id (Transfer from 0x0) and fixes the URI with setAgentURI if another mint raced in.
 */
async function registerErc8004Agent({ name, description, services }) {
  const wallet = getSepoliaOperator();
  const provider = wallet.provider;
  await assertSepolia(provider);
  if ((await provider.getCode(ERC8004_IDENTITY_REGISTRY)) === '0x') throw new Error(`No ERC-8004 IdentityRegistry code at ${ERC8004_IDENTITY_REGISTRY} on Sepolia`);
  const registry = new ethers.Contract(ERC8004_IDENTITY_REGISTRY, ERC8004_ABI, wallet);
  const predicted = await registry.register.staticCall(registrationDataUri({ name, description, services, agentId: null }));
  const uri = registrationDataUri({ name, description, services, agentId: predicted });
  const { hash, receipt } = await sendSepolia(wallet, `ERC-8004 register(${name})`, ERC8004_IDENTITY_REGISTRY, registry.interface.encodeFunctionData('register', [uri]));
  let agentId = null;
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== ERC8004_IDENTITY_REGISTRY.toLowerCase()) continue;
    try {
      const parsed = registry.interface.parseLog(log);
      if (parsed && parsed.name === 'Transfer' && parsed.args.from === ethers.ZeroAddress) agentId = parsed.args.tokenId;
    } catch {
      // not a Transfer
    }
  }
  if (agentId === null) throw new Error(`ERC-8004 register ${hash} emitted no mint Transfer`);
  let fixUriTx = null;
  if (agentId !== predicted) {
    const fixed = registrationDataUri({ name, description, services, agentId });
    ({ hash: fixUriTx } = await sendSepolia(wallet, `ERC-8004 setAgentURI(${agentId})`, ERC8004_IDENTITY_REGISTRY, registry.interface.encodeFunctionData('setAgentURI', [agentId, fixed])));
  }
  return { agentId: agentId.toString(), hash, fixUriTx, registry: ERC8004_IDENTITY_REGISTRY };
}

module.exports = {
  NYAYA_NAME,
  ETHERSCAN,
  etherscanTx,
  KEYS,
  ENSIP25_REGISTRY,
  ERC8004_IDENTITY_REGISTRY,
  ERC8004_AGENT_REGISTRY_ID,
  HBAR_HEDERA_TESTNET_PAYMENT_PREFERENCE,
  SUBNAME_OWNER_BITMAP,
  JUROR_WRITABLE_TEXT_KEYS,
  erc7930Sepolia,
  labelOf,
  readSepoliaDeployment,
  getSepoliaProvider,
  getSepoliaOperator,
  EnsParentInactiveError,
  readParentState,
  assertParentActive,
  ensureParentActive,
  labelState,
  ensureJurorSubname,
  createJurorSubname,
  configureJurorEac,
  operatorCanSetData,
  writeRecords,
  setStatusRecord,
  readRecords,
  registerErc8004Agent,
  registrationDataUri,
};
