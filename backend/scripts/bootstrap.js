/**
 * One-command Hedera bootstrap for the moment OPERATOR_PRIVATE_KEY lands in backend/.env (AUTOPILOT §6b.1–3).
 * Idempotent: every step checks live state first and skips what is already done.
 *
 *   1. Operator audit: derive the operator address (never the key), look it up on the mirror node, and compare
 *      it with NyayaResolver.operator() and JurorTreasury.operator() on chain.
 *   2. Court account: if COURT_PRIVATE_KEY is empty, generate a fresh ECDSA key, write it to backend/.env FIRST
 *      (so a crash later can't strand funds), then AccountCreateTransaction (ECDSA key + EVM alias) paid by the
 *      operator with COURT_FUND_HBAR (default 50). Writes COURT_ACCOUNT_ID. If both are already set, verifies the
 *      key really controls the account on the mirror node.
 *   3. HCS topics: if HCS_LEDGER_TOPIC_ID / HCS_VERDICT_TOPIC_ID are empty, runs scripts/createTopics.js.
 *
 * Run: cd backend && node scripts/bootstrap.js [--dry-run]
 * Keys are never printed, logged or put in error messages. Only addresses, account ids and tx ids are printed.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { ethers } = require('ethers');
const { Client, PrivateKey, AccountId, AccountCreateTransaction, Hbar } = require('@hashgraph/sdk');
const env = require('../src/config/env');
const { getResolverContract, getTreasuryContract } = require('../src/config/contracts');

const ENV_FILE = path.resolve(__dirname, '../.env');
const HASHSCAN = 'https://hashscan.io/testnet';
const COURT_FUND_HBAR = Number(process.env.COURT_FUND_HBAR || 50);
if (!Number.isFinite(COURT_FUND_HBAR) || COURT_FUND_HBAR <= 0) {
  console.error('bootstrap failed: COURT_FUND_HBAR must be a positive number of HBAR.');
  process.exit(1);
}
const OPERATOR_MIN_REMAINING_HBAR = 20; // AUTOPILOT §6b.4: keep at least 20 HBAR on the operator
const DRY_RUN = process.argv.includes('--dry-run');

function out(s = '') {
  process.stdout.write(`${s}\n`);
}

/** Sets KEY=value in backend/.env, replacing an existing `KEY=` line or appending one. Never echoes values. */
function writeEnvKey(key, value) {
  const original = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8') : '';
  const lines = original.split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  const index = lines.findIndex(line => line.startsWith(`${key}=`));
  if (index >= 0) lines[index] = `${key}=${value}`;
  else lines.push(`${key}=${value}`);
  fs.writeFileSync(ENV_FILE, `${lines.join('\n')}\n`);
}

function hexKey(raw) {
  const t = String(raw).trim();
  return t.startsWith('0x') ? t : `0x${t}`;
}

async function mirror(pathname) {
  const response = await fetch(`${env.HEDERA_MIRROR_NODE}/api/v1/${pathname}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Mirror node ${pathname}: HTTP ${response.status}`);
  return response.json();
}

function hbar(tinybar) {
  return (Number(tinybar) / 1e8).toFixed(4);
}

async function auditOperator() {
  if (!env.OPERATOR_PRIVATE_KEY || !String(env.OPERATOR_PRIVATE_KEY).trim()) {
    throw new Error('OPERATOR_PRIVATE_KEY is empty in backend/.env. Nothing can be signed until it is filled.');
  }
  let address;
  try {
    address = new ethers.Wallet(hexKey(env.OPERATOR_PRIVATE_KEY)).address;
  } catch {
    throw new Error('OPERATOR_PRIVATE_KEY is not a valid secp256k1 private key.');
  }
  const account = await mirror(`accounts/${address}`);
  if (!account) throw new Error(`Operator ${address} has no Hedera testnet account (mirror node 404). Fund it from portal.hedera.com.`);
  const [resolverOperator, treasuryOperator] = await Promise.all([
    getResolverContract().operator(),
    getTreasuryContract().operator(),
  ]);
  const matchesResolver = resolverOperator.toLowerCase() === address.toLowerCase();
  const matchesTreasury = treasuryOperator.toLowerCase() === address.toLowerCase();
  out('1. Operator');
  out(`   address            ${address}`);
  out(`   hedera account     ${account.account}   ${HASHSCAN}/account/${account.account}`);
  out(`   balance            ${hbar(account.balance.balance)} HBAR`);
  out(`   Resolver.operator  ${resolverOperator}  ${matchesResolver ? 'MATCH' : 'MISMATCH'}`);
  out(`   Treasury.operator  ${treasuryOperator}  ${matchesTreasury ? 'MATCH' : 'MISMATCH'}`);
  if (!matchesResolver || !matchesTreasury) {
    out('   ! The operator key does not control the deployed contracts. AUTOPILOT §6b.2 second branch applies');
    out('     (fresh deployment with this operator). The Court account below still works for HCS + x402.');
  }
  return { address, accountId: account.account, balanceTinybar: BigInt(account.balance.balance) };
}

