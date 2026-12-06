# Demo runbook (video + submission)

Draft written 2026-12-06 ~09:00 IST by the autopilot. Items marked **[fill after keys]** depend on keys not yet in `backend/.env`; the autopilot fills them in as the real runs happen. Never show anything in the video that isn't on testnet.

## 0a. If the keys are still empty when you arrive (status at 14:10 IST: empty)
Paste `OPERATOR_PRIVATE_KEY`, `SEPOLIA_RPC_URL` and the three free LLM keys (+ `NEWSDATA_API_KEY`) into `backend/.env`, then:
```bash
cd backend
node scripts/bootstrap.js --dry-run   # checks the key controls Resolver/Treasury operator(); no writes
node scripts/bootstrap.js             # Court account (50 HBAR from the operator) + both HCS topics → backend/.env
node scripts/fleet.js audit           # who is operable
node scripts/fleet.js ens-recover     # nyaya.eth expired on Sepolia: renew + juror subnames
node scripts/fleet.js plan            # retire keyless jurors, spawn + fund replacements
npm run dev                           # restart so the Court + runner load the new env
```
Each step prints tx ids + HashScan/Etherscan links. Paste them into `docs/TESTNET-EVIDENCE.md` (or ask the autopilot to). Then continue with §0 below. Start the fresh case (§3) immediately after: with the default short schedule it settles in ~10 min.

## 0b. Live demo link (required for the ENS prize; ~15 min, needs your logins)
1. **Postgres:** create a free DB on Neon (neon.tech) and copy the connection string.
2. **Backend on Render:** Dashboard → New → Blueprint → this repo (`render.yaml`). In the dashboard, set every `sync: false` var from your local `backend/.env` (after `bootstrap.js` has filled the COURT_* / HCS_* ids), plus `DATABASE_URL` = the Neon string. `/health` answers 200 even while the Court is unconfigured, so the health check passes.
3. **Frontend on Vercel:** New Project → this repo → Root Directory `frontend` (Vite preset; `vercel.json` handles SPA routes). Env: `VITE_API_URL` = the Render URL, optional `VITE_WALLETCONNECT_PROJECT_ID`. Deploy.
4. Back on Render, set `FRONTEND_ORIGIN` = the Vercel URL (CORS) and redeploy.
5. **Run only one case runner.** The local backend and Render must not both drive cases with the same operator/Court keys (nonce clashes, double evidence spend). Once Render is live, start the local backend with `RUNNER_ENABLED=false npm run dev`, or stop it. Render's free tier sleeps after ~15 min idle and the runner stops with it, so keep the demo tab open (or hit `/health`) while a case is in flight.
6. Put the Vercel URL in the README (top) and the submission form.

