/**
 * GET /court/cases/:id, built from chain first: the NyayaResolver `cases(id)` struct plus every event whose first
 * indexed topic is this caseId (CaseOpened, Committed, Revealed, OutcomeSubmitted, JurorSettled, Skimmed,
 * CaseSettled, CaseCancelled, SpentWithoutCommitting), fetched in ONE eth_getLogs call.
 * The Court DB row adds only what the chain does not hold: the x402 payment, and the runner's per-juror notes
 * (evidence calls, which LLM answered, declines) under CourtCase.steps.jurors[<address lowercased>].
 */
const { ethers } = require('ethers');
const env = require('../../config/env');
const prisma = require('../../db');
const { getResolverContract, getProvider } = require('../../config/contracts');
const { getAllJurorIds, getJuror } = require('../../config/jurors');

const CASE_LOOKBACK_BLOCKS = 200_000; // same Hashio eth_getLogs range bound as config/contracts.js
const RULING = ['none', 'no', 'yes'];
const RESULT = ['correct', 'incorrect', 'unrevealed', 'no_commitment', 'cancelled'];
const OUTCOME_LABEL = 'operator-reported via public resolution script';

function ensNameFor(address) {
  for (const id of getAllJurorIds()) {
    const j = getJuror(id);
    if (j.address.toLowerCase() === address.toLowerCase()) return j.ensName || null;
  }
  return null;
}

function courtEvmAddress() {
  if (!env.COURT_PRIVATE_KEY) return null;
  try {
    const key = String(env.COURT_PRIVATE_KEY).trim();
    return new ethers.Wallet(key.startsWith('0x') ? key : `0x${key}`).address;
  } catch {
    return null;
  }
}

function parseQuestionParams(question) {
  const m = String(question).match(/ \[params:(\{.*\})\]$/);
  if (!m) return { text: question, params: null };
  try {
    return { text: question.slice(0, m.index), params: JSON.parse(m[1]) };
  } catch {
    return { text: question, params: null };
  }
}

/**
 * All events for one case in one eth_getLogs call. With a known open block (Court cases store it) the window
 * starts there; otherwise it is the most recent CASE_LOOKBACK_BLOCKS (Hashio caps the range), so a case opened
 * outside that window by someone else shows its struct state but no events.
 */
async function caseEvents(resolver, provider, caseId, openBlock) {
  const latest = await provider.getBlockNumber();
  const fromBlock = openBlock ? Number(openBlock) : Math.max(0, latest - CASE_LOOKBACK_BLOCKS);
  const toBlock = Math.min(latest, fromBlock + CASE_LOOKBACK_BLOCKS);
  const logs = await provider.getLogs({
    address: resolver.target,
    fromBlock,
    toBlock,
    topics: [null, ethers.zeroPadValue(ethers.toBeHex(BigInt(caseId)), 32)],
  });
  const events = [];
  for (const log of logs) {
    let parsed = null;
    try {
      parsed = resolver.interface.parseLog(log);
    } catch {
      parsed = null;
    }
    if (parsed) events.push({ name: parsed.name, args: parsed.args, txHash: log.transactionHash, blockNumber: log.blockNumber });
  }
  return events;
}

function deriveStatus({ struct, revealed, committed, dbStatus, hasEvidence }) {
  if (struct.cancelled) return 'cancelled';
  if (struct.settled) return 'settled';
  if (Number(struct.outcome) !== 0) return 'outcome';
  if (revealed) return 'revealed';
  if (committed) return 'committed';
  if (hasEvidence || dbStatus === 'investigating') return 'investigating';
  return 'opened';
}

