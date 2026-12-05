/**
 * x402 gate for POST /court/resolve: Hedera testnet, Blocky402 facilitator, native HBAR, payTo = COURT_ACCOUNT_ID,
 * price = the quote's fee (a DynamicPrice read from the quote in the request body).
 *
 * Built from the same published @x402 classes paymentMiddlewareFromConfig wires together (x402ResourceServer +
 * ExactHederaScheme + x402HTTPResourceServer + ExpressAdapter), with one deliberate difference in ORDER:
 * the stock middleware runs the route handler first and settles afterwards. Here the handler spends the Court's
 * own HBAR (openCase{value: bounty}), so the payment is verified AND settled before the handler runs. Nothing
 * of the protocol is hand-rolled: the 402 response, verification and settlement are all the library's.
 *
 * After settlement the handler gets req.x402Payment = { txId, payer, amountTinybar, network } straight from the
 * facilitator's SettleResponse (`transaction` is the Hedera transaction id, `payer` the 0.0.x payer account),
 * and the PAYMENT-RESPONSE header is set on the response.
 */
const { HTTPFacilitatorClient, FacilitatorResponseError } = require('@x402/core/server');
const { ExactHederaScheme } = require('@x402/hedera/exact/server');
const { HBAR_ASSET_ID } = require('@x402/hedera');
const { x402ResourceServer, x402HTTPResourceServer, ExpressAdapter } = require('@x402/express');
const env = require('../../config/env');
const { requireCourtEnv } = require('./courtSigner');
const quotes = require('./quotes');

const RESOLVE_ROUTE = 'POST /court/resolve';

let gatePromise = null;

function sendInstructions(res, instructions) {
  res.status(instructions.status);
  for (const [key, value] of Object.entries(instructions.headers || {})) res.setHeader(key, value);
  if (instructions.isHtml) res.send(instructions.body);
  else res.json(instructions.body || {});
}

async function buildGate() {
  requireCourtEnv();
  const { BLOCKY402_TESTNET_URL, HEDERA_TESTNET_NETWORK } = require('../x402HederaGateway');
  const resourceServer = new x402ResourceServer(new HTTPFacilitatorClient({ url: BLOCKY402_TESTNET_URL }));
  resourceServer.register(HEDERA_TESTNET_NETWORK, new ExactHederaScheme());

  const routes = {
    [RESOLVE_ROUTE]: {
      accepts: {
        scheme: 'exact',
        network: HEDERA_TESTNET_NETWORK,
        payTo: String(env.COURT_ACCOUNT_ID).trim(),
        // The quote was validated by the route's pre-check; the price is exactly its fee, in tinybar.
        price: async context => {
          const body = context.adapter.getBody ? context.adapter.getBody() : null;
          const quote = await quotes.getQuote(body && body.quoteId);
          if (!quote) throw new Error('quote_not_found');
          return { asset: HBAR_ASSET_ID, amount: quote.feeTinybar.toString() };
        },
        maxTimeoutSeconds: 120,
      },
      description: 'Nyaya Court: AI jurors investigate, stake and commit-reveal a verdict on your question. Fee = juror bounty + Court margin.',
      mimeType: 'application/json',
    },
  };
  const httpServer = new x402HTTPResourceServer(resourceServer, routes);
  await httpServer.initialize(); // fetches the facilitator's supported kinds; throws if Blocky402 is unreachable
  return httpServer;
}

function getGate() {
  if (!gatePromise) {
    gatePromise = buildGate();
    gatePromise.catch(() => { gatePromise = null; }); // retry on the next request, never fall back
  }
  return gatePromise;
}

/**
 * Express middleware. Expects req.courtQuote (set by the route's quote pre-check).
 * 402 without a payment; on a valid payment: claim the quote, settle, then next().
 */
async function resolvePaymentGate(req, res, next) {
  let httpServer;
  try {
    httpServer = await getGate();
  } catch (error) {
    if (error.code === 'court_not_configured') return res.status(503).json({ error: 'court_not_configured', missing: error.missing });
    return res.status(503).json({ error: 'payment_gate_unavailable', reason: error.message });
  }

  const adapter = new ExpressAdapter(req);
  const context = {
    adapter,
    path: req.path,
    method: req.method,
    paymentHeader: adapter.getHeader('payment-signature') || adapter.getHeader('x-payment'),
  };

  let result;
  try {
    result = await httpServer.processHTTPRequest(context);
  } catch (error) {
    if (error instanceof FacilitatorResponseError) return res.status(502).json({ error: 'facilitator_error', reason: error.message });
    return res.status(500).json({ error: 'payment_processing_failed', reason: error.message });
  }

  if (result.type === 'payment-error') return sendInstructions(res, result.response);
  if (result.type !== 'payment-verified') return res.status(500).json({ error: 'payment_gate_misconfigured', reason: `unexpected ${result.type}` });

  const quoteId = req.courtQuote.id;
  const claimed = await quotes.claimQuote(quoteId);
  if (!claimed) {
    // Nothing has settled yet (authorization flow settles only on our explicit call), so no money moved.
    return res.status(409).json({ error: 'quote_unavailable', reason: 'This quote was just used, expired, or is being paid by another request.' });
  }

  let settle;
  try {
    settle = await httpServer.processSettlement(
      result.paymentPayload,
      result.paymentRequirements,
      result.declaredExtensions,
      { request: context },
      undefined,
      result.beforeHandlerSettlement,
    );
  } catch (error) {
    await quotes.releaseQuote(quoteId);
    if (error instanceof FacilitatorResponseError) return res.status(502).json({ error: 'facilitator_error', reason: error.message });
    return res.status(502).json({ error: 'settlement_failed', reason: error.message });
  }

  if (!settle.success) {
    await quotes.releaseQuote(quoteId);
    return sendInstructions(res, settle.response);
  }

  for (const [key, value] of Object.entries(settle.headers || {})) res.setHeader(key, value);
  req.x402Payment = {
    txId: settle.transaction,
    payer: settle.payer,
    amountTinybar: String(settle.amount || result.paymentRequirements.amount),
    network: settle.network,
  };
  return next();
}

module.exports = { resolvePaymentGate, RESOLVE_ROUTE };
