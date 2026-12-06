/**
 * Fleet manager orchestration (plan P1-1): audit, retire, spawn, ENS recovery and the evolution rules that run
 * after every settled case. Built on the library modules next to it:
 *   config.js  thresholds + env checks      hedera.js  operator wallet, JurorTreasury, live track records
 *   ens.js     Sepolia ENSv2 + ERC-8004      keys.js    key audit (derived addresses only)
 *   store.js   fleet.json + backend/.env
 *
 * Rules (evaluate):
 *   - retire: an ACTIVE juror with at least FLEET_MIN_GRADED graded cases (default 3; falls back to
 *     FLEET_MIN_CASES) whose return over its last FLEET_MIN_GRADED graded cases is below FLEET_RETIRE_RETURN_BPS
 *     (default -2000 = -20%). Return = sum(net) / sum(capital) from the resolver's JurorSettled events for those
 *     cases (capital = stake + x402 spend, the resolver's own definition), read from the full mirror-node history.
 *     If an event is missing, the resolver's cumulative returnBps is used instead and the decision says so.
 *   - promote: a PROBATION juror with at least FLEET_PROBATION_CASES graded cases (default 3) becomes active.
 *     Its ATS share token is NOT issued automatically (the ATS script is a separate operator step); the decision
 *     records that.
 *   - spawn: when a juror is retired, or fewer than FLEET_MIN_ACTIVE (default 3) jurors are active/probation,
 *     spawn ONE mutated child of the best juror (highest live cumulativeReturnBps with >= 1 graded case;
 *     non-retired preferred). A half-finished spawn ('spawning' in fleet.json) is resumed first.
 *   Every applied decision goes to fleet.json `evolutionLog` and, when the Court key + HCS_VERDICT_TOPIC_ID are
 *   set, to the HCS verdict topic (logFleetEvent). An HCS failure is recorded next to the decision, never faked.
 *
 * Secrets: generated keys go only to backend/.env via store.writeSecretsToEnvFile. Nothing here returns, logs
 * or throws a key value.
 */
const crypto = require('crypto');
const { ethers } = require('ethers');
const env = require('../../config/env');
const { PERSONAS, llmPrimaryFor } = require('../../config/jurors');
const { getResolverContract, getShareMarketContract, getTreasuryContract, requireContractAddress } = require('../../config/contracts');
const { FleetNotConfiguredError, settings: baseSettings, value: envValue, requireEnv } = require('./config');
const hedera = require('./hedera');
const ens = require('./ens');
const { auditJurorKeys, auditOperatorKey } = require('./keys');
const store = require('./store');

const ASSIGNABLE = ['active', 'probation'];
const SEPOLIA_PUBLIC_RPC_DEFAULT = 'https://ethereum-sepolia-rpc.publicnode.com';
const FAUCETS = {
  hedera: 'https://portal.hedera.com/faucet',
  sepolia: 'https://ethglobal.com/faucet (or https://www.alchemy.com/faucets/ethereum-sepolia)',
};
/** Tool names the juror agent offers (backend/src/services/jurorAgent.js tool definitions). */
const KNOWN_TOOLS = [
  'search_news', 'get_launch_status', 'get_launch_pad_history', 'get_flight_status',
  'get_weather', 'get_repo_stars', 'get_repo_activity',
];
const noop = () => {};

function settings() {
  const s = baseSettings();
  const minGradedRaw = process.env.FLEET_MIN_GRADED;
  const minEthRaw = process.env.FLEET_ENS_MIN_ETH;
  return {
    ...s,
    minGraded: minGradedRaw !== undefined && minGradedRaw !== '' ? Number(minGradedRaw) : s.minCases,
    // Sepolia ETH the operator must hold before ens-recover / spawn send anything.
    ensMinEth: minEthRaw !== undefined && minEthRaw !== '' ? minEthRaw : '0.01',
  };
}

function nowIso() {
  return new Date().toISOString();
}

function errorMessage(error) {
  return (error && (error.shortMessage || error.reason || error.message)) || String(error);
}

function hashscanAccount(address) {
  return `${hedera.HASHSCAN}/account/${address}`;
}

function etherscanAddress(address) {
  return `${ens.ETHERSCAN}/address/${address}`;
}

// --- serialisation: one write at a time inside this process ------------------------------------------------
let lockChain = Promise.resolve();
function withLock(fn) {
  const run = lockChain.then(fn, fn);
  lockChain = run.catch(noop);
  return run;
}

// --- Sepolia read provider (audit only) ---------------------------------------------------------------------
let publicSepolia;
/** SEPOLIA_RPC_URL when set; otherwise a public RPC, read-only. Writes always require SEPOLIA_RPC_URL. */
function sepoliaReadProvider() {
  if (envValue('SEPOLIA_RPC_URL')) return { provider: ens.getSepoliaProvider(), source: 'SEPOLIA_RPC_URL' };
  const url = envValue('FLEET_PUBLIC_SEPOLIA_RPC') || SEPOLIA_PUBLIC_RPC_DEFAULT;
  if (!publicSepolia || publicSepolia.url !== url) publicSepolia = { url, provider: new ethers.JsonRpcProvider(url) };
  return { provider: publicSepolia.provider, source: `public RPC ${url} (read-only; SEPOLIA_RPC_URL is empty)` };
}

// --- evolution log + HCS ------------------------------------------------------------------------------------
function appendEvolution(record) {
  const fleet = store.readFleet();
  fleet.evolutionLog = [...(fleet.evolutionLog || []), record];
  store.writeFleet(fleet);
  return record;
}

/** Publishes a fleet event to the HCS verdict topic. Returns { sequenceNumber, url } or { error } (never fakes). */
async function publishFleetEvent(event) {
  try {
    const { logFleetEvent } = require('../court/verdictLog');
    const { messageUrl } = require('../court/hcs');
    const r = await logFleetEvent(event);
    return { topicId: r.topicId, sequenceNumber: r.sequenceNumber, consensusTimestamp: r.consensusTimestamp, url: messageUrl(r.topicId, r.sequenceNumber, r.consensusTimestamp) };
  } catch (error) {
    return { error: `HCS fleet event not published: ${errorMessage(error)}` };
  }
}

function findJuror(id) {
  const entry = store.readFleet().jurors.find(j => j.id === id || j.ensName === id);
  if (!entry) throw new Error(`No juror "${id}" in fleet.json (known: ${store.readFleet().jurors.map(j => j.id).join(', ')})`);
  return entry;
}

function pushHistory(entry, to, reason) {
  entry.statusHistory = [...(entry.statusHistory || []), { from: entry.status, to, at: nowIso(), reason: reason || null }];
  entry.status = to;
}