/** Full status for one case, or null if the id does not exist on-chain. */
async function getCaseStatus(caseIdInput, options = {}) {
  const caseId = BigInt(caseIdInput);
  const resolver = getResolverContract();
  const provider = getProvider();
  const count = await resolver.caseCount();
  if (caseId <= 0n || caseId > count) return null;

  const [struct, row] = await Promise.all([
    resolver.cases(caseId),
    prisma.courtCase.findUnique({ where: { caseId: caseId.toString() } }),
  ]);
  const events = await caseEvents(resolver, provider, caseId, (row && row.steps && row.steps.openBlock) || options.openBlock);
  const evidenceRows = await prisma.courtLedgerEntry.findMany({
    where: { caseId: caseId.toString(), type: 'cost', kind: 'evidence' },
    orderBy: { sequenceNumber: 'asc' },
  });

  const byName = name => events.filter(e => e.name === name);
  const opened = byName('CaseOpened')[0];
  const { text, params } = opened ? parseQuestionParams(opened.args.question) : { text: null, params: null };
  const steps = (row && row.steps && row.steps.jurors) || {};

  // Every juror that touched this case on-chain or in the runner's notes.
  const addresses = new Map();
  const note = addr => addresses.set(addr.toLowerCase(), addresses.get(addr.toLowerCase()) || ethers.getAddress(addr));
  for (const e of events) if (e.args.juror) note(e.args.juror);
  for (const addr of Object.keys(steps)) if (ethers.isAddress(addr)) note(addr);
  for (const r of evidenceRows) if (r.juror && ethers.isAddress(r.juror)) note(r.juror);

  const jurors = [...addresses.entries()].map(([lower, address]) => {
    const committed = byName('Committed').find(e => e.args.juror.toLowerCase() === lower);
    const revealed = byName('Revealed').find(e => e.args.juror.toLowerCase() === lower);
    const declinedOnChain = byName('SpentWithoutCommitting').find(e => e.args.juror.toLowerCase() === lower);
    const s = steps[lower] || steps[address] || {};
    const evidenceCalls = Array.isArray(s.evidenceCalls)
      ? s.evidenceCalls
      : evidenceRows.filter(r => r.juror && r.juror.toLowerCase() === lower).map(r => ({
        tool: r.tool, costTinybar: r.amountTinybar.toString(), txId: r.txId, ok: true,
      }));
    const out = {
      address,
      ensName: ensNameFor(address),
      evidenceCalls,
      committed: Boolean(committed),
      revealed: Boolean(revealed),
    };
    if (committed) {
      out.commitTx = committed.txHash;
      out.stakeTinybar = committed.args.stake.toString();
    }
    if (revealed) {
      out.ruling = RULING[Number(revealed.args.ruling)];
      out.confidenceBps = Number(revealed.args.confidenceBps);
      out.evidenceCid = revealed.args.evidenceCid;
      out.revealTx = revealed.txHash;
    }
    if (s.llm) out.llm = s.llm;
    if (s.declined) out.declined = s.declined;
    else if (declinedOnChain) out.declined = { reason: 'spent on evidence without committing (see the juror reasoning trail)' };
    return out;
  });

  // Stake-weighted consensus over revealed jurors: ruling with the most revealed stake; confidence is the
  // stake-weighted mean confidence of jurors on that side; stakeWeight is that side's share of revealed stake (bps).
  let consensus;
  const revealedJurors = jurors.filter(j => j.revealed && j.stakeTinybar);
  if (revealedJurors.length) {
    const sides = {};
    let total = 0n;
    for (const j of revealedJurors) {
      const stake = BigInt(j.stakeTinybar);
      total += stake;
      sides[j.ruling] = sides[j.ruling] || { stake: 0n, weightedConf: 0n };
      sides[j.ruling].stake += stake;
      sides[j.ruling].weightedConf += stake * BigInt(j.confidenceBps);
    }
    const ranked = Object.entries(sides).sort((a, b) => (b[1].stake > a[1].stake ? 1 : b[1].stake < a[1].stake ? -1 : 0));
    const [ruling, side] = ranked[0];
    if (ranked.length > 1 && ranked[1][1].stake === side.stake) {
      // Equal top stakes: there is no stake-weighted answer, so say so rather than pick a side arbitrarily.
      const tied = ranked.filter(([, s]) => s.stake === side.stake);
      consensus = {
        ruling: 'tie',
        tiedRulings: tied.map(([r]) => r),
        confidenceBps: null,
        stakeWeight: total > 0n ? Number((side.stake * 10_000n) / total) : 0,
      };
    } else {
      consensus = {
        ruling,
        confidenceBps: side.stake > 0n ? Number(side.weightedConf / side.stake) : 0,
        stakeWeight: total > 0n ? Number((side.stake * 10_000n) / total) : 0,
      };
    }
  }

  let outcome;
  const outcomeEvent = byName('OutcomeSubmitted')[0];
  if (outcomeEvent) {
    outcome = { ruling: RULING[Number(outcomeEvent.args.outcome)], label: OUTCOME_LABEL, submitTx: outcomeEvent.txHash, evidenceCid: outcomeEvent.args.evidenceCid };
  }

  let settlement;
  const settledEvents = byName('JurorSettled');
  if (settledEvents.length) {
    settlement = settledEvents.map(e => {
      const skim = byName('Skimmed').find(s => s.args.juror.toLowerCase() === e.args.juror.toLowerCase());
      const net = BigInt(e.args.net);
      const capital = BigInt(e.args.capital);
      const result = RESULT[Number(e.args.result)];
      return {
        juror: e.args.juror,
        ensName: ensNameFor(e.args.juror),
        result,
        stakeTinybar: e.args.stake.toString(),
        x402SpendTinybar: e.args.x402Spend.toString(),
        rewardTinybar: e.args.reward.toString(),
        slashedTinybar: result === 'incorrect' || result === 'unrevealed' ? e.args.stake.toString() : '0',
        netTinybar: net.toString(),
        returnBps: capital > 0n ? Number((net * 10_000n) / capital) : 0,
        shareSkimTinybar: skim ? skim.args.skim.toString() : '0',
        settleTx: e.txHash,
      };
    });
  }

  const court = courtEvmAddress();
  const status = deriveStatus({
    struct,
    revealed: byName('Revealed').length > 0,
    committed: byName('Committed').length > 0,
    dbStatus: row && row.status,
    hasEvidence: evidenceRows.length > 0 || jurors.some(j => j.evidenceCalls.length > 0),
  });

  const response = {
    caseId: caseId.toString(),
    question: text,
    onChainQuestion: opened ? opened.args.question : null,
    params,
    caseType: opened ? opened.args.caseType : null,
    status,
    opener: struct.opener,
    bountyTinybar: struct.bounty.toString(),
    bountySource: court && struct.opener.toLowerCase() === court.toLowerCase() ? 'court' : 'wallet',
    openTx: opened ? opened.txHash : (row && row.openTx) || null,
    schedule: {
      commitDeadline: new Date(Number(struct.commitDeadline) * 1000).toISOString(),
      resolutionTime: new Date(Number(struct.resolutionTime) * 1000).toISOString(),
    },
    jurors,
    hcs: { verdictTopic: env.HCS_VERDICT_TOPIC_ID || null, ledgerTopic: env.HCS_LEDGER_TOPIC_ID || null },
  };
  if (row) response.payment = { txId: row.paymentTxId, payer: row.payer, amountTinybar: row.paymentTinybar.toString() };
  if (consensus) response.consensus = consensus;
  if (outcome) response.outcome = outcome;
  if (settlement) response.settlement = settlement;
  if (struct.cancelled) {
    const c = byName('CaseCancelled')[0];
    if (c) response.cancelTx = c.txHash;
  }
  return response;
}

/** Court-opened cases (DB index), newest first, with live terminal states read from the resolver struct. */
async function listCourtCases({ limit = 50 } = {}) {
  const rows = await prisma.courtCase.findMany({ orderBy: { createdAt: 'desc' }, take: limit });
  const resolver = rows.some(r => r.caseId) ? getResolverContract() : null;
  return Promise.all(rows.map(async row => {
    let status = row.status;
    if (row.caseId && resolver) {
      try {
        const s = await resolver.cases(BigInt(row.caseId));
        if (s.cancelled) status = 'cancelled';
        else if (s.settled) status = 'settled';
        else if (Number(s.outcome) !== 0) status = 'outcome';
      } catch (error) {
        status = row.status;
      }
    }
    return {
      caseId: row.caseId,
      question: row.question.replace(/ \[params:\{.*\}\]$/, ''),
      caseType: row.caseType,
      status,
      openedBy: row.payer,
      openTx: row.openTx,
      payment: { txId: row.paymentTxId, amountTinybar: row.paymentTinybar.toString() },
      createdAt: row.createdAt.toISOString(),
      ...(row.lastError ? { lastError: row.lastError } : {}),
    };
  }));
}

module.exports = { getCaseStatus, listCourtCases, OUTCOME_LABEL };
