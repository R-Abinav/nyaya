# AI usage (required by ETHGlobal)

## Agentic Markets (Dec 5–6, 2026): everything after tag `pre-agentic-markets` (`f79ee88`)

The new work for ETHGlobal Agentic Markets was built with **Claude Code** (Anthropic, Claude Opus model). It ran mostly unattended ("autopilot"), following human-written instructions that are committed in this repo.

### How the agent was organised

- **Orchestrator** (the main Claude Code session): reads the plan, splits work by repo area so no two agents edit the same files, integrates the results, runs them, and commits and pushes in small commits.
- **Builder subagents**, one per feature area: Court and HCS ledger, LLM chain, runner, fleet, Bloxchain, frontend, docs.
- **Reviewer subagents**: fresh agents that did not write the code. They check each diff against the no-mock, secrets and honesty rules in `CLAUDE.md` before it is committed.
- **E2E-tester subagents**: fresh agents that drive the running app in a browser (Playwright MCP) as a first-time judge would.
- **Design-research subagent**: browsed public prediction-market and explorer sites to learn layout patterns. No branding or assets were copied. Screenshots stay local (gitignored).

### Spec and prompt files in the repo

| File | What it is |
|---|---|
| `CLAUDE.md` | Project rules and non-negotiables: no mocks, testnet only, secrets handling, free-tier LLMs only, honest claims |
| `AUTOPILOT.md` | How the unattended agent operates: progress file, subagents, review, browser E2E passes, checkpoints, code freeze |
| `autopilot.sh` | The loop that re-launches Claude Code until the code freeze |
| `docs/AGENTIC-MARKETS-PLAN.md` | The task list (spec) the agent works through, including the prize requirements |
| `docs/design/DESIGN.md` | UI design spec ("a courtroom with a trading terminal"), written by the agent from design research |
| `docs/API-COURT.md` | Court API contract shared between the backend and frontend builders |
| `docs/P1-RESEARCH.md` | Agent research notes: ENSIP-25/26/31 record keys, ERC-8004 and Bloxchain Sepolia addresses |
| `docs/PROGRESS.md`, `docs/STATUS.md` | The agent's working log and status for the human: done, decisions, what a human must do |
| `.claude/rules/*.md` | Per-area coding rules loaded for `backend/**`, `frontend/**`, `packages/contracts/**` |

### What was AI-assisted (files and features)

All of the following were written by Claude Code, reviewed by a separate reviewer agent, and run against Hedera testnet and Sepolia where keys allowed. Testnet runs still waiting on keys are marked pending in the README.

- **Court** (`backend/src/services/court/*`, `backend/src/routes/courtRoutes.js`): Court signer, question intake and screening, adaptive pricing, quotes, the x402 payment gate for `/court/resolve`, case opener, case status, HCS client, ledger, verdict log, and `hcs://` evidence trails.
- **Scripts:** `backend/scripts/createTopics.js`, `backend/scripts/hire-nyaya.js` and `backend/scripts/bootstrap.js` (one-command operator audit + Court account + HCS topics). `backend/scripts/runFullCase.js` was refactored to be callable as a function.
- **x402 for every evidence tool** (`backend/src/services/x402HederaGateway.js`, `jurorAgent.js`). Removal of the dummy payment path (`x402Gateway.js`).
- **LLM provider fallback chain** (`backend/src/services/llmService.js`): OpenRouter, then Groq, then Gemini, with provider and model attribution.
- **Automatic case runner** (`backend/src/services/runner/*`, Prisma migration `0004_runner_case`).
- **Juror fleet** (`backend/src/config/fleet.json`, `backend/src/services/fleet/*` incl. `governance.js`, `backend/src/config/jurors.js`, `backend/scripts/fleet.js`, `backend/src/routes/fleetRoutes.js`).
- **Bloxchain governed account scripts** (`packages/contracts/script/bloxchain/*`: config, deploy, policy, allowed and rejected action). The agent ran them unattended on Sepolia on Dec 6 and generated the broadcaster, fleet-manager and recovery keys into the gitignored `backend/.env`. It also found and worked around the SDK's mis-encoded `ROLES` export. A fresh reviewer agent approved the fixes. One wrong test write (`status=active` on a retired juror) was caught by the agent and corrected on-chain; it is disclosed in the README.
- **Autopilot docs:** `docs/DEMO-RUNBOOK.md`, `docs/e2e/*` (E2E reports written by a separate tester agent driving a real browser with Playwright).
- **Legacy outcome-betting removal** (commit `58dcd9d`).
- **Frontend revamp** (`frontend/src/**`): Home, Hire the Court, Court ledger, case timeline, shared kit components, formatting helpers, styles, Tailwind config.
- **Deploy configs:** `render.yaml` and `frontend/vercel.json`.
- **Docs:** `README.md`, this file, `docs/TESTNET-EVIDENCE.md` additions, `docs/API-COURT.md`, `docs/design/DESIGN.md`, `docs/P1-RESEARCH.md`, progress and status files.

### AI at runtime (part of the product)

The juror agents and the Court's question intake call **free-tier** LLMs: OpenRouter Nemotron free, then Groq, then Gemini. The provider and model that actually answered are recorded per call and shown in the UI. If every provider is rate-limited, the juror declines to rule. Inference cost is logged as 0 ("free tier").

### Dec 6 afternoon (judge-review fixes, AI-assisted)
- `backend/src/services/llmService.js`, `backend/src/services/jurorAgent.js`, `backend/src/config/jurors.js`: Claude Code added the per-juror primary LLM provider with recorded fallbacks, plus short persona evidence approaches. Abinav set the rule that prompts are never tuned so a specific juror wins.
- `frontend/src/**`: Claude Code hid ETHOnline cases by default behind a toggle, muted retired jurors and fixed the E2E #4 minors. After that, Abinav's own session took over the UI for a declutter pass.
- `backend/src/services/runner/index.js`: Claude Code made `/health` report a remote-runner heartbeat on API-only hosts.
- Operations run by Claude Code with the existing scripts:
  - juror-6's ATS token issuance (`script/ats/issueJurorShareToken.ts`) and one share buy;
  - permissionless `cancel()` of the stalled ETHOnline cases;
  - opening flight cases #15–#17 over x402 with the builder test payer.
  Every tx is in `docs/TESTNET-EVIDENCE.md`.
- The judge review (`docs/JUDGE-REVIEW.md`) was produced with an AI judging rubric at Abinav's request. He chose the fix order.

### What the human did (Abinav)

Abinav came up with the product idea and set the direction, the plan and the priorities. He decided which prizes to target. He provides the wallet and API keys (written only to the gitignored `backend/.env`), funds the testnet accounts, sets up hosting, does Discord outreach for outside payers, records and narrates the demo video in his own voice, and submits.

Per-commit detail: every commit made by the agent carries a `Co-Authored-By: Claude` trailer.

## ETHOnline 2026 (prior work, up to `f79ee88`)

The prior work is summarised in the README section "ETHOnline deployment (prior work)". AI-assisted commits from that period carry the same co-author trailer where applicable.
