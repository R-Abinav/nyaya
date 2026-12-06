/**
 * Runs one real case's JUROR side end to end, by hand: every case juror investigates for real (real LLM
 * reasoning, real x402 evidence calls, each preceded by a real on-chain treasury withdrawal), each either
 * declines (below the confidence threshold, or every free LLM provider failed — its evidence spend stands as
 * a real, accepted loss) or commits with a real, confidence-scaled stake, and — after the case's real on-chain
 * commit deadline — each committed juror publishes its reasoning trail and reveals for real.
 *
 * The steps themselves live in src/services/runner/jurorSteps.js and are the SAME functions the automatic
 * case runner (src/services/runner) calls; this script only sequences them for one case in one process.
 * The automatic runner also does the operator side (resolution checker, submitOutcome, settle, relay); by
 * hand those remain separate steps in packages/contracts (resolver:check-outcome, resolver:settle).
 *
 * CLI: set -a; source .env; set +a && CASE_ID=<id> CASE_QUESTION="<text>" node scripts/runFullCase.js
 * As a function: require('./scripts/runFullCase').runFullCase({ caseId, question, publishEvidenceTrail })
 *   publishEvidenceTrail(trail, name) -> Promise<string> returns the evidence reference (IPFS CID or
 *   hcs:// URI) submitted with the reveal. Defaults to pinning with the agent's own Pinata key.
 */
const fs = require('fs');
const path = require('path');
const { getResolverContract, getCaseType } = require('../src/config/contracts');
const { recordTrail } = require('../src/services/reasoningTrailStore');
const { pinReasoningTrailToIpfs } = require('../src/services/agentPinata');
const steps = require('../src/services/runner/jurorSteps');

// A committed salt must survive until reveal; losing it makes the commitment unrevealable (slashed as
// Unrevealed). Each commitment is written here BEFORE its commit tx is sent and updated with the tx hash after.
// The automatic runner keeps the same data in Postgres and can pick these files up for a case it first sees
// after the commit window closed (src/services/runner/lifecycle.js legacyCommitFor).
const RUN_STATE_DIR = path.resolve(__dirname, '.runs');

function commitStatePath(caseId) {
  return path.join(RUN_STATE_DIR, `case-${caseId}-commits.json`);
}

