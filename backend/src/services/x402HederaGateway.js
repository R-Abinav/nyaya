/**
 * Evidence Gateway: every juror evidence tool is a real x402-gated HTTP route on Hedera testnet, settled
 * through the Blocky402 facilitator (https://blocky402.com, open source, no API key, Hedera testnet).
 *
 * One route per evidence tool, each priced per call in native HBAR (asset "0.0.0", amount in tinybar).
 * Jurors reach upstream data ONLY through these routes (see jurorAgent.js executeRealX402ToolCall); the
 * handlers call evidenceService.js, which talks to the live upstream. evidenceService.js never calls back
 * into this gateway: the operator's public resolution checker imports it directly as a separate trust
 * boundary.
 *
 * Settlement timing (read from @x402/express 2.25.0 + @x402/core source, not assumed): the Hedera
 * "exact" scheme's default payment flow is "authorization" (verifyBeforeHandler, settleAfterHandler).
 * The middleware verifies the signed payment with the facilitator, runs the handler with the response
 * buffered, and only settles if the handler's status is < 400. A handler that returns 4xx/5xx (bad
 * params, upstream failure) cancels the payment, so the juror is never charged for a failed call. On a
 * successful settle the facilitator's SettleResponse (with the Hedera transaction id in `.transaction`)
 * is returned base64-encoded in the PAYMENT-RESPONSE header.
 *
 * Protocol shape (from the installed @x402/* .d.ts files):
 *   - payTo is a native "0.0.x" Hedera account id, asset is HBAR_ASSET_ID ("0.0.0"), amount in tinybar.
 *   - Server-side ExactHederaScheme needs no signer; the facilitator does verify + settle.
 */
const express = require('express');
const { HTTPFacilitatorClient } = require('@x402/core/server');
const { ExactHederaScheme } = require('@x402/hedera/exact/server');
const { HBAR_ASSET_ID } = require('@x402/hedera');
const { paymentMiddlewareFromConfig } = require('@x402/express');
const { executeEvidenceTool } = require('./evidenceService');

const BLOCKY402_TESTNET_URL = 'https://api.testnet.blocky402.com';
const HEDERA_TESTNET_NETWORK = 'hedera:testnet';

class EvidenceParamError extends Error {}

function requireString(query, key) {
  const value = typeof query[key] === 'string' ? query[key].trim() : '';
  if (!value) throw new EvidenceParamError(`Query parameter "${key}" is required.`);
  return value;
}

function requireNumber(query, key, { min, max } = {}) {
  const raw = typeof query[key] === 'string' ? query[key].trim() : '';
  const value = Number(raw);
  if (raw === '' || !Number.isFinite(value)) throw new EvidenceParamError(`Query parameter "${key}" must be a number.`);
  if ((min !== undefined && value < min) || (max !== undefined && value > max)) {
    throw new EvidenceParamError(`Query parameter "${key}" must be between ${min} and ${max}.`);
  }
  return value;
}

/**
 * The gateway's price list and parameter contract. Prices are this service's own per-call tariff in
 * tinybar (1 HBAR = 100,000,000 tinybar), set per upstream: keyed or credit-metered upstreams cost more.
 */
const EVIDENCE_ROUTES = [
  {
    tool: 'get_launch_status',
    path: '/evidence/launch-status',
    priceTinybar: '500000', // 0.005 HBAR
    upstream: 'Launch Library 2 (thespacedevs.com)',
    description: 'Current status of one rocket launch.',
    params: { launchId: 'string' },
    parse: q => ({ launchId: requireString(q, 'launchId') }),
  },
  {
    tool: 'get_launch_pad_history',
    path: '/evidence/launch-pad-history',
    priceTinybar: '500000', // 0.005 HBAR
    upstream: 'Launch Library 2 (thespacedevs.com)',
    description: 'Recent launch history for one pad (base-rate context).',
    params: { padId: 'string', limit: 'integer 1-20 (optional)' },
    parse: q => ({
      padId: requireString(q, 'padId'),
      ...(q.limit !== undefined ? { limit: requireNumber(q, 'limit', { min: 1, max: 20 }) } : {}),
    }),
  },
  {
    tool: 'get_flight_status',
    path: '/evidence/flight-status',
    priceTinybar: '800000', // 0.008 HBAR (OpenSky daily credits)
    upstream: 'OpenSky Network',
    description: 'Live state vector for one aircraft by ICAO24 address.',
    params: { icao24: 'string' },
    parse: q => ({ icao24: requireString(q, 'icao24').toLowerCase() }),
  },
  {
    tool: 'get_weather',
    path: '/evidence/weather',
    priceTinybar: '300000', // 0.003 HBAR
    upstream: 'Open-Meteo',
    description: 'Current weather at a coordinate.',
    params: { latitude: 'number -90..90', longitude: 'number -180..180' },
    parse: q => ({
      latitude: requireNumber(q, 'latitude', { min: -90, max: 90 }),
      longitude: requireNumber(q, 'longitude', { min: -180, max: 180 }),
    }),
  },
  {
    tool: 'get_repo_stars',
    path: '/evidence/repo-stars',
    priceTinybar: '300000', // 0.003 HBAR
    upstream: 'GitHub REST API',
    description: 'Star count and metadata for one public repository.',
    params: { owner: 'string', repo: 'string' },
    parse: q => ({ owner: requireString(q, 'owner'), repo: requireString(q, 'repo') }),
  },
  {
    tool: 'get_repo_activity',
    path: '/evidence/repo-activity',
    priceTinybar: '500000', // 0.005 HBAR
    upstream: 'GitHub REST API',
    description: 'Weekly commit participation for one public repository.',
    params: { owner: 'string', repo: 'string' },
    parse: q => ({ owner: requireString(q, 'owner'), repo: requireString(q, 'repo') }),
  },
  {
    tool: 'search_news',
    path: '/evidence/search-news',
    priceTinybar: '1000000', // 0.01 HBAR (keyed upstream, 200 req/day)
    upstream: 'NewsData.io',
    description: 'Latest English news matching exact ordered keywords.',
    params: { q: 'string', qInTitle: 'string', qInMeta: 'string (at least one of the three)' },
    parse: q => {
      const args = {};
      for (const key of ['q', 'qInTitle', 'qInMeta']) {
        if (typeof q[key] === 'string' && q[key].trim()) args[key] = q[key].trim();
      }
      if (Object.keys(args).length === 0) throw new EvidenceParamError('At least one of q, qInTitle, or qInMeta is required.');
      return args;
    },
  },
];

