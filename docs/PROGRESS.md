STATUS: IN PROGRESS
Updated: 2026-12-05 22:55 IST

## Next up
(iteration 7, started 22:50 IST Dec 5 — keys still EMPTY in backend/.env)
Running in parallel (uncommitted until integrated):
- builder-runner: P0-5 runner (backend/src/services/runner/**, runFullCase.js refactor, /health in app.js, server.js).
- builder-frontend: finishing UI revamp from the uncommitted token/lib work (frontend/**): Home, Hire the Court, Cases/Case detail, Ledger; demo trigger out of nav.
- builder-fleet: P1-1 code + §6b juror identities from backend/src/config/fleet.json, services/fleet/**, scripts/fleet.js, routes/fleetRoutes.js.
- reviewer-backend DONE (1 blocker: verdict parser maps 'not met'→Yes / 'undetermined'→No; 8 should-fix). builder-review-fixes applying #1-#15 in jurorAgent/llmService/court/**/courtRoutes/hire-nyaya.
- DEFERRED until runner lands (file overlap): `@unique` on CourtCase.paymentTxId (prisma), CORS limited to FRONTEND_ORIGIN (app.js).
- builder-bloxchain: P1-2 scripts in packages/contracts/script/bloxchain/**, docs/BLOXCHAIN.md.
Then: apply review fixes (court/**) → reviewer on each builder diff → commit+push each → full E2E pass #1 → P1-2 Bloxchain code.
If a run ends mid-way: check `git status`; uncommitted files in those areas are the builders' partial work. Build-check, then review and commit them.

## Done (task — commit hash — evidence link)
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
- (none yet)
