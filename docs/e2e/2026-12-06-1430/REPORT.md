# E2E pass #3 — 2026-12-06 14:30 IST (fresh e2e-tester subagent)

> **Results reflect the PRE-KEY state.** The backend on :3000 was started before keys were set (`/health` ok:false). The Court account 0.0.11759453, HCS topics 0.0.11759454 / 0.0.11759456, the juror retirements and juror-4/5/6 were created during or after this run and are not covered. (Saved by the orchestrator: the tester's sandbox could not write files.)

## Journeys
| # | Journey | Result | Note |
|---|---|---|---|
| 1 | Landing `/` | PASS (1 bug) | Counters match `/cases` (6 resolved, 4 stalled, 10 total); Court figures honestly "not configured". Bug: hero badge `runner error: [object Object]`. |
| 2 | Hire `/hire` | PARTIAL (honest) | Clear "Court not configured"; no fake quote; curl snippet sane (null-guard, escaping). |
| 3 | Agent `hire-nyaya.js` QUOTE_ONLY | PARTIAL (honest) | Clear 503 court_not_configured, exit 1, nothing paid; prints raw JSON. |
| 4 | Case detail #10/#9/#1/#9999 | PASS | Pre-event badge + note; fast consensus 89.9% matches stake-weighted calc; outcome labelled operator-reported; HashScan links verified SUCCESS on Resolver 0x5bcf…7d1; good 404. |
| 5 | Ledger | PARTIAL (honest) | "missing HCS_LEDGER_TOPIC_ID"; every card "—" with reason. |
| 6 | Jurors | PASS | Returns/prices match `/fleet`; balances match mirror node; inoperable badges; nyaya.eth expired notice; Bloxchain "cut". |
| 7 | Juror detail | PARTIAL | Stats consistent with pre-event disclosure; chart renders; no ENS records section. |
| 8 | Failure states | PASS | Empty question disables button; unknown juror / case handled; `/cases/abc` shows raw code. |

Console: only known Reown 403s + expected 503/404. No JS exceptions.

## Bugs
| Sev | Bug | Where |
|---|---|---|
| major | Hero badge renders `runner error: [object Object]` (lastError is `{scope,message,at}`) | `frontend/src/components/home-page.tsx`, `frontend/src/lib/court.ts` |
| minor | Stale runner `lastError` keeps "Degraded" after recovery | runner + home badge |
| minor | `/court/quote` with empty question → 503 not 400 | `backend/src/routes/courtRoutes.js` |
| minor | `/cases` `totalStaked` = bounty, not stakes | `backend/src/routes/caseRoutes.js` |
| minor | Case #9 juror never revealed, still "hidden until reveal" after window closed | `case-detail-page.tsx` |
| minor | `/cases/abc` raw `bad_case_id` + useless Retry | `case-detail-page.tsx` |
| minor | Return chart: label overlap, x-axis times without dates | `return-chart.tsx` |
| minor | Cold loads slow (`/jurors` 15–18 s first load) | backend `/fleet`, `/jurors/:id/history` |
| minor | `/admin/demo` copy says "Run real demo case" / refers to content "above" | `demo-trigger-page.tsx` |
| minor | Unknown routes redirect silently to `/` | `App.tsx` |

## Honesty / consistency
1. Case #1 ("skim distribution proof") is an ETHOnline test case: one juror, no params, and its evidence + outcome CID is a JPEG; still labelled "operator-reported via public resolution script" and counted in The Skeptic's record.
2. Most pre-event cases have no `[params:]`, so they can't be re-checked from chain alone.
3. "Active in registry: 3" next to "0 operable" reads healthy.
4. Missing-variable lists differ between endpoints.
5. Hire page claims live pricing while pricing is unavailable.
6. Case #10 settlement row order differs from the timeline.

## Top 5 fixes
1. `[object Object]` → `lastError.message`, hide when stale.
2. Label case #1 as an ETHOnline test case (JPEG evidence), not a graded resolution.
3. ENS records section on juror detail.
4. Pre-warm slow endpoints at boot.
5. "did not reveal" after the reveal window closes; 400 for empty quote input.
