const express = require('express');
const routes = require('./routes');
const logger = require('./services/logger');
const { buildEvidenceGatewayRouter } = require('./services/x402HederaGateway');
const { resolveHederaAccountId } = require('./services/x402HederaClient');
const { getResolverContract } = require('./config/contracts');

const app = express();
// On-chain values (case ids, tinybar amounts) arrive as BigInt from ethers; serialise them as strings.
app.set('json replacer', (_key, value) => (typeof value === 'bigint' ? value.toString() : value));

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

// Routes
app.use('/', routes);
app.use((error, req, res, next) => {
  logger.error('UNHANDLED_REQUEST_ERROR', { method: req.method, path: req.path, message: error.message, stack: error.stack });
  if (res.headersSent) return next(error);
  res.status(500).json({ error: 'Internal server error' });
});

module.exports = app;
