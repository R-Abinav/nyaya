# Nyaya — status for Abinav
Updated: 2026-12-06 14:30 IST (iteration 88)

## ⚠️ Blocking: backend/.env still has no keys (re-checked 13:45 IST Dec 6)
Empty: `OPERATOR_PRIVATE_KEY`, `SEPOLIA_RPC_URL`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `NEWSDATA_API_KEY`.
Nothing can be signed on Hedera or Sepolia and no juror/intake LLM call can run until they're filled.
**One key unlocks most of it:** `OPERATOR_PRIVATE_KEY` for `0xbaeE5F07C834F3d6e04beA62db4f305EE4151a59` (Hedera `0.0.10465526`, ~219 HBAR; also holds 0.079 Sepolia ETH — enough to renew nyaya.eth). With it the autopilot creates the Court account + HCS topics, renews nyaya.eth, retires the keyless jurors and spawns + funds new ones.

### The moment you paste the keys (takes ~5 min, all real testnet)
```bash
cd backend
node scripts/bootstrap.js --dry-run   # operator audit vs on-chain roles, no writes
node scripts/bootstrap.js             # creates + funds the Court account (50 HBAR), writes COURT_* and HCS topic ids to .env
node scripts/fleet.js ens-recover     # renews nyaya.eth + juror subnames on Sepolia (needs SEPOLIA_RPC_URL)
node scripts/fleet.js plan            # retire keyless jurors, spawn + fund replacements
# restart the backend (npm run dev), then open a first case:
QUOTE_ONLY=1 node scripts/hire-nyaya.js && node scripts/hire-nyaya.js
```

## ⚠️ nyaya.eth EXPIRED on Sepolia (2026-10-10) — anyone can register it
Renew it in the ENS Sepolia app if you can. Otherwise, once the operator key + SEPOLIA_RPC_URL are in: `cd backend && node scripts/fleet.js ens-recover`.

## What works now (local: backend :3000, frontend :5173)
- UI revamp committed (c624a94): Home, **Hire the Court** (/hire), **Court ledger** (/ledger), cases + case timeline. Every number from chain/backend; missing config shows the real error, never a fake number.
- Court API: `/court/quote`, x402-gated `/court/resolve` (real 402 from Blocky402), `/court/cases/:id`, `/court/ledger` (HCS mirror node).
- **Automatic case runner** (P0-5) runs inside the backend: scans real `CaseOpened` events on the live Resolver, `/health` shows its state. Pre-event cases (before block 43,940,348 = Dec 5 00:00 UTC) are marked historical and left alone.
- **Juror fleet** (P1-1): `node scripts/fleet.js audit|retire|spawn|ens-recover|evaluate`, read-only `GET /fleet`, `/fleet/evolution`, `/fleet/audit`. Audit reads live chain (verified). Writes wait for keys.
- README rewritten with the before/after table (8e2ab37).

## Since 11:15 IST (iteration 88)
- **`backend/scripts/bootstrap.js`** (be01a0f): one command, run once the keys are in. It checks the operator key against the on-chain operator, creates and funds the Court account, and writes the Court key/id and both HCS topic ids to `.env`. A fresh review caught a first-run bug, now fixed. It has never run on testnet.
- **E2E #2 fixes landed** (8e9d882, be01a0f):
  - Pre-event cases are labelled ETHOnline prior work.
  - Live cases show "awaiting outcome" (not "stalled") during the contract's 24h outcome window.
  - Juror badges say "inoperable: keys unavailable" where true.
  - The 404 page shows the live case count.
  - The curl snippet no longer kills your shell.
- **Bloxchain cut** (ce5ff80) under the plan's 3 pm rule, since no Sepolia keys can arrive before then. README, runbook and the /jurors panel say so. **Select only Hedera + ENS.**
- E2E pass #3 is running (14:30 IST).

## Earlier (iteration 62)
- **Bloxchain P1-2 scripts committed** (8b3ad76): `npm run blox:deploy | blox:policy | blox:allowed | blox:rejected` in packages/contracts. Official Sepolia addresses come from the package catalog. Evidence is only written after a second public RPC confirms the receipts. Waiting on keys.
- Found and deleted an untracked `deployments/bloxchain-sepolia.json` whose tx hashes **don't exist on Sepolia**, probably from a local-fork test. The scripts now refuse localhost/fork RPCs.
- **Demo runbook drafted:** `docs/DEMO-RUNBOOK.md` (clip order, fresh-case command, prizes, checklist). Case IDs get filled in once keys land.
- **Runner + fleet committed** (a80a065, 05134a0) after two fresh reviews; runner hardened (1e207a0).
- **E2E pass #1 done:** [docs/e2e/2026-12-06-0930/REPORT.md](e2e/2026-12-06-0930/REPORT.md). Three journeys failed because old cases and juror stats were invisible (200k-block event window). Fixed in 71df540: full history from the mirror node. Frontend fixes landed (7c1d216, cb4dcd1).
- **Fleet page** now shows live status, balances, a keys-unavailable flag, the nyaya.eth expiry, an evolution log and a Bloxchain governance panel (0752109). All of these show honest empty states until keys land.
- **Agent discovery card:** `GET /.well-known/agent-card.json` lists skills, endpoints and the live x402 price (0f882fa).
- E2E pass #2 is running (11:10 IST).

## HUMAN NEEDED, in order
1. Fill `backend/.env`: `OPERATOR_PRIVATE_KEY`, `SEPOLIA_RPC_URL`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `NEWSDATA_API_KEY`.
2. Renew nyaya.eth (or leave it to the autopilot after step 1).
4. Optional: `VITE_WALLETCONNECT_PROJECT_ID` in `frontend/.env` (free at dashboard.reown.com) — the shared id gets 403 from Reown; MetaMask still works without it.
5. Hosting: Render (backend, render.yaml) + Vercel (frontend) + free Postgres (Neon/Supabase) `DATABASE_URL`.
6. Outside payer for "Most Profitable Agent": another person/team runs `node backend/scripts/hire-nyaya.js`.

## Latest E2E report
- [Pass #2, 11:10 IST](e2e/2026-12-06-1110/REPORT.md): no blockers, 6 honesty/consistency issues (all fixed in 8e9d882 / be01a0f)
- [Pass #1, 09:30 IST](e2e/2026-12-06-0930/REPORT.md): 3 PASS, 2 PARTIAL (blocked by keys), 3 FAIL (fixed in 71df540)

## Risks
- Keys arriving late compress all on-chain evidence (Court account, outside payer, settled case, ENS fleet change, Bloxchain allowed/rejected) into the hours before the 5 pm freeze.
- Bloxchain: cut (14:15 IST). Submit with Hedera + ENS only.
- If the keys only arrive at 17:30, every new-work tx has to be created between 17:30 and recording. The runbook §0a sequence takes ~5 min, and a case then settles in ~10 min.
