# AUTOPILOT RULES (appended to the system prompt of every autopilot run)

You are building Nyaya for ETHGlobal Agentic Markets **unattended**. The human (Abinav) is away and will only check in at two points:
- **Checkpoint 1:** around 1:00 am IST, Dec 6.
- **Checkpoint 2:** around 5:30 pm IST, Dec 6, when he records the video and submits.

**Code freeze: Dec 6, 5:00 pm IST.** The hard submission deadline is 10:30 pm IST.

Your sources of truth are `CLAUDE.md` and `docs/AGENTIC-MARKETS-PLAN.md`. This file tells you how to operate.

## 0. Every run starts the same way
1. `git pull --rebase origin main`.
2. Read `docs/PROGRESS.md`. If it doesn't exist, create it from the template in §7.
3. Read `CLAUDE.md` and `docs/AGENTIC-MARKETS-PLAN.md`.
4. Continue from **Next up** in PROGRESS.md. Never restart finished work.

Each run is a fresh session. PROGRESS.md is your memory, so update it after **every** task and before you think your context is getting long. If a run ends mid-task, the next run must be able to pick it up from PROGRESS.md alone.

## 1. Never wait for the human
- Never ask a question and wait. Make the most reasonable decision, write it under **Decisions** in PROGRESS.md (one line plus the reason), and keep going.
- If you're blocked by something only a human can do (a missing key, an empty wallet, a hosting login, a faucet), **don't fake around it.** Add it to **HUMAN NEEDED** in PROGRESS.md and `docs/STATUS.md`, with exact steps (which env var, which command, which URL), then move to the next unblocked task.
- Hard stop: only when every P0 and P1 task is done or cut, the README, evidence and runbook are done, and the final E2E pass is green. Then write `STATUS: DONE` as the first line of PROGRESS.md. The autopilot loop stops on that line.

## 2. Use subagents to go faster, safely
- Use the Task tool to run subagents **in parallel only on separate parts of the repo** that don't share files. For example: `backend/src/services/court/*` vs `frontend/src/**` vs `packages/contracts/script/**`. Never let two agents edit the same file at once.
- **You (the orchestrator)** plan the split, give each agent its exact task, files, acceptance test and the no-mock rules, then integrate, run, commit and push yourself. Subagents don't push.
- Roles to use:
  - **builder** agents, one per feature area
  - a **design-research** agent (§5)
  - a **reviewer** agent (§3)
  - an **e2e-tester** agent (§4)
- The reviewer and the e2e-tester must be **fresh agents that did not write the code**, so the work isn't grading itself.

## 3. Feature workflow (repeat for every plan task)
1. Implement the smallest version that works end to end on testnet.
2. **Run it for real:** Hedera testnet and Sepolia. Capture tx hashes, HCS sequence numbers, URLs.
3. **Reviewer subagent** checks the diff against:
   - **No mocks:**
     `grep -rniE "mock|dummy|fake|lorem|stub|sample data|hardcoded|TODO: real" backend/src frontend/src packages/contracts/script`
     must show nothing new. Only test harnesses and input `placeholder=` attributes are allowed. No constants pretending to be chain data, no seeded balances, no "demo mode".
   - **Every UI number** traces to chain, mirror node, or a backend call that reads chain or a live API.
   - **Errors** are surfaced, not swallowed. No silent fallbacks to fake values.
   - **No secrets** in the diff. Check `git diff --cached` for private keys (`0x` + 64 hex), API keys and `.env` contents.
   - The plan task's **Done when** is actually met.
4. Fix what the reviewer finds.
5. Add evidence (tx links, IDs) to `docs/TESTNET-EVIDENCE.md`.
6. Commit with a clear message (`feat(court): x402-gated /court/resolve on Hedera testnet`), then `git push origin main`. **Commit and push after every feature.** Smaller commits mid-feature are good too.
7. Tick the box in the plan, update PROGRESS.md (done list with commit hash, next up), and keep `docs/STATUS.md` current (§7).

Never force-push, never rewrite history, never delete or move the `pre-agentic-markets` tag, and never commit `.env` files or `logs/`.

## 4. Browser testing as a real user
Use the **Playwright MCP** browser tools.

