# E2E pass #1: 2026-12-06 09:30 IST

Tester: a fresh agent acting as a first-time judge. It drove Chromium through Playwright at 1440×900 against the local frontend (:5173) and backend (:3000), reading Hedera testnet and Sepolia live.
Context: `backend/.env` has **no private keys and no LLM keys**, so the Court can't sign and intake can't call an LLM. A clear "not configured / missing key" error is the expected result here, not a bug.
(The tester wasn't allowed to write files, so the orchestrator transcribed its report into this file. The screenshots are the tester's own.)

| # | Journey | Result | Notes |
|---|---|---|---|
| 1 | Landing `/` | PASS | The pitch is clear. Court stats show "missing HCS_LEDGER_TOPIC_ID". Cases resolved (6) and registered jurors (3) load from chain. `01-home.png` |
| 2 | Hire the Court `/hire` | PARTIAL (keys) | Both questions get 503 "Court not configured: missing COURT_ACCOUNT_ID, COURT_PRIVATE_KEY", so the coin-flip rejection couldn't be tested. `02-hire-quote-error.png` |
| 3 | Agent path | PASS | `hire-nyaya.js` without a payer prints "Set HEDERA_ACCOUNT_ID, HEDERA_PRIVATE_KEY" and exits 1. `/court/resolve` returns 503 `court_not_configured`. |
| 4 | Case detail | **FAIL → fixed (71df540)** | Every case read "Question not found in the scanned event window". `/cases/10` showed SETTLED next to outcome PENDING, no jurors and no tx links. `03-cases.png`, `04-case-10-blank.png` |
| 5 | Court ledger | PARTIAL (keys) | Clear "missing topic" errors, no fake numbers. `05-ledger.png` |
| 6 | Juror fleet | **FAIL → fixed (71df540) + frontend fixes** | Every juror read "Cases judged 0" next to +34.79% return. `06-jurors.png` |
| 7 | Juror detail | **FAIL → fixed (71df540) + frontend fixes** | Same cause as 6. `07-juror-skeptic.png` |
| 8 | Failure states | PASS | A bad case id and a bad juror id both show real errors. `08-case-not-found.png` |

## Bugs
1. **Major: event reads capped at the last 200k blocks.** Every pre-event case lost its question, outcome, jurors and tx links, and jurors showed 0 cases judged (`backend/src/config/contracts.js`, `caseRoutes.js`, `activityRoutes.js`, `court/caseStatus.js`, `fleet/index.js`). **Fixed in 71df540:** full history now comes from the mirror node (`config/resolverLogs.js`). Checked live: `/court/cases/10` returns outcome yes (operator-reported) with 3 jurors, and skeptic has `casesJudged: 5`.
2. **Major: case detail shows SETTLED next to outcome PENDING.** The cause is bug 1. The frontend is also being changed so the badge and the outcome come from one source.
3. **Major: no warning that nyaya.eth has expired.** The home link lands on the ENS register page (`09-ens-link-register-page.png`), and juror pages show `juror-a.nyaya.eth` with no warning. Frontend fix in progress, using `/fleet/audit` `sepolia.parent`.
4. Minor: juror cards don't use `/fleet` (status, generation, balances, keys-unavailable flag). Frontend fix in progress.
5. Minor: the `/hire` curl snippet sends a literal `$QUOTE_ID` because of single quotes. Frontend fix in progress.
6. Minor: intake screening only runs after the config check, so the coin-flip rejection can't be shown without keys. Left as is: the Court must be configured to quote.
7. Minor: first page load takes about 25 s (cold chain reads). The mirror-node cache should help; re-measure in pass #2.
8. Minor: "Registered jurors" briefly shows an error before its data loads. Frontend fix in progress.
9. Minor: "Nothing on the docket" shows while cases 2, 5, 7 and 9 have sat unsettled since Sep 13. Frontend fix in progress.
10. Minor: WalletConnect/Reown returns 403s in the console. Known: it needs `VITE_WALLETCONNECT_PROJECT_ID` (HUMAN NEEDED).
11. Cosmetic: the persona text repeats the juror's name, and the bad-juror page has no back link. Frontend fix in progress.
