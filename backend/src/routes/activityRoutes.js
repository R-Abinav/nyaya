const express = require('express');
const { queryResolverEvents } = require('../config/resolverLogs');
const router = express.Router();

const EVENT_NAMES = ['Committed', 'Revealed', 'OutcomeSubmitted', 'CaseSettled', 'CaseOpened'];

/**
 * GET /activity — real, recent resolver events (full history via the mirror node, config/resolverLogs.js),
 * newest first. Timestamps are the mirror node's consensus timestamps. Backs the live activity panel.
 */
router.get('/', async (req, res) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 20, 50);
    const logsByEvent = await Promise.all(EVENT_NAMES.map(name => queryResolverEvents(name)));
    const events = logsByEvent.flat().map(log => ({
      type: log.eventName,
      caseId: log.args.caseId?.toString() ?? null,
      juror: log.eventName === 'Committed' || log.eventName === 'Revealed' ? log.args.juror : null,
      txHash: log.transactionHash,
      blockNumber: log.blockNumber,
      timestamp: Math.floor(Number(log.timestamp)),
    }));
    events.sort((a, b) => b.blockNumber - a.blockNumber);
    res.json({ events: events.slice(0, limit) });
  } catch (error) {
    console.error('Error fetching activity:', error);
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
