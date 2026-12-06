# E2E pass #5: first-time judge on the live link

- **When:** 2026-12-06, 15:38–15:50 IST.
- **Build:** `main` @ fd16b39.
- **Targets:** https://nyaya-court.vercel.app, backed by https://nyaya-court.onrender.com. Local :5173/:3000 was spot-checked.
- **Data:** live Hedera testnet and Sepolia. Nothing was paid during the pass (`QUOTE_ONLY=1`).
- **Tester:** a fresh e2e-tester agent that didn't write the code. The tester used headless Playwright because the MCP browser was locked by another session. The report was saved by the orchestrator, since the harness blocked the subagent from writing it.
- **Screenshots:** in this folder, 1440×900.
- **During the run:** Vercel redeployed partway through (15:47:56 IST), fixing the "Degraded" banner, the LLM attribution labels and the juror counter. Render stayed on a build older than d35515e and 3284401 for the whole pass.

| Journey | Result | Notes |
|---|---|---|
| 1. Landing | PASS (after the redeploy) | The pitch is clear in under 10 s. Revenue is 9.1 ℏ (7 × 1.3), and the 48.6409 ℏ balance matches `/health`. The banner changed from "DEGRADED" (`01a`) to "LIVE · runner on the operator's machine" (`01c`). |
| 2. Hire | PASS | The 484cbb flight question was quoted in 2.3 s (Groq). "ETH in 5 min" and an opinion question were both rejected with clear reasons. |
| 3. Agent path | PASS | `QUOTE_ONLY` hire-nyaya returned a quote in 1.3 s. Case #17 (paid over x402 via Render) moved from committed to revealed, with consensus NO at 81.4%. Cases #15 and #16 show 3/3 commits hidden. |
| 4. Case detail 11/12/14/17 | PARTIAL | The timeline, hidden commits, consensus, settlement and math are all there. 8 txs checked on the mirror node all succeeded. HCS links 404 (B1). Every evidence call on case #11 got a 402 (B2). |
| 5. Ledger | PASS (link bug) | Seqs 49–56 match the decoded messages on topic 0.0.11759454. Juror evidence spend is kept out of Court cost. |
| 6. Fleet + Bloxchain | PARTIAL | Retired jurors are muted with buy disabled. The Bloxchain allowed tx has status 1 and the rejected tx status 0 on Sepolia. juror-6 shows PROBATION on live because Render is stale (B3). |
| 7. Juror-6 + shares | PARTIAL | The price is 0.7121 ℏ, the token is registered, and the panel shows the 2% fee and the 70/30 split. Live shows a PROBATION badge and the trail 404s (Render is stale); locally juror-6 shows ACTIVE. |
| 8. Failure states | PASS | `/cases/99999`, `/jurors/juror-999` (no retry offered) and a bad route all show real 404s. |
| Cases list | PASS | The "Show ETHOnline cases (10)" toggle works, and #2/#5/#7/#9 show CANCELLED. |

The mock/fake grep found nothing fake in a real code path. The hits are the real Sepolia `MockUSDC` ENS payment token, "never hardcoded" comments, ATS proof scripts and the labelled ETHOnline note.

## Bugs
### Major
1. **HCS message links 404 on HashScan.** [frontend] `frontend/src/lib/format.ts:131` still builds `/topic/<id>/message/<seq>`, and the backend fix (3f6f2ab) never reached the frontend. Screenshot: `05c`. **Handed to Abinav's session** (frontend ownership). The fix is to link `${HASHSCAN}/transaction/<consensusTimestamp>`, or to use the backend's `hcsUrl`.
2. **All evidence calls on case #11 failed with a 402** (hollow hot wallets). This is disclosed, and it's a demo choice rather than a code bug. Pair it with #12/#14/#17 for the x402 story.
3. **Render backend is stale** (autoDeploy didn't pick up commits after fd16b39). **HUMAN:** Render dashboard → nyaya-court → Manual Deploy → latest commit. Bugs 5–7 clear with it.
4. **WalletConnect 403.** HUMAN, optional: `VITE_WALLETCONNECT_PROJECT_ID`.

### Minor
5. The juror-6 reasoning trail 404s on live (stale Render).
6. The Bloxchain allowed action says "enforced by none" on live (stale Render).
7. The evolution log shows raw mockUsdc step keys on live (stale Render).
8. [frontend] juror-6's page doesn't show the NYJ6 symbol or token address. Handed to Abinav.
9. [frontend] A declined juror shows "decided with … via groq" even when every provider failed. Handed to Abinav.
10–12. Fixed by the Vercel redeploy: the fallback labels, the raw 429 dump, and "3 / 3 can act".
13. [frontend copy] The hire page says "was a flight delayed?" while the question reads "still on the ground?". Handed to Abinav.
14. [frontend] A declined juror shows "−100.0%" (its evidence spend lost, no stake). Handed to Abinav.
15. [cosmetic] The chain id 296 has no label.

## Verdict
The data is real and consistent across Hedera and Sepolia, and every tx and HCS message checked matched. No journey fails outright. What's left: B1 (frontend, Abinav's session) and B3 (Render redeploy, HUMAN).
