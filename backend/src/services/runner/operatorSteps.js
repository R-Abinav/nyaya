/**
 * Operator-side steps, ported from packages/contracts/script/resolver/{runResolutionChecker,settleCase}.ts
 * (those CLIs stay as they are), plus permissionless cancel() for a case whose outcome window closed:
 *
 *   publishOutcomeEvidence  the checker's raw evidence -> IPFS (operator's own Pinata key) or, with no Pinata
 *                           key, the HCS verdict topic (hcs://<topic>/<seq>) via court/verdictLog.js
 *   submitOutcome           NyayaResolver.submitOutcome from OPERATOR_PRIVATE_KEY (operator-only on-chain)
 *   settleCase / cancelCase permissionless; signed by the operator key, or by the Court key if the operator key
 *                           is absent (the signer used is returned and recorded)
 *
 * Plus publishJurorTrail for the juror reveal (agent's own Pinata key, else HCS). Each publisher refuses to
 * run when neither store is configured and says exactly what is missing.
 */
const env = require('../../config/env');
const { pinReasoningTrailToIpfs } = require('../agentPinata');
const { publishEvidenceTrail } = require('../court/verdictLog');
const { requireCourtEnv, getCourtWallet } = require('../court/courtSigner');
const { getHederaOperator, sendResolverTx } = require('./chain');
const { BlockedError, jsonSafe } = require('./util');

function hcsVerdictTopicConfigured() {
  try {
    requireCourtEnv(['HCS_VERDICT_TOPIC_ID']);
    return true;
  } catch {
    return false;
  }
}

const HCS_STORE_VARS = ['COURT_ACCOUNT_ID', 'COURT_PRIVATE_KEY', 'HCS_VERDICT_TOPIC_ID'];

/** Pinata v3 file upload with an explicit key (same API as agentPinata.js / pinataOperator.ts). */
async function pinJson(jwt, data, name) {
  const json = JSON.stringify(data, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
  const body = new FormData();
  body.append('file', new Blob([json], { type: 'application/json' }), `${name}.json`);
  body.append('network', 'public');
  const response = await fetch('https://uploads.pinata.cloud/v3/files', { method: 'POST', headers: { Authorization: `Bearer ${jwt}` }, body });
  if (!response.ok) throw new Error(`Pinata v3 file upload failed: ${response.status} ${await response.text()}`);
  const parsed = await response.json();
  if (!parsed.data || !parsed.data.cid) throw new Error(`Pinata response had no cid: ${JSON.stringify(parsed)}`);
  return parsed.data.cid;
}

/** A juror's reasoning trail, published after the commit deadline. Returns { evidenceCid, store }. */
async function publishJurorTrail({ caseId, juror, trail, name }) {
  if (env.AGENT_PINATA_JWT) return { evidenceCid: await pinReasoningTrailToIpfs(trail, name), store: 'ipfs' };
  if (hcsVerdictTopicConfigured()) {
    const { uri } = await publishEvidenceTrail({ caseId: String(caseId), juror, trail });
    return { evidenceCid: uri, store: 'hcs' };
  }
  throw new BlockedError('reveal_blocked', [`AGENT_PINATA_JWT or (${HCS_STORE_VARS.join(', ')})`]);
}

/** The checker's raw evidence. Returns { evidenceCid, store }. */
async function publishOutcomeEvidence({ caseId, caseType, outcome }) {
  const payload = jsonSafe({ caseId: String(caseId), caseType, determinedAt: new Date().toISOString(), ...outcome });
  const operatorJwt = process.env.OPERATOR_PINATA_JWT;
  if (operatorJwt) return { evidenceCid: await pinJson(operatorJwt, payload, `nyaya-case-${caseId}-outcome`), store: 'ipfs' };
  if (hcsVerdictTopicConfigured()) {
    const { uri } = await publishEvidenceTrail({ caseId: String(caseId), juror: 'resolution-checker', trail: payload });
    return { evidenceCid: uri, store: 'hcs' };
  }
  throw new BlockedError('outcome_blocked', [`OPERATOR_PINATA_JWT or (${HCS_STORE_VARS.join(', ')})`]);
}

async function submitOutcome({ caseId, ruling, evidenceCid }) {
  const operator = await getHederaOperator();
  const { txHash } = await sendResolverTx(operator, 'submitOutcome', [BigInt(caseId), ruling, evidenceCid], 'submitOutcome');
  return { submitTx: txHash };
}

/** Operator key if present, else the Court key (settle/cancel are permissionless). */
async function permissionlessSigner() {
  if (env.OPERATOR_PRIVATE_KEY) return { signer: await getHederaOperator(), signedBy: 'operator' };
  try {
    requireCourtEnv();
  } catch {
    throw new BlockedError('settle_blocked', ['OPERATOR_PRIVATE_KEY (or COURT_ACCOUNT_ID + COURT_PRIVATE_KEY)']);
  }
  return { signer: getCourtWallet(), signedBy: 'court' };
}

function findEvent(resolver, receipt, name) {
  for (const log of receipt.logs) {
    try {
      const parsed = resolver.interface.parseLog(log);
      if (parsed && parsed.name === name) return parsed;
    } catch {
      // not a resolver log
    }
  }
  return null;
}

async function settleCase(caseId) {
  const { signer, signedBy } = await permissionlessSigner();
  const { txHash, receipt, resolver } = await sendResolverTx(signer, 'settle', [BigInt(caseId)], 'settle');
  const settled = findEvent(resolver, receipt, 'CaseSettled');
  return {
    settleTx: txHash,
    signedBy,
    caseSettled: settled
      ? jsonSafe({
        outcome: Number(settled.args.outcome),
        pool: settled.args.pool,
        correctStake: settled.args.correctStake,
        remainderToCaseBountyTreasury: settled.args.remainderToCaseBountyTreasury,
        rolledIn: settled.args.rolledIn,
        rolledOut: settled.args.rolledOut,
      })
      : null,
  };
}

async function cancelCase(caseId) {
  const { signer, signedBy } = await permissionlessSigner();
  const { txHash } = await sendResolverTx(signer, 'cancel', [BigInt(caseId)], 'cancel');
  return { cancelTx: txHash, signedBy };
}

module.exports = { publishJurorTrail, publishOutcomeEvidence, submitOutcome, settleCase, cancelCase };
