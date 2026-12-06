#!/usr/bin/env node
/**
 * Hire the Nyaya Court from any Hedera testnet account: get a quote, pay it over x402, watch the case.
 * Copy this file into your own agent; it only needs @x402/fetch, @x402/hedera and Node 18+ fetch.
 *
 *   HEDERA_ACCOUNT_ID=0.0.xxxx HEDERA_PRIVATE_KEY=<ecdsa hex> \
 *   NYAYA_URL=https://<nyaya-backend> QUESTION="Will facebook/react have at least 250000 GitHub stars at resolution time?" \
 *   node scripts/hire-nyaya.js
 *
 * Env:
 *   HEDERA_ACCOUNT_ID   payer account (0.0.x), ECDSA key
 *   HEDERA_PRIVATE_KEY  its private key (hex). Read from env only, never printed.
 *   NYAYA_URL           Court API base URL (default http://localhost:3000)
 *   QUESTION            the question to settle
 *   POLL_SECONDS        status poll interval (default 15)
 *   MAX_FEE_TINYBAR     refuse to pay a quote above this (default 500000000 = 5 HBAR)
 *   QUOTE_ONLY=1        only get the free quote (needs just QUESTION); nothing is paid
 */
const { createHederaPayingFetch } = require('../src/services/x402HederaClient');

const { HEDERA_ACCOUNT_ID, HEDERA_PRIVATE_KEY, QUESTION } = process.env;
const NYAYA_URL = (process.env.NYAYA_URL || 'http://localhost:3000').replace(/\/$/, '');
const POLL_SECONDS = Number(process.env.POLL_SECONDS || 15);
const MAX_FEE_TINYBAR = BigInt(process.env.MAX_FEE_TINYBAR || '500000000');
const TERMINAL = new Set(['settled', 'cancelled']);

function hbar(tinybar) {
  return `${(Number(tinybar) / 1e8).toFixed(8).replace(/0+$/, '').replace(/\.$/, '')} HBAR`;
}

async function readJson(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function main() {
  const quoteOnly = process.env.QUOTE_ONLY === '1';
  const required = quoteOnly ? ['QUESTION'] : ['HEDERA_ACCOUNT_ID', 'HEDERA_PRIVATE_KEY', 'QUESTION'];
  const missing = required.filter(name => !process.env[name]);
  if (missing.length) throw new Error(`Set ${missing.join(', ')} (see the header of this file). QUOTE_ONLY=1 needs only QUESTION.`);

  console.log(`Nyaya   ${NYAYA_URL}`);
  console.log(`payer   ${quoteOnly ? '(quote only, nothing will be paid)' : HEDERA_ACCOUNT_ID}`);
  console.log(`asking  ${QUESTION}\n`);

  // 1. Quote (free).
  const quoteRes = await fetch(`${NYAYA_URL}/court/quote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question: QUESTION }),
  });
  const quote = await readJson(quoteRes);
  if (!quoteRes.ok) throw new Error(`quote refused (${quoteRes.status}): ${JSON.stringify(quote)}`);
  console.log(`quote   ${quote.quoteId} (${quote.pricingMode} pricing, screened by ${quote.llm.model} via ${quote.llm.provider})`);
  console.log(`        ${quote.normalized.caseType}: ${quote.normalized.question}`);
  console.log(`        fee ${hbar(quote.feeTinybar)} = bounty ${hbar(quote.bountyTinybar)} + margin ${hbar(quote.marginTinybar)}`);
  console.log(`        expires ${quote.expiresAt}`);
  if (quoteOnly) return;
  if (BigInt(quote.feeTinybar) > MAX_FEE_TINYBAR) throw new Error(`fee ${hbar(quote.feeTinybar)} is above MAX_FEE_TINYBAR; not paying.`);

  // Preflight: a HOLLOW account (created by sending HBAR to a bare EVM address, e.g. from MetaMask) has no key on
  // the network and cannot sign the x402 transfer; the payment would come back 402. Say so before paying.
  const acctRes = await fetch(`https://testnet.mirrornode.hedera.com/api/v1/accounts/${encodeURIComponent(HEDERA_ACCOUNT_ID)}`).catch(() => null);
  if (acctRes && acctRes.ok) {
    const acct = await acctRes.json();
    if (!acct.key) {
      throw new Error(
        `${HEDERA_ACCOUNT_ID} is a hollow account (no key on the network yet), so it cannot sign the x402 payment. ` +
        'Complete it first by sending any small transaction FROM it with its own key (e.g. 1 tinybar to any account via @hashgraph/sdk), then retry.',
      );
    }
  }

  // 2. Resolve, paid over x402 on Hedera testnet (the paying fetch answers the 402 challenge and retries).
  const payingFetch = createHederaPayingFetch(HEDERA_ACCOUNT_ID, HEDERA_PRIVATE_KEY);
  const resolveRes = await payingFetch(`${NYAYA_URL}/court/resolve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ quoteId: quote.quoteId }),
  });
  const resolved = await readJson(resolveRes);
  if (!resolveRes.ok) throw new Error(`resolve failed (${resolveRes.status}): ${JSON.stringify(resolved)}`);
  console.log(`\npaid    tx ${resolved.payment.txId} from ${resolved.payment.payer}`);
  console.log(`opened  case ${resolved.caseId}  tx ${resolved.openTx}`);
  console.log(`        https://hashscan.io/testnet/transaction/${resolved.openTx}`);
  console.log(`ledger  revenue #${resolved.ledger.revenueSeq}, bounty #${resolved.ledger.bountySeq}`);
  console.log(`status  ${resolved.statusUrl}\n`);

  // 3. Poll status and print transitions.
  let last = null;
  for (;;) {
    const statusRes = await fetch(resolved.statusUrl);
    const status = await readJson(statusRes);
    if (!statusRes.ok) {
      console.log(`${new Date().toISOString()}  status read failed (${statusRes.status}): ${JSON.stringify(status)}`);
    } else if (status.status !== last) {
      last = status.status;
      console.log(`${new Date().toISOString()}  ${status.status}`);
      if (status.consensus) {
        console.log(`        fast answer: ${status.consensus.ruling} (confidence ${status.consensus.confidenceBps / 100}%, ${status.consensus.stakeWeight / 100}% of revealed stake)`);
      }
      if (status.outcome) console.log(`        outcome: ${status.outcome.ruling} (${status.outcome.label}) tx ${status.outcome.submitTx}`);
      if (status.settlement) {
        for (const s of status.settlement) console.log(`        ${s.ensName || s.juror}: ${s.result}, net ${hbar(s.netTinybar)} (${s.returnBps / 100}%)`);
      }
      if (TERMINAL.has(status.status)) break;
    }
    await new Promise(resolve => setTimeout(resolve, POLL_SECONDS * 1000));
  }
}

main().catch(error => {
  console.error(`hire-nyaya: ${error.message}`);
  process.exit(1);
});