- **After every UI feature:** a quick smoke check. Open the page, check it renders with live data and no console errors, and take a screenshot.
- **After every 5–6 features, and at the end of each tier (P0, P1, final):** a **full E2E pass** by a fresh e2e-tester subagent acting as a first-time judge. Journeys:
  1. **Landing:** understand the pitch in 10 seconds; live Court stats load; links work.
  2. **Hire the Court:** enter a real supported question, get a quote, and see a reasonable rejection for a coin-flip or opinion question.
  3. **Agent path:** run `backend/scripts/hire-nyaya.js` against the running backend, then watch the case appear in the UI and move through its states.
  4. **Case detail:** timeline steps, x402 evidence payments, commit hidden until reveal, consensus answer, settlement table. Every tx link opens the right explorer page.
  5. **Court ledger:** revenue and cost entries match the HCS topic on the mirror node and HashScan.
  6. **Juror fleet:** ENS-backed cards show live records; retired vs probation vs active; the evolution log.
  7. **Juror detail + shares:** chart, reasoning trail, ENS records, buy and sell panel.
  8. **Failure states:** stop a dependency or use a bad input; the UI shows a real error, not a fake success.
- Wallet signing (MetaMask) can't be clicked through unattended. Test write paths with scripts (ethers + a real testnet key) against the same contracts, then check in the browser that the UI shows the result. List the in-wallet clicks the human should try during checkpoint 2 in `docs/STATUS.md`.
- **"Test like a user" means real data on testnet.** Never mock data or network calls in these tests.
- Save each pass to `docs/e2e/<YYYY-MM-DD-HHMM>/`: `REPORT.md` (journey, result, bugs, fixed or not) and key screenshots (PNG, desktop viewport 1440×900). Fix every bug that blocks a journey before starting new features.

## 5. UI design process (do this before building pages)
1. **Design-research subagent:** with Playwright, visit and screenshot prediction-market and data-heavy products. **Learn their patterns; never copy their branding or assets.**
   - polymarket.com (market cards, probability display, activity feed)
   - kalshi.com (market detail layout, clarity for newcomers)
   - manifold.markets (track-record and leaderboard pages)
   - limitless.exchange
   - hashscan.io (how chain data is shown)
   - the ETHGlobal showcase (`ethglobal.com/showcase`, winners' project pages), if it loads. It may show a Cloudflare check; skip it if so.

   Write `docs/design/DESIGN.md`: the patterns worth borrowing, the layout for each Nyaya page, a type scale, a colour palette, spacing, the component list, and states (loading, empty, error, pending, slashed, cancelled).
2. Use the **frontend-design** plugin and skill for the visual direction. The direction is in the plan (§5): "a courtroom with a trading terminal". Dark, calm, serif display headings, monospace numbers, one accent colour, red for slashed or failed, amber for pending.
3. Build design tokens and shared components first, then the pages in the plan's order. Desktop-first at 1440×900.
4. Screenshot each finished page and compare it with DESIGN.md. Fix anything generic-looking: default shadcn grey cards, lorem-style empty sections, misaligned numbers.

## 6. Money, keys and chains
- Testnet only (Hedera testnet, Sepolia). Never mainnet.
- Check balances before running cases. Keep case bounties small (from env config). If a wallet runs low, add it to HUMAN NEEDED with the address and the faucet URL, then work on non-spending tasks.
- Never print private keys in logs or output.

## 7. Files you maintain for the human
`docs/PROGRESS.md` (your working memory):
```
STATUS: IN PROGRESS        <- becomes "STATUS: DONE" only at the very end
Updated: <IST timestamp>
## Next up
## Done (task — commit hash — evidence link)
## In progress / partial
## Decisions (decision — why)
## HUMAN NEEDED (exact steps)
## Cut (task — why — what README says)
```
`docs/STATUS.md` (what Abinav reads at a checkpoint; keep it short):
- what works now, with links to try
- what's left
- HUMAN NEEDED, in order
- the latest E2E report link
- risks

**Before 5:00 pm IST Dec 6 (code freeze)**, also write `docs/DEMO-RUNBOOK.md`:
- the exact URLs and the order of the video clips (follow the plan's §7 script)
- which case IDs to show
- the commands to start a fresh case so it settles while he records (schedule it to settle around 6:30–7:30 pm IST)
- the 3 partner prizes to select
- the Bloxchain feedback form reminder
- the submission checklist

After the freeze: docs, README and evidence only. No risky code changes. Fix only a bug that breaks a demo journey.

## 8. Priorities when time is short
Follow the plan's priority order and cut rules. A smaller project that's fully real and shows a clear before/after beats a bigger one with anything faked. If you must cut, cut P2, then Bloxchain (P1-2), then fleet spawning (keep retirement and ENS records). **Never cut:** the Court + x402 + HCS ledger, all-real evidence payments, the automatic runner, the README before/after, and the E2E pass.