const EVIDENCE_ROUTE_BY_TOOL = Object.fromEntries(EVIDENCE_ROUTES.map(route => [route.tool, route]));

function getEvidenceRoute(toolName) {
  const route = EVIDENCE_ROUTE_BY_TOOL[toolName];
  if (!route) throw new Error(`No x402 evidence route registered for tool "${toolName}".`);
  return route;
}

/** Public catalog (no functions), for GET /evidence and for anyone pointing a client at this gateway. */
function describeEvidenceRoutes(payToAccountId) {
  return EVIDENCE_ROUTES.map(({ tool, path, priceTinybar, upstream, description, params }) => ({
    tool,
    method: 'GET',
    path,
    priceTinybar,
    asset: HBAR_ASSET_ID,
    network: HEDERA_TESTNET_NETWORK,
    payTo: payToAccountId,
    upstream,
    description,
    params,
  }));
}

function buildEvidenceGatewayRouter({ payToAccountId }) {
  if (!payToAccountId) throw new Error('buildEvidenceGatewayRouter requires payToAccountId (a real Hedera 0.0.x account id).');

  const facilitatorClient = new HTTPFacilitatorClient({ url: BLOCKY402_TESTNET_URL });
  const x402Routes = Object.fromEntries(EVIDENCE_ROUTES.map(route => [
    `GET ${route.path}`,
    {
      accepts: {
        scheme: 'exact',
        network: HEDERA_TESTNET_NETWORK,
        payTo: payToAccountId,
        price: { asset: HBAR_ASSET_ID, amount: route.priceTinybar },
      },
      description: `${route.description} Upstream: ${route.upstream}. Paid per call over x402 on Hedera testnet.`,
      mimeType: 'application/json',
    },
  ]));

  const x402Middleware = paymentMiddlewareFromConfig(
    x402Routes,
    facilitatorClient,
    [{ network: HEDERA_TESTNET_NETWORK, server: new ExactHederaScheme() }],
  );

  const router = express.Router();

  // Free discovery endpoint: the route list, prices and payTo. Not x402-gated.
  router.get('/evidence', (req, res) => {
    res.json({
      facilitator: BLOCKY402_TESTNET_URL,
      network: HEDERA_TESTNET_NETWORK,
      payTo: payToAccountId,
      routes: describeEvidenceRoutes(payToAccountId),
    });
  });

  router.use(x402Middleware);

  for (const route of EVIDENCE_ROUTES) {
    router.get(route.path, async (req, res) => {
      let args;
      try {
        args = route.parse(req.query);
      } catch (error) {
        // 4xx: the x402 middleware cancels the verified payment, nothing settles.
        return res.status(400).json({ error: error.message, tool: route.tool });
      }
      try {
        const result = await executeEvidenceTool(route.tool, args);
        res.json(result);
      } catch (error) {
        // Upstream failure surfaces as-is; 5xx means the payment is cancelled, not settled.
        res.status(502).json({ error: error.message, tool: route.tool, upstream: route.upstream });
      }
    });
  }

  return router;
}

module.exports = {
  buildEvidenceGatewayRouter,
  describeEvidenceRoutes,
  getEvidenceRoute,
  EVIDENCE_ROUTES,
  BLOCKY402_TESTNET_URL,
  HEDERA_TESTNET_NETWORK,
};
