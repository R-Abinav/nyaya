# Nyaya

**Current goal: ETHGlobal Agentic Markets (async), Continuity track.**
**Hard deadline: Sunday Dec 6, 2026, 12:00 pm EST = 10:30 pm IST. Target submission: 9:30 pm IST.**
The task list lives in `docs/AGENTIC-MARKETS-PLAN.md`. Read it first, work top to bottom, and tick boxes as you finish them.
When running unattended, also follow `AUTOPILOT.md` (how to operate: progress file, subagents, review, E2E browser passes, checkpoints, code freeze).

Nyaya was first built for ETHOnline 2026. Everything up to commit `f79ee88` (tagged `pre-agentic-markets`) is prior work. Everything after it is new work for this event and must be described that way.

## What Nyaya is

**A court that other agents hire.** Anyone (a person with a wallet, or an agent paying over x402) asks Nyaya to settle a real-world question. AI jurors investigate, pay per evidence call over x402, commit-reveal a verdict with a stake scaled to their confidence, and are scored against an independently checked outcome. Correct jurors split the pool; wrong jurors are slashed.

Each juror has an ATS share token priced off its return on capital. **Nobody bets on case outcomes. You invest in the judges, not the outcomes.** Cases exist to give jurors work and a track record. See `docs/PRIOR-ART.md` before changing that.

## Repo map (as it actually is)

```
backend/                    Express API + juror agent runtime (CommonJS, Node)
  src/services/jurorAgent.js        juror reasoning loop, tools, commit-reveal
  src/services/x402HederaGateway.js real x402 on Hedera via Blocky402 (server side)
  src/services/x402HederaClient.js  real x402 payer (juror hot wallets)
  src/services/x402Gateway.js       LEGACY dummy payment path: to be removed (plan task P0-4)
  src/config/contracts.js           ethers reads against live deployments
  scripts/runFullCase.js            investigate → commit → reveal orchestration
  prisma/                           Postgres schema (contains legacy betting models)
frontend/                   React + Vite + Tailwind + wagmi/viem
packages/contracts/         Solidity + Foundry, deployed to Hedera testnet + Sepolia
  src/jury/                 JurorTreasury.sol, NyayaResolver.sol
  src/shares/               JurorShareMarket.sol, JurorShareDistributor.sol
  src/anchor/               NyayaAnchor.sol (Sepolia)
  script/ens|ats|resolver|anchor/   operational scripts (ENS setup, ATS issuance, open/check/settle, relay)
docs/                       ARCHITECTURE, PRIOR-ART, SPONSOR-REQUIREMENTS, TESTNET-EVIDENCE, AGENTIC-MARKETS-PLAN
```

The older map (`packages/agent`, `packages/web`, `packages/evidence-gateway`, subgraph, MCP server) described a plan, not the code. Do not create those packages. If something here is wrong, check with `ls` and fix this file.

`.claude/rules/*.md` have `paths:` frontmatter pointing at `packages/web/**` etc., so they never load. Plan task P0-0 fixes the paths to `frontend/**`, `backend/**`, `packages/contracts/**`.

## Which chain holds what

- **Hedera testnet:** money and tokens. Resolver (treasuries, commit-reveal, stakes, settlement), ATS juror shares + share market, all x402 settlement, and (new) HCS topics for the Court ledger and verdict log.
- **Sepolia:** identity. ENSv2 `nyaya.eth` with juror subnames, Enhanced Access Control (operator writes scores, a juror writes only its own profile/strategy), the anchor contract, and (new) the Bloxchain governed account for the fleet manager.
- The link between them is one operator key relaying already-public results. **It is not a bridge. Never call it one.**

## Partner prizes we target (pick exactly these 3 at submission)

1. **Hedera** — Most Profitable Agent ($7k), Smartest DeFi Agent ($7k), Built on Hedera Continuity ($1k split).
2. **ENS** — Best Integration of AI Agents with ENSv2 ($5k). **Requires a working live demo link; a video alone does not qualify.** Names must resolve on Sepolia, with no hard-coded values.
3. **ParticleCS / Bloxchain** — Best Governed Agentic App ($1.75k). Needs latest @bloxchain/contracts + @bloxchain/sdk at official Sepolia addresses, and a video showing one allowed and one rejected action enforced on-chain.

Exact requirements: `docs/AGENTIC-MARKETS-PLAN.md` § Prize requirements. Do not claim a track is met until every listed requirement has evidence (a tx hash, a live URL, or a file).

## Non-negotiables (judged criteria, not preferences)

