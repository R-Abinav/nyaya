const express = require('express');
const router = express.Router();
const jurorController = require('../controllers/jurorController');
const { requireAdmin } = require('../middleware/adminAuth');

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
 */
router.get('/reasoning/:caseId', jurorController.getCaseReasoning);

/**
 * GET /juror/reasoning/:caseId/:jurorId
 * One juror's persisted reasoning trail for a case.
 */
router.get('/reasoning/:caseId/:jurorId', jurorController.getJurorReasoning);

/**
 * GET /juror/:jurorId
 * Get detailed information about a specific juror
 *
 * Params:
 *   - jurorId: One of: 'skeptic', 'pragmatist', 'maverick'
 */
router.get('/:jurorId', jurorController.getJurorDetails);

module.exports = router;
