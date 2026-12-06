/**
 * Nyaya Court HTTP API (contract: docs/API-COURT.md). Mounted at the app root; every route carries its full path.
 *
 *   GET  /health
 *   POST /court/quote          free: screen + normalise a question, price it from the Court's live balance
 *   POST /court/resolve        x402 (Hedera testnet, payTo = Court): open the case on NyayaResolver
 *   GET  /court/cases          Court-opened cases
 *   GET  /court/cases/:id      live status from chain events (+ payment and runner notes from the DB)
 *   GET  /court/ledger         revenue/cost ledger, read from the HCS mirror node
 *   GET  /court/verdicts       verdicts + fleet events, read from the HCS mirror node
 *
 * Failures are reported as they are (court_not_configured, llm_unavailable, court_closed, ...). Nothing here
 * substitutes a default or a cached value for a failed live read.
 */
const express = require('express');
const env = require('../config/env');
const prisma = require('../db');
const logger = require('../services/logger');
const { LlmUnavailableError, providerStatus } = require('../services/llmService');
const { getBalance, getCourtEvmAddress, requireCourtEnv, CourtNotConfiguredError } = require('../services/court/courtSigner');
const { currentPricing } = require('../services/court/pricing');
const { screenQuestion, buildSchedule, IntakeRejection, UpstreamUnavailableError } = require('../services/court/intake');
const quotes = require('../services/court/quotes');
const ledger = require('../services/court/ledger');
const { readVerdicts } = require('../services/court/verdictLog');
const { openCaseAsCourt } = require('../services/court/caseOpener');
const { getCaseStatus, listCourtCases } = require('../services/court/caseStatus');
const { resolvePaymentGate } = require('../services/court/paymentGate');
const { topicUrl, readMessage, messageUrl, mirrorMessageUrl } = require('../services/court/hcs');

const router = express.Router();
router.use(['/court', '/health'], express.json());

function sendError(res, error, fallbackCode = 'internal_error', fallbackStatus = 500) {
  if (error instanceof CourtNotConfiguredError) return res.status(503).json({ error: 'court_not_configured', missing: error.missing });
  if (error instanceof LlmUnavailableError) return res.status(503).json({ error: 'llm_unavailable', attempts: error.attempts });
  if (error instanceof UpstreamUnavailableError) return res.status(503).json({ error: 'upstream_unavailable', source: error.source, reason: error.message });
  logger.error('COURT_ROUTE_ERROR', { code: fallbackCode, message: error.message });
  return res.status(fallbackStatus).json({ error: fallbackCode, reason: error.message });
}

function iso(sec) {
  return new Date(sec * 1000).toISOString();
}

// --- /health ------------------------------------------------------------------------------------------------

async function courtHealth() {
  try {
    requireCourtEnv();
    const { accountId, balanceTinybar } = await getBalance();
    return { accountId, evmAddress: getCourtEvmAddress(), balanceTinybar };
  } catch (error) {
    return error instanceof CourtNotConfiguredError ? { error: error.message, missing: error.missing } : { error: error.message };
  }
}

async function runnerHealth() {
  let runner = null;
  try {
    runner = require('../services/runner');
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND' || !/services[\\/]runner/.test(error.message)) return { error: `runner failed to load: ${error.message}` };
  }
  if (runner && typeof runner.getStatus === 'function') {
    try {
      return await runner.getStatus();
    } catch (error) {
      return { error: error.message };
    }
  }
  try {
    const [state, activeCases] = await Promise.all([
      prisma.runnerState.findUnique({ where: { id: 'singleton' } }),
      prisma.courtCase.count({ where: { status: { notIn: ['settled', 'cancelled', 'open_failed'] } } }),
    ]);
    return {
      error: 'the case runner is not running in this process',
      lastScanBlock: state ? state.lastScanBlock.toString() : null,
      lastTickAt: state && state.lastTickAt ? state.lastTickAt.toISOString() : null,
      activeCases,
    };
  } catch (error) {
    return { error: `runner state unreadable: ${error.message}` };
  }
}

router.get('/health', async (req, res) => {
  const [court, runner] = await Promise.all([courtHealth(), runnerHealth()]);
  res.json({
    ok: !court.error && !runner.error,
    court,
    runner,
    topics: { ledger: env.HCS_LEDGER_TOPIC_ID || null, verdicts: env.HCS_VERDICT_TOPIC_ID || null },
    llm: providerStatus(),
  });
});

