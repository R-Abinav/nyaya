# E2E pass #2: 2026-12-06 11:10 IST

Tester: a fresh agent acting as a first-time judge. It drove Chromium through Playwright at 1440×900 against the local frontend (:5173) and backend (:3000), with no source edits and no restarts. Keys are still empty, so a clear "missing X" message counts as correct.
(The tester wasn't allowed to write files; the orchestrator transcribed this from its final report. The screenshots are the tester's own.)

| # | Journey | Result | Notes |
|---|---|---|---|
| 1 | `/` | PASS | The pitch is clear. Revenue, cost and margin name the missing HCS topic. Cases resolved reads 6 (4 stalled, 10 total); the docket shows #2, #5, #7 and #9 as stalled. All nav links work. Main numbers appear in 3.7–7.8 s (pass #1: ~25 s). |
| 2 | `/hire` | PARTIAL (keys) | 503 "Court not configured: missing COURT_ACCOUNT_ID, COURT_PRIVATE_KEY". The curl snippet passes `bash -n` and `$QUOTE_ID` expands. |
| 3 | Agent path | PASS | `hire-nyaya.js` exits with a clear message. The agent card is honest ("HTTP + x402 (not A2A JSON-RPC)"; pricing shows the real error). |
| 4 | Cases | FAIL | Timeline, commit-reveal, consensus (89.9%, recomputed and correct), the operator-reported label and the settlement table all work. All 7 tx links resolve as SUCCESS on HashScan. Bugs 1, 2, 3 and 7. |
| 5 | `/ledger` | PARTIAL (keys) | Each card names the missing setting. |
| 6 | `/jurors` | FAIL | All 6 wallet balances match the mirror node. The expired-name note and "Bloxchain: not deployed yet" are honest. Bugs 4, 6 and 11. |
| 7 | `/jurors/skeptic` | FAIL | Bugs 5, 8, 9 and 16. |
| 8 | Failure states | PASS | `/cases/999999` and `/jurors/nope` show clear errors. |

## Bugs and status
1. **Major: stalled cases have three labels.** Home says stalled, `/cases` says IN PROGRESS and `/cases/2` says OPENED. Frontend fix in progress (one shared helper).
2. **Major: `/cases/10` says "No paid evidence calls recorded" while the settlement table shows 0.01 ℏ x402 spend per juror.** Fix: backend `era` flag (29e0eeb), plus a frontend label for pre-event cases.
3. **Major: pre-event cases' "x402 spend" came from the ETHOnline dummy path.** The IPFS trails record `approved_dummy`. Fixed (29e0eeb + frontend): pre-event cases are labelled "ETHOnline 2026 (prior work)", with a note saying only search_news paid real x402 back then. The on-chain spend figure is the juror's real case-tagged treasury withdrawal (`treasury.x402Spend`, checked in NyayaResolver.sol).
4. **Major: green ACTIVE badge next to "keys unavailable".** Frontend fix in progress (amber "inoperable" pill).
5. **Major: the juror page shows "Investigating..." forever when no trail exists (404).** Frontend fix in progress.
6. **Major: test case #1 ("skim distribution proof") counts in Skeptic's on-chain return.** The return is the contract's own `returnBps`, so it can't be recomputed in the UI without diverging from chain. Fix: disclose the pre-event cases (including #1) under the juror's return (frontend), and in the README.
7. Minor: ipfs.io links hit a Cloudflare challenge. Switching to gateway.pinata.cloud (frontend).
8. Minor: the buy panel doesn't name the chain, and there's no sell UI. Frontend fix in progress.
9. Minor: the juror page has no ENS records state. Partly covered by the expired-name note.
10. Minor: expired ENS names appear plain in feeds and case rows. Frontend fix in progress.
11. Minor: the evolution log says "No fleet decisions yet" when HCS couldn't be read. Frontend fix in progress.
12. Minor: `/hire` rows blame different missing settings. Frontend fix in progress.
13. Minor: curl snippet edge cases (empty question, `QUOTE_ID=null`). Frontend fix in progress.
14. Minor: green LIVE badge while `/health` is `ok:false`. Frontend fix in progress. The runner's "0 active cases" is correct: pre-event cases are never driven.
15. Minor: `hire-nyaya.js` requires payer keys even for the free quote. Fixed in the backend script (quote first, payer only for resolve).
16. Cosmetic: chart axis and layout. Deferred.
17. Cosmetic: `/cases/999999` shows a raw error code and a pointless Retry. Frontend fix in progress.
18. Minor (data): case #2 resolves before its launch window opens. This is ETHOnline-era data; left as is.
19. Known noise: WalletConnect 403s.