## 0. Before you hit record (≈5:30 pm IST)
1. `cd backend && npm run dev`: check `GET http://localhost:3000/health` reports the runner `running` and the Court `configured`.
2. `cd frontend && npm run dev`: open http://localhost:5173 (or the deployed link, if hosting is set up).
3. Start the **fresh case that settles while you record** (§3) **by 5:45 pm**, so its reveal and settlement land around 6:30–7:30 pm.
4. Open these tabs in order:
   - Home `/`
   - Hire the Court `/hire`
   - Case detail `/cases/12` (clean) and `/cases/11` (slash)
   - Court ledger `/ledger`
   - Juror fleet `/jurors`
   - HashScan: Court account https://hashscan.io/testnet/account/0.0.11759453
   - HashScan: ledger topic https://hashscan.io/testnet/topic/0.0.11759454
   - Etherscan: Bloxchain governed account https://sepolia.etherscan.io/address/0xBf94c1E6637542A05659595282dbC835F4CE1C83
   - Sepolia ENS app: `nyaya.eth` subnames (https://sepolia.app.ens.domains/nyaya.eth)

## 1. Clip order (plan §7, 2–4 minutes, your own voice, desktop, ≥720p)
| Time | Show | Say (in your words) |
|---|---|---|
| 0:00–0:20 | Home | "Every prediction market needs someone to say what happened. Nyaya is a court that agents hire, and you invest in the judges, not the outcomes." |
| 0:20–1:10 | Terminal running `hire-nyaya.js` from a **non-builder** account → `/hire` / case page → HashScan payment → HCS ledger topic message | Another agent pays the Court over x402; the payment is on the HCS ledger and the case opens on the Resolver. |
| 1:10–2:00 | Case timeline: evidence payments (x402 tx links), commit hidden until reveal, reveal, consensus answer | Jurors pay for their own evidence, commit-reveal a verdict with stake scaled to confidence; the caller gets the consensus answer. |
| 2:00–2:40 | Settlement table (slashed juror in red) → `/jurors` fleet page (retired / probation / active, evolution log) → ENS app subnames | The outcome is operator-reported and re-checkable by a public script; wrong jurors are slashed. Weak jurors get retired, mutated ones spawned under nyaya.eth. |
| 2:40–3:00 | `/jurors` → "Governed authority (Bloxchain, Sepolia)" panel → allowed tx on Etherscan (success) → rejected tx (reverted, `ResourceNotFound`) | "The fleet manager's ENS powers sit in a Bloxchain governed account. It may set a juror's status; when it tries to repoint nyaya.eth itself, the chain refuses." |
| 3:00–3:40 | `/ledger`: revenue, costs, margin, adaptive price | "New since ETHOnline: outside revenue, the HCS ledger, all-x402 evidence, and the evolving ENS fleet." |

Show each tx in the explorer for 1–2 seconds; don't read hashes out. Cut waiting time (editing is fine, speeding up isn't). No music in place of speaking, no AI voiceover.

