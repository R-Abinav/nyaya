const express = require('express');
const routes = require('./routes');
const logger = require('./services/logger');
const { buildEvidenceGatewayRouter } = require('./services/x402HederaGateway');
const { resolveHederaAccountId } = require('./services/x402HederaClient');
const { getResolverContract } = require('./config/contracts');

const app = express();
// Behind Render/Vercel proxies: honour X-Forwarded-Proto so generated URLs (x402 resource, agent card) stay https.
app.set('trust proxy', 1);
// On-chain values (case ids, tinybar amounts) arrive as BigInt from ethers; serialise them as strings.
app.set('json replacer', (_key, value) => (typeof value === 'bigint' ? value.toString() : value));

// CORS: only the configured frontend origin(s) (FRONTEND_ORIGIN, comma-separated) may call the API from a
// browser. Agents calling server-to-server are unaffected. x402 headers are allowed and exposed so a browser
// payer can read the 402 challenge and the settlement receipt.
const allowedOrigins = String(process.env.FRONTEND_ORIGIN || '')
  .split(',')
  .map(origin => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-PAYMENT, PAYMENT-SIGNATURE, X-Admin-Key');
    res.setHeader('Access-Control-Expose-Headers', 'PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-PAYMENT-RESPONSE');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});

// Middleware
app.use(express.json());

// Evidence Gateway: every /evidence/* route is real x402 on Hedera testnet (see x402HederaGateway.js).
// Built lazily since payTo (the resolver operator's 0.0.x account) needs a chain read + mirror-node lookup,
// and app.js itself must stay synchronous to require(). A failed resolution is surfaced as a 503 with the
// real error and retried on the next request, never replaced by a default payTo.
let evidenceGatewayRouterPromise;
app.use((req, res, next) => {
  if (req.path !== '/evidence' && !req.path.startsWith('/evidence/')) return next();
  if (!evidenceGatewayRouterPromise) {
    evidenceGatewayRouterPromise = getResolverContract()
      .operator()
      .then(operatorAddress => resolveHederaAccountId(operatorAddress))
      .then(payToAccountId => buildEvidenceGatewayRouter({ payToAccountId }));
    evidenceGatewayRouterPromise.catch(() => { evidenceGatewayRouterPromise = undefined; });
  }
  evidenceGatewayRouterPromise
    .then(router => router(req, res, next))
    .catch(error => {
      logger.error('EVIDENCE_GATEWAY_UNAVAILABLE', { path: req.path, message: error.message });
      if (res.headersSent) return next(error);
      res.status(503).json({ error: 'evidence_gateway_unavailable', reason: error.message });
    });
});

// Court API (quote, x402-gated resolve, cases, ledger, verdicts). Routes carry their full paths.
app.use(require('./routes/courtRoutes'));

// Discovery card for other agents (/.well-known/agent-card.json).
app.use(require('./routes/agentCard'));

// Routes
app.use('/', routes);
app.use((error, req, res, next) => {
  logger.error('UNHANDLED_REQUEST_ERROR', { method: req.method, path: req.path, message: error.message, stack: error.stack });
  if (res.headersSent) return next(error);
  res.status(500).json({ error: 'Internal server error' });
});

module.exports = app;
