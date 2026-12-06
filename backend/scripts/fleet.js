#!/usr/bin/env node
/**
 * Fleet manager CLI (plan P1-1). Prints addresses, decisions and tx links. Never prints a key.
 *
 *   node scripts/fleet.js audit                       operator key vs on-chain roles, nyaya.eth, juror keys/balances
 *   node scripts/fleet.js retire <id> <reason...>     status=retired in fleet.json + ENS status record + HCS event
 *   node scripts/fleet.js spawn <parentId>            new juror mutated from <parentId> (resumes an unfinished spawn)
 *   node scripts/fleet.js ens-recover [--include-retired]   renew / re-register nyaya.eth, then juror subnames
 *   node scripts/fleet.js evaluate [--dry-run]        apply the retire / promote / spawn rules to live track records
 *   node scripts/fleet.js plan                        same as evaluate --dry-run
 *
 * Add --json for machine-readable output.
 */
const fleet = require('../src/services/fleet');

const HASH = /^0x[0-9a-fA-F]{64}$/;
const SEPOLIA_KEYS = /^(ens|eac|erc8004|subname|records|renew|commit|register(?!Juror)|mockUsdc|setSubregistry|setResolver|parent|profile|strategy)/;

function line(s = '') {
  process.stdout.write(`${s}\n`);
}

/** Prints every tx hash found in `obj` with a HashScan or Etherscan link. */
function printTxs(obj, prefix = '', sepoliaHint = false) {
  if (!obj || typeof obj !== 'object') return;
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string' && HASH.test(v)) {
      const sepolia = sepoliaHint || SEPOLIA_KEYS.test(k);
      line(`    ${key}: ${sepolia ? `https://sepolia.etherscan.io/tx/${v}` : `https://hashscan.io/testnet/transaction/${v}`}`);
    } else if (v && typeof v === 'object') {
      printTxs(v, key, sepoliaHint || SEPOLIA_KEYS.test(k));
    }
  }
}

function printAudit(a) {
  line(`Fleet audit ${a.at}`);
  line(`Operator key: ${a.operatorKey.present ? (a.operatorKey.valid ? `set, derives ${a.operatorKey.derivedAddress}` : 'set but INVALID') : 'EMPTY (OPERATOR_PRIVATE_KEY)'}`);
  line('');
  line('Hedera testnet');
  if (a.hedera.error) line(`  ERROR: ${a.hedera.error}`);
  else {
    for (const [role, r] of Object.entries(a.hedera.roles)) {
      line(`  ${role.padEnd(20)} ${r.address}  key matches: ${r.keyMatches === null ? 'unknown (no key)' : r.keyMatches}`);
    }
    const o = a.hedera.operatorAccount;
    line(`  operator account     ${o.accountId || '(none)'}  ${o.balanceHbar} HBAR  ${o.hashscan}`);
  }
  line('');
  line('Sepolia');
  if (a.sepolia.error) line(`  ERROR: ${a.sepolia.error}`);
  else {
    const p = a.sepolia.parent;
    line(`  rpc: ${a.sepolia.rpc}`);
    line(`  ${p.name}: status ${p.status}, registered ${p.registered}, expiry ${p.expiresAt}, latest owner ${p.latestOwner}`);
    line(`    renewable ${p.isRenewable}, available ${p.isAvailable}, wired to our subregistry ${p.wiredToOurSubregistry}, resolver ${p.wiredToOurResolver}`);
    line(`  operator ${a.sepolia.operator.address}: ${a.sepolia.operator.balanceEth} ETH (${a.sepolia.operator.addressSource})`);
  }
  line('');
  line('Jurors');
  for (const j of a.jurors) {
    const sub = a.sepolia.subnames && a.sepolia.subnames[j.id];
    const rec = j.onChain;
    line(`  ${j.id} ${j.ensName} [${j.status}]`);
    line(`    main ${j.address} (${j.balances.main.accountId || '-'}, ${j.balances.main.hbar ?? j.balances.main.error} HBAR)  hot ${j.hotWallet} (${j.balances.hot.hbar ?? j.balances.hot.error} HBAR)`);
    line(`    keys: ${j.keysAvailable ? 'available' : j.problem}`);
    if (rec) line(`    on-chain: registered ${rec.registered}, graded ${rec.casesGraded} (correct ${rec.casesCorrect}), return ${rec.cumulativeReturnBps} bps, treasury ${Number(rec.treasuryBalanceTinybar) / 1e8} HBAR`);
    if (sub) line(`    subname: ${sub.error ? `ERROR ${sub.error}` : `${sub.status}, registered ${sub.registered}, expiry ${sub.expiresAt}`}`);
  }
  if (a.trackRecordError) line(`  track record ERROR: ${a.trackRecordError}`);
  line('');
  line(`Needs attention (${a.attention.length})`);
  for (const m of a.attention) line(`  - ${m}`);
}