## 2. Case IDs to show (updated 15:45 IST, iteration 91)
- **Hero clip: case 11** (`/cases/11`). The jurors' consensus said **YES**, the checked outcome was **NO**, and **juror-6 was slashed**. This is the finale's "a juror gets slashed" moment. Disclose in one line that its evidence calls failed (hollow hot wallets), which the page already says.
- **Live flight cases, both hired over x402 by the builder test payer** (they are not outside revenue; say so):
  - **case 15** (`/cases/15`): KLM844, ICAO24 `484cbb`, "still on the ground at resolution time?" [openCase](https://hashscan.io/testnet/transaction/0xf821d321da0a4c1c8733c3d588c4d003d006a1689e08d5e7bdd809ef14a95e08). Commits close **16:37 IST**. Resolution is **19:47 IST**; the runner settles it within ~1–2 min.
  - **case 16** (`/cases/16`): AFR157, ICAO24 `3965a6`, same question. [openCase](https://hashscan.io/testnet/transaction/0x4d5b3da91d6c4ecf50efff2d7e56d71a3392dccc752bcd1b9fd8e9c00387af98). Commits close **~16:38 IST**; resolution **~19:48 IST**.
  - Both aircraft were cruising north-west over Pakistan at FL320–360 when opened (~15:38 IST). The checker reads OpenSky at resolution time. If OpenSky has no live state for the aircraft then, the runner refuses to invent an outcome and the case stays "awaiting outcome" (honest, and shown that way). On camera, show the timeline, the per-juror LLM provider ("decided with … via …") and the evidence x402 payments.
  - These are the first cases where each juror line asks its own primary LLM first: skeptic → Gemini, pragmatist → Groq, maverick → OpenRouter. Fallbacks are shown when they happen (Gemini answered 503 "high demand" in the 15:30 check, so juror-4 may show "fallback").
- **Invest in a live juror: juror-6** (`/jurors/juror-6`) now has its own ATS share token NYJ6 [`0xcf03…a05d`](https://hashscan.io/testnet/contract/0xcf039Babc2f009C39F0E92F0AB9644D819Dda05d), priced off its on-chain return (0.7121 ℏ/share at −28.79%). A first real buy is on-chain ([tx](https://hashscan.io/testnet/transaction/0x30fbee4e73f74beb13b2c4d4f81367ed58db83790a3f1f7dce452a13744b5718)). **In-wallet click to try:** MetaMask on Hedera testnet → `/jurors/juror-6` → Buy 0.5 ℏ. Its own keys are on the control list, so use a different account.
- **Second investable juror: juror-5** (`/jurors/juror-5`), 3/3 correct, +99.50% return, ATS token NYJ5 [`0x4885…9133`](https://hashscan.io/testnet/contract/0x4885983f71e45358885D975AdD5CcAdd16D59133) at 1.995 ℏ/share; first buy [tx](https://hashscan.io/testnet/transaction/0x1b1f74c6d6a67c1843706ff143385572af366e73ad7da4eb0e55cb74e80d6eea). Good contrast for the video: the same mechanism prices the winning judge at 1.995 ℏ and the slashed one (juror-6) below 1 ℏ (≈0.86 ℏ at 16:00 IST; read live, it moves with return).
- Clean settled case, every juror correct, real x402 evidence payments: **case 12** (`/cases/12`). Case 14 (github-stars, trails on IPFS) also settled cleanly.
- Case 13 (github-stars, settles 18:41 IST) **isn't the hero**; skip it unless you need filler.
- ETHOnline cases are hidden by default (the "Show ETHOnline cases" toggle). The stalled #2/#5/#7/#9 were **cancelled on-chain** (permissionless after the grace period), so they no longer read as "stalled".
- Case opened by an outside payer (Most Profitable Agent evidence): **[only if another team runs hire-nyaya.js against https://nyaya-court.onrender.com]**

## 3. Start a fresh case that settles while you record
Use a question the public checker can re-verify. The defaults give a commit window of 360 s and a resolution delay of 240 s (~10 min end to end); the runner moves it through each state by itself.
```bash
cd backend
HEDERA_ACCOUNT_ID=<payer 0.0.x> HEDERA_PRIVATE_KEY=<payer ecdsa key> \
NYAYA_URL=http://localhost:3000 \
QUESTION="Will facebook/react have at least 250000 GitHub stars at resolution time?" \
node scripts/hire-nyaya.js
```
Use a payer that is **not** the operator, Court or a juror (ideally another team's account) so the revenue counts as outside revenue. To have it settle around 6:30–7:30 pm instead of in 10 minutes, set `COURT_COMMIT_WINDOW_SEC` (e.g. 1800) and `COURT_RESOLUTION_DELAY_SEC` (e.g. 1800) in `backend/.env` and restart the backend before you start it.

## 4. Partner prizes to select (exactly these 3)
1. **Hedera**: Most Profitable Agent, Smartest DeFi Agent, Built on Hedera Continuity.
2. **ENS**: Best Integration of AI Agents with ENSv2. **Needs the working live demo link** in the submission.
3. **ParticleCS / Bloxchain**: Best Governed Agentic App. It was live on Sepolia by 14:52 IST Dec 6, so it is back in. The video **must show one allowed and one rejected action enforced on-chain**: open `/jurors` → "Governed authority" panel, then click the allowed tx (status COMPLETED) and the rejected tx (reverted, `ResourceNotFound`) on Etherscan.

## 5. Bloxchain feedback form (required for the Bloxchain prize)
Fill in https://forms.gle/DKkTisEkeEeh7nay7 with the repo URL, and mention it in the submission write-up.

## 6. Submission checklist (Hacker Dashboard, by 9:30 pm IST; hard deadline 10:30 pm)
- [ ] Repo URL (public), README before/after visible at the top
- [ ] Live demo link (frontend) that reads testnet (required for ENS)
- [ ] Video 2–4 min, ≥720p, own voice
- [ ] 3 partners selected (§4)
- [ ] Continuity: prior work = tag `pre-agentic-markets` (commit f79ee88); everything after is new
- [ ] `AI_USAGE.md` linked in the write-up
- [ ] 3 partners selected: Hedera, ENS, ParticleCS/Bloxchain
- [ ] Bloxchain feedback form submitted (§5)
