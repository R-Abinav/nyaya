STATUS: IN PROGRESS
Updated: 2026-12-05 21:45 IST

## Next up
1. Wire `courtRoutes` + all-x402 evidence router into `backend/src/app.js` after builder agents finish (orchestrator).
2. Re-check `backend/.env` every iteration: as soon as OPERATOR_PRIVATE_KEY is set → run §6b wallet setup (Court account, new jurors, funding), then `createTopics.js`, then a real quote→resolve→case run.
3. Frontend: design research (docs/design/DESIGN.md) → tokens/components → Home, Hire the Court, Case detail, Court ledger.
4. P0-5 runner (code), P0-7 deploy prep (render.yaml / vercel.json + HUMAN steps).

## Done (task — commit hash — evidence link)
- P0-0 tag `pre-agentic-markets` → f79ee88 already on origin (verified `git ls-remote --tags`).
- P0-0 `.claude/rules` paths fixed (backend/**, frontend/**, packages/contracts/**); subgraph/MCP rules marked NOT BUILT; AI_USAGE.md created — see git log "chore(p0-0)".
- Local Postgres: brew `postgresql@14` started, db `nyaya`, `DATABASE_URL` written to backend/.env.

## In progress / partial
- (see Next up)

## Decisions (decision — why)
- Local Postgres via Homebrew postgresql@14 instead of Docker — Docker daemon not running; brew service already installed.
- Build Court/ledger/x402/runner code now even though keys are missing — so it runs the moment keys land; nothing is faked, all paths throw clear "missing COURT_PRIVATE_KEY"-style errors.

## Wallet / operator audit (§6b.1)
- On-chain `NyayaResolver(0x5bcF…47D1).operator()` = `0xbaeE5F07C834F3d6e04beA62db4f305EE4151a59` = Hedera `0.0.10465526`, balance ≈ 219.18 HBAR (mirror node, 2026-12-05 21:40 IST).
- `backend/.env` OPERATOR_PRIVATE_KEY is EMPTY → cannot confirm the key matches; cannot sign anything.
- All JUROR_*_PK EMPTY, COURT_* EMPTY, all LLM keys EMPTY, NEWSDATA/NEWS keys EMPTY, SEPOLIA_RPC_URL EMPTY.

## HUMAN NEEDED (exact steps)
1. **Fill `backend/.env`** (the file currently has only PORT/NODE_ENV/FRONTEND_ORIGIN/HEDERA_* set):
   - `OPERATOR_PRIVATE_KEY` = the key for `0xbaeE5F07C834F3d6e04beA62db4f305EE4151a59` (the deployed Resolver's operator + nyaya.eth owner). With this one key the agent can create the Court account, spawn new jurors and fund them itself.
   - `SEPOLIA_RPC_URL` (Alchemy/Infura Sepolia URL) — needed for ENS + anchor writes.
   - `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY` (free tiers) — without them no juror can rule and Court intake can't normalise questions.
   - `NEWSDATA_API_KEY` (newsdata.io free) — search_news evidence tool.
   - Optional: the old `JUROR_*_PK` / `JUROR_*_HOT_PK` if you still have them (otherwise old jurors are retired as "keys unavailable" and new ones spawned).
2. Nothing else needed yet.

## Cut (task — why — what README says)
- (none yet)