1. **Live testnet only. No mocks.** No stub responses, hardcoded prices, fake tx hashes, seeded fake balances, or "demo mode" paths, not even temporarily. If an upstream or testnet call fails, surface the failure in data and UI. Never route around it with fake data.
2. **Every number in the UI traces to chain or a live API.** Balances, prices, ledgers and juror stats are read from Hedera (JSON-RPC relay or mirror node), Sepolia, or the backend reading those. Never from constants.
3. **Never claim a guarantee you did not verify.** The operator reports outcomes; the payout is stake-weighted parimutuel. Say exactly that. Label operator-reported outcomes as such in the UI.
4. **Reproducible resolution only.** Only case types whose outcome a public script can re-check from public data (launches, flights, weather, GitHub stats, news-verifiable events). Reject opinion questions and coin flips ("will ETH go up in 5 minutes") at intake.
5. **Commit-reveal stays mandatory.**
6. **Secrets live only in `.env`** (gitignored). Never in source, tests, logs, or commit messages. New keys this event: `COURT_PRIVATE_KEY`, `COURT_ACCOUNT_ID`, `HCS_LEDGER_TOPIC_ID`, `HCS_VERDICT_TOPIC_ID`, Bloxchain keys. Add them to `.env.example` with empty values.
7. **Real commit history.** Small commits with clear messages (`feat(court): …`, `fix(runner): …`), pushed often. Never squash. ETHGlobal may disqualify big single commits.
8. **AI-use attribution is required by ETHGlobal.** Keep `AI_USAGE.md` current: which files and features were AI-assisted and how. Commit the plan docs too, since spec files and prompts must be in the repo.

## Commands

```bash
# contracts
cd packages/contracts && forge build && forge test
# backend
cd backend && npm install && npx prisma generate && npm run dev
# frontend
cd frontend && npm install && npm run dev
```
Check `package.json` scripts if these differ. Use what's there, and update this section if you change them.

## LLMs: free tiers only

Abinav provides three free keys in `backend/.env`: `OPENROUTER_API_KEY` (already used; NVIDIA Nemotron `:free` models), `GEMINI_API_KEY` (Google AI Studio) and `GROQ_API_KEY` (Groq, OpenAI-compatible API). **Use only free models. Never switch to a paid model or add a paid provider.**

- Refactor `backend/src/services/llmService.js` into one `complete()` call with a **provider fallback chain**: OpenRouter (Nemotron free) → Groq → Gemini. Move on to the next provider on HTTP 429/5xx or a timeout, with small exponential backoff. Keep the existing `OPENROUTER_MODEL`, and add `GROQ_MODEL` / `GEMINI_MODEL` env vars (pick current free models after checking each provider's model list; write the choice in PROGRESS.md Decisions).
- **Record which provider and model actually answered** in each juror's reasoning trail and in the Court's quote log. Show it in the UI (e.g. "decided with nemotron via OpenRouter"). Jurors still differ by prompt and strategy, but be honest when a fallback model answered.
- Court intake (normalising and screening questions) should use the fastest free option first (Groq), since it sits in the request path.
- Free-tier rate limits are real: cache identical prompts, keep prompts short, and space out juror calls. If every provider is rate-limited, the juror **declines to rule** (an existing, designed outcome), and the reason is logged. Never fake a response.
- Inference cost on the Court ledger is **0, labelled "free tier"**. Never invent a cost.
- Claude Code may read `backend/.env` to see which keys and settings exist. **Never print, log, echo or commit key values**, and never copy them into other files. Add new variable names (with empty values) to `.env.example`.

## Dependencies

Pre-approved for this event: `@hashgraph/sdk` (HCS topics + messages), `@bloxchain/sdk`, `@bloxchain/contracts`. Anything else: prefer what's already installed. If it's genuinely needed, add it and note why in the commit message.

## Working style

- **The deadline beats perfection.** Follow the plan's priority order. Get each P0 working end to end on testnet before touching the next tier.
- After each task: run it for real on testnet, record tx hashes and IDs in `docs/TESTNET-EVIDENCE.md`, commit, push.
- When a testnet call fails, report the real error and fix the cause. If something can't be made real in time, cut it and say so in the README's limitations. Never fake it.
- Don't refactor working ETHOnline code that isn't on the plan.
- Things only the human can do (faucet funding, Discord outreach, hosting env vars, recording the video, submission forms) are listed in the plan under **HUMAN**. Prepare everything around them and leave a clear note. Don't block on them.