function printPlan(r) {
  line(`Evaluation ${r.at}${r.caseId ? ` after case ${r.caseId}` : ''} (caseCount ${r.caseCount}; rules ${JSON.stringify(r.settings)})`);
  for (const d of r.decisions) line(`  ${d.action.padEnd(12)} ${(d.juror || d.parentId || '').padEnd(12)} ${d.reason}`);
  if (r.dryRun) line('  (dry run: nothing applied)');
  for (const a of r.applied || []) {
    line(`  applied ${a.decision.action} ${a.decision.juror || a.decision.parentId}: ${a.error ? `ERROR ${a.error}` : 'ok'}`);
    if (a.result) printTxs(a.result.txs || a.result.ens);
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const json = argv.includes('--json');
  const flags = new Set(argv.filter(a => a.startsWith('--')));
  const args = argv.filter(a => !a.startsWith('--'));
  const cmd = args[0];
  const log = json ? () => {} : m => line(`  · ${m}`);
  const out = r => (json ? line(JSON.stringify(r, null, 2)) : null);

  switch (cmd) {
    case 'audit': {
      const a = await fleet.audit();
      if (json) out(a); else printAudit(a);
      return;
    }
    case 'retire': {
      const [, id, ...reasonParts] = args;
      if (!id || !reasonParts.length) throw new Error('usage: retire <jurorId> <reason...>');
      const r = await fleet.retire(id, reasonParts.join(' '), { log });
      if (json) out(r);
      else {
        line(`${r.juror} (${r.ensName}) is retired: ${r.reason}${r.alreadyRetired ? ' (already retired)' : ''}`);
        if (r.ens && r.ens.url) line(`  ENS status record: ${r.ens.url}`);
        if (r.hcs) line(`  HCS: ${r.hcs.url || r.hcs.error}`);
      }
      if (r.errors && r.errors.length) {
        for (const e of r.errors) line(`  ERROR ${e}`);
        process.exitCode = 1;
      }
      return;
    }
    case 'spawn': {
      const parentId = args[1] || null;
      const r = await fleet.spawn({ parentId, log });
      if (json) out(r);
      else {
        line(`${r.juror} (${r.ensName}) spawned from ${r.parent}: status ${r.status}`);
        line(`  main ${r.address}  https://hashscan.io/testnet/account/${r.address}`);
        line(`  hot  ${r.hotWallet}`);
        line(`  strategy ${JSON.stringify(r.strategy)}`);
        printTxs(r.txs);
        if (r.erc8004AgentId) line(`  ERC-8004 agentId ${r.erc8004AgentId}`);
        if (r.hcs) line(`  HCS: ${r.hcs.url || r.hcs.error}`);
        for (const [k, v] of Object.entries(r.steps || {})) line(`  note ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
      }
      return;
    }
    case 'ens-recover': {
      const r = await fleet.ensRecover({ includeRetired: flags.has('--include-retired'), log });
      if (json) out(r);
      else {
        line(`nyaya.eth: ${r.parent.action}, expires ${r.parent.expiresAt}`);
        printTxs(r.parent.txs, 'parent', true);
        for (const j of r.jurors) {
          line(`  ${j.ensName}: ${j.error ? `ERROR ${j.error}` : `subname ${j.subname}`}`);
          printTxs(j.txs, '', true);
        }
      }
      if (r.errors.length) process.exitCode = 1;
      return;
    }
    case 'plan':
    case 'evaluate': {
      const dryRun = cmd === 'plan' || flags.has('--dry-run');
      try {
        const r = await fleet.evaluate({ dryRun, log });
        if (json) out(r); else printPlan(r);
      } catch (error) {
        if (error.plan) printPlan({ ...error.plan, dryRun: true });
        if (error.result) printPlan(error.result);
        throw error;
      }
      return;
    }
    default:
      line('usage: node scripts/fleet.js audit | retire <id> <reason> | spawn <parentId> | ens-recover [--include-retired] | evaluate [--dry-run] | plan  [--json]');
      process.exitCode = cmd ? 1 : 0;
  }
}

main()
  .then(() => setTimeout(() => process.exit(process.exitCode || 0), 50))
  .catch(error => {
    process.stderr.write(`ERROR: ${error.message}\n`);
    process.exit(1);
  });
