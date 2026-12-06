# Nyaya: status for Abinav
Updated: 2026-12-06 ~16:00 IST (iteration 92)

## ✅ What works now
- **Live:** https://nyaya-court.vercel.app (frontend, redeployed 15:42 with the judge-review UI batch) and https://nyaya-court.onrender.com (API, `RUNNER_ENABLED=false`). The local backend on :3000 is the only runner.
- **The paid path works on Render.** Case **#17** was hired through `https://nyaya-court.onrender.com/court/resolve` (402, then payment, then openCase; [tx](https://hashscan.io/testnet/transaction/0xec32efd67a534b7b7de832862f5e5bb3802bd1ce097f6af9c5462a87a49da93d)). The local runner picked it up within 30 s. An outside payer can use the same command.
- **Judge-review fixes (docs/JUDGE-REVIEW.md), all 5 done:**
  1. **README:** live link at the top, fleet and Bloxchain rows marked live, stale "pending" lines gone, and DIVE added to prior art with the one-line difference (1122236).
  2. **ETHOnline cases** are hidden by default behind a "Show ETHOnline cases (N)" toggle, and retired jurors show muted with a badge (36f9916). The stalled ETHOnline cases **#2, #5, #7 and #9 were cancelled on-chain** (permissionless after the grace period; txs in TESTNET-EVIDENCE).
  3. **juror-6 is investable.** It was promoted after case 14 and its ATS token **NYJ6** [`0xcf03…a05d`](https://hashscan.io/testnet/contract/0xcf039Babc2f009C39F0E92F0AB9644D819Dda05d) was issued. A real buy of 0.70 shares at 0.7121 ℏ went through ([tx](https://hashscan.io/testnet/transaction/0x30fbee4e73f74beb13b2c4d4f81367ed58db83790a3f1f7dce452a13744b5718)).
  4. **Each juror line asks its own LLM first:** skeptic Gemini, pragmatist Groq, maverick OpenRouter. The answering provider and any fallback are recorded and shown (3284401). Gemini is returning 503 "high demand" right now, so juror-4 currently falls back (shown honestly).
  5. **Flight cases for the recording:** **#15** (KLM844) and **#16** (AFR157), both hired over x402. Commits close ~16:37 IST; they resolve ~**19:47 IST** and the runner settles them within 1–2 min.
- **The `/health` runner on Render** now reports "running on the operator's machine" when the shared heartbeat is fresh, instead of "degraded" (d35515e, backend only). The UI can show `runner.note` / `runner.host` in your declutter pass.
- **juror-5 can now be invested in too.** The runner promoted it after case #17 (3 of 3 correct, +99.50% return). Its ATS token **NYJ5** [`0x4885…9133`](https://hashscan.io/testnet/contract/0x4885983f71e45358885D975AdD5CcAdd16D59133) is priced at 1.995 ℏ, and a first real buy of 0.25 shares went through ([tx](https://hashscan.io/testnet/transaction/0x1b1f74c6d6a67c1843706ff143385572af366e73ad7da4eb0e55cb74e80d6eea)). For the video: the same pricing rule gives the winning judge 1.995 ℏ and the slashed one (juror-6) below 1 ℏ (≈0.86 ℏ at 16:00, read live).
- **Hero clip: case #11.** The consensus said YES, the outcome was NO, and juror-6 was slashed.

## Your steps at checkpoint 2 (in order)
1. **Outside payer** (Hedera "Most Profitable Agent"): someone else runs `NYAYA_URL=https://nyaya-court.onrender.com QUESTION="…" node backend/scripts/hire-nyaya.js` with their own testnet account.
2. **Keep the local backend running** (`logs/backend-it91.log`) until #15 and #16 settle (~19:50 IST). It was started with `COURT_COMMIT_WINDOW_SEC=3600 COURT_RESOLUTION_DELAY_SEC=11400` in the environment. If you restart it, plain `node src/server.js` is fine: the open cases keep their on-chain schedule.
3. **Record:** DEMO-RUNBOOK §0–§2 (case IDs updated).
4. **In-wallet clicks to try:** MetaMask on Hedera testnet → `/jurors/juror-6` → buy 0.5 ℏ (don't use juror-6's own keys; they're on the control list).
5. **Select the 3 partners:** Hedera, ENS, ParticleCS/Bloxchain. Fill in the Bloxchain feedback form (runbook §5).

## What's left before the 17:00 freeze
- E2E pass #5 is done ([report](e2e/2026-12-06-1545/REPORT.md)): no journey failed. Left: **B1, the HashScan HCS link in `frontend/src/lib/format.ts:131`** (sent to your session, since you own the frontend), and the Render redeploy.
- Case #17 (the first paid hire through Render) settled: outcome NO, juror-5 and juror-6 correct, juror-4 declined.
- Final PROGRESS/STATUS, and STATUS: DONE once E2E is green.

## HUMAN NEEDED
0. **Render redeploy:** dashboard → nyaya-court → Manual Deploy → latest commit. Auto-deploy didn't pick up d35515e/3284401, so live `/health` shows `ok:false` and live `/fleet` shows juror-6 still on probation.
1. An outside payer for "Most Profitable Agent".
2. Optional: `VITE_WALLETCONNECT_PROJECT_ID` (WalletConnect returns 403 on the shared id; MetaMask injected works).

## Latest E2E report
- Pass #4: [e2e/2026-12-06-1500/REPORT.md](e2e/2026-12-06-1500/REPORT.md) (fixes in 3f6f2ab and 36f9916). Pass #5: [e2e/2026-12-06-1545/REPORT.md](e2e/2026-12-06-1545/REPORT.md).

## Risks
- If OpenSky has no live state for KLM844 or AFR157 at 19:47 IST (an ocean gap or the transponder off), the runner refuses to invent an outcome and the case stays "awaiting outcome". Case #11 still covers the slash.
- Free-tier LLMs: Gemini 503s. Fallbacks are recorded. If all providers fail, the juror declines to rule (never faked).
- Operator ≈ 43 ℏ on Hedera (NYJ5 issuance cost ≈ 13 ℏ) and ≈ 0.04 Sepolia ETH. That's enough for the runner to settle #15/#16.
- Local only: the Excalidraw MCP server also listens on 127.0.0.1:3000. If the local frontend shows odd API errors, stop that server or point `VITE_API_URL` at `http://[::1]:3000`. The live link isn't affected.
