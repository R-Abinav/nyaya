# AI usage (required by ETHGlobal)

## Agentic Markets (Dec 5–6, 2026) — everything after tag `pre-agentic-markets` (`f79ee88`)

The new work for ETHGlobal Agentic Markets was built with **Claude Code** (Anthropic, Claude Opus model),
running mostly unattended ("autopilot") under the human-written instructions that are committed in this repo:

| File | What it is |
|---|---|
| `CLAUDE.md` | Project rules and non-negotiables (no mocks, testnet only, secrets handling) |
| `AUTOPILOT.md` | How the unattended agent operates: progress file, subagents, review, browser E2E passes |
| `autopilot.sh` | The loop that re-launches Claude Code until the code freeze |
| `docs/AGENTIC-MARKETS-PLAN.md` | The task list (spec) the agent works through |
| `docs/PROGRESS.md` | The agent's working log: what was done, decisions, what a human must do |

How AI was used:
- **Code:** backend (`backend/src/services/court/*`, LLM provider chain, ledger, runner, legacy removal),
  frontend pages and design system, contract/ENS scripts. Written by Claude Code, reviewed by a separate
  reviewer agent against the no-mock rules, and run against Hedera testnet / Sepolia.
- **Design research:** a subagent browsed public prediction-market and explorer sites to extract layout
  patterns (`docs/design/DESIGN.md`). No branding or assets were copied.
- **Docs:** README, evidence file, demo runbook drafted by Claude Code.
- **At runtime:** the juror agents and the Court's question intake call free-tier LLMs
  (OpenRouter Nemotron free → Groq → Gemini fallback chain). The model that answered is recorded per call.

Human (Abinav): product idea, plan, priorities, wallet funding, API keys, hosting, video, submission.

Per-commit detail: every commit made by the agent carries a `Co-Authored-By: Claude` trailer.

## ETHOnline 2026 (prior work, up to `f79ee88`)

Prior work is described in the README section "Built at ETHOnline 2026". AI-assisted commits from that
period carry the same co-author trailer where applicable.