/**
 * Writes the juror's pending ENS `status` record (entry.ensPending.status) on Sepolia and clears it. On failure
 * the pending record stays (ens-recover or a re-run applies it) and the error is returned.
 */
async function flushEnsStatus(id, log = noop) {
  const entry = findJuror(id);
  if (!entry.ensPending || !entry.ensPending.status) return { skipped: 'no pending ENS status' };
  const label = ens.labelOf(entry.ensName);
  try {
    log(`ENS: ${entry.ensName} status = "${entry.ensPending.status}"`);
    const r = await ens.setStatusRecord(label, entry.ensPending.status);
    const statusText = entry.ensPending.status;
    store.updateJuror(entry.id, e => {
      e.txs = { ...(e.txs || {}), [`ensStatus:${statusText.split(':')[0]}`]: r.hash };
      delete e.ensPending;
    });
    return { hash: r.hash, url: ens.etherscanTx(r.hash), status: statusText };
  } catch (error) {
    const message = errorMessage(error);
    store.updateJuror(entry.id, e => { e.ensPending = { ...(e.ensPending || {}), error: message, triedAt: nowIso() }; });
    return { error: message, code: error.code || null };
  }
}

function requireWriteEnv(purpose) {
  return requireEnv(['OPERATOR_PRIVATE_KEY', 'SEPOLIA_RPC_URL'], purpose);
}

// ============================================================================================================
// audit
// ============================================================================================================

/** Pure reads: operator key vs on-chain roles, nyaya.eth state, each juror's keys, balances and subname. */
async function audit() {
  const s = settings();
  const operatorKey = auditOperatorKey();
  const out = { at: nowIso(), operatorKey, hedera: {}, sepolia: {}, jurors: [], attention: [], settings: s };
  const opAddr = operatorKey.derivedAddress ? operatorKey.derivedAddress.toLowerCase() : null;
  const matches = addr => (opAddr && addr ? opAddr === addr.toLowerCase() : null);

  if (!operatorKey.present) out.attention.push('OPERATOR_PRIVATE_KEY is empty in backend/.env: no fleet write (retire, spawn, ens-recover) can run.');
  else if (!operatorKey.valid) out.attention.push('OPERATOR_PRIVATE_KEY is not a valid secp256k1 private key.');

  // Hedera roles + operator balance
  try {
    const resolver = getResolverContract();
    const market = getShareMarketContract();
    const [{ treasuryOperator, resolverOperator }, marketOperator] = await Promise.all([hedera.readOnChainOperators(), market.operator()]);
    const account = await hedera.mirrorAccount(resolverOperator);
    out.hedera = {
      rpc: env.HEDERA_RPC_URL,
      contracts: { NyayaResolver: resolver.target, JurorTreasury: getTreasuryContract().target, JurorShareMarket: market.target },
      roles: {
        resolverOperator: { address: resolverOperator, keyMatches: matches(resolverOperator) },
        treasuryOperator: { address: treasuryOperator, keyMatches: matches(treasuryOperator) },
        shareMarketOperator: { address: marketOperator, keyMatches: matches(marketOperator) },
      },
      operatorAccount: {
        address: resolverOperator,
        accountId: account.accountId,
        balanceHbar: account.balanceTinybar != null ? hedera.tinybarToHbarString(account.balanceTinybar) : null,
        hashscan: hashscanAccount(resolverOperator),
      },
    };
    if (operatorKey.valid && !matches(treasuryOperator)) out.attention.push(`OPERATOR_PRIVATE_KEY derives ${operatorKey.derivedAddress}, but JurorTreasury.operator() is ${treasuryOperator}: spawning (registerJuror) is impossible with this key.`);
    const spawnCost = s.fundMainHbar + s.fundHotHbar + s.fundTreasuryHbar;
    if (account.balanceTinybar != null && BigInt(account.balanceTinybar) < hedera.hbarToTinybar(spawnCost + s.operatorReserveHbar)) {
      out.attention.push(`Operator ${resolverOperator} holds ${out.hedera.operatorAccount.balanceHbar} HBAR; one spawn needs ${spawnCost} + ${s.operatorReserveHbar} reserve. Top up: ${FAUCETS.hedera}`);
    }
  } catch (error) {
    out.hedera.error = errorMessage(error);
  }

  // Sepolia: nyaya.eth + operator ETH
  try {
    const { provider, source } = sepoliaReadProvider();
    const parent = await ens.readParentState(provider);
    const opSepolia = operatorKey.derivedAddress || (out.hedera.roles && out.hedera.roles.resolverOperator.address) || parent.latestOwner;
    const balance = await provider.getBalance(opSepolia);
    out.sepolia = {
      rpc: source,
      parent: { ...parent, ownerMatchesKey: matches(parent.latestOwner) },
      operator: { address: opSepolia, balanceEth: ethers.formatEther(balance), etherscan: etherscanAddress(opSepolia), addressSource: operatorKey.derivedAddress ? 'OPERATOR_PRIVATE_KEY' : 'NyayaResolver.operator() on Hedera (key not set)' },
    };
    if (!parent.registered) out.attention.push(`${parent.name} is NOT registered on Sepolia (status ${parent.status}, expiry ${parent.expiresAt}). Run "node scripts/fleet.js ens-recover".`);
    else if (parent.secondsLeft < s.ensRenewBelowDays * 86400) out.attention.push(`${parent.name} expires ${parent.expiresAt}; run ens-recover to renew.`);
    if (balance < ethers.parseEther(s.ensMinEth)) out.attention.push(`Sepolia operator ${opSepolia} holds ${ethers.formatEther(balance)} ETH (< ${s.ensMinEth}). Faucet: ${FAUCETS.sepolia}`);
    // juror subnames
    out.sepolia.subnames = {};
    for (const j of store.readFleet().jurors) {
      try {
        out.sepolia.subnames[j.id] = await ens.labelState(ens.labelOf(j.ensName), provider);
      } catch (error) {
        out.sepolia.subnames[j.id] = { error: errorMessage(error) };
      }
    }
  } catch (error) {
    out.sepolia.error = errorMessage(error);
  }

  // Jurors: keys + balances + live record
  const keyAudit = auditJurorKeys();
  let records = {};
  try {
    ({ records } = await hedera.readTrackRecords(keyAudit.map(k => k.address)));
  } catch (error) {
    out.trackRecordError = errorMessage(error);
  }
  for (const k of keyAudit) {
    const row = { ...k, balances: {}, onChain: records[k.address.toLowerCase()] || null };
    for (const [label, addr] of [['main', k.address], ['hot', k.hotWallet]]) {
      try {
        const a = await hedera.mirrorAccount(addr);
        row.balances[label] = { accountId: a.accountId, hbar: a.balanceTinybar != null ? hedera.tinybarToHbarString(a.balanceTinybar) : null };
      } catch (error) {
        row.balances[label] = { error: errorMessage(error) };
      }
    }
    if (ASSIGNABLE.includes(k.status) && !k.keysAvailable) {
      out.attention.push(`${k.id} (${k.ensName}) is ${k.status} but ${k.problem}. Retire it ("node scripts/fleet.js retire ${k.id} 'keys unavailable'") and spawn a replacement.`);
    }
    out.jurors.push(row);
  }
  const live = keyAudit.filter(k => ASSIGNABLE.includes(k.status) && k.keysAvailable).length;
  out.operableJurors = live;
  if (live < s.minActive) out.attention.push(`Only ${live} operable active/probation juror(s); the fleet keeps at least ${s.minActive}.`);
  return out;
}