// --- /court/quote -------------------------------------------------------------------------------------------

router.post('/court/quote', async (req, res) => {
  // Input first: a bad request is a 400 whatever the Court's configuration.
  const rawQuestion = req.body && typeof req.body.question === 'string' ? req.body.question.trim() : '';
  if (!rawQuestion) return res.status(400).json({ error: 'bad_request', reason: 'Send {"question": "<a question a public script can re-check>"}.' });
  let pricing;
  try {
    pricing = await currentPricing();
  } catch (error) {
    return sendError(res, error, 'court_unavailable', 503);
  }
  if (pricing.mode === 'closed') {
    return res.status(503).json({
      error: 'court_closed',
      reason: 'insufficient funds',
      balanceTinybar: pricing.balanceTinybar,
      bountyTinybar: pricing.bountyTinybar,
      requiredTinybar: pricing.requiredTinybar,
    });
  }

  let screened;
  try {
    screened = await screenQuestion(req.body && req.body.question);
  } catch (error) {
    if (error instanceof IntakeRejection) return res.status(422).json({ error: 'rejected', reason: error.reason, llm: error.llm });
    return sendError(res, error, 'intake_failed');
  }

  try {
    const quote = await quotes.createQuote({ screened, pricing });
    return res.json({
      quoteId: quote.id,
      expiresAt: quote.expiresAt.toISOString(),
      feeTinybar: pricing.feeTinybar,
      bountyTinybar: pricing.bountyTinybar,
      marginTinybar: pricing.marginTinybar,
      pricingMode: pricing.mode,
      normalized: {
        caseType: screened.caseType,
        question: screened.question,
        onChainQuestion: screened.onChainQuestion,
        params: screened.params,
        resolutionSource: screened.resolutionSource,
        commitDeadline: screened.commitDeadline,
        resolutionTime: screened.resolutionTime,
      },
      schedule: {
        commitDeadlineISO: iso(screened.commitDeadline),
        resolutionTimeISO: iso(screened.resolutionTime),
        note: 'Indicative. The final schedule is fixed when the case opens after payment (same window lengths).',
      },
      llm: screened.llm,
    });
  } catch (error) {
    return sendError(res, error, 'quote_store_failed');
  }
});

// --- /court/resolve (x402) ----------------------------------------------------------------------------------

async function quotePreCheck(req, res, next) {
  try {
    requireCourtEnv();
  } catch (error) {
    return sendError(res, error);
  }
  const quoteId = req.body && req.body.quoteId;
  let quote;
  try {
    quote = await quotes.getQuote(quoteId);
  } catch (error) {
    return sendError(res, error, 'quote_lookup_failed');
  }
  const problem = quotes.quoteProblem(quote);
  if (problem) return res.status(problem.status).json({ error: problem.error, quoteId: quoteId || null });

  // Refuse BEFORE taking money if the Court cannot fund the bounty right now.
  try {
    const pricing = await currentPricing();
    if (pricing.mode === 'closed' || BigInt(pricing.balanceTinybar) < quote.bountyTinybar + BigInt(env.COURT_GAS_HEADROOM_TINYBAR)) {
      return res.status(503).json({ error: 'court_closed', reason: 'insufficient funds', balanceTinybar: pricing.balanceTinybar, bountyTinybar: quote.bountyTinybar.toString() });
    }
  } catch (error) {
    return sendError(res, error, 'court_unavailable', 503);
  }
  req.courtQuote = quote;
  return next();
}

