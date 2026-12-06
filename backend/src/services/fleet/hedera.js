/**
 * Hedera side of the fleet: the live track record of every juror (read from NyayaResolver / JurorTreasury /
 * JurorShareMarket, never from constants) and the operator transactions a spawn needs (fund a new juror's
 * accounts, register it in JurorTreasury, deposit into its treasury balance).
 *
 * Units: over Hashio, msg.value is WEIBAR (1 tinybar = 1e10 weibar); balances from eth_getBalance are weibar;
 * contract views return tinybar.
 */
const { ethers } = require('ethers');
const env = require('../../config/env');
const {
  getProvider,
  getResolverContract,
  getTreasuryContract,
  getShareMarketContract,
  readAbi,
  assertFunctionsExist,
  requireContractAddress,
} = require('../../config/contracts');
const { requireEnv } = require('./config');

const WEIBAR_PER_TINYBAR = 10_000_000_000n;
const TINYBAR_PER_HBAR = 100_000_000n;
const HASHSCAN = 'https://hashscan.io/testnet';

function hbarToTinybar(hbar) {
  // Accepts decimals (e.g. 0.5) without float drift beyond 1 tinybar.
  return BigInt(Math.round(Number(hbar) * Number(TINYBAR_PER_HBAR)));
}

function tinybarToHbarString(tinybar) {
  const t = BigInt(tinybar);
  const sign = t < 0n ? '-' : '';
  const abs = t < 0n ? -t : t;
  const whole = abs / TINYBAR_PER_HBAR;
  const frac = (abs % TINYBAR_PER_HBAR).toString().padStart(8, '0').replace(/0+$/, '');
  return `${sign}${whole}${frac ? `.${frac}` : ''}`;
}

function txUrl(hash) {
  return hash ? `${HASHSCAN}/transaction/${hash}` : null;
}