/** The audit with operational detail (env var names, key presence per env) reduced to booleans. */
async function auditPublic() {
  const a = await audit();
  return {
    at: a.at,
    operatorKeyConfigured: a.operatorKey.present && a.operatorKey.valid,
    operatorKeyAddress: a.operatorKey.derivedAddress,
    hedera: a.hedera,
    sepolia: a.sepolia,
    jurors: a.jurors.map(j => ({
      id: j.id,
      ensName: j.ensName,
      status: j.status,
      address: j.address,
      hotWallet: j.hotWallet,
      keysAvailable: j.keysAvailable,
      balances: j.balances,
      onChain: j.onChain,
    })),
    operableJurors: a.operableJurors,
    attention: a.attention.map(msg => msg.replace(/JUROR_[A-Z0-9_]+_PK/g, 'juror key')),
    trackRecordError: a.trackRecordError || null,
  };
}

// ============================================================================================================
// retire / promote
// ============================================================================================================

async function retireInner(jurorId, reason, { caseId = null, metrics = null, log = noop } = {}) {
  if (!reason || !String(reason).trim()) throw new Error('retire needs a reason');
  reason = String(reason).trim();
  const entry = findJuror(jurorId);
  requireWriteEnv(`retire ${entry.id} (its ENS status record is written on Sepolia)`);
  if (entry.status === 'spawning') throw new Error(`${entry.id} is still spawning; finish it with "spawn" before retiring it.`);

  const firstTime = entry.status !== 'retired';
  if (!firstTime && !entry.ensPending) {
    return { juror: entry.id, ensName: entry.ensName, status: 'retired', alreadyRetired: true, reason: entry.retiredReason, errors: [] };
  }
  if (firstTime) {
    store.updateJuror(entry.id, e => {
      pushHistory(e, 'retired', reason);
      e.retiredReason = reason;
      e.retiredAt = nowIso();
      e.ensPending = { status: `retired: ${reason}` };
    });
    log(`fleet.json: ${entry.id} -> retired (${reason}); it gets no new cases, its history and shares stay`);
  }
  const ensResult = await flushEnsStatus(entry.id, log);
  const errors = ensResult.error ? [`ENS status record: ${ensResult.error}`] : [];
  let hcs = null;
  if (firstTime) {
    hcs = await publishFleetEvent({ type: 'retire', juror: entry.address, ensName: entry.ensName, reason, txs: ensResult.hash ? { ensStatus: ensResult.hash } : undefined });
    appendEvolution({ at: nowIso(), type: 'retire', juror: entry.id, ensName: entry.ensName, reason, caseId, metrics, txs: ensResult.hash ? { ensStatus: ensResult.hash } : {}, ensError: ensResult.error || null, hcs });
  }
  return { juror: entry.id, ensName: entry.ensName, status: 'retired', reason, ens: ensResult, hcs, errors };
}

async function promoteInner(jurorId, { caseId = null, metrics = null, log = noop } = {}) {
  const entry = findJuror(jurorId);
  requireWriteEnv(`promote ${entry.id} (its ENS status record is written on Sepolia)`);
  if (entry.status !== 'probation') throw new Error(`${entry.id} is ${entry.status}, not on probation`);
  const reason = `${metrics && metrics.casesGraded} graded cases (probation needs ${settings().probationCases})`;
  store.updateJuror(entry.id, e => {
    pushHistory(e, 'active', reason);
    e.probationEndedAt = nowIso();
    e.ensPending = { status: 'active' };
  });
  log(`fleet.json: ${entry.id} probation -> active`);
  const ensResult = await flushEnsStatus(entry.id, log);
  const shareTokenNote = entry.shareToken ? null : 'no ATS share token yet: issuance (packages/contracts script/ats) is a separate operator step, not run automatically';
  const hcs = await publishFleetEvent({ type: 'probation_end', juror: entry.address, ensName: entry.ensName, reason, txs: ensResult.hash ? { ensStatus: ensResult.hash } : undefined });
  appendEvolution({ at: nowIso(), type: 'promote', juror: entry.id, ensName: entry.ensName, reason, caseId, metrics, shareTokenNote, txs: ensResult.hash ? { ensStatus: ensResult.hash } : {}, ensError: ensResult.error || null, hcs });
  return { juror: entry.id, status: 'active', reason, ens: ensResult, hcs, shareTokenNote, errors: ensResult.error ? [`ENS status record: ${ensResult.error}`] : [] };
}

// ============================================================================================================
// spawn
// ============================================================================================================

