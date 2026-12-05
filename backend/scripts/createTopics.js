/**
 * Creates the Court's two HCS topics on Hedera testnet:
 *   HCS_LEDGER_TOPIC_ID   revenue / cost ledger
 *   HCS_VERDICT_TOPIC_ID  juror verdicts, evidence trails, fleet events
 * The Court key is both admin key and submit key, so only the Court can write to them (anyone can read).
 *
 * Run: cd backend && node scripts/createTopics.js
 * Needs COURT_ACCOUNT_ID / COURT_PRIVATE_KEY in backend/.env. Writes the two new IDs into backend/.env by
 * replacing exactly those two lines (other lines are copied through untouched and never printed).
 * Refuses to overwrite topic IDs that are already set unless FORCE_NEW_TOPICS=1.
 */
const fs = require('fs');
const path = require('path');
const { TopicCreateTransaction } = require('@hashgraph/sdk');
const env = require('../src/config/env');
const { getCourtClient, getCourtHederaKey, getCourtAccountId } = require('../src/services/court/courtSigner');

const ENV_FILE = path.resolve(__dirname, '../.env');

async function createTopic(client, key, memo) {
  const tx = new TopicCreateTransaction()
    .setTopicMemo(memo)
    .setAdminKey(key.publicKey)
    .setSubmitKey(key.publicKey);
  const response = await tx.execute(client);
  const receipt = await response.getReceipt(client);
  if (!receipt.topicId) throw new Error(`TopicCreateTransaction ${response.transactionId.toString()} returned no topic id`);
  return { topicId: receipt.topicId.toString(), txId: response.transactionId.toString() };
}

/** Sets KEY=value in .env: replaces an existing `KEY=` line or appends one. Never reads values out loud. */
function setEnvKey(lines, key, value) {
  const index = lines.findIndex(line => line.startsWith(`${key}=`));
  if (index >= 0) lines[index] = `${key}=${value}`;
  else lines.push(`${key}=${value}`);
}

async function main() {
  if ((env.HCS_LEDGER_TOPIC_ID || env.HCS_VERDICT_TOPIC_ID) && process.env.FORCE_NEW_TOPICS !== '1') {
    throw new Error(
      `Topics already configured (ledger ${env.HCS_LEDGER_TOPIC_ID || '-'}, verdicts ${env.HCS_VERDICT_TOPIC_ID || '-'}). ` +
      'Set FORCE_NEW_TOPICS=1 to create new ones.',
    );
  }
  const client = getCourtClient();
  const key = getCourtHederaKey();
  console.log(`court account   ${getCourtAccountId()}`);

  const ledger = await createTopic(client, key, 'Nyaya Court ledger v1 (revenue/cost, tinybar)');
  console.log(`ledger topic    ${ledger.topicId}   tx ${ledger.txId}`);
  console.log(`                https://hashscan.io/testnet/topic/${ledger.topicId}`);
  const verdicts = await createTopic(client, key, 'Nyaya verdicts v1 (juror verdicts, evidence trails, fleet events)');
  console.log(`verdict topic   ${verdicts.topicId}   tx ${verdicts.txId}`);
  console.log(`                https://hashscan.io/testnet/topic/${verdicts.topicId}`);

  const original = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8') : '';
  const lines = original.split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  setEnvKey(lines, 'HCS_LEDGER_TOPIC_ID', ledger.topicId);
  setEnvKey(lines, 'HCS_VERDICT_TOPIC_ID', verdicts.topicId);
  fs.writeFileSync(ENV_FILE, `${lines.join('\n')}\n`);
  console.log('\nWrote HCS_LEDGER_TOPIC_ID and HCS_VERDICT_TOPIC_ID to backend/.env. Record both in docs/TESTNET-EVIDENCE.md.');
  client.close();
}

main().catch(error => {
  console.error(`createTopics failed: ${error.message}`);
  process.exit(1);
});
