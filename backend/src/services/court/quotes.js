/**
 * Court quotes in Postgres: expire after COURT_QUOTE_TTL_SEC (10 min), single use.
 * Lifecycle: OPEN -> PAYING (claimed by one paid request, atomically) -> USED, or back to OPEN if that
 * payment fails to settle. A quote can therefore never pay for two cases, even under concurrent requests.
 */
const env = require('../../config/env');
const prisma = require('../../db');

async function createQuote({ screened, pricing }) {
  return prisma.courtQuote.create({
    data: {
      question: screened.question,
      caseType: screened.caseType,
      normalized: screened.onChainQuestion,
      params: screened.params,
      resolutionSource: screened.resolutionSource,
      commitDeadline: new Date(screened.commitDeadline * 1000),
      // For launches this is the floor (window end + buffer); the schedule is recomputed at open time.
      resolutionTime: new Date(screened.resolutionTime * 1000),
      feeTinybar: BigInt(pricing.feeTinybar),
      bountyTinybar: BigInt(pricing.bountyTinybar),
      marginTinybar: BigInt(pricing.marginTinybar),
      pricingMode: pricing.mode,
      llmProvider: screened.llm ? screened.llm.provider : null,
      llmModel: screened.llm ? screened.llm.model : null,
      expiresAt: new Date(Date.now() + env.COURT_QUOTE_TTL_SEC * 1000),
    },
  });
}

async function getQuote(id) {
  if (!id || typeof id !== 'string') return null;
  return prisma.courtQuote.findUnique({ where: { id } });
}

/** Why a quote cannot be paid right now, or null if it can. */
function quoteProblem(quote) {
  if (!quote) return { status: 404, error: 'quote_not_found' };
  if (quote.status === 'USED') return { status: 409, error: 'quote_used' };
  if (quote.status === 'PAYING') return { status: 409, error: 'quote_payment_in_progress' };
  if (quote.expiresAt.getTime() <= Date.now()) return { status: 410, error: 'quote_expired' };
  return null;
}

/** Atomically OPEN -> PAYING. Returns true if this caller now owns the quote. */
async function claimQuote(id) {
  const { count } = await prisma.courtQuote.updateMany({
    where: { id, status: 'OPEN', expiresAt: { gt: new Date() } },
    data: { status: 'PAYING' },
  });
  return count === 1;
}

/** PAYING -> OPEN, when the payment did not settle. */
async function releaseQuote(id) {
  await prisma.courtQuote.updateMany({ where: { id, status: 'PAYING' }, data: { status: 'OPEN' } });
}

/** PAYING -> USED, once the fee has settled on-chain. */
async function markQuoteUsed(id) {
  await prisma.courtQuote.update({ where: { id }, data: { status: 'USED', usedAt: new Date() } });
}

module.exports = { createQuote, getQuote, quoteProblem, claimQuote, releaseQuote, markQuoteUsed };
