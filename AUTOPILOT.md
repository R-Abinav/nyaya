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
- You may read `backend/.env` (and any frontend `.env`) to learn which keys and settings exist. Never print, echo, log or commit their values.
- LLMs: free keys only (OpenRouter Nemotron free, Groq, Gemini), with the fallback chain described in `CLAUDE.md` § LLMs. Do the llmService refactor early (as part of P0-3), because the Court intake and every juror depend on it. If all three providers are rate-limited, pause LLM-heavy work, do non-LLM tasks (UI, docs, ENS scripts), and retry later. Never stub an LLM answer.

## 6b. Wallet and key setup (do this first, right after P0-0)
Abinav filled the API keys and `OPERATOR_PRIVATE_KEY`. The juror keys, the Court account, Pinata and possibly `DATABASE_URL` are empty. **You create what can be created. Never fake what can't.** Never print any key; work with derived addresses only.

1. **Audit the operator.** Derive its address. Look it up on the Hedera mirror node (`/api/v1/accounts/<evm address>`) for its account ID and HBAR balance, and check its Sepolia ETH balance. Compare it with on-chain roles: `NyayaResolver.operator()`, the JurorTreasury and JurorShareMarket admin and issuer roles, the ATS roles, and who owns `nyaya.eth` and its EAC roles. Write the result in PROGRESS.md.
2. **Juror keys.** If a `JUROR_*_PK` is empty, or doesn't derive to the address in `backend/src/config/jurors.js`, that juror can't be operated:
   - **If the operator matches the deployed contracts:** keep the deployments. Mark the old jurors **retired ("keys unavailable")**, with their history still visible, and **spawn new jurors** with freshly generated keys (main + hot wallet each): register them in JurorTreasury, fund them, create ENS subnames and EAC roles with the existing scripts, and put them on probation (no share token until 3 graded cases). This is the P1-1 fleet mechanism, so build it now and use it for this. Update `jurors.js` to read juror identities from a config or deployments file instead of hard-coded addresses.
   - **If the operator does *not* match** (Resolver operator, ENS owner, etc.): do a **fresh deployment** of the Hedera contracts and the `nyaya.eth` ENS setup with this operator, using the existing deploy and ENS scripts. Update the deployments file, and keep the old deployment addresses in the README as ETHOnline evidence. Mention "redeployed for Agentic Markets" in the before/after table.
3. **Court account.** Generate a new ECDSA key and create its Hedera testnet account from the operator (`@hashgraph/sdk` `AccountCreateTransaction` with an ECDSA key + EVM alias, or a transfer to the new EVM address so the account is created automatically). Write `COURT_ACCOUNT_ID` and `COURT_PRIVATE_KEY` to `backend/.env`.
4. **Funding from the operator** (testnet HBAR): roughly Court 50, each new juror main key 20, each hot wallet 10. Keep at least 20 on the operator. If the operator doesn't have enough, fund the Court first, then one juror, and add **HUMAN NEEDED: top up operator `<address>`** (Hedera faucet: portal.hedera.com; Sepolia: ethglobal.com/faucet or the Alchemy faucet).
5. **Storing keys.** Generated keys go only in the gitignored `.env` files (`backend/.env`, and `packages/contracts/.env` where scripts need them). Make sure `.gitignore` covers `.env*` except `.env.example`. Commit **public addresses only** to `docs/WALLETS.md` (role, address, Hedera account ID, HashScan link).
6. **No Pinata JWT.** Use the HCS verdict topic as the evidence store: write each juror's evidence trail and the checker's evidence as HCS messages (the SDK splits messages over 1 KB into chunks) and use `hcs://<topicId>/<sequenceNumber>` as the `evidenceCid` string on-chain. The UI resolves it through the mirror node. This is real, verifiable, and uses a Hedera service. Record it in Decisions and the README. If a Pinata JWT appears later, IPFS pinning can be added back.
7. **No `DATABASE_URL`.** Locally, start Postgres with Docker (`docker run -d --name nyaya-pg -e POSTGRES_PASSWORD=<random> -p 5432:5432 postgres:16`), write `DATABASE_URL`, and run the Prisma migrations. For hosting, add HUMAN NEEDED: "create a free Postgres (Neon, Supabase or Render) and set DATABASE_URL". If Docker isn't available, add it to HUMAN NEEDED and work on DB-free tasks.
8. **Empty `GITHUB_TOKEN`.** Call the GitHub API without auth (low rate limit). Cache responses and don't loop. Never use the human's `gh` CLI token for this.
9. **LLM keys.** If a key returns 401/403, try the commented fallback key in `.env` if there is one (Gemini has one). Otherwise drop that provider from the chain and note it in PROGRESS.md.
10. Remove `DUMMY_X402_COST_HBAR` from `.env` and `.env.example` as part of P0-4.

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

