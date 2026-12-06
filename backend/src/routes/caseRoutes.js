const express = require('express');
const { getResolverContract } = require('../config/contracts');
const { getAllJurorIds, getJuror } = require('../config/jurors');
const { queryResolverEvents } = require('../config/resolverLogs');
const { caseEra } = require('../services/court/era');
const router = express.Router();


/**
 * Real per-juror commit/reveal tx hashes, plus outcome-submission and settlement tx hashes, for one case.
 * All real on-chain reads — never fabricated, and never left silently blank when the events exist. Only
 * the three known jurors are checked (the resolver's own `participants` array is internal, no public
 * getter), which is exactly every juror this project has, so nothing is missed.
 */
async function getCaseTxHashes(caseId) {
  const id = BigInt(caseId);
  const [committed, revealed, outcomeLogs, settledLogs] = await Promise.all([
    queryResolverEvents('Committed', { caseId: id }),
    queryResolverEvents('Revealed', { caseId: id }),
    queryResolverEvents('OutcomeSubmitted', { caseId: id }),
    queryResolverEvents('CaseSettled', { caseId: id }),
  ]);
  const known = getAllJurorIds().map(getJuror);
  const jurors = committed.map(c => {
    const addr = c.args.juror;
    const juror = known.find(j => j.address && j.address.toLowerCase() === addr.toLowerCase());
    const rev = revealed.find(r => r.args.juror.toLowerCase() === addr.toLowerCase());
    return {
      jurorId: juror ? juror.id : null,
      jurorName: juror ? juror.name : null,
      address: addr,
      commitTx: c.transactionHash,
      revealTx: rev ? rev.transactionHash : null,
      ruling: rev ? Number(rev.args.ruling) : null,
    };
  });
  return {
    jurors,
    submitOutcomeTx: outcomeLogs[0]?.transactionHash ?? null,
    settleTx: settledLogs[0]?.transactionHash ?? null,
  };
}

/**
 * GET /cases
 * Get all cases from the NyayaResolver.
 * This reads directly from the deployed contract.
 */
router.get('/', async (req, res) => {
  try {
    const resolver = getResolverContract();
    
    // Fetch all CaseOpened events to get the questions and types
    // Since Hashio has a limit, we might need to just fetch recent blocks.
    // However, the contract has caseCount.
    const countBN = await resolver.caseCount();
    const count = Number(countBN);
    
    if (count === 0) {
      return res.json([]);
    }

    // Questions + case types are event-only: full CaseOpened history from the mirror node.
    const openedEvents = await queryResolverEvents('CaseOpened');
    
    const eventMap = new Map();
    for (const event of openedEvents) {
      eventMap.set(Number(event.args.caseId), { ...event.args.toObject(), blockNumber: event.blockNumber });
    }

    const cases = [];
    for (let i = 1; i <= count; i++) {
      const caseData = await resolver.cases(i);
      
      const openedEvent = eventMap.get(i);
      const question = openedEvent ? openedEvent.question : `Case #${i}`;
      const caseType = openedEvent ? openedEvent.caseType : 'unknown';

      // Status logic similar to frontend
      const now = Math.floor(Date.now() / 1000);
      let status = 'upcoming'; // Before commitDeadline
      if (caseData.settled || caseData.cancelled) {
        status = 'resolved';
      } else if (now >= Number(caseData.commitDeadline)) {
        status = 'active'; // past commit deadline, active / revealing
      }

      cases.push({
        id: i.toString(),
        title: question,
        caseType,
        era: caseEra(openedEvent ? openedEvent.blockNumber : null),
        status,
        bounty: Number(caseData.bounty) / 1e8, // HBAR has 8 decimals
        startsAt: new Date(Number(caseData.commitDeadline) * 1000).toISOString(),
        resolvesAt: new Date(Number(caseData.resolutionTime) * 1000).toISOString(),
        bountyHbar: Number(caseData.bounty) / 1e8, // the case bounty (juror stakes are per-commitment, see /court/cases/:id)
        outcome: Number(caseData.outcome), // 0: None, 1: No, 2: Yes
      });
    }
    
    res.json(cases);
  } catch (error) {
    console.error('Error fetching cases:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /cases/:id
 * Get a single case
 */
router.get('/:id', async (req, res) => {
  try {
    const resolver = getResolverContract();
    const caseId = Number(req.params.id);
    
    const countBN = await resolver.caseCount();
    if (caseId <= 0 || caseId > Number(countBN)) {
      return res.status(404).json({ error: 'Case not found' });
    }

    const caseData = await resolver.cases(caseId);
    
    const openedEvents = await queryResolverEvents('CaseOpened', { caseId: BigInt(caseId) }, { refreshIfEmpty: true });
    const openedEvent = openedEvents.length > 0 ? openedEvents[0].args : null;
    const openedBlock = openedEvents.length > 0 ? openedEvents[0].blockNumber : null;
    
    const question = openedEvent ? openedEvent.question : `Case #${caseId}`;
    const caseType = openedEvent ? openedEvent.caseType : 'unknown';

    const now = Math.floor(Date.now() / 1000);
    let status = 'upcoming';
    if (caseData.settled || caseData.cancelled) {
      status = 'resolved';
    } else if (now >= Number(caseData.commitDeadline)) {
      status = 'active';
    }

    const txHashes = await getCaseTxHashes(caseId);

    res.json({
      id: caseId.toString(),
      title: question,
      caseType,
      era: caseEra(openedBlock),
      status,
      bounty: Number(caseData.bounty) / 1e8,
      startsAt: new Date(Number(caseData.commitDeadline) * 1000).toISOString(),
      resolvesAt: new Date(Number(caseData.resolutionTime) * 1000).toISOString(),
      bountyHbar: Number(caseData.bounty) / 1e8,
      outcome: Number(caseData.outcome),
      jurors: txHashes.jurors,
      submitOutcomeTx: txHashes.submitOutcomeTx,
      settleTx: txHashes.settleTx,
    });
  } catch (error) {
    console.error('Error fetching case:', error);
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
