/**
 * Key audit: for every juror in fleet.json, is each private key env var present, and does it derive to the
 * configured address? Returns booleans and DERIVED ADDRESSES only. A key value is never returned, logged or
 * included in an error message.
 */
const { ethers } = require('ethers');
const { readFleet } = require('./store');

function deriveAddress(raw) {
  try {
    const trimmed = String(raw).trim();
    return new ethers.Wallet(trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`).address;
  } catch {
    return null; // malformed key; reported as invalid, the value itself is never echoed
  }
}

function checkKey(envName, expectedAddress) {
  const raw = process.env[envName];
  const present = Boolean(raw && String(raw).trim());
  if (!present) return { env: envName, present: false, valid: false, derivedAddress: null, matches: false };
  const derivedAddress = deriveAddress(raw);
  return {
    env: envName,
    present: true,
    valid: Boolean(derivedAddress),
    derivedAddress,
    matches: Boolean(derivedAddress) && derivedAddress.toLowerCase() === expectedAddress.toLowerCase(),
  };
}

/**
 * @returns {Array<{ id, ensName, status, main, hot, keysAvailable: boolean, problem: string|null }>}
 * `problem` is "keys unavailable: ..." when the juror cannot be operated by this backend.
 */
function auditJurorKeys() {
  return readFleet().jurors.map(entry => {
    const main = checkKey(entry.privateKeyEnv, entry.address);
    const hot = checkKey(entry.hotWalletPrivateKeyEnv, entry.hotWallet);
    const issues = [];
    for (const [label, k, expected] of [['main', main, entry.address], ['hot wallet', hot, entry.hotWallet]]) {
      if (!k.present) issues.push(`${k.env} is empty`);
      else if (!k.valid) issues.push(`${k.env} is not a valid secp256k1 private key`);
      else if (!k.matches) issues.push(`${k.env} derives ${k.derivedAddress}, not the ${label} address ${expected}`);
    }
    return {
      id: entry.id,
      ensName: entry.ensName,
      status: entry.status,
      address: entry.address,
      hotWallet: entry.hotWallet,
      main,
      hot,
      keysAvailable: issues.length === 0,
      problem: issues.length ? `keys unavailable: ${issues.join('; ')}` : null,
    };
  });
}

/** The operator key: present? derived address? (never the key) */
function auditOperatorKey() {
  const raw = process.env.OPERATOR_PRIVATE_KEY;
  const present = Boolean(raw && String(raw).trim());
  const derivedAddress = present ? deriveAddress(raw) : null;
  return { env: 'OPERATOR_PRIVATE_KEY', present, valid: Boolean(derivedAddress), derivedAddress };
}

module.exports = { auditJurorKeys, auditOperatorKey, deriveAddress };
