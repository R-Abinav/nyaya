/**
 * The Court agent's own Hedera identity: one ECDSA key that is both
 *  - an ethers Wallet over the Hashio JSON-RPC relay (EVM calls: NyayaResolver.openCase), and
 *  - an @hashgraph/sdk Client operator (native HCS topic messages).
 * Both come from COURT_ACCOUNT_ID / COURT_PRIVATE_KEY in backend/.env. Nothing here ever logs the key.
 */
const { ethers } = require('ethers');
const { Client, PrivateKey, AccountId } = require('@hashgraph/sdk');
const env = require('../../config/env');
const { getProvider } = require('../../config/contracts');

class CourtNotConfiguredError extends Error {
  constructor(missing) {
    super(`The Court is not configured: missing ${missing.join(', ')} in backend/.env.`);
    this.name = 'CourtNotConfiguredError';
    this.code = 'court_not_configured';
    this.missing = missing;
  }
}

/** Throws CourtNotConfiguredError listing every missing env name (names only, never values). */
function requireCourtEnv(extra = []) {
  const names = ['COURT_ACCOUNT_ID', 'COURT_PRIVATE_KEY', ...extra];
  const missing = names.filter(name => !env[name]);
  if (missing.length) throw new CourtNotConfiguredError(missing);
}

function normalizeHexKey(raw) {
  const trimmed = String(raw).trim();
  return trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`;
}

let cachedWallet;
let cachedClient;
let cachedHederaKey;

function getCourtHederaKey() {
  requireCourtEnv();
  if (!cachedHederaKey) {
    try {
      cachedHederaKey = PrivateKey.fromStringECDSA(String(env.COURT_PRIVATE_KEY).trim().replace(/^0x/, ''));
    } catch (error) {
      throw new Error(`COURT_PRIVATE_KEY is not a valid ECDSA (secp256k1) private key: ${error.message}`);
    }
  }
  return cachedHederaKey;
}

/** ethers Wallet for the Court, connected to Hashio. */
function getCourtWallet() {
  requireCourtEnv();
  if (!cachedWallet) cachedWallet = new ethers.Wallet(normalizeHexKey(env.COURT_PRIVATE_KEY), getProvider());
  return cachedWallet;
}

/** @hashgraph/sdk testnet client with the Court as operator (pays HCS fees). */
function getCourtClient() {
  requireCourtEnv();
  if (!cachedClient) {
    let accountId;
    try {
      accountId = AccountId.fromString(String(env.COURT_ACCOUNT_ID).trim());
    } catch (error) {
      throw new Error(`COURT_ACCOUNT_ID must be a Hedera "0.0.x" account id: ${error.message}`);
    }
    cachedClient = Client.forTestnet().setOperator(accountId, getCourtHederaKey());
  }
  return cachedClient;
}

function getCourtAccountId() {
  requireCourtEnv();
  return String(env.COURT_ACCOUNT_ID).trim();
}

function getCourtEvmAddress() {
  return getCourtWallet().address;
}

/**
 * The Court's live HBAR balance in tinybar (string), read from the public mirror node. The mirror node
 * lags consensus by a few seconds, which is fine for pricing decisions.
 */
async function getBalance() {
  const accountId = getCourtAccountId();
  const response = await fetch(`${env.HEDERA_MIRROR_NODE}/api/v1/accounts/${encodeURIComponent(accountId)}`);
  if (!response.ok) throw new Error(`Mirror node account lookup for ${accountId} failed: HTTP ${response.status}`);
  const body = await response.json();
  if (!body.balance || body.balance.balance === undefined) throw new Error(`Mirror node returned no balance for ${accountId}`);
  return {
    accountId,
    evmAddress: body.evm_address || null,
    balanceTinybar: String(body.balance.balance),
    asOf: body.balance.timestamp || null,
  };
}

/**
 * Checks the configured key really controls COURT_ACCOUNT_ID (mirror node public key == derived key),
 * so a mismatched pair fails loudly at boot instead of on the first paid request.
 */
async function verifyKeyMatchesAccount() {
  const accountId = getCourtAccountId();
  const response = await fetch(`${env.HEDERA_MIRROR_NODE}/api/v1/accounts/${encodeURIComponent(accountId)}`);
  if (!response.ok) throw new Error(`Mirror node account lookup for ${accountId} failed: HTTP ${response.status}`);
  const body = await response.json();
  const derived = getCourtHederaKey().publicKey.toStringRaw().toLowerCase();
  const onChain = String(body.key && body.key.key ? body.key.key : '').toLowerCase();
  if (!onChain.endsWith(derived)) {
    throw new Error(`COURT_PRIVATE_KEY does not match the key of ${accountId} on the mirror node.`);
  }
  const evm = String(body.evm_address || '').toLowerCase();
  if (evm && evm !== getCourtEvmAddress().toLowerCase()) {
    throw new Error(`COURT_PRIVATE_KEY derives ${getCourtEvmAddress()}, but ${accountId}'s EVM address is ${body.evm_address}.`);
  }
  return { accountId, evmAddress: getCourtEvmAddress() };
}

module.exports = {
  CourtNotConfiguredError,
  requireCourtEnv,
  getCourtWallet,
  getCourtClient,
  getCourtHederaKey,
  getCourtAccountId,
  getCourtEvmAddress,
  getBalance,
  verifyKeyMatchesAccount,
};