function publicBase(req) {
  return (env.PUBLIC_API_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
}

router.post('/court/resolve', quotePreCheck, resolvePaymentGate, async (req, res) => {
  const quote = req.courtQuote;
  const payment = req.x402Payment;
  const ledgerErrors = [];
  logger.payment('COURT_FEE_SETTLED', { quoteId: quote.id, txId: payment.txId, payer: payment.payer, amountTinybar: payment.amountTinybar });

  // The fee has settled: from here on every step is recorded, including failures.
  await quotes.markQuoteUsed(quote.id).catch(error => ledgerErrors.push({ step: 'markQuoteUsed', error: error.message }));

  const nowSec = Math.floor(Date.now() / 1000);
  const base = buildSchedule(nowSec, null);
  const schedule = {
    commitDeadline: base.commitDeadline,
    // Keep any floor from intake (a launch resolves only after its window closes).
    resolutionTime: Math.max(base.resolutionTime, Math.floor(quote.resolutionTime.getTime() / 1000)),
  };

  let row;
  try {
    row = await prisma.courtCase.create({
      data: {
        quoteId: quote.id,
        question: quote.normalized,
        caseType: quote.caseType,
        params: quote.params,
        payer: payment.payer,
        paymentTxId: payment.txId,
        paymentTinybar: BigInt(payment.amountTinybar),
        bountyTinybar: quote.bountyTinybar,
        status: 'paid',
        commitDeadline: new Date(schedule.commitDeadline * 1000),
        resolutionTime: new Date(schedule.resolutionTime * 1000),
      },
    });
  } catch (error) {
    ledgerErrors.push({ step: 'courtCase.create', error: error.message });
  }

  let opened = null;
  let openError = null;
  try {
    opened = await openCaseAsCourt({
      caseType: quote.caseType,
      onChainQuestion: quote.normalized,
      commitDeadline: schedule.commitDeadline,
      resolutionTime: schedule.resolutionTime,
      bountyTinybar: quote.bountyTinybar.toString(),
    });
  } catch (error) {
    openError = error.message;
    logger.error('COURT_OPEN_CASE_FAILED', { quoteId: quote.id, paymentTxId: payment.txId, message: error.message });
  }

  let revenueSeq = null;
  let bountySeq = null;
  try {
    const r = await ledger.logRevenue({ caseId: opened ? opened.caseId : undefined, payer: payment.payer, amountTinybar: payment.amountTinybar, txId: payment.txId });
    revenueSeq = r.sequenceNumber;
    if (r.cacheError) ledgerErrors.push({ step: 'revenue cache', error: r.cacheError });
  } catch (error) {
    ledgerErrors.push({ step: 'logRevenue', error: error.message });
  }
  if (opened) {
    try {
      const c = await ledger.logCost({ caseId: opened.caseId, kind: 'bounty', amountTinybar: opened.bountyTinybar, txId: opened.openTx });
      bountySeq = c.sequenceNumber;
      if (c.cacheError) ledgerErrors.push({ step: 'bounty cache', error: c.cacheError });
    } catch (error) {
      ledgerErrors.push({ step: 'logCost(bounty)', error: error.message });
    }
    if (quote.llmProvider) {
      try {
        await ledger.logCost({ caseId: opened.caseId, kind: 'inference', amountTinybar: '0', provider: quote.llmProvider, model: quote.llmModel });
      } catch (error) {
        ledgerErrors.push({ step: 'logCost(inference)', error: error.message });
      }
    }
  }

  if (row) {
    await prisma.courtCase.update({
      where: { id: row.id },
      data: {
        caseId: opened ? opened.caseId : null,
        openTx: opened ? opened.openTx : null,
        status: opened ? 'opened' : 'open_failed',
        revenueSeq: revenueSeq ? BigInt(revenueSeq) : null,
        bountySeq: bountySeq ? BigInt(bountySeq) : null,
        ledgerErrors: ledgerErrors.length ? ledgerErrors : undefined,
        lastError: openError,
        steps: opened ? { openBlock: opened.blockNumber, jurors: {} } : undefined,
      },
    }).catch(error => ledgerErrors.push({ step: 'courtCase.update', error: error.message }));
  }
  if (ledgerErrors.length) logger.error('COURT_RESOLVE_LEDGER_ERRORS', { quoteId: quote.id, ledgerErrors });

  const paymentOut = { txId: payment.txId, payer: payment.payer, amountTinybar: payment.amountTinybar };
  if (!opened) {
    return res.status(502).json({
      error: 'open_failed',
      reason: openError,
      payment: paymentOut,
      ledger: { revenueSeq, bountySeq: null },
      note: 'Your fee settled but the case could not be opened on-chain. This is recorded against your payment tx for a manual refund.',
      ...(ledgerErrors.length ? { ledgerErrors } : {}),
    });
  }
  return res.json({
    caseId: opened.caseId,
    openTx: opened.openTx,
    statusUrl: `${publicBase(req)}/court/cases/${opened.caseId}`,
    payment: paymentOut,
    ledger: { revenueSeq, bountySeq },
    schedule: { commitDeadlineISO: iso(schedule.commitDeadline), resolutionTimeISO: iso(schedule.resolutionTime) },
    ...(ledgerErrors.length ? { ledgerErrors } : {}),
  });
});

// --- cases --------------------------------------------------------------------------------------------------

router.get('/court/cases', async (req, res) => {
  try {
    res.json({ cases: await listCourtCases() });
  } catch (error) {
    sendError(res, error, 'cases_unavailable');
  }
});

router.get('/court/cases/:id', async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'bad_case_id' });
  try {
    const status = await getCaseStatus(req.params.id);
    if (!status) return res.status(404).json({ error: 'case_not_found' });
    return res.json(status);
  } catch (error) {
    return sendError(res, error, 'case_unavailable', 502);
  }
});

