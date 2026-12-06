# Nyaya × ETHGlobal Agentic Markets: build plan (Continuity track)

**Deadline: Sun Dec 6, 2026, 12:00 pm EST = 10:30 pm IST. Submit by 9:30 pm IST.** Late submissions are rejected.
Written Dec 5, ~8 pm IST, so about 25 hours remain. Work strictly in priority order. Each task has a **Done when** line: don't tick it until that's true on testnet.

---

## 1. The pitch (use these words in the README, UI and video)

> **Nyaya is a court that other agents hire.** Pay it over x402 to settle a real-world question. AI jurors buy evidence, stake on their verdict, and get graded against the real outcome. Weak jurors are retired and new ones spawned in ENS. **You invest in the judges, not the outcomes.**

**One-line "what's new since ETHOnline":** Nyaya went from a demo where the operator opened every case to a **self-funding court that outside agents pay**, with an on-chain revenue and cost ledger, **every** evidence call paid over real x402, a juror fleet that evolves in ENS, and fleet changes governed by on-chain guardrails.

---

## 2. What the ETHGlobal winners data says, and how it shapes this plan

Source: research across 29 ETHGlobal events in 2024–2026 plus all 74 prize winners at ETHGlobal Mumbai (Nov 2026).

**What wins**
- **Agents as trust and money infrastructure, not "agent does X".** Generic agent projects get about 1.2x lift. Winners give agents budgets, credit, escrow, identity, or *pay agents only for checked work*. Mumbai examples: Mergit (pays agents only for audited work), Settld (milestone escrow where AI judges and humans settle disputes), Countersignn (on-chain budgets), CashETH and Lifeline (agent credit), Iva and Vesta (agents that pay for their own compute). → Nyaya is "a court agents pay, and jurors with money on the line".
- **Continuity entries win by showing one sharp new capability built with partner tech, and a crisp before/after.** At Mumbai, Bramble was a Continuity *finalist* (added ENSv2 authority + an HCS audit trail to an existing product). Stryde won 4 prizes, all on Continuity tracks. GTMmaxing and Glyf won a Continuity prize *plus* a regular track. Noirwire won 1inch Continuity 1st. → The README must open with a before/after table and a compare link.
- **2–3 partners as load-bearing parts.** Every partner integration must be something the product would break without. → Hedera = money and ledger, ENS = juror identity and fleet, Bloxchain = guardrails on who may change the fleet.
- **Partners judge from your submitted materials** (async). The README, the video and the live link *are* the judging. Most async-event prizes go to projects that never reach live judging.
- **Finalist repos have about 2x the commits of other repos** (median ~61 vs ~30) and keep being worked on after the event. → Many small commits.
- **Judging criteria:** Technicality, Originality, Practicality, Usability (UI/UX/DX), WOW factor. UI quality counts directly.

**What loses**
- Mock data, hard-coded values, "demo mode". ENS explicitly disqualifies hard-coded values and video-only demos.
- A product that needs 2 minutes of explanation before anything happens on screen.
- Big single commits, and no clear line between old and new code on a Continuity entry.
- Prediction markets that just copy Polymarket. Nyaya's angle (shares in the *judges*, resolution as a service) is the differentiator, so never drift toward outcome betting.

**Prior art to position against (one line in the README):** UMA and Reality.eth (human token-holder or bond-based oracles), Settld at Mumbai (AI judges for escrow disputes). Nyaya's difference: competing AI jurors with **paid evidence trails, commit-reveal stakes, slashing, and an investable track record**.

---

## 3. Prize requirements (check every line before claiming a track)

