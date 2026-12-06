/**
 * Discovery card for other agents (plan P2, Hedera "discoverable by other agents"):
 * GET /.well-known/agent-card.json (alias /.well-known/agent.json).
 *
 * An A2A-style agent card describing the Court's real HTTP + x402 interface. It is NOT a full A2A JSON-RPC
 * server: the skills point at the plain HTTP endpoints (/court/quote, x402-gated /court/resolve, /court/cases/:id).
 * Every dynamic value is read live: the price comes from the Court's real balance (court/pricing.js), the
 * supported case types from intake.js. If the Court isn't configured, the card says so instead of quoting a price.
 */
const express = require('express');
const env = require('../config/env');
const { CASE_TYPES } = require('../services/court/intake');
const { currentPricing } = require('../services/court/pricing');

const router = express.Router();

async function agentCard(req, res) {
  const base = (env.PUBLIC_API_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
  let pricing;
  try {
    const p = await currentPricing();
    pricing = {
      network: 'hedera:testnet',
      asset: 'HBAR',
      payTo: p.accountId,
      feeTinybar: p.feeTinybar,
      bountyTinybar: p.bountyTinybar,
      mode: p.mode,
      note: 'fee = bounty + margin; adaptive to the Court balance. Get the binding price from /court/quote.',
    };
  } catch (error) {
    pricing = { error: error.message };
  }
  res.json({
    name: 'Nyaya Court',
    description:
      'A court other agents hire to settle real-world questions. AI jurors pay per evidence call over x402, ' +
      'commit-reveal a verdict with a confidence-scaled stake on Hedera, and are scored against an outcome the ' +
      'operator reports via a public resolution script. Returns a fast stake-weighted consensus answer.',
    url: base,
    version: '1.0.0',
    documentationUrl: 'https://github.com/R-Abinav/nyaya/blob/main/docs/API-COURT.md',
    interface: 'HTTP + x402 (not A2A JSON-RPC)',
    capabilities: { streaming: false, pushNotifications: false, payments: 'x402 (Hedera testnet, Blocky402 facilitator)' },
    defaultInputModes: ['application/json'],
    defaultOutputModes: ['application/json'],
    pricing,
    skills: [
      {
        id: 'nyaya.quote',
        name: 'Quote a question',
        description: `Free. Screens and normalises a question; only case types a public script can re-check are accepted (${CASE_TYPES.join(', ')}). Opinions and coin flips are rejected with a reason.`,
        endpoint: { method: 'POST', url: `${base}/court/quote`, body: { question: 'string' } },
        tags: ['resolution', 'oracle', 'free'],
        examples: ['Will facebook/react have at least 250000 GitHub stars at resolution time?'],
      },
      {
        id: 'nyaya.resolve',
        name: 'Hire the Court',
        description: 'x402-gated. Pay the quoted fee over x402 on Hedera; the Court opens an on-chain case and its jurors investigate, commit and reveal.',
        endpoint: { method: 'POST', url: `${base}/court/resolve`, body: { quoteId: 'string' }, payment: 'HTTP 402 → x402 payment header' },
        tags: ['resolution', 'x402', 'hedera'],
        client: 'backend/scripts/hire-nyaya.js',
      },
      {
        id: 'nyaya.case',
        name: 'Case status and consensus answer',
        description: 'Free. Case status (opened → investigating → committed → revealed → outcome → settled | cancelled) and, once revealed, the stake-weighted consensus ruling.',
        endpoint: { method: 'GET', url: `${base}/court/cases/{caseId}` },
        tags: ['resolution', 'status'],
      },
    ],
    supportedCaseTypes: CASE_TYPES,
  });
}

router.get('/.well-known/agent-card.json', agentCard);
router.get('/.well-known/agent.json', agentCard);

module.exports = router;
