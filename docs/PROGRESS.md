STATUS: IN PROGRESS
Updated: 2026-12-06 14:40 IST

## Next up
**ABINAV'S DECISIONS (14:45 IST, written by his interactive session; read before continuing):**
- **NEW, TOP PRIORITY: demo slate in `docs/DEMO-MARKETS.md`** (Abinav's brief + engineering notes). Open Hero A (a rocket launch or flight settling 12:00–15:30 UTC) through the Court NOW, then Hero B / jurors-disagree per the notes, then the case-page UI polish if P0 is green. Fill the case IDs + IST settlement times into DEMO-RUNBOOK.md.
- **Bloxchain (P1-2) is back on.** Sepolia keys exist now (operator has Sepolia ETH; nyaya.eth renewed). Run `packages/contracts` blox:deploy → blox:policy → blox:allowed → blox:rejected, record the real receipts in TESTNET-EVIDENCE.md, and switch README/runbook/jurors panel from "cut" back to real evidence, so the partner picks are Hedera + ENS + Bloxchain. **Timebox: if allowed + rejected are not both confirmed on Sepolia by 16:00 IST, cut it again with the real error in README limitations.** It must not push the 17:00 freeze.
- Old ETHOnline juror keys don't exist. The retire + spawn of juror-4/5/6 (38b494c) is confirmed as the right call.
- Pinata: real JWTs landed ~14:55 IST. AGENT_PINATA_JWT and OPERATOR_PINATA_JWT are set in backend/.env and both pass /data/testAuthentication (200); pin scope not yet exercised. The backend needs a restart to load them. Do it after cases 11/12 settle (already planned), then confirm the next case pins its trail + outcome to IPFS (store: 'ipfs').

(iteration 88, ~14:40 IST Dec 6 — KEYS LANDED ~14:05)
1. Watch cases 11 + 12 through reveal → outcome → settle → ENS relay (runner, automatic). Record settle txs in TESTNET-EVIDENCE.
2. Commit fleet activateHot fix (fresh reviewer running) and frontend E2E #3 fixes (builder running → reviewer → smoke → commit).
3. Restart backend once both commits land; run a case scheduled to settle ~18:30–19:30 IST for the recording (COURT_COMMIT_WINDOW_SEC / COURT_RESOLUTION_DELAY_SEC); fill DEMO-RUNBOOK case IDs.
4. README: replace "pending keys" limitations with real evidence; E2E pass #4 (post-keys) before 17:00 freeze.

## Done (task — commit hash — evidence link)
- Keys landed ~14:05 IST: Court 0.0.11759453 + HCS topics 0.0.11759454/0.0.11759456 + nyaya.eth renewed to 2027-12-06 (human ran bootstrap + ens-recover; evidence 3037607).
- Fleet turnover: skeptic/pragmatist/maverick retired (keys unavailable), juror-4/5/6.nyaya.eth spawned on probation, ERC-8004 ids 11991-11993 — 38b494c, evidence a8efdba.
- First x402-hired Court cases: #11 (evidence calls failed: hollow hot wallets, honestly recorded) and #12 (real x402 evidence payments via Blocky402) — a8efdba. Payer = builder-funded test payer 0.0.11759750 (NOT outside revenue).
- Hollow hot wallets completed (HIP-583) + spawn activateHot step (uncommitted, in review).
- E2E #2 frontend fixes — 8e9d882 (fresh reviewer APPROVE) + follow-ups be01a0f (awaiting_outcome stage in 24h GRACE_PERIOD, safe curl snippet, exact sell max, audit-pending badge).
- backend/scripts/bootstrap.js (operator audit vs Resolver/Treasury operator(), Court account via AccountCreateTransaction ECDSA+alias, HCS topics) — be01a0f. Reviewed (child-env dotenv bug found + fixed). Not run: no operator key.
- Bloxchain cut documented — ce5ff80.
- E2E pass #2 — docs/e2e/2026-12-06-1110/REPORT.md (118376e): no blockers, 6 major (honesty/consistency). Backend era flag 29e0eeb (pre-event cases labelled; dummy-evidence disclosed); README disclosure; hire-nyaya QUOTE_ONLY.
- trust proxy for https URLs behind Render — 5df95e5.
- P2 A2A-style discovery card /.well-known/agent-card.json (live pricing or real config error) — 0f882fa.
- Fleet evolution log + Bloxchain governance panels on /jurors — 0752109 (reviewed; Sepolia/Hedera link rule matches backend).
- E2E #1 frontend fixes (fleet/audit on cards, nyaya.eth expired notice, curl quoting, docket stalled cases, outcome vs badge, opener wording) — 7c1d216, cb4dcd1.
- E2E pass #1 — docs/e2e/2026-12-06-0930/REPORT.md (4e86653). 3 FAIL journeys all from 200k-block event window → fixed 71df540 (mirror-node full-history reader config/resolverLogs.js; verified case 10 outcome + 3 jurors, skeptic casesJudged 5).
- GET /fleet/governance (Bloxchain view, re-verifies receipts live) — cb578a7.
- Runner hardening: staticCall preflight, parked operator steps, ENS relay skips while nyaya.eth expired (live-verified expired) — 1e207a0.
- P0-5 automatic runner (scan/investigate/commit/reveal/check/settle/relay; trail sealed until commit deadline; LL2 abbrev fix; relay preflight) — a80a065. Reviewed twice (fresh). Testnet case run pending keys.
- P1-1 fleet manager (audit/retire/spawn/ens-recover/evaluate CLI + read-only /fleet API; fleet.json identities) — 05134a0. Writes pending keys.
- P1-2 Bloxchain scripts (official catalog addresses, independent receipt check before evidence, fork RPC refused) — 8b3ad76. Not run: keys pending.
- DEMO-RUNBOOK draft — b5aa756.
- README rewrite (before/after, Court flow, limitations) + AI_USAGE — 8e2ab37.
- UI revamp (Home, /hire, /ledger, case timeline) + frontend review fixes, routes wired — c624a94. Smoke: pages render, real 'Court not configured' errors, no fake numbers (logs/smoke-*.png).
- P0-0 tag `pre-agentic-markets` → f79ee88 already on origin (verified `git ls-remote --tags`).
- P0-0 `.claude/rules` paths fixed (backend/**, frontend/**, packages/contracts/**); subgraph/MCP rules marked NOT BUILT; AI_USAGE.md created — see git log "chore(p0-0)".
- P0-6 legacy betting backend removed — 58dcd9d (no seeded balances; /juror/investigate + /demo admin-key only).
- P0-4 code: all 7 evidence tools behind real x402 routes, dummy path deleted — 17ac32d. `grep -ri dummy backend/src` clean. Testnet run pending keys.
- LLM provider chain (OpenRouter→Groq→Gemini) — f9cf045. Not yet exercised: no LLM keys.
- P0-1..P0-3 code: Court signer, HCS ledger/verdict log, x402 /court/resolve, intake, adaptive pricing, createTopics.js, hire-nyaya.js — 2bb6b0e. Verified without keys: 402 challenge from live Blocky402, mirror-node reader on real topics (incl. 3-chunk message), case status on real case 10. On-chain/HCS writes pending keys.
- Design spec docs/design/DESIGN.md — 9adef7a. P1 research (ENSIP keys, ERC-8004 + Bloxchain Sepolia addresses verified) — c479473.
- Deploy configs: render.yaml (backend Blueprint), frontend/vercel.json — c479473.
- Local Postgres: brew `postgresql@14` started, db `nyaya`, `DATABASE_URL` written to backend/.env.

## In progress / partial
- (see Next up)

## Decisions (decision — why)
- Spawn funding main 10 / hot 5 / treasury 10 HBAR (AUTOPILOT says 'roughly' 20/10) — operator had 168 HBAR; Hedera gas per commit/reveal is far below 1 HBAR, and case bounties/operator gas need the rest.
- Builder-funded test payer 0.0.11759750 (6 HBAR from operator) for our own hires; labelled as such in WALLETS.md, evidence and README — never counted as outside revenue.
- Case stage 'awaiting_outcome' for [resolutionTime, +24h) on non-pre-event cases; 'stalled' only after the contract's GRACE_PERIOD (when cancel() opens) or for pre-event cases — mirrors NyayaResolver exactly.
- Bootstrap creates the Court with AccountCreateTransaction (ECDSA key + EVM alias) rather than an EVM transfer — a transfer makes a hollow account with no key on the mirror node, which courtSigner.verifyKeyMatchesAccount would reject.
- Pre-event cases (#1–#10) labelled 'ETHOnline 2026 (prior work)' via era flag instead of excluded — their returns are the contract's own returnBps (share prices depend on it); disclose rather than recompute.
- Resolver events read from the mirror node contract-logs API (full history, incremental cache) instead of eth_getLogs — Hashio caps ranges at ~7 days; runner/chain.js keeps its own chunked scanner (it only needs new blocks).
- Deleted untracked packages/contracts/deployments/bloxchain-sepolia.json (08:50 IST): its deployTx/guardBatchTx return null receipts on Sepolia and the account has no code — not real chain data (likely a local-fork test run). Never commit it; the scripts regenerate it from real receipts.
- nyaya.eth expired on Sepolia → first Sepolia action once keys land is ens-recover (renew/re-register parent, then juror subnames with fresh expiry); Bloxchain + fleet scripts check parent expiry on-chain and refuse to run while expired — found by builder-bloxchain reading ETHRegistry 0xbdc8…f0e2.
- Local Postgres via Homebrew postgresql@14 instead of Docker — Docker daemon not running; brew service already installed.
- GROQ_MODEL default `openai/gpt-oss-120b`, GEMINI_MODEL default `gemini-3.8-flash`, OPENROUTER_MODEL `nvidia/nemotron-3.5-lightning:free` — current free-tier models per provider docs (checked 2026-12-05).
- /court/resolve uses x402 library classes but verifies+settles BEFORE the handler (stock middleware settles after) — so the Court never spends the bounty on openCase without being paid.
- Court case types limited to rocket-launch, flight-delay, github-stars — exactly what the public resolution checker can re-check. On-chain question ends with ` [params:<json>]` so anyone can re-run the checker from chain alone.
- Evidence prices per call: launch 0.005, flight 0.008, weather 0.003, repo-stars 0.003, repo-activity 0.005, news 0.01 HBAR; payTo = operator account (the gateway operator), separate from the Court.
- Short schedule defaults: commit window 360 s, resolution delay 240 s (~10 min per case).
- Third-party design screenshots kept local only (gitignored) — not ours to redistribute.
- Playwright MCP switched to bundled Chromium (`--browser chromium`) — Google Chrome isn't installed.
- Build Court/ledger/x402/runner code now even though keys are missing — so it runs the moment keys land; nothing is faked, all paths throw clear "missing COURT_PRIVATE_KEY"-style errors.

## Wallet / operator audit (§6b.1)
- On-chain `NyayaResolver(0x5bcF…47D1).operator()` = `0xbaeE5F07C834F3d6e04beA62db4f305EE4151a59` = Hedera `0.0.10465526`, balance ≈ 219.18 HBAR (mirror node, 2026-12-05 21:40 IST).
- `backend/.env` OPERATOR_PRIVATE_KEY is EMPTY → cannot confirm the key matches; cannot sign anything.
- All JUROR_*_PK EMPTY, COURT_* EMPTY, all LLM keys EMPTY, NEWSDATA/NEWS keys EMPTY, SEPOLIA_RPC_URL EMPTY.

## HUMAN NEEDED (exact steps)
0. **URGENT — nyaya.eth EXPIRED on Sepolia (2026-10-10 20:51 UTC).** ETHRegistry getState → AVAILABLE; latestOwner was the operator 0xbaeE…1a59; juror-a/b/c subnames also expired (findOwner = 0x0). Anyone can register it right now. Fix: fill `OPERATOR_PRIVATE_KEY` + `SEPOLIA_RPC_URL` and make sure 0xbaeE5F07C834F3d6e04beA62db4f305EE4151a59 has ≥0.05 Sepolia ETH (ethglobal.com/faucet or Alchemy faucet); the autopilot then runs `node backend/scripts/fleet.js ens-recover` (renew/re-register parent, then subnames). If you can, renew it yourself in the ENS Sepolia app now.
1. **Fill `backend/.env`** (the file currently has only PORT/NODE_ENV/FRONTEND_ORIGIN/HEDERA_* set):
   - `OPERATOR_PRIVATE_KEY` = the key for `0xbaeE5F07C834F3d6e04beA62db4f305EE4151a59` (the deployed Resolver's operator + nyaya.eth owner). With this one key the agent can create the Court account, spawn new jurors and fund them itself.
   - `SEPOLIA_RPC_URL` (Alchemy/Infura Sepolia URL) — needed for ENS + anchor writes.
   - `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY` (free tiers) — without them no juror can rule and Court intake can't normalise questions.
   - `NEWSDATA_API_KEY` (newsdata.io free) — search_news evidence tool.
   - Optional: the old `JUROR_*_PK` / `JUROR_*_HOT_PK` if you still have them (otherwise old jurors are retired as "keys unavailable" and new ones spawned).
2. Nothing else needed yet.

## Cut (task — why — what README says)
- P1-2 Bloxchain governed account — decided 14:15 IST: plan cut rule (not working by 3 pm); needs BLOX_BROADCASTER_PRIVATE_KEY + operator Sepolia access, neither present and human away until 17:30. Scripts (8b3ad76) kept, unrun. README Partner section + Limitations say 'cut, never run'; runbook selects Hedera + ENS only.
