# E2E pass #4: first-time judge, post-keys

- **When:** 2026-12-06, 15:02–15:12 IST.
- **Build:** `main` @ 2ad4f55.
- **Data:** live Hedera testnet and Sepolia. Nothing was paid during the pass.
- **Tester:** a fresh e2e-tester agent that didn't write the code.
- **Screenshots:** in this folder, 1440×900.
- **During the run:** case #14 was opened by the builder test payer (a Pinata path check), and the counters updated live.

| Journey | Result | Notes |
|---|---|---|
| 1. Landing | PASS (minor) | The pitch is clear and the stats load. "Cases resolved" took 15–20 s to appear. |
| 2. Hire the Court | PARTIAL | The first quote hung for over 3 minutes; after a reload it came back in 2 s. "ETH in 5 min" and an opinion question were both rejected with clear reasons. |
| 3. Agent path | PASS | `QUOTE_ONLY` hire-nyaya returned a sensible quote in 1.5 s. Case 13 shows juror-6's commit hidden and juror-4/5 as declined. |
| 4. Case detail 12 / 11 | PARTIAL | All 9 txs checked on the mirror node succeeded, and the settlement math is correct. The HCS message links 404 on HashScan, and case 11 shows two different x402 spend figures. |
| 5. Court ledger | PASS | Entries 11, 12, 22, 23 and 24 match the decoded mirror-node messages. |
| 6. Juror fleet + Bloxchain | PASS | The allowed tx has status 1 and the rejected tx status 0, both confirmed on Sepolia RPC. Etherscan's bot check blocks headless browsing. |
| 7. Juror detail + shares | PASS (minor) | Probation jurors honestly say there is no share token. |
| 8. Failure states | PASS | Real 404 and invalid-id pages. No fake success. |

The mock/fake grep found nothing fake in a real code path, and the legacy `x402Gateway.js` is gone.

## Bugs
Status: fixed in the commit after this report unless marked otherwise.

### Major
1. **HCS message links go to a HashScan "Page Not Found".** This affects evidence and outcome links on case pages, the ledger seq column and the landing activity feed. HashScan has no `/topic/<id>/message/<seq>` page. Screenshot: `04c-hashscan-hcs-message-link-404.png`.
   - The backend now links to `/transaction/<consensusTimestamp>`.
   - The new route `GET /hcs/:topicId/:seq` reassembles chunked messages, so an `hcs://` evidence id resolves to the whole trail instead of the last chunk.
2. **Case 11's x402 spend doesn't add up.** The timeline says 0 ℏ because every call failed with a 402. The settlement shows 0.055 ℏ, which is the on-chain withdrawals. Screenshot: `04d-case11-settled-slash.png`.
   - The on-chain figure is correct: by the contract's definition, x402Spend is the case-tagged withdrawals.
   - The UI now shows the withdrawn amount on failed calls and explains this rule.
3. **The quote request can hang with no timeout.** It could not be reproduced. Screenshot: `02a-hire-screening-slow.png`. The request now aborts after 45 s with a clear message.
4. **WalletConnect 403.** The shared project id is rejected by Reown, and the headless browser has no injected wallet, so the modal lists 0 wallets. Screenshot: `07c-connect-wallet-modal.png`. **Not fixed:** HUMAN NEEDED (optional `VITE_WALLETCONNECT_PROJECT_ID`). MetaMask in a real browser is unaffected.

### Minor
5. The landing briefly shows "ENS parent unknown…" while loading.
6. Reasoning-trail costs are rounded to 2 decimals, so 0.003 ℏ shows as "0.00".
7. "Selected Outcome: No (Fraction: )" shows an empty fraction.
8. The juror chart axis is in bps while the headline is in %. **Not fixed** (cosmetic).
9. Docket rows show the raw `[params:…]` suffix.
10. The allowed Bloxchain action is labelled "enforced by none".
11. The evolution log shows a raw "mockUsdcMint" step key. It is the real Sepolia ENS payment-token mint, now labelled as such.
12. Retired jurors still offer buy.
13. `/jurors/juror-999` offers "Retry" on a permanent 404.

## Verdict
The data is real and consistent across Hedera and Sepolia. The two majors that affect judging (HCS links and spend labelling) were fixed before the 17:00 freeze.