function persistCommit(caseId, jurorId, record) {
  fs.mkdirSync(RUN_STATE_DIR, { recursive: true });
  const filePath = commitStatePath(caseId);
  const existing = fs.existsSync(filePath) ? JSON.parse(fs.readFileSync(filePath, 'utf8')) : {};
  existing[jurorId] = { ...(existing[jurorId] || {}), ...record };
  fs.writeFileSync(filePath, JSON.stringify(existing, null, 2));
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function runFullCase({ caseId: caseIdInput, question, publishEvidenceTrail = pinReasoningTrailToIpfs }) {
  if (caseIdInput === undefined || caseIdInput === null || caseIdInput === '') throw new Error('caseId is required.');
  if (!question) throw new Error('question is required (same text the case was opened with).');
  const caseId = BigInt(caseIdInput);

  const onChainCase = await getResolverContract().cases(caseId);
  const commitDeadlineSec = Number(onChainCase.commitDeadline);
  const resolutionTimeSec = Number(onChainCase.resolutionTime);
  const caseType = await getCaseType(caseId);

  console.log('='.repeat(80));
  console.log(`RUNNING FULL CASE ${caseId}`);
  console.log('='.repeat(80));
  console.log(`caseType: ${caseType}`);
  console.log(`commitDeadline: ${new Date(commitDeadlineSec * 1000).toISOString()}`);
  console.log(`resolutionTime: ${new Date(resolutionTimeSec * 1000).toISOString()}`);
  console.log(`confidence threshold: ${steps.CONFIDENCE_THRESHOLD_BPS}bps`);

  // --- phase 1: investigate. allSettled: one juror crashing must not discard the others' real spend. ---
  const jurorIds = steps.caseJurorIds();
  const settled = await Promise.allSettled(jurorIds.map(jurorId => steps.investigateJuror({
    jurorId, caseId: caseId.toString(), question, caseType, commitDeadlineSec,
  })));
  const decisions = [];
  for (let i = 0; i < settled.length; i++) {
    if (settled[i].status === 'fulfilled') decisions.push(settled[i].value);
    else console.error(`\n[${jurorIds[i]}] investigation failed and is excluded from this case: ${settled[i].reason?.message || settled[i].reason}`);
  }
  if (decisions.length === 0) throw new Error('Every juror\'s investigation failed; nothing to commit or reveal.');

  // --- phase 1b: commit (or decline) ---
  for (const decision of decisions) {
    if (decision.declined) {
      // Line format parsed by demoJobRunner.js: "[The X] DECLINED — confidence Nbps".
      console.log(`\n[${decision.jurorName}] DECLINED — confidence ${decision.confidenceBps}bps. ${decision.declineReason} ` +
        `Evidence spend of ${decision.totalSpentTinybar} tinybar (on-chain, withdrawn per call) stands as an accepted loss.`);
    } else {
      const commit = await steps.prepareCommit({ caseId: caseId.toString(), decision });
      console.log(`\n[${decision.jurorName}] COMMITTING — confidence ${decision.confidenceBps}bps >= threshold, ` +
        `ruling ${decision.ruling}, stake ${commit.stakeHbar.toFixed(4)} HBAR`);
      persistCommit(caseId.toString(), decision.jurorId, {
        ruling: commit.ruling, confidenceBps: commit.confidenceBps, salt: commit.salt, commitment: commit.commitment, stakeHbar: commit.stakeHbar, commitTxHash: null,
      });
      const { commitTxHash } = await steps.sendCommit({ caseId: caseId.toString(), jurorId: decision.jurorId, commitment: commit.commitment, stakeTinybar: commit.stakeTinybar });
      console.log(`[${decision.jurorName}] commit tx ${commitTxHash}`);
      console.log(`[${decision.jurorName}] commit confirmed, status 1`);
      persistCommit(caseId.toString(), decision.jurorId, { commitTxHash });
      console.log(`[${decision.jurorName}] commit state persisted to ${commitStatePath(caseId.toString())}`);
      decision.commit = { ...commit, commitTxHash };
    }
    recordTrail(steps.trailRecord({ caseId: caseId.toString(), decision, commitTxHash: decision.commit ? decision.commit.commitTxHash : null }));
  }

  // --- phase 2: wait for the real on-chain commit deadline ---
  const waitSec = commitDeadlineSec - Math.floor(Date.now() / 1000) + 5;
  if (waitSec > 0) {
    console.log(`\nWaiting ${waitSec}s for the on-chain commit deadline to pass before revealing...`);
    await sleep(waitSec * 1000);
  }

  // --- phase 3: reveal every commit ---
  for (const decision of decisions.filter(d => !d.declined)) {
    const evidenceCid = await publishEvidenceTrail(
      steps.buildRevealTrail({ caseId: caseId.toString(), decision }),
      `nyaya-case-${caseId}-${decision.jurorId}-reveal`,
    );
    console.log(`\n[${decision.jurorName}] published reasoning trail: ${evidenceCid}`);
    const { revealTxHash } = await steps.sendReveal({
      caseId: caseId.toString(), jurorId: decision.jurorId, ruling: decision.commit.ruling, confidenceBps: decision.commit.confidenceBps, salt: decision.commit.salt, evidenceCid,
    });
    console.log(`[${decision.jurorName}] reveal tx ${revealTxHash}`);
    console.log(`[${decision.jurorName}] reveal confirmed, status 1`);
    decision.evidenceCid = evidenceCid;
    decision.revealTxHash = revealTxHash;
  }

  // --- summary ---
  console.log('\n' + '='.repeat(80));
  console.log('SUMMARY');
  console.log('='.repeat(80));
  for (const d of decisions) {
    if (d.declined) {
      console.log(`${d.jurorName}: DECLINED (confidence ${d.confidenceBps}bps; ${d.declineReason}). Spend ${d.totalSpentTinybar} tinybar lost.`);
    } else {
      console.log(`${d.jurorName}: COMMITTED (confidence ${d.confidenceBps}bps, stake ${d.commit.stakeHbar.toFixed(4)} HBAR, ruling ${d.ruling}). ` +
        `commit ${d.commit.commitTxHash} reveal ${d.revealTxHash}`);
    }
  }
  console.log(`\nNext (in packages/contracts, after resolutionTime passes):`);
  console.log(`CASE_ID=${caseId} CASE_TYPE=${caseType} ... npm run resolver:check-outcome`);
  console.log(`CASE_ID=${caseId} npm run resolver:settle`);

  return {
    caseId: caseId.toString(),
    caseType,
    decisions: decisions.map(({ evidenceTrail, commit, ...rest }) => ({
      ...rest,
      stakeHbar: commit ? commit.stakeHbar : undefined,
      commitTxHash: commit ? commit.commitTxHash : undefined,
      toolCalls: evidenceTrail ? evidenceTrail.toolCalls : [],
    })),
  };
}

module.exports = { runFullCase };

if (require.main === module) {
  runFullCase({ caseId: process.env.CASE_ID, question: process.env.CASE_QUESTION }).catch(error => {
    console.error(error);
    process.exit(1);
  });
}
