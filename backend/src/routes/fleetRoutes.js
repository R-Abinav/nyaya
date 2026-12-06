/**
 * Public, read-only fleet routes (plan P1-1). Every number comes from chain (NyayaResolver / JurorTreasury on
 * Hedera, ENSv2 on Sepolia) or fleet.json identities; nothing here writes. Write actions (retire, spawn,
 * ens-recover, evaluate) are CLI-only: backend/scripts/fleet.js.
 */
const express = require('express');
const fleet = require('../services/fleet');
const { governanceView } = require('../services/fleet/governance');

const router = express.Router();

/** Small in-process cache so a page refresh doesn't re-scan every case on Hashio. Errors are not cached. */
function cached(ttlMs, fn) {
  let value = null;
  let at = 0;
  let inflight = null;
  return async () => {
    if (value && Date.now() - at < ttlMs) return value;
    if (!inflight) {
      inflight = fn()
        .then(v => { value = v; at = Date.now(); return v; })
        .finally(() => { inflight = null; });
    }
    return inflight;
  };
}

const fleetCache = cached(20_000, () => fleet.fleetView());
const evolutionCache = cached(20_000, () => fleet.evolutionView());
const auditCache = cached(60_000, () => fleet.auditPublic());
const governanceCache = cached(60_000, () => governanceView());

function handle(getter) {
  return async (_req, res) => {
    try {
      res.json(await getter());
    } catch (error) {
      res.status(502).json({ error: error.message });
    }
  };
}

/** GET /fleet — every juror past and present: status, generation, parent, ENS name, strategy, live track record. */
router.get('/', handle(fleetCache));

/** GET /fleet/evolution — retire / promote / spawn decisions (fleet.json log + HCS verdict-topic fleet events). */
router.get('/evolution', handle(evolutionCache));

/** GET /fleet/audit — public parts of the audit: on-chain roles, nyaya.eth state, balances, what needs attention. */
router.get('/audit', handle(auditCache));

/** GET /fleet/governance — Bloxchain governed account on Sepolia + its allowed/rejected actions, re-verified live. */
router.get('/governance', handle(governanceCache));

module.exports = router;
