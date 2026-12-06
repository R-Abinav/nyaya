/**
 * Which build a case belongs to. Cases opened before the runner's start block (RUNNER_START_BLOCK, default the first
 * block of 2026-12-05 UTC) are ETHOnline 2026 prior work: the runner never drives them, and back then only
 * search_news paid real x402 — the other evidence tools used a simulated ("approved_dummy") approval. The juror's
 * x402Spend on-chain is still its real, case-tagged treasury withdrawal for evidence.
 */
const { scanStartBlock } = require('../runner/scanner');

function caseEra(openBlock) {
  if (openBlock === null || openBlock === undefined) return { preEvent: null, label: 'unknown (no CaseOpened event found)' };
  const start = scanStartBlock().block;
  const preEvent = Number(openBlock) < start;
  return preEvent
    ? {
        preEvent: true,
        label: 'ETHOnline 2026 (prior work)',
        note: 'Opened before the Agentic Markets build. Then, only search_news paid real x402; other evidence calls used a simulated approval. The spend shown is the juror\'s real on-chain evidence withdrawal for this case. The automatic runner leaves pre-event cases alone.',
        openBlock: Number(openBlock),
        eventStartBlock: start,
      }
    : { preEvent: false, label: 'Agentic Markets', openBlock: Number(openBlock), eventStartBlock: start };
}

module.exports = { caseEra };