async function ensureCourtAccount(operator) {
  out('\n2. Court account');
  const hasKey = Boolean(env.COURT_PRIVATE_KEY && String(env.COURT_PRIVATE_KEY).trim());
  const hasId = Boolean(env.COURT_ACCOUNT_ID && String(env.COURT_ACCOUNT_ID).trim());

  let courtKey;
  if (hasKey) {
    try {
      courtKey = PrivateKey.fromStringECDSA(String(env.COURT_PRIVATE_KEY).trim().replace(/^0x/, ''));
    } catch {
      throw new Error('COURT_PRIVATE_KEY is set but is not a valid ECDSA private key.');
    }
  }

  if (hasKey && hasId) {
    const account = await mirror(`accounts/${encodeURIComponent(String(env.COURT_ACCOUNT_ID).trim())}`);
    if (!account) throw new Error(`COURT_ACCOUNT_ID ${env.COURT_ACCOUNT_ID} not found on the mirror node.`);
    const onChainKey = String(account.key && account.key.key ? account.key.key : '').toLowerCase();
    if (!onChainKey.endsWith(courtKey.publicKey.toStringRaw().toLowerCase())) {
      throw new Error(`COURT_PRIVATE_KEY does not match the key of ${env.COURT_ACCOUNT_ID} on the mirror node.`);
    }
    out(`   already configured ${account.account}  ${account.evm_address}  ${hbar(account.balance.balance)} HBAR`);
    return account.account;
  }

  // Key present but no id: the account may already exist from an interrupted earlier run.
  if (hasKey && !hasId) {
    const evm = `0x${courtKey.publicKey.toEvmAddress()}`;
    const existing = await mirror(`accounts/${evm}`);
    if (existing) {
      out(`   found existing account for the configured key: ${existing.account} (${evm})`);
      if (!DRY_RUN) writeEnvKey('COURT_ACCOUNT_ID', existing.account);
      return existing.account;
    }
  }

  const needed = BigInt(Math.round((COURT_FUND_HBAR + OPERATOR_MIN_REMAINING_HBAR) * 1e8));
  if (operator.balanceTinybar < needed) {
    throw new Error(
      `Operator has ${hbar(operator.balanceTinybar)} HBAR; creating the Court with ${COURT_FUND_HBAR} HBAR needs ` +
      `${hbar(needed)} (keeps ${OPERATOR_MIN_REMAINING_HBAR} on the operator). Top up ${operator.address} at portal.hedera.com ` +
      'or set COURT_FUND_HBAR lower.',
    );
  }

  if (!courtKey) {
    courtKey = PrivateKey.generateECDSA();
    if (DRY_RUN) {
      out('   [dry-run] would generate a new ECDSA key and write COURT_PRIVATE_KEY to backend/.env');
    } else {
      // Persist the key before any HBAR moves, so a failure after the transfer never strands funds.
      writeEnvKey('COURT_PRIVATE_KEY', `0x${courtKey.toStringRaw()}`);
      out('   generated a new ECDSA key; COURT_PRIVATE_KEY written to backend/.env (value not shown)');
    }
  }
  const evm = `0x${courtKey.publicKey.toEvmAddress()}`;
  out(`   court EVM address  ${evm}`);
  if (DRY_RUN) {
    out(`   [dry-run] would AccountCreateTransaction (ECDSA key + alias) with ${COURT_FUND_HBAR} HBAR from ${operator.accountId}`);
    return null;
  }

  let operatorKey;
  try {
    operatorKey = PrivateKey.fromStringECDSA(String(env.OPERATOR_PRIVATE_KEY).trim().replace(/^0x/, ''));
  } catch {
    throw new Error('OPERATOR_PRIVATE_KEY could not be parsed as an ECDSA key by @hashgraph/sdk.');
  }
  const client = Client.forTestnet().setOperator(AccountId.fromString(operator.accountId), operatorKey);
  try {
    const response = await new AccountCreateTransaction()
      .setECDSAKeyWithAlias(courtKey.publicKey)
      .setInitialBalance(new Hbar(COURT_FUND_HBAR))
      .setAccountMemo('Nyaya Court agent')
      .freezeWith(client)
      .sign(courtKey) // an aliased create must be signed by the alias key too
      .then(tx => tx.execute(client));
    const receipt = await response.getReceipt(client);
    if (!receipt.accountId) throw new Error(`AccountCreateTransaction ${response.transactionId} returned no account id`);
    const accountId = receipt.accountId.toString();
    writeEnvKey('COURT_ACCOUNT_ID', accountId);
    out(`   created            ${accountId}   tx ${response.transactionId.toString()}`);
    out(`                      ${HASHSCAN}/account/${accountId}`);
    out('   COURT_ACCOUNT_ID written to backend/.env. Record it in docs/WALLETS.md + docs/TESTNET-EVIDENCE.md.');
    return accountId;
  } finally {
    client.close();
  }
}