**Hedera — Most Profitable Agent ($7k: 4k/2k/1k)**
- [ ] An agent with its **own Hedera account** that both earns and spends: at least one payment received for work, and at least one payment for its own inputs.
- [ ] A **revenue and cost ledger** for the demo period, with transactions viewable on HashScan.
- [ ] Revenue from **counterparties other than the builder** (your own wallets don't count).
- [ ] Public repo, README covering setup, architecture and **the economic model**.
- [ ] Video of 5 minutes or less showing it earning and spending.
- Extra points: mainnet revenue · **earning from other teams' agents** · **ledger on HCS** · discoverable by other agents (UCP or a directory) · **ERC-8004 or HCS-14 identity**.

**Hedera — Smartest DeFi Agent ($7k)**
- [ ] An AI agent that decides and executes at least one DeFi action on Hedera (trade, order, deposit, repayment, vote). The juror deciding its stake from evidence, then committing and revealing, qualifies. Say so explicitly.
- [ ] README explains how the agent decides. Video shows a decision and the action.
- Extra points: live data · guardrails (spending limits, human approval) · **decision audit trail on HCS** · **multiple agents competing** · **pays for its own data via x402** · on-chain identity.

**Hedera — Built on Hedera, Continuity ($1k split)**
- [ ] Substantive new work: new features, **new Hedera services (HCS is new)**, or an architectural change. Polish doesn't count.
- [ ] README clearly separates before and after, with commit history or a diff. Video of 5 minutes or less on the new work.

**ENS — Best Integration of AI Agents with ENSv2 ($5k: 2k/1.5k/1k/500)**
- [ ] ENS clearly improves identity or discoverability, not a cosmetic add-on.
- [ ] Names registered on Sepolia and resolving.
- [ ] **No hard-coded values. Working live demo link required.**
- Their suggestions, which we implement: the agent fleet as a subtree (spawn, and **prune weak ones in an evolutionary loop**), Enhanced Access Control delegation, publishing what an agent does and how to reach it, a link to an on-chain agent registry (ENSIP-25), agent text records (ENSIP-26), payment preferences (ENSIP-31). **Read the ENSIP pages and use their exact record keys. Never invent keys.** Docs: docs.ens.domains/ensip/25, /26, /28, /31, /ensv2/overview.

**ParticleCS — Best Governed Agentic App with Bloxchain ($1.75k: 1k/500/250)**
- [ ] Latest public `@bloxchain/contracts` + `@bloxchain/sdk`, current official deployment addresses (github.com/PracticalParticle/Bloxchain-Protocol → `official-deployed-addresses.json`; **Sepolia** is supported, Hedera is not).
- [ ] At least one governed Account deployed on a supported network.
- [ ] Repo with setup, architecture and explorer links. **2–4 minute video showing one allowed and one rejected action, enforced on-chain.**
- [ ] HUMAN: Bloxchain Builder Feedback Form (forms.gle/DKkTisEkeEeh7nay7) with the repo URL, and mention it in the submission write-up.

**ETHGlobal rules**
- Submit through the Hacker Dashboard. Demo video **2–4 minutes**, at least 720p, no phone recording, no AI voiceover, no sped-up footage, no music-with-text instead of speaking. Pick up to 3 partners.
- Continuity: clearly document prior work and the new features. `AI_USAGE.md` must state where AI was used.

---

## 4. Tasks in priority order

### P0 — must ship (target: done by Dec 6, 8 am IST)

**P0-0 · Housekeeping (15 min)**
- [x] `git tag pre-agentic-markets f79ee88 && git push --tags`. Work on `main` with small commits (or a short-lived branch merged often).
- [x] Fix `.claude/rules/*.md` `paths:` to the real folders (`frontend/**`, `backend/**`, `packages/contracts/**`). Remove rules about the subgraph or MCP server that don't exist (or mark them "not built").
- [x] Create `AI_USAGE.md` if it's missing, and commit this plan file.
- **Done when:** the tag is on GitHub and the rules load.

**P0-1 · Court agent identity and wallet (30 min)**
- [ ] HUMAN: create a new Hedera testnet ECDSA account for the Court (portal.hedera.com faucet) and put `COURT_ACCOUNT_ID` / `COURT_PRIVATE_KEY` in `backend/.env`. Fund it with testnet HBAR.
- [ ] `backend/src/services/court/` module: loads the Court signer (ethers over the Hashio JSON-RPC relay, plus `@hashgraph/sdk` client for HCS), and exposes `getBalance()`.
- **Done when:** the backend boots and logs the Court's real account ID and HBAR balance.

**P0-2 · HCS ledger and verdict log (1 h)**
- [ ] Script `backend/scripts/createTopics.js` creates two HCS topics (ledger, verdicts) with the Court as submit key. Write the IDs to `.env` and to `docs/TESTNET-EVIDENCE.md`.
- [ ] `court/ledger.js`: `logRevenue({caseId, payer, amountTinybar, txId})`, `logCost({caseId, kind: 'bounty'|'evidence'|'inference', amountTinybar, txId})`. Each writes a compact JSON message to the ledger topic and stores a row (with the HCS sequence number) in Postgres.
- [ ] `GET /court/ledger`: reads **from the mirror node** (`https://testnet.mirrornode.hedera.com/api/v1/topics/{id}/messages`), decodes the messages, and returns totals (revenue, cost, margin) plus entries with HashScan links. Use the DB only as a cache, never as the source of truth.
- [ ] Juror verdicts: when a juror reveals, the runner writes `{caseId, juror, ruling, confidenceBps, stake, evidenceCid, revealTx}` to the verdict topic (the decision audit trail).
- **Done when:** one real revenue and one real cost message are visible on HashScan's topic page.

**P0-3 · Nyaya Court: paid resolution API (2–3 h)**
- [ ] `POST /court/quote` (free): validates the question. Supported case types only; reject opinion questions, coin flips and unsupported types with a clear reason. Normalise it with the LLM into `{caseType, question, resolutionSource, commitDeadline, resolutionTime}`, and return `{quoteId, feeTinybar, bountyTinybar, schedule}`. Quotes expire after 10 minutes.
- [ ] `POST /court/resolve` (**x402-gated** through the existing Blocky402 Hedera setup in `x402HederaGateway.js`, `payTo = COURT_ACCOUNT_ID`, price = the quoted fee, using the route config pattern already in the file). On successful settlement:
  1. `ledger.logRevenue` with the real payment tx ID and the payer account.
  2. The Court calls `NyayaResolver.openCase{value: bounty}` (it's already permissionless) from the Court's own key, then `ledger.logCost(kind:'bounty')` with the openCase tx hash.
  3. Return `{caseId, openTx, statusUrl}`.
- [ ] `GET /court/cases/:id`: status (`opened → investigating → committed → revealed → outcome → settled | cancelled`), and once revealed the **fast answer**: stake-weighted consensus ruling, confidence, per-juror verdicts with evidence CIDs, computed from on-chain `Revealed` events. Once settled, the **graded result** (the operator-reported outcome and which jurors were right or slashed). Label the outcome "operator-reported via public resolution script".
- [ ] Economic model: fee = bounty + margin. Start at bounty 1 HBAR, fee 1.3 HBAR. Make both env-configurable and document them in the README. The Court's inputs are the juror bounties (it subcontracts the jurors, Hedera's "subcontracting agent" idea) and any paid inference. If inference is free-tier, log it as 0 and say so. Never invent a cost.
- [ ] **Adaptive pricing (cheap Hedera extra-points item):** if the Court's balance drops below a threshold, raise the margin; if it's below the next bounty, stop quoting with a clear "court closed: insufficient funds" message.
- [ ] `scripts/hire-nyaya.js`: a standalone client other teams can copy. It takes `HEDERA_ACCOUNT_ID` / `HEDERA_PRIVATE_KEY`, calls quote, pays resolve via `@x402/fetch` (reuse `x402HederaClient.js`), and polls status. Also put a curl and a JS snippet in the README.
- **Done when:** a payment from a *non-builder* Hedera account (HUMAN: get a teammate or another team to run `hire-nyaya.js`) shows up as revenue on the HCS ledger, and the case opens on-chain.

**P0-4 · Remove the dummy payment path. Every evidence call is real x402 (1–2 h)**
- [ ] Today only `search_news` is real x402. Put **every** evidence tool (`get_launch_status`, `get_flight_status`, `get_weather`, `get_repo_stars`, `get_repo_activity`) behind real x402 routes in `x402HederaGateway.js`, priced per call.
- [x] Delete `x402Gateway.js` and every `approved_dummy` / `mode: 'dummy'` branch in `jurorAgent.js`, plus `DUMMY_X402_COST_HBAR`. If an upstream API or payment fails, the juror records the failure and may decline to rule. **No fallback.**
- [ ] Each paid evidence call is logged as a cost on the ledger, attributed to the juror and case.
- **Done when:** `grep -ri "dummy" backend/src` returns nothing, and a case shows real x402 tx IDs for at least 2 different tools.

**P0-5 · Automatic case runner (2–3 h)**
- [ ] `backend/src/services/runner.js`: on boot and every 20 seconds, scan new `CaseOpened` events (store the last block). For each case it drives the full lifecycle using the existing logic in `scripts/runFullCase.js`, the resolver scripts and the relay scripts, called as functions not shell-outs:
  1. Jurors investigate and commit before `commitDeadline`.
  2. Reveal after the deadline (and post verdicts to the HCS verdict topic).
  3. After `resolutionTime`, run the resolution checker, then `submitOutcome`, then `settle`.
  4. Relay stats to Sepolia: the anchor + ENS records.
- [ ] Idempotent and restart-safe: per-case state in Postgres, every step checks chain state before acting.
- [ ] Short schedules so a case finishes in about 10–15 minutes during the demo (respect the contract's schedule checks).
- [ ] Remove the manual demo trigger from the main nav (keep `/admin/demo` operator-only if useful). The demo must be a real Court request.
- **Done when:** a case opened through `/court/resolve` reaches `settled` with no human touching anything, and the ENS stats update.

**P0-6 · Remove legacy outcome betting (45 min)**
- [x] Unmount the betting routes (`marketRoutes`, `walletRoutes`, `authRoutes`, `performanceRoutes`, `predictionRoutes`, `aiBet*`) and delete their UI entry points. They contradict "nobody bets on outcomes" and confuse judges.
- [x] Leave the Prisma models unless they're trivial to remove (no time for migrations). Stop the seed script from creating fake `AiAccount` balances. Those 50,000 seeded balances count as mock data.
- **Done when:** the app has no outcome-betting surface and no seeded balances.

**P0-7 · Deploy (1 h; needed for outside callers and for ENS's live demo)**
- [ ] Backend on Render or Railway (HUMAN sets env vars), frontend on Vercel. CORS limited to the frontend origin. A health endpoint at `GET /health` returning the Court balance and the runner's status.
- **Done when:** the public URL serves real data, and `hire-nyaya.js` works against it.

### P1 — strong differentiators (target: Dec 6, 8 am–3 pm IST)

**P1-1 · The juror fleet evolves in ENS (3 h)**
- [ ] `backend/src/services/fleet.js`, run after each settlement:
  - **Retire:** a juror whose `cumulativeReturnBps` is below a threshold (e.g. −20%) after ≥ N cases (N=3) is retired. Set its ENS `status` record to `retired`, stop giving it cases, leave its shares redeemable. Honest note in the UI: retired, not deleted.
  - **Spawn:** keep at least 3 active jurors. A new juror `juror-<n>.nyaya.eth` gets a fresh key, is registered and funded in `JurorTreasury` on Hedera, and gets EAC roles via the existing ENS scripts (refactor `script/ens/5_createJurorSubnames.ts` and `6_configureEac.ts` into callable functions). Its strategy is **mutated from the best performer** (evidence budget, confidence ceiling, preferred tools, persona), and the strategy is written to its ENS records.
  - **Probation (time-saving and honest):** new jurors start on probation, with **no share token until 3 graded cases**, then get one issued via the existing ATS script. Show "probation" in the UI. If ATS issuance can't run in time, keep them on probation and say so.
  - Log every retire and spawn to the HCS verdict topic.
- [ ] ENS records per juror and for `court.nyaya.eth`: what the agent does, how to reach it (the Court's x402 endpoint, the juror's strategy), payment preferences (HBAR on Hedera testnet), and an agent-registry link. **Use the exact keys from ENSIP-25, 26 and 31.** EAC stays: the operator writes score and status, a juror writes only its profile and strategy.
- [ ] ERC-8004 identity (also earns Hedera extra points): look for an existing ERC-8004 identity registry deployment on Sepolia first. If there's none, deploy the reference registry and record its address. Register the Court and each active juror, and link them via ENSIP-25.
- **Done when:** a juror retires and a new one appears under `nyaya.eth`, live on the frontend, with tx hashes in the evidence file.

**P1-2 · Bloxchain guardrails on the fleet manager (2–3 h)** — cut 14:15 IST, **reinstated by Abinav 14:45 IST and DONE on Sepolia ~15:10 IST** (account 0xBf94…1C83; allowed + 2 rejected txs in TESTNET-EVIDENCE)
- [x] Deploy a Bloxchain governed Account on **Sepolia** using the official addresses and latest packages. Make it the holder of the fleet manager's authority over `nyaya.eth` subname management, via EAC roles granted to the governed account.
- [x] Rules:
  - **Allowed:** create a juror subname, set juror `status` and strategy records.
  - **Held for human review, or rejected:** anything touching the parent `nyaya.eth`, the resolver, or the operator role.
- [x] Record both on-chain (allowed = governed `status` write; a spawn wasn't run to avoid an orphan juror-less subname): one allowed spawn, and one attempted parent-name change that's held or rejected. Put both tx links in the evidence file and show them in the UI on the Fleet page.
- **Cut rule:** if this isn't working by 3 pm IST Dec 6, drop it, pick only 2 partners, and spend the time on video and polish.

### P2 — only if ahead
- [ ] An MCP tool or A2A card exposing `nyaya.resolve` for discoverability (an extra-points item).
- [ ] A "juror index" agent that rebalances across juror shares with a spending cap, logging decisions to HCS (strengthens Smartest DeFi Agent).

---

## 5. UI revamp (runs alongside P0 and P1, done by Dec 6, 3 pm IST)

**Direction: "a courtroom with a trading terminal".** Dark, calm, confident. Serif display headings (judicial); monospace for every number, hash and ID; one accent colour for live or money states, plus a clear red for slashed or failed and amber for pending. Stick to Tailwind + the existing component setup. No new UI library. Desktop-first (the video is recorded on desktop).

**Pages and what each must show (all live data)**
1. **Home**
   - The pitch line, then live counters: Court revenue, cost and margin from the HCS ledger; cases resolved; active jurors.
   - Two calls to action: **"Hire the Court"** and **"Invest in a juror"**.
   - A live activity feed (existing panel) with HashScan and Etherscan links.
2. **Hire the Court** *(new)*
   - Question form → `/court/quote` shows the normalised question, schedule, fee and bounty, or a rejection with the reason.
   - **Humans:** open the case with their wallet (wagmi, `openCase{value}`), showing exactly what's being signed and on which chain.
   - **Agents:** the x402 endpoint, plus copyable curl and JS snippets.
3. **Case detail**
   - A **timeline**: opened (who paid, bounty source) → each juror's paid evidence calls (tool, cost, x402 tx) → committed (hidden) → revealed (ruling, confidence, stake, evidence CID) → **fast consensus answer** → operator-reported outcome → settlement table (stake, x402 spend, reward or slash, net, return, share skim per juror).
   - Cancelled cases look visibly different from slashed ones.
4. **Court ledger** *(new)*
   - Revenue vs cost over time (lightweight-charts), the margin, the Court's live balance, and the current pricing mode (normal, raised margin, closed).
   - Every entry links to HashScan and to its HCS sequence number. Link the HCS topic itself.
5. **Juror fleet** *(revamp of Jurors)*
   - Cards read **live from ENS**: name, generation, status (active, probation, retired), strategy, parent juror it was mutated from, return, cases, share price ticker.
   - An "evolution log" from the HCS verdict topic.
   - The Bloxchain allowed and rejected actions with tx links.
6. **Juror detail**
   - Price and return chart (existing), the reasoning trail with paid tool calls, ENS records shown raw (so judges see they're real), buy and sell shares (existing).
7. **My positions** — keep it, polish it.

**UI acceptance:**
- No number on screen comes from a constant.
- Every tx and ID is a link.
- Every loading, empty and error state is designed (real errors, not spinners forever).
- The chain name is shown on every signing action.

---

## 6. README rewrite (Dec 6 by 4 pm IST). Judges read this first

Order:
1. **Title + pitch line + live demo link + video link.**
2. **"New in Agentic Markets" vs "Built at ETHOnline 2026" table**, and the compare link `https://github.com/R-Abinav/nyaya/compare/pre-agentic-markets...main`.
3. **Hire the Court in 30 seconds:** a curl / `hire-nyaya.js` snippet.
4. **Economic model:** fee, bounty, margin, adaptive pricing, where revenue and costs are logged (HCS topic IDs and HashScan links), and the outside payers so far.
5. **Partner sections, one each for Hedera, ENS and Bloxchain:** what's used, exact files and lines, tx hashes, and the requirements checklist with evidence.
6. Architecture diagram (update the existing mermaid diagrams).
7. **Limitations, stated honestly:** the operator reports outcomes; parimutuel payout; testnet only; anything cut.
8. Prior art in one paragraph: UMA, Reality.eth, Settld, and how Nyaya differs.
9. AI usage → link to `AI_USAGE.md`.

Also update `docs/TESTNET-EVIDENCE.md`, with a section for every new claim.

---

## 7. Video script (2–4 minutes, recorded by HUMAN with their own voice, desktop, ≥720p)

1. **0:00–0:20** — "Every prediction market needs someone to say what happened. Nyaya is a court that agents hire, and you invest in the judges."
2. **0:20–1:10** — Another team's agent (or `hire-nyaya.js` run from a non-builder account) pays the Court over x402. Show the payment landing on the HCS ledger and the case opening on HashScan.
3. **1:10–2:00** — Case timeline: jurors buy evidence (real x402 tx IDs), commit, reveal. The fast consensus answer is returned to the caller.
4. **2:00–2:40** — Settlement: a wrong juror is slashed. Fleet page: a weak juror is retired and a mutated one spawned under `nyaya.eth`. Bloxchain shows an allowed spawn and a rejected change to the parent name.
5. **2:40–3:30** — Court ledger: revenue, costs, margin, adaptive pricing. Close: "New since ETHOnline: outside revenue, the HCS ledger, all-x402 evidence, the evolving ENS fleet, and governed authority."

Show every tx in the explorer for 1–2 seconds; don't narrate hashes. Cut out waiting time (editing is allowed; speeding up is not).

---

## 8. Timeline (IST)

| When | What |
|---|---|
| Dec 5, 8 pm–midnight | P0-0 → P0-3 (Court API live locally with a real payment) |
| Dec 6, midnight–5 am | P0-4, P0-5, P0-6 (all-x402 evidence, automatic runner, legacy removal) |
| Dec 6, 5–8 am | P0-7 deploy + UI pages 1–4 |
| Dec 6, 8 am–3 pm | P1-1 fleet + ENS records, P1-2 Bloxchain (respect the cut rule), UI pages 5–7 |
| Dec 6, 3–5 pm | README, TESTNET-EVIDENCE, AI_USAGE, final real end-to-end run on the deployed app |
| Dec 6, 5–8 pm | HUMAN records and edits the video |
| Dec 6, 8–9:30 pm | HUMAN submits (3 partners, video, repo, live link, Bloxchain form) |
| **10:30 pm** | **Hard deadline** |

---

## 9. HUMAN checklist (Claude can't do these; prepare everything around them)

- [ ] **Right now:** ask in ETHGlobal Discord whether Continuity entries can win Most Profitable Agent, Smartest DeFi Agent and the ENS track. If not, rethink partner choices before investing in P1.
- [ ] **Right now:** post in Discord offering free or cheap resolution for teams building prediction markets, with the `hire-nyaya.js` snippet once P0-3 works. **Outside payers are the key requirement for Most Profitable Agent.**
- [ ] Create and fund the Court Hedera account; fund juror hot wallets; get Sepolia ETH for ENS and Bloxchain transactions.
- [ ] Hosting accounts and env vars (Render/Railway, Vercel, Postgres).
- [ ] Record the video (own voice, no AI voiceover), and submit on the Hacker Dashboard.
- [ ] Bloxchain Builder Feedback Form.
