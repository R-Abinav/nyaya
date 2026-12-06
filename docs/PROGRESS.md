STATUS: IN PROGRESS
Updated: 2026-12-06 16:00 IST (iteration 92)

## Next up
- **(iter 92, 16:00 IST)** Render STILL stale at 15:55 (live /health has no `runner.host`, `ok:false`) and frontend `lib/format.ts:131` HCS link still unfixed (Abinav's session owns frontend). Both stay the only blockers to STATUS: DONE. Re-check each iteration; don't edit frontend/ or hosting.
- Local note: the Excalidraw MCP server (pid 34725) listens on 127.0.0.1:3000 while our backend listens on [::]:3000. `curl localhost:3000` reaches ours via ::1, but use `http://[::1]:3000` in scripts to be sure. The live link (Render) is unaffected.
- **(iter 91, 15:55 IST) To reach STATUS: DONE:** (a) Abinav's session fixes frontend `lib/format.ts:131` HashScan HCS link (E2E #5 B1; my cross-session message was HELD undelivered, so the frontend items live only in docs/e2e/2026-12-06-1545/REPORT.md + STATUS.md) — verify on https://nyaya-court.vercel.app/ledger that SEQ links open /transaction/<ts>; (b) Render redeployed to ≥ d35515e (/health `runner.host`='remote', `/fleet` juror-6 active) — HUMAN/Abinav's session. Once both are verified (quick re-check of journeys 4–7 on the live link), write STATUS: DONE. Don't edit frontend/.
- Gemini fix 41567ca (thought_signature) is unverified live: Gemini quota is exhausted ("exceeded your current quota") and OpenRouter hit free-models-per-day at ~15:45; only Groq answers. Re-test with /tmp-style 2-turn tool call when quota returns.
- **(iter 91, 15:50 IST) NOW:** E2E pass #5 running (docs/e2e/2026-12-06-1545/). Fix backend journey blockers only; UI bugs → note for Abinav's session (frontend is theirs). Then STATUS: DONE if green. Local backend must keep running until #15/#16 settle ~19:50 IST.
- UI note for Abinav's declutter pass: show `/health` `runner.note` (e.g. "running on the operator's machine") when `runner.host === 'remote'`.
- **OPEN THE ITEM-5 FLIGHT CASES THROUGH RENDER (Abinav, 15:40 IST):** run `hire-nyaya.js` with `NYAYA_URL=https://nyaya-court.onrender.com` (the test payer is fine) rather than localhost. That's the first paid `/court/resolve` on the live Render backend, which an outside payer will use next, and it's untested there. Check: the 402 → payment → openCase on Render works, the case appears on https://nyaya-court.vercel.app, and the local runner picks it up. If Render's resolve fails, record the exact error here and in STATUS.md (the free Render instance takes ~50 s to wake).
- **FRONTEND HANDED BACK (Abinav's session, 16:02 IST): declutter pass done and deployed to https://nyaya-court.vercel.app** (252adba, aae4400, 6a3447c, 2323cdd). The frontend is yours again, for fixes only before the freeze. What changed, so E2E #5 checks it:
  - Case page: one card per juror (status, verdict, confidence, stake, return, evidence summary with 'show calls', model, commit/reveal/evidence links); 'How this resolves' box (source, params, commit by, resolves, reported by); 'On-chain proof' row at the bottom (opener, open tx, verdict log, ledger, raw JSON). Settlement table unchanged. The fallback label now uses the trail's `llm.preferred` / `llm.fallback`.
  - Home: 4 counters (revenue, margin incl. cost, cases resolved, serving jurors with can-act / probation / investable). Runner banner: LIVE 'runner on the operator's machine' while the shared heartbeat is under 2 min old, 'Runner offline' otherwise. **The DEGRADED backend item is solved in the UI; no backend change needed.**
  - Jurors: serving jurors as cards (wallet facts are on each juror's page), retired jurors in a compact table with a sell link, fleet events show 'show N on-chain txs', duplicate live activity removed.
  - Hire: opens on 'For agents, over x402'; flight-delay described as 'still on the ground at the resolution time'; flight placeholder.
- **LIVE LINK IS UP (Abinav's session, 15:35 IST):** frontend **https://nyaya-court.vercel.app** (Vercel project `nyaya-court`, root `frontend`), backend **https://nyaya-court.onrender.com** (Render free web service `srv-dcaivgojo6nc73bi5esg`, Oregon, autoDeploy from main, build also runs `forge build` for ABIs, RUNNER_ENABLED=false, Render Postgres shared with the local backend). Checked: every endpoint 200, CORS ok, a live rocket-launch quote via Groq. **The local backend stays the only runner.** Don't touch hosting. Put both URLs in README top + DEMO-RUNBOOK. To redeploy the frontend: `cd frontend && vercel deploy --prod --yes`; the backend redeploys itself on push.
  - **No rocket launch fits the recording window** (Launch Library: next is OneWeb 21, Dec 7 15:50 UTC). **Hero A = a flight-delay case** landing 13:00–14:30 UTC.
  - github-stars quotes fail on Render with GitHub 403 (no GITHUB_TOKEN, shared IP rate limit). Fine, since stars isn't the hero; README limitation if it matters.
0. **ABINAV (15:20 IST): JUDGE REVIEW FIXES. Keep this item until done.** Read `docs/JUDGE-REVIEW.md` and follow the `PRIORITY UPDATE (Dec 6, 3:20 pm IST)` section at the end of AUTOPILOT.md, in its order: README consistency + DIVE in prior art → era-default case lists with a 'Show ETHOnline cases' toggle (+ cancel stalled #2/#5/#7/#9 on-chain if the contract allows) → one live juror investable (ATS token) or the probation end date shown → per-juror primary LLM → 1–2 rocket-launch/flight-delay cases settling 18:30–20:00 IST (one via /court/resolve). Open those cases earlier if waiting would miss the launch/flight. **Case #13 (github-stars) is not the recording hero; case #11's slash is.** Don't set STATUS: DONE until this is done or cut with a reason.
0b. **TIMING (15:15 IST, see the 'finale sequence' section at the end of DEMO-MARKETS.md):** the 'buy shares in a live juror' step needs a 3rd graded case + promotion + ATS issuance (separate script) **before the loop stops at 17:00**. Case #13 settles 18:41, too late. Open a short-schedule rocket-launch/flight-delay case settling by ~16:15 → promote → issue the ATS token → one real buy, done by 16:50. Otherwise write the exact remaining commands into DEMO-RUNBOOK.md for Abinav's session.
(iteration 89, ~15:05 IST Dec 6)
1. Restart backend (cases 11/12 settled, runner idle) so AGENT_/OPERATOR_PINATA_JWT load; set COURT_COMMIT_WINDOW_SEC/COURT_RESOLUTION_DELAY_SEC so a fresh case settles ~18:30–19:30 IST; hire it with the test payer; confirm trail/outcome pinned to IPFS (store 'ipfs'). Fill DEMO-RUNBOOK §2 with its id.
2. E2E pass #4 (fresh e2e-tester; include /jurors Bloxchain panel, cases 11/12) before 17:00 freeze; fix journey blockers only.
3. Final docs: README top, AI_USAGE (Bloxchain fixes), STATUS. Then STATUS: DONE once E2E green.

Abinav's 14:45 decisions (handled): Bloxchain reinstated → DONE 14:52 (allowed + 2 rejected on Sepolia). Old juror keys don't exist → retire/spawn confirmed. Pinata JWTs present → restart pending (step 1).

## Done (task — commit hash — evidence link)
- (iter 92) juror-5 promoted by runner after case 17 (eb7424b). juror-5 ATS token NYJ5 0x4885…9133 (deployEquity 0x3348…afd2, register 0x021e…f616, control list true ×2, price 1.995 ℏ) + real buy 0.25 NYJ5 by test payer (0x1b1f…6eea) — see git log "feat(ats): juror-5"; evidence in TESTNET-EVIDENCE.
- (iter 91) Reviewer fix: Gemini thought_signature + no retry on timeout/daily-quota — 41567ca. Case #17 (first paid Render /court/resolve) settled, outcome no, juror-5/6 correct, juror-4 declined — evidence. E2E #5 report 70d88b4 (no failed journeys; B1 frontend link + B3 Render stale pending).
- (iter 91) Judge fixes ALL 5 done: README (1122236); era toggle + muted retired + E2E#4 minors (36f9916, frontend now handed to Abinav); juror-6 NYJ6 + buy (1122236); per-juror LLM (3284401, live: case 17 shows preferred/fallback); flight cases #15/#16 over x402 settling ~19:47 IST (fdc2219). Render paid path verified: case #17 hired via onrender.com /court/resolve, local runner picked it up. /health remote-runner heartbeat fix d35515e. Vercel redeployed 15:42.
- (iter 91) Judge fix 1 README consistency + DIVE + live link — 1122236. Judge fix 3: juror-6 (promoted on case 14) ATS token NYJ6 0xcf03…a05d + real buy 0.70 shares by test payer — 1122236 (evidence). Judge fix 2 (on-chain half): stalled #2/#5/#7/#9 cancelled — 1122236. E2E #4 fixes (HashScan tx links, /hcs/:topic/:seq, withdrawn spend) — 3f6f2ab.
- P1-2 Bloxchain LIVE on Sepolia: account 0xBf94…1C83, policy, allowed setText(juror-a status retired), rejected setResolver (ResourceNotFound) + rejected .eth register (TargetNotWhitelisted) — 9f46fb3 (fresh reviewer APPROVE), evidence + README/runbook 12d10a9.
- Cases 11 + 12 settled + ENS relayed by runner (11: juror-6 slashed, consensus wrong; 12: all correct) — evidence 12d10a9.
- Fleet activateHot fix 6825077; E2E #3 UI fixes 25909e2; README real evidence a5f9d20.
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
- Issued juror-5's ATS token as soon as it was promoted (iter 92) — it is the best live juror (3/3, +99.5%), so the demo can contrast a winning judge (1.995 ℏ) with the slashed one (juror-6, ≈0.86 ℏ) under the same pricing rule. Cost ≈13 ℏ operator gas (15M gas limit, Hedera bills ≥80%); operator left ≈43 ℏ, enough for runner settles/relays.
- Item 5 demo cases = flight-delay, not rocket-launch — LL2 lists no launch Dec 6 10:00–15:00 UTC (next: OneWeb 21, Dec 7 15:50 UTC). Picked aircraft cruising toward Europe over Pakistan (KLM844 484cbb, AFR157 3965a6) so OpenSky coverage over Turkey/Europe is likely at resolution ~14:00 UTC; no schedule API is wired, so outcomes are genuinely unknown to us.
- juror-6 ATS issuance reused its real keys via JUROR_PK/HOT_PK (script's reuse mode), so no throwaway keys were printed.
- Bloxchain BROADCASTER_ROLE recomputed (keccak256) — @bloxchain/sdk 2.0.2 ROLES export is hex-of-hex (66 bytes), viem rejects it; asserted equal to EngineBlox.BROADCASTER_ROLE.
- Bloxchain allowed action = governed status write, not a subname spawn — a spawn would create a juror-less subname under nyaya.eth; setText of status is explicitly in the plan's allowed list.
- Generated BLOX broadcaster/fleet-manager/recovery keys (backend/.env only; recovery key kept as BLOX_RECOVERY_PRIVATE_KEY so recovery is not lost); broadcaster funded 0.02 Sepolia ETH from operator.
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
0. (resolved 14:05: nyaya.eth renewed to 2027-12-06)
1. **Fill `backend/.env`** (the file currently has only PORT/NODE_ENV/FRONTEND_ORIGIN/HEDERA_* set):
   - `OPERATOR_PRIVATE_KEY` = the key for `0xbaeE5F07C834F3d6e04beA62db4f305EE4151a59` (the deployed Resolver's operator + nyaya.eth owner). With this one key the agent can create the Court account, spawn new jurors and fund them itself.
   - `SEPOLIA_RPC_URL` (Alchemy/Infura Sepolia URL) — needed for ENS + anchor writes.
   - `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY` (free tiers) — without them no juror can rule and Court intake can't normalise questions.
   - `NEWSDATA_API_KEY` (newsdata.io free) — search_news evidence tool.
   - Optional: the old `JUROR_*_PK` / `JUROR_*_HOT_PK` if you still have them (otherwise old jurors are retired as "keys unavailable" and new ones spawned).
2. Nothing else needed yet.

## Cut (task — why — what README says)
- (none currently; Bloxchain reinstated and done 14:52 IST)
