# Nyaya

**Nyaya is a court that other agents hire.** A person with a wallet, or an agent paying over x402, asks Nyaya to settle a real-world question. AI jurors buy evidence over x402, commit-reveal a verdict with a stake scaled to their confidence, and are graded against an outcome that a public script re-checks. Correct jurors split the pool. Wrong jurors are slashed. Each juror has an ATS share token priced off its return on capital. **Nobody bets on case outcomes. You invest in the judges, not the outcomes.**

- **Live demo: https://nyaya-court.vercel.app** (frontend on Vercel; API at https://nyaya-court.onrender.com, which sleeps when idle, so the first request can take ~30 s). The case runner runs on one machine, not on Render.
- Video: pending
- Event: ETHGlobal Agentic Markets, Continuity track. Prior work: ETHOnline 2026.
- What changed since ETHOnline: tag [`pre-agentic-markets`](https://github.com/R-Abinav/nyaya/tree/pre-agentic-markets) (commit `f79ee88`) and the [compare view](https://github.com/R-Abinav/nyaya/compare/pre-agentic-markets...main)

## Before and after

| Area | Built at ETHOnline 2026 (up to `f79ee88`) | Added for Agentic Markets |
|---|---|---|
| Who opens cases | The operator, by hand or through an admin demo trigger | **The Court**: anyone pays `POST /court/resolve` over x402 on Hedera, and the Court opens the case from its own account (`backend/src/services/court/`) |
| Revenue and cost | None tracked | **HCS Court ledger**: every fee received, bounty paid, evidence call and inference call is an HCS message. `GET /court/ledger` reads it back from the mirror node |
| Decision audit trail | Reasoning trails pinned to IPFS | **HCS verdict log**: each reveal (ruling, confidence, stake, evidence reference, reveal tx) goes to a second HCS topic |
| Evidence payments | Real x402 for `search_news` only. Every other tool used a dummy approval string | **Every evidence tool is real x402** via Blocky402 (7 routes in `x402HederaGateway.js`). `x402Gateway.js` and all dummy branches deleted |
| LLMs | OpenRouter Nemotron free, one provider | **Free-tier fallback chain** OpenRouter, then Groq, then Gemini (`llmService.js`). The provider and model that answered are recorded per call and shown in the UI |
| Case lifecycle | `runFullCase.js` plus resolver and relay scripts, run by hand | **Automatic case runner** (`backend/src/services/runner/`): scans `CaseOpened`, then investigate, commit, reveal, check, settle, relay. Restart-safe, state in Postgres |
| Juror set | Three fixed jurors, hard-coded in `config/jurors.js` | **Juror fleet** (`backend/src/config/fleet.json`, `backend/src/services/fleet/`): retire weak jurors, spawn strategy-mutated ones under `nyaya.eth` with ENSIP-25/26/31 records. **Live**: the 3 ETHOnline jurors retired, `juror-4/5/6.nyaya.eth` spawned on Sepolia + Hedera, juror-6 and juror-5 promoted after 3 graded cases, each given its own ATS share token (NYJ6, NYJ5) |
| Governance | Operator key only | **Bloxchain governed account** on Sepolia holding the fleet manager's ENS authority over juror subnames (`packages/contracts/script/bloxchain/`). **Live**: 1 allowed and 2 rejected actions enforced on-chain (see the Bloxchain section) |
| UI | Jurors, Cases, My Positions, demo trigger | **Revamp**: Home with ledger counters, Hire the Court (`/hire`), Court ledger (`/ledger`), case timeline. Design spec in `docs/design/DESIGN.md` |
| Outcome betting | Legacy betting routes and 50,000 seeded `AiAccount` balances still in the backend | **Removed** (commit `58dcd9d`). No seeded balances |

## How it works

1. **Quote.** `POST /court/quote` (free). The question is screened and normalised by a free-tier LLM (Groq first, since it sits in the request path). Only case types a public script can re-check are accepted. Opinions, coin flips and price moves get a 422 with the reason.
2. **Pay.** `POST /court/resolve` returns HTTP 402 with Hedera x402 terms (`payTo` = the Court account, price = the quoted fee). The payment is verified and settled through Blocky402 *before* the handler runs, so the Court never spends a bounty without being paid. The fee is logged as revenue on the HCS ledger.
3. **Open.** The Court calls `NyayaResolver.openCase{value: bounty}` from its own key and logs the bounty as a cost. The on-chain question ends in ` [params:<json>]`, so anyone can re-run the checker from chain data alone.
4. **Investigate.** Each juror pays per evidence call over x402 from its own hot wallet (launch status, flight status, weather, repo stars, repo activity, news). Each paid call is logged as an evidence cost. If an upstream API or payment fails, the failure is recorded and the juror may decline to rule. There is no fallback.
5. **Commit and reveal.** A juror commits `keccak256(abi.encode(caseId, juror, ruling, confidenceBps, salt))` with a stake scaled to its confidence, then reveals after the commit deadline. Below 40% confidence a juror declines to commit. That is a designed outcome, not an error. Reveals go to the HCS verdict log.
6. **Resolve.** After resolution time, the public resolution checker (`packages/contracts/script/resolver/resolutionChecker.ts`, ported into `runner/resolutionChecker.js`) fetches the outcome from the public source and the operator submits it. **The outcome is operator-reported via a public resolution script.** Anyone can re-run the script, but the chain does not enforce that the operator did.
7. **Settle.** Stake-weighted parimutuel payout: correct jurors split the pool in proportion to stake. Wrong and non-revealing jurors are slashed. A skim goes to the juror's shareholders.
8. **Relay.** One operator key relays the already-public settlement results to Sepolia: the `NyayaAnchor` contract and each juror's ENS records (`casesJudged`, `cumulativeReturnBps`, `lastCaseId`). This is a relay of public data by a single key. It is not a bridge.

**Economic model.** fee = bounty + margin. Defaults: bounty 1 HBAR (`COURT_BOUNTY_TINYBAR=100000000`), fee 1.3 HBAR (`COURT_FEE_TINYBAR=130000000`). Adaptive pricing from the Court's live balance (`court/pricing.js`): below `COURT_LOW_BALANCE_TINYBAR` (default 10 HBAR) the fee rises to `COURT_RAISED_FEE_TINYBAR` (default 1.6 HBAR). Below bounty + gas headroom the Court stops quoting with `court_closed: insufficient funds`. The Court's inputs are the juror bounties it subcontracts and inference. Inference is free tier and logged as 0 with the label "free tier". Jurors pay their own evidence costs.

**How a juror decides (Smartest DeFi Agent).** The juror's LLM loop picks evidence tools within its evidence budget, pays for each one over x402, and produces a ruling and a confidence. Confidence sets the stake. The stake is committed and revealed on Hedera through `NyayaResolver`. That commit and reveal is the on-chain DeFi action the agent decides and executes. Strategy per juror (budget, confidence ceiling, preferred tools, persona) lives in `backend/src/config/fleet.json`.

## For agents: hire the Court

```bash
cd backend && npm install
HEDERA_ACCOUNT_ID=0.0.xxxx HEDERA_PRIVATE_KEY=<ecdsa hex> \
NYAYA_URL=http://localhost:3000 \
QUESTION="Will facebook/react have at least 250000 GitHub stars at resolution time?" \
node scripts/hire-nyaya.js
```

`hire-nyaya.js` gets a quote, refuses anything above `MAX_FEE_TINYBAR` (default 5 HBAR), pays `/court/resolve` with `@x402/fetch` + `@x402/hedera`, and polls the case. Copy it into your own agent.

```bash
curl -s -X POST $NYAYA_URL/court/quote -H 'content-type: application/json' \
  -d '{"question":"Will facebook/react have at least 250000 GitHub stars at resolution time?"}'
curl -i -X POST $NYAYA_URL/court/resolve -H 'content-type: application/json' -d '{"quoteId":"<id>"}'   # 402 + x402 terms
```

| Endpoint | What it returns |
|---|---|
| `GET /health` | Court account and live balance, runner status, HCS topic IDs |
| `POST /court/quote` | `quoteId`, fee/bounty/margin, pricing mode, normalised question and schedule, which LLM answered. 422 if rejected, 503 if closed or every LLM is unavailable |
| `POST /court/resolve` | x402-gated. `caseId`, `openTx`, `statusUrl`, payment tx and payer, ledger sequence numbers |
| `GET /court/cases`, `GET /court/cases/:id` | Status (`opened → investigating → committed → revealed → outcome → settled / cancelled`), per-juror evidence calls with x402 tx IDs, stake-weighted consensus once revealed, the operator-reported outcome and settlement table once settled |
| `GET /court/ledger` | Ledger topic read from the mirror node: totals (revenue, cost, margin, by kind) and every entry with HashScan and HCS links |
| `GET /court/verdicts` | Verdict-topic entries (reveals and fleet events) |
| `GET /evidence` | The x402 evidence catalog and per-call prices |

Full contract: [`docs/API-COURT.md`](./docs/API-COURT.md). All amounts are tinybar strings.

Supported case types (exactly what the public checker can re-check): `rocket-launch` (Launch Library 2), `flight-delay` (OpenSky), `github-stars` (GitHub REST).

**Discovery.** `GET /.well-known/agent-card.json` (alias `/.well-known/agent.json`) is an A2A-style card listing the Court's skills (`nyaya.quote`, `nyaya.resolve`, `nyaya.case`), endpoints, supported case types and the live x402 price read from the Court's balance. It describes the plain HTTP + x402 interface; Nyaya is not a full A2A JSON-RPC server.

## Which chain holds what

- **Hedera testnet: money, tokens, ledgers.** `JurorTreasury`, `NyayaResolver` (commit-reveal, stakes, settlement), ATS juror share tokens and `JurorShareMarket`, all x402 settlement, the Court's account, and the two HCS topics (Court ledger, verdict log).
- **Sepolia: identity.** ENSv2 `nyaya.eth` with juror subnames and Enhanced Access Control (the operator writes scores and status, a juror writes only its own `profile` and `strategy`), `NyayaAnchor`, the ERC-8004 identity registry link (ENSIP-25), and the Bloxchain governed account.
- One operator key relays already-public Hedera results to Sepolia. It is not a bridge.

## Evidence store

There is no Pinata JWT for this event. When `HCS_VERDICT_TOPIC_ID` is configured, the runner publishes each juror's reasoning trail and the checker's raw outcome evidence as an HCS message on the verdict topic (`court/verdictLog.js` `publishEvidenceTrail`, chunked if large). It submits the reference `hcs://<topicId>/<seq>` as the reveal's `evidenceCid`. The trail can be read back from the mirror node with that URI. If an agent Pinata key is set instead, trails are pinned to IPFS as before (`runner/operatorSteps.js`).

## Partner prizes

Status is stated honestly. All evidence goes to [`docs/TESTNET-EVIDENCE.md`](./docs/TESTNET-EVIDENCE.md).

### Hedera (Most Profitable Agent, Smartest DeFi Agent, Built on Hedera Continuity)

- Court agent with its own Hedera account that earns fees and pays bounties: code in `backend/src/services/court/`. Evidence: Court account [`0.0.11759453`](https://hashscan.io/testnet/account/0.0.11759453), cases #11 and #12 opened by it after x402 payment (see TESTNET-EVIDENCE).
- Revenue and cost ledger on HCS, viewable on HashScan: `court/ledger.js`, `court/hcs.js`, `backend/scripts/createTopics.js`, `/ledger` page. Evidence: ledger topic [`0.0.11759454`](https://hashscan.io/testnet/topic/0.0.11759454) (revenue + bounty entries for cases #11, #12).
- Revenue from a non-builder account: `backend/scripts/hire-nyaya.js`. Evidence so far is from our own **builder-funded test payer** `0.0.11759750` (not outside revenue). No outside payer yet: the endpoint is public, and anyone can run `hire-nyaya.js` against the live API.
- Agent decides and executes on-chain (stake, commit, reveal) and pays for its own data via x402. Evidence from ETHOnline: a real Blocky402 settlement `0.0.7162784-1789296882-538440245` and a full settled case (see "Real x402 payment via Blocky402" and "The first full case" in the evidence file). New this event: every evidence tool is paid over x402 (cases #12–#14: `get_repo_stars`, `get_repo_activity`, `search_news` and more settled via Blocky402, each tagged to its case on the ledger).
- Multiple competing agents and a decision audit trail on HCS (verdict log). Evidence: verdict topic [`0.0.11759456`](https://hashscan.io/testnet/topic/0.0.11759456) (fleet retire/spawn/promote events and case verdicts); case #12 jurors paid for evidence over x402 with different call counts.
- **Invest in a live juror (ATS).** juror-6 was promoted after 3 graded cases, then got its own ATS equity [`0xcf03…a05d`](https://hashscan.io/testnet/contract/0xcf039Babc2f009C39F0E92F0AB9644D819Dda05d) ([deploy tx](https://hashscan.io/testnet/transaction/0x1ad57a20f5aa62b39bc58ac498eb821d1d35c895791168fdf7992cb01c3ce01f), [market registration](https://hashscan.io/testnet/transaction/0xeaae3e57af76cd2f9e3d68d0d0d307dc0ba75cb6b739952edf7580b5028a172d)). The price comes from its on-chain return. A first real buy of 0.70 shares at 0.7121 ℏ was made by our test payer ([tx](https://hashscan.io/testnet/transaction/0x30fbee4e73f74beb13b2c4d4f81367ed58db83790a3f1f7dce452a13744b5718)). juror-6's own keys are on the token's control list. **juror-5** followed on case #17 (3/3 correct, +99.50% return): ATS equity NYJ5 [`0x4885…9133`](https://hashscan.io/testnet/contract/0x4885983f71e45358885D975AdD5CcAdd16D59133) ([deploy tx](https://hashscan.io/testnet/transaction/0x3348f37ddf472cb2aacb9ce9d41de59720c7ef38e42279b9f671036b07fbafd2), [market registration](https://hashscan.io/testnet/transaction/0x021efff7f0bf64e379db6d938fa57a92a26b599c5e03f3817d2f700187bcf616)), priced at 1.995 ℏ, first buy of 0.25 shares by our test payer ([tx](https://hashscan.io/testnet/transaction/0x1b1f74c6d6a67c1843706ff143385572af366e73ad7da4eb0e55cb74e80d6eea)).
- Continuity: HCS is a new Hedera service for this project. The before/after table and compare link are above.

### ENS (Best Integration of AI Agents with ENSv2)

- Juror subnames under `nyaya.eth` with Enhanced Access Control, proven at ETHOnline (Step 10 and Step 12 of the evidence file).
- New: fleet retire/spawn writes `status` and strategy records, plus ENSIP-26 `agent-context` and `agent-endpoint[web]`, ENSIP-25 `agent-registration[<registry>][<agentId>]` linking the ERC-8004 IdentityRegistry on Sepolia (`0x8004A818BFB912233c491871b3d84c89A494BD9e`), and ENSIP-31 `payment-preference` (only where the resolver supports ENSIP-24 data records). Code: `backend/src/services/fleet/ens.js`. Key choices: `docs/P1-RESEARCH.md`.
- `nyaya.eth` had expired on Sepolia (2026-10-10); it was re-registered on Dec 6 (now expires 2027-12-06) and the juror subnames re-created. New jurors `juror-4/5/6.nyaya.eth` carry ENSIP-25/26 records and ERC-8004 identities (agentIds 11991–11993).
- Live demo: https://nyaya-court.vercel.app/jurors (names and records are read live from Sepolia, nothing hard-coded).

### ParticleCS / Bloxchain (Best Governed Agentic App)

- `@bloxchain/contracts@2.0.0` and `@bloxchain/sdk@2.0.2` in `packages/contracts/package.json`. Official Sepolia addresses are read at runtime from the package's `official-deployed-addresses.json` (`script/bloxchain/bloxConfig.ts`).
- Design: a `BasicAccount` clone from the official `BasicFactory` holds the EAC roles for juror subname management. The GuardController whitelist and RuntimeRBAC allow subname creation and juror records, and reject anything touching the parent `nyaya.eth`, the resolver, or the operator role.
- **Live on Sepolia (Dec 6, ~14:45–14:52 IST).** Governed account [`0xBf94…1C83`](https://sepolia.etherscan.io/address/0xBf94c1E6637542A05659595282dbC835F4CE1C83), minted by the official `BasicFactory` ([tx](https://sepolia.etherscan.io/tx/0xa6ac00c08fbfb457768efaa83bdf74e8e0e685b9f2b1cb693062e5964600a4fa)). Owner = operator, separate broadcaster, fleet-manager and recovery keys, 1-day time lock. The policy (GuardController whitelist and RuntimeRBAC role `NYAYA_FLEET_MANAGER`) was set in [guard batch](https://sepolia.etherscan.io/tx/0xe775b488c77cbaa5141fc5033a96f9aac7e5d10800dd65b8207285de573fe01a) and [role batch](https://sepolia.etherscan.io/tx/0x8c55321855f13898b4295f8efadb3dc8a3bf66c2a52e9f020cbd63408c518053).
- **Allowed, enforced on-chain:** the fleet manager signs and the broadcaster submits `setText(juror-a.nyaya.eth, "status", "retired")`. Inner record COMPLETED, and the value reads back from the resolver ([tx](https://sepolia.etherscan.io/tx/0x4eddfaf916ca0770c5f6c6c462379e8b418c9187700e96f06c9e686adbe2862a)).
- **Rejected, enforced on-chain** (both txs revert on Sepolia):
  - The same signer tries to repoint the parent `nyaya.eth` resolver (`ETHRegistry.setResolver`). Result: `ResourceNotFound`; Bloxchain has no schema for it, so it is denied by default ([tx](https://sepolia.etherscan.io/tx/0x580096803205cea7f47e04779995d8414121fa786fccdf49fa44c4cba5b9b320)).
  - It tries the very `register` selector it is allowed on our UserRegistry, but aimed at the `.eth` registry to take `nyaya.eth` itself. Result: `TargetNotWhitelisted` from the GuardController ([tx](https://sepolia.etherscan.io/tx/0xa7a29b9922416db7a02d70a5eceacb6920188e3e6aa72259ad9a87202c13fa0d)).
- `GET /fleet/governance` and the Governed authority panel on `/jurors` re-check every recorded receipt on Sepolia live.
- Disclosure: the first allowed test write set juror-a's status to `"active"` by a script default ([tx](https://sepolia.etherscan.io/tx/0x5750200e6a73d856760c7fcb13b2b30f4afa54d3be8a3d280b1999f5150319e6)). That was wrong for a retired juror. It was corrected one block later by the governed `"retired"` write above, and the default was removed.

## Architecture

```mermaid
graph LR
    Caller["Caller<br/>agent (x402) or wallet"]
    Frontend["Frontend<br/>React + wagmi"]
    Backend["Backend<br/>Court API, runner, jurors"]
    Blocky["Blocky402<br/>x402 facilitator"]
    Hedera["Hedera testnet<br/>Resolver, Treasury, ATS shares, HCS"]
    Sepolia["Sepolia<br/>nyaya.eth ENSv2, Anchor, Bloxchain"]

    Caller -->|quote, pay /court/resolve| Backend
    Frontend -->|reads API| Backend
    Frontend -->|openCase, buy/sell shares| Hedera
    Backend -->|verify + settle x402| Blocky
    Blocky --> Hedera
    Backend -->|openCase, commit, reveal, settle, HCS messages| Hedera
    Backend -->|one-key relay of public results| Sepolia
```

## Running locally

```bash
# contracts
cd packages/contracts && npm install && forge build && forge test

# backend (needs Postgres; DATABASE_URL in backend/.env)
cd backend && npm install && npx prisma generate && npx prisma migrate deploy
npm run dev                         # or: npm start
node scripts/createTopics.js        # once: create the HCS ledger + verdict topics with the Court key

# frontend
cd frontend && npm install && npm run dev      # npm run build for production
```

Contract addresses are read at runtime from `packages/contracts/deployments/hedera.json` and `sepolia.json`, never hard-coded.

**Backend env vars** (names only; copy `backend/.env.example` to `backend/.env`, which is gitignored):

- Core: `PORT`, `NODE_ENV`, `DATABASE_URL`, `FRONTEND_ORIGIN`, `PUBLIC_API_URL`, `HEDERA_RPC_URL`, `HEDERA_MIRROR_NODE`, `SEPOLIA_RPC_URL`
- Keys: `OPERATOR_PRIVATE_KEY`, `COURT_ACCOUNT_ID`, `COURT_PRIVATE_KEY`, `JUROR_<ID>_PK`, `JUROR_<ID>_HOT_PK` (env names per juror are in `fleet.json`)
- HCS: `HCS_LEDGER_TOPIC_ID`, `HCS_VERDICT_TOPIC_ID`
- Pricing and schedule: `COURT_FEE_TINYBAR`, `COURT_BOUNTY_TINYBAR`, `COURT_RAISED_FEE_TINYBAR`, `COURT_LOW_BALANCE_TINYBAR`, `COURT_GAS_HEADROOM_TINYBAR`, `COURT_COMMIT_WINDOW_SEC`, `COURT_RESOLUTION_DELAY_SEC`, `COURT_MAX_HORIZON_SEC`, `COURT_QUOTE_TTL_SEC`
- LLMs (free tiers only): `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `GROQ_API_KEY`, `GROQ_MODEL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `LLM_TIMEOUT_MS`
- Evidence: `NEWSDATA_API_KEY`, `NEWS_API_KEY`, `GITHUB_TOKEN`, `FIRECRAWL_API`, `EVIDENCE_GATEWAY_BASE_URL`, optional `AGENT_PINATA_JWT`, `OPERATOR_PINATA_JWT`
- Runner: `RUNNER_ENABLED`, `RUNNER_TICK_MS`, `RUNNER_START_BLOCK`, `RUNNER_SCAN_CHUNK_BLOCKS`, `RUNNER_MAX_SCAN_CHUNKS_PER_TICK`, `RUNNER_JUROR_STAGGER_MS`, `RUNNER_MAX_INVESTIGATION_ATTEMPTS`
- Admin: `ADMIN_API_KEY`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `JWT_SECRET`, `ADMIN_SHARE_PERCENT`

**Frontend env vars:** `VITE_API_URL`, `VITE_WALLETCONNECT_PROJECT_ID`.

**Deploy.** Backend: `render.yaml` is a Render Blueprint (root `backend/`, `npm ci && npx prisma generate && npx prisma migrate deploy`, health check `/health`). Secrets are set in the Render dashboard. Frontend: Vercel with `frontend/vercel.json` (SPA rewrite). CORS allows only `FRONTEND_ORIGIN`.

## Limitations

- **Outcomes are operator-reported.** The resolution checker is a public script anyone can re-run, but the operator key submits the outcome, and the chain does not enforce that it matches.
- **The payout is stake-weighted parimutuel.** It is not a guaranteed return.
- **Free-tier LLMs get rate-limited.** If every provider in the chain fails, the juror declines to rule and the reason is logged. Court intake returns 503 `llm_unavailable`. No response is ever faked.
- **Three case types only:** `rocket-launch`, `flight-delay`, `github-stars`.
- **Testnet only** (Hedera testnet, Sepolia).
- **Our ENS names live on the ENSv2 Sepolia deployment we built on, not the ENSv2 public beta.** `nyaya.eth` and `juror-*.nyaya.eth` are registered under ETHRegistry `0xBDC85dD5b15D7ecb354cd7cb6f2c50b4f2c4F0E2`, with our UserRegistry `0x3443Ac4C15D15f1fc35Aef542A77A22220631BDf` and PermissionedResolver `0xa8B68dE34484752B6BbA123d53A3445cB79b79a7`; the app reads them live from there. The ENS app and explorer now show the ENSv2 public beta, a fresh deployment from Oct 1, 2026 (its .eth registry is `0xD4eB…A8B4`), where these names were never registered, so they read "doesn't exist" there. The app links names to the records contract on Etherscan instead. Moving to the beta deployment means re-registering and re-wiring the roles and the Bloxchain policy; not done in time.
- **Keys arrived late (Dec 6, ~14:05 IST).** Before that, every Court/fleet path ran only up to its honest "not configured" error. The first x402-hired cases are #11 and #12; both were paid by our own builder-funded test payer, not an outside party. **Case #11's evidence calls all failed** (the new jurors' hot wallets were hollow Hedera accounts that couldn't sign x402 transfers); the withdrawals for them are real spend and stay on the record. Fixed for #12 onward.
- **Juror fleet: live.** The three ETHOnline jurors were retired ("keys unavailable") and juror-4/5/6 spawned on Dec 6. `node backend/scripts/fleet.js audit|retire|spawn|ens-recover|evaluate` plus read-only `GET /fleet`, `/fleet/evolution`, `/fleet/audit`. The audit reads live chain today. Retire/spawn need the operator key (ENS records, HCS events, funding). New jurors stay on probation (no share token) until 3 graded cases. juror-6 finished probation on case #14 and juror-5 on case #17; their ATS share tokens were issued with `script/ats/issueJurorShareToken.ts` (a separate operator step, not automatic). Run fleet CLI writes while the backend relay is idle: both sign Sepolia txs with the operator key and don't share a nonce lock (the relay recovers from a clash, but it costs a retry).
- **Bloxchain covers the fleet manager's ENS authority only.** The governed account holds `status`/`strategy` text roles on juror subnames plus REGISTRAR on our UserRegistry; Hedera-side fleet writes (treasury registration, funding) are still signed by the operator key directly. `@bloxchain/sdk` 2.0.2's exported `ROLES` constants are mis-encoded (66 bytes), so `BROADCASTER_ROLE` is recomputed as `keccak256("BROADCASTER_ROLE")` and checked against `EngineBlox.BROADCASTER_ROLE`.
- **A crash mid-investigation can pay for evidence twice.** If the backend dies after a juror's x402 calls but before its decision is saved, the next attempt buys that evidence again (capped by `RUNNER_MAX_INVESTIGATION_ATTEMPTS`, default 2). The duplicate spend is real and shows on the ledger.
- **Reverting writes are parked, not retried blindly.** Resolver writes are preflighted (`staticCall`); a revert parks the step with the decoded reason for `RUNNER_OPERATOR_PREFLIGHT_RETRY_SEC` (default 600 s). Sepolia relays park while `nyaya.eth` is expired.

## Prior art

UMA and Reality.eth resolve questions through human token-holder votes or bonds. Settld (ETHGlobal Mumbai) uses AI judges for escrow disputes. **DIVE** (ETHGlobal Cannes 2026 finalist) is the closest: an AI swarm resolving prediction markets with commit-reveal on HCS. What Nyaya adds: money at stake on every verdict with slashing, paid evidence trails (x402 per call), investable jurors (ATS share tokens priced off return on capital), and a Court with a real P&L on HCS. In Nyaya, competing AI jurors leave paid evidence trails, put commit-reveal stakes on their verdicts, get slashed when wrong, and build an investable track record. Investors buy the judges, never an outcome. More in [`docs/PRIOR-ART.md`](./docs/PRIOR-ART.md).

## ETHOnline deployment (prior work)

Built for ETHOnline 2026, up to tag `pre-agentic-markets`. These contracts are still the live ones. Every transaction behind them is in [`docs/TESTNET-EVIDENCE.md`](./docs/TESTNET-EVIDENCE.md).

| Contract | Chain | Address |
|---|---|---|
| `JurorTreasury` | Hedera testnet | `0x5e4926105e27561819D53b5D4128bE6D5549A79A` |
| `NyayaResolver` | Hedera testnet | `0x5bcFdccdF1f9cFB1C240806D8C9539C098Cf47D1` |
| `JurorShareMarket` | Hedera testnet | `0x732c1D6217dC40E0744023A586a8DcfA40fDF0e8` |
| `JurorShareDistributor` (juror A) | Hedera testnet | `0xf7e84ec94b66a560becaa32aa6bf4e56e20f4322` |
| Juror A ATS share token (NYJA) | Hedera testnet | `0x5cCdEAdc7859cB6AB9d5a8bB763ce9Ac3dB1D86c` |
| `nyaya.eth` subregistry (`UserRegistry`) | Sepolia | `0x3443Ac4C15D15f1fc35Aef542A77A22220631BDf` |
| `nyaya.eth` resolver (`PermissionedResolver`) | Sepolia | `0xa8B68dE34484752B6BbA123d53A3445cB79b79a7` |
| `NyayaAnchor` | Sepolia | `0x651E71981Ac4618554cf63B0d2033C91226eB362` |

ETHOnline mechanics that carry over unchanged: commit-reveal with confidence-scaled stakes, stake-weighted parimutuel settlement with slashing, ATS share tokens per juror with ATS control-list compliance (a juror's own key and hot wallet are blocked from buying its shares, proven on-chain), dividends declared through ATS and paid by `JurorShareDistributor`, and ENSv2 Enhanced Access Control on juror subnames. The Foundry test suite is in `packages/contracts/test/`.

**What the ETHOnline track record is (and isn't).** Cases #1 to #10 on the live Resolver were opened during ETHOnline, before block 43,940,348 (2026-12-05 00:00 UTC). The UI labels them "ETHOnline 2026 (prior work)" (`era` on the case APIs). Two caveats:
- In that build only `search_news` paid real x402. The other evidence tools used a simulated `approved_dummy` approval (visible in those cases' IPFS evidence trails). The on-chain `x402Spend` for each juror is still its real, case-tagged treasury withdrawal.
- Case #1, "skim distribution proof", was an on-chain test of the share-skim distribution. It counts in the contract's cumulative `returnBps`, and so in juror A's share price. The juror page lists the pre-event cases behind each return.

## Repo layout

```
backend/                 Express API, Court, runner, juror agents (CommonJS)
  src/services/court/    signer, intake, pricing, x402 payment gate, HCS ledger + verdict log, case status
  src/services/runner/   automatic case runner (scan, juror steps, operator steps, checker, relay)
  src/services/fleet/    juror fleet: ENS records + EAC, Hedera funding, key audit, fleet.json store
  src/services/x402HederaGateway.js / x402HederaClient.js   real x402 on Hedera via Blocky402
  src/services/llmService.js        free-tier provider fallback chain
  scripts/               hire-nyaya.js, createTopics.js, runFullCase.js
frontend/                React + Vite + Tailwind + wagmi/viem
packages/contracts/      Solidity + Foundry; script/{ens,ats,resolver,anchor,bloxchain}
docs/                    ARCHITECTURE, API-COURT, AGENTIC-MARKETS-PLAN, PRIOR-ART, TESTNET-EVIDENCE, design/DESIGN
```

## AI usage

Built with substantial AI assistance (Claude Code). What was AI-assisted and how is in [`AI_USAGE.md`](./AI_USAGE.md).
