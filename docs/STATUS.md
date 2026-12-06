# Nyaya — status for Abinav
Updated: 2026-12-06 ~14:45 IST (iteration 88)

## ✅ Keys landed (~14:05 IST) — the Court is live on testnet
- **Court** `0.0.11759453`, HCS ledger `0.0.11759454`, verdicts `0.0.11759456`; **nyaya.eth renewed** to 2027-12-06 (your bootstrap + ens-recover run).
- **Fleet turnover:** the 3 ETHOnline jurors were retired ("keys unavailable"; history + shares kept). **juror-4/5/6.nyaya.eth** were spawned on probation, with ERC-8004 ids 11991–11993. Txs are in `docs/TESTNET-EVIDENCE.md`; addresses in `docs/WALLETS.md`.
- **First x402-hired cases:**
  - **#11**: evidence calls failed. The new hot wallets were "hollow" Hedera accounts; the failure is recorded honestly. Fixed in 6825077, and spawn now completes them automatically.
  - **#12**: **real x402 evidence payments** through Blocky402, with different call counts per juror. NO consensus 73.1%.
  - Both were paid by our **builder-funded test payer `0.0.11759750`**, so they are NOT outside revenue.
  - The runner is driving both to outcome + settlement now. Watch http://localhost:5173/cases/12.
- Intake is live on Groq (`openai/gpt-oss-120b`). It rejects coin flips and already-decided thresholds. Jurors answered with Nemotron free via OpenRouter.

## ⚠️ Usage limit
The Claude account hit its 5-hour limit at ~14:40 IST for subagents (resets **18:40 IST**). The last frontend commit (25909e2) was verified by build, grep and a browser smoke test instead of a fresh reviewer. If the autopilot goes quiet before 18:40, that's why.

## Your steps at checkpoint 2 (in order)
1. **Live demo link (required for ENS):** `docs/DEMO-RUNBOOK.md` §0b (Neon/Render + Vercel). Run only ONE case runner: once Render runs, start local with `RUNNER_ENABLED=false`. Your `DATABASE_URL` already points at Render Postgres.
   - If the Render backend is already up with the operator/Court keys, the two runners share a DB. Juror keys (JUROR_4/5/6_*) exist only in local `backend/.env`, so copy them to Render if Render should run the jurors.
2. **Outside payer** (Hedera "Most Profitable Agent"): someone else runs `node backend/scripts/hire-nyaya.js` against the public URL. The script now warns if their account is hollow.
3. **Record:** runbook §0 + §3 (start a fresh case ~10 min before the case clip; the default schedule settles in ~10 min).
4. **Select only Hedera + ENS** (Bloxchain cut).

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