// --- HCS views ----------------------------------------------------------------------------------------------

/**
 * Resolve an `hcs://<topicId>/<seq>` evidence id: the whole message (chunks reassembled) straight from the
 * mirror node, plus links to verify each chunk there and on HashScan. Nothing is cached or rewritten.
 */
router.get('/hcs/:topicId/:seq', async (req, res) => {
  const { topicId, seq } = req.params;
  if (!/^\d+\.\d+\.\d+$/.test(topicId) || !/^[1-9]\d{0,15}$/.test(seq)) {
    return res.status(400).json({ error: 'bad_hcs_id', message: 'Expected /hcs/<shard.realm.num>/<sequenceNumber>.' });
  }
  try {
    const m = await readMessage(topicId, seq);
    res.json({
      uri: `hcs://${topicId}/${seq}`,
      topicId,
      sequenceNumber: m.sequenceNumber,
      firstSequenceNumber: m.firstSequenceNumber,
      chunks: m.chunks,
      consensusTimestamp: m.consensusTimestamp,
      payerAccountId: m.payerAccountId,
      hashscanUrl: messageUrl(topicId, m.sequenceNumber, m.consensusTimestamp),
      topicUrl: topicUrl(topicId),
      // The last chunk; earlier chunks share its chunk_info.initial_transaction_id on the mirror node.
      mirrorNodeUrl: mirrorMessageUrl(topicId, m.sequenceNumber),
      content: m.json ?? m.text,
    });
  } catch (error) {
    const status = error.status === 404 ? 404 : 502;
    res.status(status).json({ error: status === 404 ? 'hcs_message_not_found' : 'mirror_node_error', message: error.message });
  }
});

router.get('/court/ledger', async (req, res) => {
  if (!env.HCS_LEDGER_TOPIC_ID) return sendError(res, new CourtNotConfiguredError(['HCS_LEDGER_TOPIC_ID']));
  try {
    const [book, pricing] = await Promise.all([
      ledger.readLedger(),
      currentPricing().catch(error => ({ error: error.message })),
    ]);
    return res.json({
      topicId: book.topicId,
      topicUrl: book.topicUrl,
      court: pricing.error ? { accountId: env.COURT_ACCOUNT_ID, error: pricing.error } : { accountId: pricing.accountId, balanceTinybar: pricing.balanceTinybar },
      pricing: pricing.error
        ? { error: pricing.error }
        : { mode: pricing.mode, feeTinybar: pricing.feeTinybar, bountyTinybar: pricing.bountyTinybar, marginTinybar: pricing.marginTinybar },
      totals: book.totals,
      entries: book.entries,
      ...(book.ignored.length ? { ignored: book.ignored } : {}),
      ...(book.truncated ? { truncated: true } : {}),
      source: 'mirror node',
    });
  } catch (error) {
    return sendError(res, error, 'ledger_unavailable', 502);
  }
});

router.get('/court/verdicts', async (req, res) => {
  if (!env.HCS_VERDICT_TOPIC_ID) return sendError(res, new CourtNotConfiguredError(['HCS_VERDICT_TOPIC_ID']));
  try {
    const v = await readVerdicts();
    return res.json({ topicId: v.topicId, topicUrl: topicUrl(v.topicId), entries: v.entries, ...(v.ignored.length ? { ignored: v.ignored } : {}), ...(v.truncated ? { truncated: true } : {}), source: 'mirror node' });
  } catch (error) {
    return sendError(res, error, 'verdicts_unavailable', 502);
  }
});

module.exports = router;