function normalizeKey(raw) {
  const trimmed = String(raw).trim();
  return trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`;
}

/** The operator's ethers Wallet on Hashio. Throws "missing OPERATOR_PRIVATE_KEY" when unset. */
function getOperatorWallet() {
  const { OPERATOR_PRIVATE_KEY } = requireEnv(['OPERATOR_PRIVATE_KEY'], 'sign Hedera transactions as the operator');
  return new ethers.Wallet(normalizeKey(OPERATOR_PRIVATE_KEY), getProvider());
}

/** On-chain operator addresses (the accounts allowed to registerJuror / submitOutcome). */
async function readOnChainOperators() {
  const [treasuryOperator, resolverOperator] = await Promise.all([
    getTreasuryContract().operator(),
    getResolverContract().operator(),
  ]);
  return { treasuryOperator, resolverOperator };
}

/** Throws unless OPERATOR_PRIVATE_KEY derives to JurorTreasury.operator() (the only account that can register). */
async function assertOperatorControlsTreasury(wallet) {
  const { treasuryOperator } = await readOnChainOperators();
  if (treasuryOperator.toLowerCase() !== wallet.address.toLowerCase()) {
    throw new Error(
      `OPERATOR_PRIVATE_KEY derives ${wallet.address}, but JurorTreasury.operator() is ${treasuryOperator}. ` +
      'Only that account can registerJuror; a redeploy (AUTOPILOT §6b.2, second branch) would be needed.',
    );
  }
}

async function mirrorAccount(evmAddress) {
  const response = await fetch(`${env.HEDERA_MIRROR_NODE}/api/v1/accounts/${evmAddress}`);
  if (response.status === 404) return { exists: false, accountId: null, balanceTinybar: '0' };
  if (!response.ok) throw new Error(`Mirror node account ${evmAddress}: HTTP ${response.status}`);
  const body = await response.json();
  return {
    exists: true,
    accountId: body.account || null,
    balanceTinybar: body.balance && body.balance.balance !== undefined ? String(body.balance.balance) : null,
  };
}

async function pLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

const RULING_NONE = 0n;

/**
 * The live track record of each address, scanned case by case over NyayaResolver (1..caseCount), so it does
 * not depend on an eth_getLogs window. A case is "graded" for a juror when it is settled, not cancelled, and
 * the juror committed. Correct = revealed and ruling == outcome. Return figures are the resolver's own
 * returnBps / cumulativeNet / cumulativeCapital (what the share market prices off).
 */
async function readTrackRecords(addresses) {
  const resolver = getResolverContract();
  const treasury = getTreasuryContract();
  const market = getShareMarketContract();
  assertFunctionsExist(readAbi('NyayaResolver'), ['caseCount', 'cases', 'commitments', 'returnBps', 'cumulativeNet', 'cumulativeCapital'], 'NyayaResolver');
  assertFunctionsExist(readAbi('JurorTreasury'), ['balanceOf', 'hotWalletOf'], 'JurorTreasury');

  const caseCount = Number(await resolver.caseCount());
  const caseIds = Array.from({ length: caseCount }, (_, i) => i + 1);
  const cases = await pLimit(caseIds, 6, async id => {
    const c = await resolver.cases(id);
    return { id, settled: c.settled, cancelled: c.cancelled, outcome: c.outcome };
  });
  const gradable = cases.filter(c => c.settled && !c.cancelled && c.outcome !== RULING_NONE);

  const records = {};
  await pLimit(addresses, 3, async address => {
    const [returnBps, cumulativeNet, cumulativeCapital, treasuryBalance, hotWalletOnChain, shareToken] = await Promise.all([
      resolver.returnBps(address),
      resolver.cumulativeNet(address),
      resolver.cumulativeCapital(address),
      treasury.balanceOf(address),
      treasury.hotWalletOf(address),
      market.shareToken(address),
    ]);
    const graded = [];
    await pLimit(gradable, 6, async c => {
      const commitment = await resolver.commitments(c.id, address);
      if (commitment.hash === ethers.ZeroHash) return;
      graded.push({
        caseId: c.id,
        correct: commitment.revealed && commitment.ruling === c.outcome,
        revealed: commitment.revealed,
        stakeTinybar: commitment.stake.toString(),
      });
    });
    graded.sort((a, b) => a.caseId - b.caseId);
    records[address.toLowerCase()] = {
      address,
      registered: hotWalletOnChain !== ethers.ZeroAddress,
      hotWalletOnChain: hotWalletOnChain === ethers.ZeroAddress ? null : hotWalletOnChain,
      casesGraded: graded.length,
      casesCorrect: graded.filter(g => g.correct).length,
      gradedCaseIds: graded.map(g => g.caseId),
      cumulativeReturnBps: Number(returnBps),
      cumulativeNetTinybar: cumulativeNet.toString(),
      cumulativeCapitalTinybar: cumulativeCapital.toString(),
      treasuryBalanceTinybar: treasuryBalance.toString(),
      shareToken: shareToken === ethers.ZeroAddress ? null : shareToken,
    };
  });
  return { caseCount, records, source: { resolver: resolver.target, treasury: treasury.target, chainId: 296 } };
}

async function sendAndWait(label, sendFn) {
  const tx = await sendFn();
  const receipt = await tx.wait();
  if (!receipt || receipt.status !== 1) throw new Error(`${label} reverted on Hedera: ${tx.hash}`);
  return tx.hash;
}

/** Plain HBAR transfer from the operator. Sending to a fresh EVM address auto-creates its Hedera account. */
async function transferHbar(wallet, to, hbar, label) {
  const value = hbarToTinybar(hbar) * WEIBAR_PER_TINYBAR;
  if (value <= 0n) throw new Error(`${label}: amount must be positive`);
  return sendAndWait(label, () => wallet.sendTransaction({ to, value }));
}

function treasuryAs(wallet) {
  const abi = readAbi('JurorTreasury');
  assertFunctionsExist(abi, ['registerJuror', 'fund', 'hotWalletOf', 'operator'], 'JurorTreasury');
  return new ethers.Contract(requireContractAddress('JurorTreasury'), abi, wallet);
}

/** JurorTreasury.registerJuror(juror, hotWallet) as the operator. Idempotent: skips if already registered. */
async function registerJuror(wallet, jurorAddress, hotWallet) {
  const treasury = treasuryAs(wallet);
  const existing = await treasury.hotWalletOf(jurorAddress);
  if (existing !== ethers.ZeroAddress) {
    if (existing.toLowerCase() !== hotWallet.toLowerCase()) {
      throw new Error(`${jurorAddress} is already registered with hot wallet ${existing}, not ${hotWallet}.`);
    }
    return { skipped: true, hash: null };
  }
  const hash = await sendAndWait(`registerJuror(${jurorAddress})`, () => treasury.registerJuror(jurorAddress, hotWallet, { gasLimit: 200_000n }));
  return { skipped: false, hash };
}

/** JurorTreasury.fund(juror) with `hbar` from the operator. */
async function fundTreasury(wallet, jurorAddress, hbar) {
  const treasury = treasuryAs(wallet);
  const value = hbarToTinybar(hbar) * WEIBAR_PER_TINYBAR;
  return sendAndWait(`fund(${jurorAddress})`, () => treasury.fund(jurorAddress, { value, gasLimit: 200_000n }));
}

/**
 * A plain EVM transfer to a fresh address creates a HOLLOW Hedera account: it has an alias but no key on the
 * network, so it cannot sign Hedera-native transactions such as the x402 exact-scheme transfer the facilitator
 * submits (every evidence call fails with a 402). HIP-583: the account is completed the first time it pays for
 * a transaction signed with its ECDSA key. This sends 1 tinybar from the account to the operator to do that.
 * Idempotent: returns { skipped: true } when the mirror node already shows a key. Never logs the key.
 */
async function completeHollowAccount(privateKeyHex, operatorEvmAddress, label, expectedAddress = null) {
  const { Client, PrivateKey, AccountId, TransferTransaction, Hbar } = require('@hashgraph/sdk');
  let key;
  try {
    key = PrivateKey.fromStringECDSA(String(privateKeyHex).trim().replace(/^0x/, ''));
  } catch {
    throw new Error(`${label}: key is not a valid ECDSA key`);
  }
  const evm = `0x${key.publicKey.toEvmAddress()}`;
  if (expectedAddress && evm.toLowerCase() !== String(expectedAddress).toLowerCase()) {
    throw new Error(`${label}: key derives ${evm}, expected ${expectedAddress}`);
  }
  // Mirror lookup with a timeout; 404 / 429 / 5xx / network errors are retried (the mirror lags consensus).
  async function lookup(address, what) {
    let lastProblem = 'not found';
    for (let i = 0; i < 15; i++) {
      try {
        const res = await fetch(`${env.HEDERA_MIRROR_NODE}/api/v1/accounts/${address}`, { signal: AbortSignal.timeout(10_000) });
        if (res.ok) return res.json();
        if (res.status !== 404 && res.status !== 429 && res.status < 500) throw new Error(`${label}: mirror node HTTP ${res.status} for ${what}`);
        lastProblem = res.status === 404 ? 'not found' : `HTTP ${res.status}`;
      } catch (error) {
        if (error.message.startsWith(label)) throw error;
        lastProblem = error.name === 'TimeoutError' ? 'timeout' : error.message;
      }
      await new Promise(r => setTimeout(r, 2000));
    }
    throw new Error(`${label}: ${what} ${address} unavailable on the mirror node (${lastProblem})${lastProblem === 'not found' ? '; fund it first' : ''}`);
  }
  const account = await lookup(evm, 'account');
  if (account.key) return { skipped: true, accountId: account.account, txId: null };
  const operator = await lookup(operatorEvmAddress, 'operator');
  const client = Client.forTestnet().setOperator(AccountId.fromString(account.account), key);
  try {
    const response = await new TransferTransaction()
      .addHbarTransfer(account.account, Hbar.fromTinybars(-1))
      .addHbarTransfer(operator.account, Hbar.fromTinybars(1))
      .execute(client);
    await response.getReceipt(client); // throws ReceiptStatusError on anything but SUCCESS
    return { skipped: false, accountId: account.account, txId: response.transactionId.toString() };
  } finally {
    client.close();
  }
}

async function balanceTinybar(address) {
  const wei = await getProvider().getBalance(address);
  return wei / WEIBAR_PER_TINYBAR;
}

module.exports = {
  completeHollowAccount,
  HASHSCAN,
  txUrl,
  hbarToTinybar,
  tinybarToHbarString,
  getOperatorWallet,
  readOnChainOperators,
  assertOperatorControlsTreasury,
  mirrorAccount,
  readTrackRecords,
  transferHbar,
  registerJuror,
  fundTreasury,
  balanceTinybar,
};