## PRIORITY UPDATE (Dec 6, 3 pm IST): juror diversity (small, before the freeze)
**Order:** open Hero A from `docs/DEMO-MARKETS.md` first. Then make this change, restart the backend (which also loads the Pinata JWTs), then open Hero B / the jurors-disagree case, so that case runs on the diversified jurors. If demo prep is behind, skip this change: opening the demo cases on time matters more.
1. Add an optional `llmPrimary` field to each juror's strategy in fleet.json (and its ENS strategy record): skeptic line = gemini, pragmatist line = groq, maverick line = openrouter. llmService.complete() takes a preferred provider and tries it first, then falls back to the others. Record the provider and model that actually answered (already done) and show it on each juror's verdict card.
2. Prompts by persona: Skeptic must search for evidence against the leading answer (terms like delayed, postponed, denied, scrubbed) and needs one primary-data tool plus one news source. Pragmatist uses the primary-data tool first and stops once it answers. Maverick uses news and early signals and may decide from the first strong signal.
3. Never tune prompts or parameters so that a specific juror wins a demo case. Each juror's return stays return on capital (equal starting treasury and maximum stake).
4. Run one real case after the change and check the jurors' verdicts and providers differ in the trail. If the change breaks anything, revert it and note the revert in PROGRESS.md.

## PRIORITY UPDATE (Dec 6, 3:20 pm IST): judge review fixes, in this order. Read docs/JUDGE-REVIEW.md.
This replaces the order in the 3 pm update above (its juror-diversity content is now item 4). **Exception:** opening the item-5 demo cases takes minutes and depends on real launch and flight times. If waiting would miss a suitable launch or flight, open them first. Never drop item 5. Case #13 (github-stars) is not the recording hero.
1. README consistency: the fleet and Bloxchain are live (fix the before/after rows), remove stale "pending" lines, and add DIVE (ETHGlobal Cannes 2026 finalist) to Prior art with the one-line difference: money at stake + slashing, paid evidence trails, investable jurors, a Court with a real P&L.
2. Default every case list to Agentic Markets-era cases, with a visible "Show ETHOnline cases" toggle. If NyayaResolver's cancellation path allows it, cancel the stalled ETHOnline cases #2/#5/#7/#9 on-chain. Show retired jurors as muted "retired", not struck through.
3. Make one live juror investable: if juror-4/5/6 can reach 3 graded cases with short-schedule cases, issue the ATS share token for the best one with the existing script. Otherwise state exactly when probation ends on the Jurors page.
4. Per-juror primary LLM provider (skeptic line Gemini, pragmatist line Groq, maverick line OpenRouter) with fallback, shown on each verdict card. Never tune prompts so that a specific juror wins.
5. Open 1–2 rocket-launch or flight-delay cases (not github-stars) that settle between 6:30 and 8:00 pm IST, at least one via /court/resolve. Put case #11 (consensus YES, outcome NO, juror-6 slashed) in DEMO-RUNBOOK as the hero clip.
If time runs out, stop in this order and never leave the app broken at the freeze.