function ensureTopics() {
  out('\n3. HCS topics');
  if (env.HCS_LEDGER_TOPIC_ID && env.HCS_VERDICT_TOPIC_ID) {
    out(`   already configured ledger ${env.HCS_LEDGER_TOPIC_ID}, verdicts ${env.HCS_VERDICT_TOPIC_ID}`);
    return;
  }
  if (env.HCS_LEDGER_TOPIC_ID || env.HCS_VERDICT_TOPIC_ID) {
    throw new Error(
      `Only one topic is configured (ledger ${env.HCS_LEDGER_TOPIC_ID || 'missing'}, verdicts ${env.HCS_VERDICT_TOPIC_ID || 'missing'}). ` +
      'Create a fresh pair with: FORCE_NEW_TOPICS=1 node scripts/createTopics.js',
    );
  }
  if (DRY_RUN) {
    out('   [dry-run] would run scripts/createTopics.js');
    return;
  }
  // A child process so createTopics re-reads backend/.env with the Court id/key just written. dotenv never
  // overrides a variable that already exists (even as an empty string), so drop every .env key from the
  // inherited environment; otherwise the child would see the empty COURT_* values this process loaded at start.
  const childEnv = { ...process.env };
  for (const key of Object.keys(require('dotenv').parse(fs.readFileSync(ENV_FILE)))) delete childEnv[key];
  const run = spawnSync(process.execPath, [path.join(__dirname, 'createTopics.js')], { stdio: 'inherit', cwd: path.resolve(__dirname, '..'), env: childEnv });
  if (run.status !== 0) throw new Error('createTopics.js failed (see output above).');
}

async function main() {
  out(`Nyaya bootstrap${DRY_RUN ? ' (dry run: no transactions, no .env writes)' : ''}\n`);
  const operator = await auditOperator();
  await ensureCourtAccount(operator);
  ensureTopics();
  out('\nNext (AUTOPILOT §6b order):');
  out('   node scripts/fleet.js audit            # which jurors are operable');
  out('   node scripts/fleet.js ens-recover      # nyaya.eth expired on Sepolia: renew + subnames (needs SEPOLIA_RPC_URL)');
  out('   node scripts/fleet.js plan             # retire keyless jurors, spawn replacements');
  out('   restart the backend so the Court + runner pick up the new env');
}

main().catch(error => {
  console.error(`bootstrap failed: ${error.message}`);
  process.exit(1);
});