function randomUnit() {
  return crypto.randomInt(0, 1_000_000) / 1_000_000;
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Mutates the parent's strategy: evidence budget x[0.75, 1.25], confidence ceiling +-500 bps (6000..9900),
 * preferred tools: maybe drop one (keeps >= 2), maybe add one the parent lacks. Persona and llmPrimary inherited.
 * `override` fields win over the mutation.
 */
function mutateStrategy(parent, override = {}) {
  const p = parent.strategy;
  const budget = BigInt(Math.round(Number(p.evidenceBudgetTinybar) * (0.75 + randomUnit() * 0.5)));
  const evidenceBudgetTinybar = String(budget < 500_000n ? 500_000n : budget > 20_000_000n ? 20_000_000n : budget);
  const confidenceCeilingBps = clamp(p.confidenceCeilingBps + crypto.randomInt(-500, 501), 6000, 9900);
  let tools = p.preferredTools.filter(t => KNOWN_TOOLS.includes(t));
  const dropped = [];
  const added = [];
  if (tools.length > 2 && randomUnit() < 0.5) dropped.push(...tools.splice(crypto.randomInt(0, tools.length), 1));
  const missing = KNOWN_TOOLS.filter(t => !tools.includes(t) && !dropped.includes(t));
  if (missing.length && randomUnit() < 0.6) {
    const t = missing[crypto.randomInt(0, missing.length)];
    tools.push(t);
    added.push(t);
  }
  // llmPrimary (the juror's first-choice free LLM provider) is inherited like the persona; it lands in the
  // ENS "strategy" record with the rest of this object.
  const strategy = { evidenceBudgetTinybar, confidenceCeilingBps, preferredTools: tools, persona: p.persona, llmPrimary: llmPrimaryFor(p), ...override };
  if (!PERSONAS[strategy.persona]) throw new Error(`Unknown persona "${strategy.persona}"`);
  // A persona override without an explicit llmPrimary takes the new persona's default provider.
  if (override.persona && override.persona !== p.persona && !override.llmPrimary) strategy.llmPrimary = PERSONAS[strategy.persona].llmPrimary;
  const mutation = {
    from: parent.id,
    evidenceBudgetTinybar: [p.evidenceBudgetTinybar, strategy.evidenceBudgetTinybar],
    confidenceCeilingBps: [p.confidenceCeilingBps, strategy.confidenceCeilingBps],
    toolsDropped: dropped,
    toolsAdded: added,
    overridden: Object.keys(override),
  };
  return { strategy, mutation };
}

function nextJurorNumber(fleet, used = new Set()) {
  let n = fleet.jurors.length + 1;
  const taken = new Set(fleet.jurors.flatMap(j => [j.id, j.ensName]));
  while (taken.has(`juror-${n}`) || taken.has(`juror-${n}.${ens.NYAYA_NAME}`) || used.has(n)) n++;
  return n;
}

function agentContext(entry) {
  const persona = PERSONAS[entry.strategy.persona];
  return JSON.stringify({
    agent: 'Nyaya juror',
    does: 'Investigates real-world questions the Nyaya court is hired to settle, pays per evidence call over x402, commits-reveals a ruling with a confidence-scaled stake, and is scored against the independently checked outcome.',
    persona: persona.title,
    generation: entry.generation,
    parent: entry.parent,
    status: entry.status,
    hedera: { chainId: 296, juror: entry.address, hotWallet: entry.hotWallet, treasury: safeTreasuryAddress() },
    payment: 'HBAR on Hedera testnet (x402 via Blocky402)',
    trackRecord: 'read live from NyayaResolver on Hedera testnet (returnBps, cumulativeNet, cumulativeCapital)',
    court: env.PUBLIC_API_URL ? `${env.PUBLIC_API_URL}/court/resolve` : null,
  });
}

function safeTreasuryAddress() {
  try {
    return requireContractAddress('JurorTreasury');
  } catch {
    return null;
  }
}

function webEndpoint(entry) {
  return env.PUBLIC_API_URL ? `${env.PUBLIC_API_URL.replace(/\/$/, '')}/jurors/${entry.id}` : null;
}

function stepDone(entry, step) {
  return Boolean(entry.spawnSteps && entry.spawnSteps[step] && entry.spawnSteps[step].done);
}

function markStep(id, step, { tx = null, note = null, extra = {} } = {}) {
  return store.updateJuror(id, e => {
    e.spawnSteps = { ...(e.spawnSteps || {}), [step]: { done: true, at: nowIso(), tx, note } };
    if (tx) e.txs = { ...(e.txs || {}), [step]: tx };
    Object.assign(e, extra);
  });
}

/** Creates the 'spawning' entry (keys -> backend/.env first, then fleet.json). Adopts orphaned keys from a crash. */
function createSpawningEntry(parent, mutationOverride, log) {
  const fleet = store.readFleet();
  const n = nextJurorNumber(fleet);
  const id = `juror-${n}`;
  const mainEnv = `JUROR_${n}_PK`;
  const hotEnv = `JUROR_${n}_HOT_PK`;
  let mainAddress;
  let hotAddress;
  const existingMain = envValue(mainEnv);
  const existingHot = envValue(hotEnv);
  if (existingMain && existingHot) {
    // A previous spawn wrote these keys and crashed before fleet.json was updated: adopt them.
    const { deriveAddress } = require('./keys');
    mainAddress = deriveAddress(existingMain);
    hotAddress = deriveAddress(existingHot);
    if (!mainAddress || !hotAddress) throw new Error(`${mainEnv}/${hotEnv} exist in backend/.env but are not valid keys; fix them by hand.`);
    log(`adopting existing ${mainEnv}/${hotEnv} from backend/.env (main ${mainAddress}, hot ${hotAddress})`);
  } else if (existingMain || existingHot) {
    throw new Error(`Only one of ${mainEnv}/${hotEnv} is set in backend/.env; refusing to guess. Fix by hand.`);
  } else {
    const main = ethers.Wallet.createRandom();
    const hot = ethers.Wallet.createRandom();
    store.writeSecretsToEnvFile({ [mainEnv]: main.privateKey, [hotEnv]: hot.privateKey });
    mainAddress = main.address;
    hotAddress = hot.address;
    log(`generated keys for ${id}: main ${mainAddress}, hot ${hotAddress} (stored only in backend/.env as ${mainEnv}, ${hotEnv})`);
  }
  const { strategy, mutation } = mutateStrategy(parent, mutationOverride);
  const generation = (parent.generation || 0) + 1;
  const entry = {
    id,
    name: `${PERSONAS[strategy.persona].title} · gen ${generation}`,
    ensName: `${id}.${ens.NYAYA_NAME}`,
    address: mainAddress,
    hotWallet: hotAddress,
    privateKeyEnv: mainEnv,
    hotWalletPrivateKeyEnv: hotEnv,
    generation,
    parent: parent.ensName,
    parentId: parent.id,
    status: 'spawning',
    retiredReason: null,
    retiredAt: null,
    shareToken: null,
    erc8004AgentId: null,
    strategy,
    mutation,
    spawnStartedAt: nowIso(),
    spawnSteps: {},
    statusHistory: [{ from: null, to: 'spawning', at: nowIso(), reason: `mutated from ${parent.id}` }],
    txs: {},
  };
  store.addJuror(entry);
  return entry;
}

async function assertSepoliaFunds(wallet, s) {
  const balance = await wallet.provider.getBalance(wallet.address);
  if (balance < ethers.parseEther(s.ensMinEth)) {
    throw new Error(`Sepolia operator ${wallet.address} holds ${ethers.formatEther(balance)} ETH, below FLEET_ENS_MIN_ETH=${s.ensMinEth}. HUMAN NEEDED: fund it from ${FAUCETS.sepolia}.`);
  }
  return balance;
}

async function spawnInner({ parentId = null, mutation = {}, caseId = null, reason = null, log = noop } = {}) {
  const s = settings();
  requireWriteEnv('spawn a juror (Hedera registration + funding, Sepolia ENS subname)');
  const hWallet = hedera.getOperatorWallet();
  const sWallet = ens.getSepoliaOperator();

  // Preflight (reads only), before anything is generated or spent.
  await hedera.assertOperatorControlsTreasury(hWallet);
  const parentState = await ens.readParentState(sWallet);
  if (!parentState.registered || parentState.latestOwner.toLowerCase() !== sWallet.address.toLowerCase()) {
    throw new ens.EnsParentInactiveError(`${ens.NYAYA_NAME} is not registered to the operator on Sepolia (status ${parentState.status}, owner ${parentState.latestOwner}, expiry ${parentState.expiresAt}).`);
  }
  await assertSepoliaFunds(sWallet, s);

  let fleet = store.readFleet();
  let entry = fleet.jurors.find(j => j.status === 'spawning');
  if (entry) {
    log(`resuming unfinished spawn of ${entry.id} (parent ${entry.parentId || entry.parent})${parentId && parentId !== entry.parentId ? `; requested parent ${parentId} ignored until it finishes` : ''}`);
  } else {
    const parent = parentId ? findJuror(parentId) : null;
    if (!parent) throw new Error('spawn needs a parent juror id');
    const needTinybar = hedera.hbarToTinybar(s.fundMainHbar + s.fundHotHbar + s.fundTreasuryHbar + s.operatorReserveHbar);
    const have = await hedera.balanceTinybar(hWallet.address);
    if (have < needTinybar) {
      throw new Error(`Operator ${hWallet.address} holds ${hedera.tinybarToHbarString(have)} HBAR; a spawn needs ${s.fundMainHbar}+${s.fundHotHbar}+${s.fundTreasuryHbar} HBAR and keeps ${s.operatorReserveHbar} in reserve. HUMAN NEEDED: top up from ${FAUCETS.hedera}.`);
    }
    entry = createSpawningEntry(parent, mutation, log);
  }
  const id = entry.id;
  const label = ens.labelOf(entry.ensName);
  const out = { juror: id, ensName: entry.ensName, address: entry.address, hotWallet: entry.hotWallet, parent: entry.parent, strategy: entry.strategy, mutation: entry.mutation, steps: {} };

  // --- Hedera -------------------------------------------------------------------------------------------
  const reserve = hedera.hbarToTinybar(s.operatorReserveHbar);
  async function fundAccount(step, to, hbar) {
    entry = findJuror(id);
    if (stepDone(entry, step)) return;
    const current = await hedera.balanceTinybar(to);
    if (current >= hedera.hbarToTinybar(hbar)) {
      markStep(id, step, { note: `balance already ${hedera.tinybarToHbarString(current)} HBAR` });
      return;
    }
    const have = await hedera.balanceTinybar(hWallet.address);
    if (have - hedera.hbarToTinybar(hbar) < reserve) throw new Error(`${step}: operator would drop below its ${s.operatorReserveHbar} HBAR reserve (has ${hedera.tinybarToHbarString(have)}). HUMAN NEEDED: top up ${hWallet.address} from ${FAUCETS.hedera}.`);
    log(`Hedera: sending ${hbar} HBAR to ${to} (${step})`);
    const tx = await hedera.transferHbar(hWallet, to, hbar, step);
    markStep(id, step, { tx });
    log(`  ${hedera.txUrl(tx)}`);
  }
  await fundAccount('fundMain', entry.address, s.fundMainHbar);
  await fundAccount('fundHot', entry.hotWallet, s.fundHotHbar);

  // The transfer above leaves the hot wallet HOLLOW (no key on the network); x402 payments need a full account.
  entry = findJuror(id);
  if (!stepDone(entry, 'activateHot')) {
    const hotKey = process.env[entry.hotWalletPrivateKeyEnv];
    if (!hotKey) throw new Error(`activateHot: ${entry.hotWalletPrivateKeyEnv} is not set in backend/.env`);
    const r = await hedera.completeHollowAccount(hotKey, hWallet.address, `activateHot(${id})`, entry.hotWallet);
    markStep(id, 'activateHot', { note: r.skipped ? 'account already has its key on the network' : `completed ${r.accountId} (HIP-583) with tx ${r.txId}` });
    if (r.txId) log(`  Hedera: completed hot wallet ${r.accountId} (tx ${r.txId})`);
  }

  entry = findJuror(id);
  if (!stepDone(entry, 'registerJuror')) {
    log(`Hedera: JurorTreasury.registerJuror(${entry.address}, ${entry.hotWallet})`);
    const r = await hedera.registerJuror(hWallet, entry.address, entry.hotWallet);
    markStep(id, 'registerJuror', { tx: r.hash, note: r.skipped ? 'already registered on-chain' : null });
    if (r.hash) log(`  ${hedera.txUrl(r.hash)}`);
  }

  entry = findJuror(id);
  if (!stepDone(entry, 'fundTreasury')) {
    const treasury = getTreasuryContract();
    const bal = await treasury.balanceOf(entry.address);
    if (bal >= hedera.hbarToTinybar(s.fundTreasuryHbar)) {
      markStep(id, 'fundTreasury', { note: `treasury balance already ${hedera.tinybarToHbarString(bal)} HBAR` });
    } else {
      const have = await hedera.balanceTinybar(hWallet.address);
      if (have - hedera.hbarToTinybar(s.fundTreasuryHbar) < reserve) throw new Error(`fundTreasury: operator would drop below its ${s.operatorReserveHbar} HBAR reserve. HUMAN NEEDED: top up ${hWallet.address} from ${FAUCETS.hedera}.`);
      log(`Hedera: JurorTreasury.fund(${entry.address}) with ${s.fundTreasuryHbar} HBAR`);
      const tx = await hedera.fundTreasury(hWallet, entry.address, s.fundTreasuryHbar);
      markStep(id, 'fundTreasury', { tx });
      log(`  ${hedera.txUrl(tx)}`);
    }
  }

  // --- Sepolia ------------------------------------------------------------------------------------------
  entry = findJuror(id);
  if (!stepDone(entry, 'ensSubname')) {
    log(`Sepolia: register ${entry.ensName}`);
    const r = await ens.ensureJurorSubname(label);
    markStep(id, 'ensSubname', { tx: r.hash, note: r.action, extra: { ensTokenId: r.tokenId, ensExpiry: r.expiry } });
    if (r.hash) log(`  ${ens.etherscanTx(r.hash)}`);
  }

  entry = findJuror(id);
  if (!stepDone(entry, 'eac')) {
    log(`Sepolia: EAC — ${entry.address} may write only ${ens.JUROR_WRITABLE_TEXT_KEYS.join(', ')} on ${entry.ensName}`);
    const done = (entry.txs && entry.txs.eac) || {};
    const txs = await ens.configureJurorEac(label, entry.address, done);
    store.updateJuror(id, e => {
      e.txs = { ...(e.txs || {}), eac: txs };
      e.spawnSteps = { ...(e.spawnSteps || {}), eac: { done: true, at: nowIso(), tx: null, note: 'see txs.eac' } };
    });
    for (const h of Object.values(txs)) log(`  ${ens.etherscanTx(h)}`);
  }

  entry = findJuror(id);
  if (!stepDone(entry, 'erc8004')) {
    try {
      log('Sepolia: ERC-8004 IdentityRegistry.register');
      const services = [{ name: 'ENS', endpoint: entry.ensName }];
      if (webEndpoint(entry)) services.push({ name: 'web', endpoint: webEndpoint(entry) });
      const r = await ens.registerErc8004Agent({ name: entry.ensName, description: `Nyaya juror (${entry.name}), generation ${entry.generation}, mutated from ${entry.parent}.`, services });
      markStep(id, 'erc8004', { tx: r.hash, extra: { erc8004AgentId: r.agentId } });
      log(`  agentId ${r.agentId} ${ens.etherscanTx(r.hash)}`);
    } catch (error) {
      // Non-fatal: the juror works without it; the ENSIP-25 record is then simply not written. Surfaced.
      const message = errorMessage(error);
      store.updateJuror(id, e => { e.spawnSteps = { ...(e.spawnSteps || {}), erc8004: { done: false, at: nowIso(), error: message } }; });
      out.steps.erc8004Error = message;
      log(`  ERC-8004 registration failed (continuing without it): ${message}`);
    }
  }

  entry = findJuror(id);
  if (!stepDone(entry, 'ensRecords')) {
    const text = {
      [ens.KEYS.status]: 'probation',
      [ens.KEYS.persona]: PERSONAS[entry.strategy.persona].summary,
      [ens.KEYS.strategy]: JSON.stringify(entry.strategy),
      [ens.KEYS.generation]: String(entry.generation),
      [ens.KEYS.parent]: entry.parent,
      [ens.KEYS.agentContext]: agentContext({ ...entry, status: 'probation' }),
    };
    if (webEndpoint(entry)) text[ens.KEYS.agentEndpointWeb] = webEndpoint(entry);
    if (entry.erc8004AgentId) text[ens.KEYS.agentRegistration(entry.erc8004AgentId)] = '1';
    log(`Sepolia: records on ${entry.ensName} (${Object.keys(text).join(', ')})`);
    const r = await ens.writeRecords(label, { text, data: { [ens.KEYS.paymentPreference]: ens.HBAR_HEDERA_TESTNET_PAYMENT_PREFERENCE } });
    markStep(id, 'ensRecords', { tx: r.hash, note: r.dataSkipped.length ? r.dataSkipped.map(d => d.reason).join('; ') : null });
    if (r.hash) log(`  ${ens.etherscanTx(r.hash)}`);
    if (r.dataSkipped.length) out.steps.dataSkipped = r.dataSkipped;
    if (!webEndpoint(entry)) out.steps.endpointNote = 'PUBLIC_API_URL is empty, so agent-endpoint[web] was not written (no URL is invented)';
  }

  // --- probation ----------------------------------------------------------------------------------------
  entry = store.updateJuror(id, e => {
    pushHistory(e, 'probation', `spawned from ${e.parentId || e.parent}; probation until ${s.probationCases} graded cases`);
    e.spawnedAt = nowIso();
  });
  const txs = { ...entry.txs };
  const hcs = await publishFleetEvent({ type: 'spawn', juror: entry.address, ensName: entry.ensName, reason: reason || `mutated from ${entry.parent}`, txs: flattenTxs(txs) });
  appendEvolution({ at: nowIso(), type: 'spawn', juror: id, ensName: entry.ensName, parent: entry.parent, reason: reason || `mutated from ${entry.parent}`, caseId, mutation: entry.mutation, strategy: entry.strategy, txs, hcs });
  log(`${id} is on probation (no share token until ${s.probationCases} graded cases)`);
  return { ...out, status: 'probation', txs, hcs, erc8004AgentId: entry.erc8004AgentId || null, errors: [] };
}

function flattenTxs(txs) {
  const flat = {};
  for (const [k, v] of Object.entries(txs || {})) {
    if (typeof v === 'string') flat[k] = v;
    else if (v && typeof v === 'object') for (const [k2, v2] of Object.entries(v)) if (typeof v2 === 'string') flat[`${k}.${k2}`] = v2;
  }
  return flat;
}

// ============================================================================================================
// ENS recovery
// ============================================================================================================

async function ensRecoverInner({ includeRetired = false, log = noop } = {}) {
  const s = settings();
  requireWriteEnv('recover nyaya.eth on Sepolia');
  const wallet = ens.getSepoliaOperator();
  await assertSepoliaFunds(wallet, s);
  const parent = await ens.ensureParentActive({ log });
  log(`${ens.NYAYA_NAME}: ${parent.action}; expires ${parent.parent.expiresAt}`);
  for (const [k, h] of Object.entries(parent.txs)) log(`  ${k}: ${ens.etherscanTx(h)}`);

  const results = [];
  const errors = [];
  const fleet = store.readFleet();
  const targets = fleet.jurors.filter(j => ASSIGNABLE.includes(j.status) || (j.status === 'retired' && (includeRetired || j.ensPending)));
  for (const j of targets) {
    const label = ens.labelOf(j.ensName);
    const r = { juror: j.id, ensName: j.ensName, txs: {} };
    try {
      const sub = await ens.ensureJurorSubname(label);
      r.subname = sub.action;
      if (sub.hash) r.txs.subname = sub.hash;
      const priorEac = j.txs && j.txs.eac;
      if (sub.action !== 'none' || !priorEac) {
        r.txs.eac = await ens.configureJurorEac(label, j.address, {});
      }
      const statusText = j.ensPending && j.ensPending.status ? j.ensPending.status : j.status === 'retired' ? `retired: ${j.retiredReason || 'retired'}` : j.status;
      const text = {
        [ens.KEYS.status]: statusText,
        [ens.KEYS.persona]: PERSONAS[j.strategy.persona].summary,
        [ens.KEYS.strategy]: JSON.stringify(j.strategy),
        [ens.KEYS.generation]: String(j.generation),
        [ens.KEYS.agentContext]: agentContext(j),
      };
      if (j.parent) text[ens.KEYS.parent] = j.parent;
      if (webEndpoint(j)) text[ens.KEYS.agentEndpointWeb] = webEndpoint(j);
      if (j.erc8004AgentId) text[ens.KEYS.agentRegistration(j.erc8004AgentId)] = '1';
      const rec = await ens.writeRecords(label, { text, data: { [ens.KEYS.paymentPreference]: ens.HBAR_HEDERA_TESTNET_PAYMENT_PREFERENCE } });
      if (rec.hash) r.txs.records = rec.hash;
      if (rec.dataSkipped.length) r.dataSkipped = rec.dataSkipped;
      store.updateJuror(j.id, e => {
        e.txs = { ...(e.txs || {}), ensRecover: { ...r.txs, at: nowIso() } };
        delete e.ensPending;
      });
      log(`${j.ensName}: subname ${r.subname}; ${Object.keys(r.txs).length} tx group(s)`);
    } catch (error) {
      r.error = errorMessage(error);
      errors.push(`${j.ensName}: ${r.error}`);
      log(`${j.ensName}: FAILED ${r.error}`);
    }
    results.push(r);
  }
  appendEvolution({ at: nowIso(), type: 'ens_recover', reason: `${ens.NYAYA_NAME} ${parent.action}`, txs: { parent: parent.txs, jurors: Object.fromEntries(results.map(r => [r.juror, r.txs])) }, errors });
  return { parent: { action: parent.action, txs: parent.txs, expiresAt: parent.parent.expiresAt }, jurors: results, errors };
}

// ============================================================================================================
// evaluate
// ============================================================================================================

/** sum(net)/sum(capital) over `caseIds` from JurorSettled events; falls back to cumulative returnBps. */
async function windowReturn(address, caseIds, record) {
  const fallback = reason => ({ returnBps: record.cumulativeReturnBps, metric: 'cumulativeReturnBps', note: reason, caseIds });
  if (!caseIds.length) return fallback('no graded cases');
  try {
    const { queryResolverEvents } = require('../../config/resolverLogs');
    const logs = await queryResolverEvents('JurorSettled', { juror: address }); // full history, mirror node
    const byCase = new Map(logs.map(l => [Number(l.args.caseId), l.args]));
    const missing = caseIds.filter(id => !byCase.has(id));
    if (missing.length) return fallback(`JurorSettled for case(s) ${missing.join(', ')} has no JurorSettled event on the mirror node; used the resolver's cumulative returnBps`);
    let net = 0n;
    let capital = 0n;
    for (const id of caseIds) {
      net += BigInt(byCase.get(id).net);
      capital += BigInt(byCase.get(id).capital);
    }
    if (capital === 0n) return fallback('zero capital over the window');
    return { returnBps: Number((net * 10_000n) / capital), metric: `return over last ${caseIds.length} graded cases (JurorSettled net/capital)`, netTinybar: net.toString(), capitalTinybar: capital.toString(), caseIds };
  } catch (error) {
    return fallback(`event read failed (${errorMessage(error)}); used the resolver's cumulative returnBps`);
  }
}

function pickBest(jurors, records, excludeIds) {
  const scored = jurors
    .filter(j => j.status !== 'spawning')
    .map(j => ({ j, r: records[j.address.toLowerCase()] }))
    .filter(x => x.r && x.r.casesGraded >= 1);
  const byReturn = (a, b) => b.r.cumulativeReturnBps - a.r.cumulativeReturnBps;
  const live = scored.filter(x => x.j.status !== 'retired' && !excludeIds.has(x.j.id)).sort(byReturn);
  if (live.length) return { juror: live[0].j, why: `highest live cumulative return among non-retired jurors (${live[0].r.cumulativeReturnBps} bps over ${live[0].r.casesGraded} graded)` };
  const any = scored.sort(byReturn);
  if (any.length) return { juror: any[0].j, why: `highest cumulative return of any juror, retired included (${any[0].r.cumulativeReturnBps} bps over ${any[0].r.casesGraded} graded)` };
  const first = jurors.find(j => j.status !== 'spawning');
  return first ? { juror: first, why: 'no juror has a graded case yet; first juror in fleet order' } : null;
}

/** Reads live track records and returns the decisions the rules produce. No writes. */
async function plan({ caseId = null } = {}) {
  const s = settings();
  const fleet = store.readFleet();
  const { caseCount, records, source } = await hedera.readTrackRecords(fleet.jurors.map(j => j.address));
  const decisions = [];
  const live = fleet.jurors.filter(j => ASSIGNABLE.includes(j.status));
  for (const j of live) {
    const r = records[j.address.toLowerCase()];
    const metrics = { casesGraded: r.casesGraded, casesCorrect: r.casesCorrect, cumulativeReturnBps: r.cumulativeReturnBps };
    if (j.status === 'active') {
      if (r.casesGraded < s.minGraded) {
        decisions.push({ action: 'keep', juror: j.id, reason: `${r.casesGraded} graded case(s), below FLEET_MIN_GRADED=${s.minGraded}`, metrics });
        continue;
      }
      const w = await windowReturn(j.address, r.gradedCaseIds.slice(-s.minGraded), r);
      Object.assign(metrics, { windowReturnBps: w.returnBps, metric: w.metric, metricNote: w.note || null, windowCaseIds: w.caseIds });
      if (w.returnBps < s.retireReturnBps) {
        decisions.push({ action: 'retire', juror: j.id, reason: `return ${w.returnBps} bps (${w.metric}) is below FLEET_RETIRE_RETURN_BPS=${s.retireReturnBps}`, metrics });
      } else {
        decisions.push({ action: 'keep', juror: j.id, reason: `return ${w.returnBps} bps (${w.metric}) >= ${s.retireReturnBps}`, metrics });
      }
    } else if (r.casesGraded >= s.probationCases) {
      decisions.push({ action: 'promote', juror: j.id, reason: `${r.casesGraded} graded cases >= FLEET_PROBATION_CASES=${s.probationCases}`, metrics });
    } else {
      decisions.push({ action: 'keep', juror: j.id, reason: `probation: ${r.casesGraded}/${s.probationCases} graded cases`, metrics });
    }
  }
  const retiring = new Set(decisions.filter(d => d.action === 'retire').map(d => d.juror));
  const assignableAfter = live.length - retiring.size;
  const spawning = fleet.jurors.find(j => j.status === 'spawning');
  if (spawning) {
    decisions.push({ action: 'resume_spawn', juror: spawning.id, reason: `${spawning.id} is still provisioning (spawn started ${spawning.spawnStartedAt || 'earlier'})` });
  } else if (retiring.size > 0 || assignableAfter < s.minActive) {
    const best = pickBest(fleet.jurors, records, retiring);
    const why = retiring.size > 0 ? `replacing retired ${[...retiring].join(', ')}` : `${assignableAfter} active/probation juror(s), below FLEET_MIN_ACTIVE=${s.minActive}`;
    if (best) decisions.push({ action: 'spawn', parentId: best.juror.id, reason: `${why}; parent ${best.juror.id}: ${best.why}` });
    else decisions.push({ action: 'none', reason: `${why}, but no juror exists to mutate from` });
  }
  return { at: nowIso(), caseId, caseCount, source, settings: { retireReturnBps: s.retireReturnBps, minGraded: s.minGraded, probationCases: s.probationCases, minActive: s.minActive }, decisions };
}

async function evaluateInner({ caseId = null, dryRun = false, log = noop } = {}) {
  const p = await plan({ caseId });
  const actions = p.decisions.filter(d => !['keep', 'none'].includes(d.action));
  if (dryRun || actions.length === 0) return { ...p, dryRun, applied: [] };
  try {
    requireWriteEnv(`apply fleet decisions (${actions.map(a => `${a.action} ${a.juror || a.parentId}`).join(', ')})`);
  } catch (error) {
    error.plan = p;
    throw error;
  }
  const applied = [];
  const errors = [];
  for (const d of actions) {
    try {
      let result;
      if (d.action === 'retire') result = await retireInner(d.juror, d.reason, { caseId, metrics: d.metrics, log });
      else if (d.action === 'promote') result = await promoteInner(d.juror, { caseId, metrics: d.metrics, log });
      else if (d.action === 'spawn') result = await spawnInner({ parentId: d.parentId, caseId, reason: d.reason, log });
      else if (d.action === 'resume_spawn') result = await spawnInner({ caseId, reason: d.reason, log });
      applied.push({ decision: d, result });
      if (result && result.errors && result.errors.length) errors.push(...result.errors.map(e => `${d.action} ${d.juror || d.parentId}: ${e}`));
    } catch (error) {
      const message = errorMessage(error);
      applied.push({ decision: d, error: message });
      errors.push(`${d.action} ${d.juror || d.parentId}: ${message}`);
      appendEvolution({ at: nowIso(), type: `${d.action}_failed`, juror: d.juror || null, parentId: d.parentId || null, reason: d.reason, caseId, error: message });
    }
  }
  const result = { ...p, dryRun: false, applied, errors };
  if (errors.length) {
    const err = new Error(`Fleet evaluation hit ${errors.length} error(s): ${errors.join(' | ')}`);
    err.result = result;
    throw err;
  }
  return result;
}

// ============================================================================================================
// public API
// ============================================================================================================

function retire(jurorId, reason, opts) {
  return withLock(() => retireInner(jurorId, reason, opts));
}

function promote(jurorId, opts) {
  return withLock(() => promoteInner(jurorId, opts));
}

function spawn(opts = {}) {
  return withLock(() => spawnInner(opts));
}

function ensRecover(opts = {}) {
  return withLock(() => ensRecoverInner(opts));
}

function evaluate(opts = {}) {
  return withLock(() => evaluateInner(opts));
}

/**
 * Runner hook (runner/lifecycle.js calls it once per settled/cancelled case). Accepts either the case id or
 * { caseId, resolver }. Missing keys -> { skipped, missing, decisions } (never throws for that); real errors
 * (chain reads, reverts, ENS parent inactive) throw.
 */
async function afterSettlement(arg) {
  const caseId = arg && typeof arg === 'object' ? (arg.caseId ?? null) : (arg ?? null);
  const id = caseId === null ? null : String(caseId);
  try {
    const r = await evaluate({ caseId: id });
    return { caseId: id, decisions: r.decisions, applied: r.applied.map(a => ({ action: a.decision.action, juror: a.decision.juror || a.result?.juror || null, ok: !a.error })) };
  } catch (error) {
    if (error instanceof FleetNotConfiguredError) {
      return { skipped: error.message, missing: error.missing, caseId: id, decisions: error.plan ? error.plan.decisions : [] };
    }
    throw error;
  }
}

/** Public view for GET /fleet: every juror (retired included) with its live on-chain track record. */
async function fleetView() {
  const fleet = store.readFleet();
  let records = {};
  let trackRecordError = null;
  let source = null;
  let caseCount = null;
  try {
    ({ records, source, caseCount } = await hedera.readTrackRecords(fleet.jurors.map(j => j.address)));
  } catch (error) {
    trackRecordError = errorMessage(error);
  }
  const s = settings();
  return {
    jurors: fleet.jurors.map(j => {
      const txLinks = {};
      for (const [k, v] of Object.entries(flattenTxs(j.txs))) {
        const sepolia = /^ens|^eac|^erc8004/.test(k);
        txLinks[k] = { hash: v, url: sepolia ? ens.etherscanTx(v) : hedera.txUrl(v), chain: sepolia ? 'sepolia' : 'hedera-testnet' };
      }
      return {
        id: j.id,
        name: j.name,
        ensName: j.ensName,
        status: j.status,
        generation: j.generation,
        parent: j.parent ?? null,
        strategy: j.strategy,
        mutation: j.mutation || null,
        address: j.address,
        hotWallet: j.hotWallet,
        shareToken: j.shareToken ?? null,
        erc8004AgentId: j.erc8004AgentId ?? null,
        retiredReason: j.retiredReason ?? null,
        retiredAt: j.retiredAt ?? null,
        statusHistory: j.statusHistory || [],
        ensPending: j.ensPending ? { status: j.ensPending.status, error: j.ensPending.error || null } : null,
        txs: txLinks,
        hashscan: hashscanAccount(j.address),
        trackRecord: records[j.address.toLowerCase()] || null,
      };
    }),
    caseCount,
    source,
    trackRecordError,
    rules: { retireReturnBps: s.retireReturnBps, minGraded: s.minGraded, probationCases: s.probationCases, minActive: s.minActive },
  };
}

/** GET /fleet/evolution: fleet.json evolutionLog + fleet events read back from the HCS verdict topic. */
async function evolutionView() {
  const { messageUrl } = require('../court/hcs');
  // Entries saved before the HashScan link fix stored /topic/<id>/message/<seq> (a 404); rebuild from the record.
  const log = (store.readFleet().evolutionLog || []).map(e =>
    e.hcs && e.hcs.topicId && e.hcs.sequenceNumber
      ? { ...e, hcs: { ...e.hcs, url: messageUrl(e.hcs.topicId, e.hcs.sequenceNumber, e.hcs.consensusTimestamp) } }
      : e,
  );
  let hcs = null;
  try {
    const { readVerdicts } = require('../court/verdictLog');
    const v = await readVerdicts();
    hcs = { topicId: v.topicId, topicUrl: v.topicUrl, events: v.entries.filter(e => e.type === 'fleet') };
  } catch (error) {
    hcs = { error: errorMessage(error) };
  }
  return { log, hcs };
}

module.exports = {
  settings,
  audit,
  auditPublic,
  plan,
  evaluate,
  retire,
  promote,
  spawn,
  ensRecover,
  afterSettlement,
  fleetView,
  evolutionView,
  mutateStrategy,
  FleetNotConfiguredError,
  FAUCETS,
  KNOWN_TOOLS,
};
