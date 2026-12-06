# Nyaya: status for Abinav
Updated: 2026-12-06 ~15:20 IST (iteration 89)

## ✅ What works now (local: backend :3000, frontend :5173)
- **Court live on testnet.** Court `0.0.11759453`, HCS ledger `0.0.11759454`, verdicts `0.0.11759456`. Intake runs on Groq. Jurors answer with Nemotron free via OpenRouter.
- **Cases 11 + 12 settled** by the automatic runner: outcome, then settle, then the ENS relay. Details in `docs/TESTNET-EVIDENCE.md`.
  - **#11** (`/cases/11`): the Court's consensus said *yes* and the outcome was *no*. juror-6 was **slashed**, juror-5 won +218.9%, and juror-4 declined after its evidence calls failed (hollow hot wallets, disclosed).
  - **#12** (`/cases/12`): all three jurors were correct, after **real x402 evidence payments** through Blocky402.
  - Both were paid by our builder-funded test payer `0.0.11759750`. They are **not** outside revenue.
- **Bloxchain is back in and done on Sepolia (by 15:10 IST, ahead of the 16:00 timebox).** Commits 9f46fb3 and 12d10a9.
  - Governed account [0xBf94…1C83](https://sepolia.etherscan.io/address/0xBf94c1E6637542A05659595282dbC835F4CE1C83).
  - **Allowed:** governed `setText(juror-a, status, retired)` ([tx](https://sepolia.etherscan.io/tx/0x4eddfaf916ca0770c5f6c6c462379e8b418c9187700e96f06c9e686adbe2862a)).
  - **Rejected on-chain:** an attempt to repoint the nyaya.eth resolver ([tx](https://sepolia.etherscan.io/tx/0x580096803205cea7f47e04779995d8414121fa786fccdf49fa44c4cba5b9b320), `ResourceNotFound`) and an attempt to take nyaya.eth via the .eth registry ([tx](https://sepolia.etherscan.io/tx/0xa7a29b9922416db7a02d70a5eceacb6920188e3e6aa72259ad9a87202c13fa0d), `TargetNotWhitelisted`).
  - The `/jurors` → "Governed authority" panel re-verifies these receipts live.
  - New keys (broadcaster, fleet manager, recovery) are only in `backend/.env`.
- **Fleet:** ETHOnline jurors are retired ("keys unavailable"). juror-4/5/6.nyaya.eth are on probation, with ERC-8004 ids 11991–11993.
- The README has real evidence everywhere. Its limitations disclose the test payer, case #11's evidence failure, and the one mistaken "active" ENS write (corrected one block later).

## Your steps at checkpoint 2 (in order)
1. **Live demo link (required for ENS):** `docs/DEMO-RUNBOOK.md` §0b (Render + Vercel). Run only ONE case runner. Copy JUROR_4/5/6_*, BLOX_* and the PINATA JWTs to Render if Render should run the jurors.
2. **Outside payer** (Hedera "Most Profitable Agent"): someone else runs `node backend/scripts/hire-nyaya.js` against the public URL.
3. **Record:** runbook §0, §1 (the clip table now includes a Bloxchain clip) and §3.
4. **Select 3 partners: Hedera + ENS + ParticleCS/Bloxchain.** Fill in the Bloxchain feedback form (runbook §5).
5. In-wallet clicks worth trying: buy/sell panel on a juror page (MetaMask, Hedera testnet). The jurors are on probation, so no share token yet.

## What's left before the 17:00 freeze
- Restart the backend so the Pinata JWTs load, then confirm the next case pins its trail and outcome to IPFS.
- A fresh case scheduled to settle ~18:30–19:30 IST for the recording.
- E2E pass #4 (post-keys, incl. Bloxchain panel).

## HUMAN NEEDED
1. Hosting: Render (backend) + Vercel (frontend), runbook §0b. ENS requires a live link.
2. Outside payer for "Most Profitable Agent".
3. Optional: `VITE_WALLETCONNECT_PROJECT_ID` in `frontend/.env`.

## Latest E2E report
- Pass #3 fixes landed in 25909e2. Earlier passes: [#2](e2e/2026-12-06-1110/REPORT.md), [#1](e2e/2026-12-06-0930/REPORT.md).

## Risks
- No outside payer yet, so "Most Profitable Agent" revenue is builder-funded only (disclosed).
- Free-tier LLM rate limits. If every provider fails, a juror declines to rule (logged, never faked).
- Operator Sepolia ETH ≈0.04 after Bloxchain. That's enough for ENS relays today.
