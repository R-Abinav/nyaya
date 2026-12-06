const express = require('express');
const router = express.Router();
const jurorController = require('../controllers/jurorController');
const { requireAdmin } = require('../middleware/adminAuth');
const { getTrail, getTrailsForCase } = require('../services/reasoningTrailStore');
const { sealStateFor, redactTrail } = require('../services/runner/trailVisibility');

function sealError(res, error) {
  return res.status(error.status || 503).json({ error: error.message, sealed: true });
}

/**
 * POST /juror/investigate (operator only)
 * Runs all jurors' investigation of an already-open on-chain case (body: { question, caseId? }). Each
 * evidence call withdraws real HBAR from juror treasuries and pays x402, so this is operator-gated.
 * Public callers hire the Court through POST /court/quote + POST /court/resolve instead.
 */
router.post('/investigate', requireAdmin, jurorController.investigateWithAllJurors);

/**
 * GET /juror/info
 * Get information about all jurors
 */
router.get('/info', jurorController.getJurorInfo);

/**
 * GET /juror/reasoning/:caseId
 * Every juror's persisted reasoning trail for a case (structured: tool calls, findings, stop reason,
 * and — for a juror that declined to commit — why confidence stayed low).
 * Until the on-chain commit deadline passes, the ruling, confidence and analysis are withheld
 * (services/runner/trailVisibility.js); only tool calls, spend and the answering model are served.
 */
router.get('/reasoning/:caseId', async (req, res) => {
  const { caseId } = req.params;
  let seal;
  try {
    seal = await sealStateFor(caseId);
  } catch (error) {
    return sealError(res, error);
  }
  const trails = getTrailsForCase(caseId).map(t => redactTrail(t, seal));
  res.json({ caseId, sealed: seal.sealed, commitDeadline: seal.commitDeadline, chainTime: seal.chainTime, jurors: trails });
});

/**
 * GET /juror/reasoning/:caseId/:jurorId
 * One juror's persisted reasoning trail for a case (same sealing as above).
 */
router.get('/reasoning/:caseId/:jurorId', async (req, res) => {
  const { caseId, jurorId } = req.params;
  let seal;
  try {
    seal = await sealStateFor(caseId);
  } catch (error) {
    return sealError(res, error);
  }
  const trail = getTrail(caseId, jurorId);
  if (!trail) return res.status(404).json({ error: `No reasoning trail for juror ${jurorId} on case ${caseId}.` });
  res.json(redactTrail(trail, seal));
});

/**
 * GET /juror/:jurorId
 * Get detailed information about a specific juror
 *
 * Params:
 *   - jurorId: One of: 'skeptic', 'pragmatist', 'maverick'
 */
router.get('/:jurorId', jurorController.getJurorDetails);

module.exports = router;
