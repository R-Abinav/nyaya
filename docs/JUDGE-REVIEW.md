# Nyaya: 6.5/10 now (provisional), realistic 8 if the fixes below land
Deep, real, honest Hedera + ENS + Bloxchain build. Right now it reads as **"a well-engineered court with no customers, no live link, and judges you can't invest in yet."**

Reviewed Dec 6, ~3:15 pm IST, using austintgriffith/ethglobal-judge (rubric, calibration, lessons, scan.sh) against `main`, plus mirror-node checks.

**Rule (code written at event):** OK. Continuity track, prior work disclosed (tag `pre-agentic-markets` = `f79ee88`, compare link in README). 64 commits on Dec 5–6, no pre-event dates on the new work.
**Flag:** no · **Favorite:** not yet (no single "point at it in the finale" moment yet)

**What it does:** agents pay a Court over x402 to settle a real-world question; AI jurors buy evidence, stake on a commit-reveal verdict, and get slashed or paid; each juror is an investable ATS share token.
**Tracks claimed:** Hedera (Most Profitable Agent, Smartest DeFi Agent, Continuity), ENS (AI Agents + ENSv2), ParticleCS / Bloxchain.
**Built at event?** Partly, as allowed. New this event: Court + x402 gate, HCS ledger + verdict log, all-x402 evidence, automatic runner, fleet retire/spawn with ENSIP-25/26 + ERC-8004, Bloxchain governed account, UI revamp.

## Onchain reality
| Part | Status | Evidence |
|---|---|---|
| Court revenue / cost ledger | **real** | HCS topic `0.0.11759454`: 21 messages, cases #11–#13. 3 × 1.3 HBAR revenue, 3 × 1 HBAR bounties, x402 evidence costs, inference logged as 0 "free tier" |
| Revenue counterparty | **builder-funded** | All 3 payments come from `0.0.11759750`, created today and funded by us (disclosed). Fails the Most Profitable Agent "non-builder revenue" requirement as it stands |
| x402 evidence | **real** (cases #12, #13) | get_repo_stars, get_repo_activity, search_news costs on the ledger. Case #11's calls all failed (hollow wallets, disclosed) |
| Commit-reveal, slashing, settlement | **real** (ETHOnline contracts, still live) | NyayaResolver `0x5bcF…47D1`. #11 settled with juror-6 slashed |
| Outcome | **trusted** | The operator EOA submits outcomes; the public checker isn't enforced on-chain (disclosed) |
| ENS fleet | **real** | juror-4/5/6.nyaya.eth spawned, ERC-8004 ids 11991–11993, retire/spawn txs in the evolution log |
| Bloxchain | **real** (as of ~15:10) | Governed account `0xBf94…1C83`, 1 allowed + 2 rejected txs on Sepolia |
| Live demo link | **missing** | README: "pending". **ENS requires it** |
| Share tokens for active jurors | **missing** | juror-4/5/6 are on probation with no share token, so the core "invest in the judges" can't be shown on live jurors |

## Sponsor use
| Sponsor | Depth | Note |
|---|---|---|
| Hedera | deep | x402 via Blocky402, HCS ×2, ATS, Hashio EVM, mirror node. Weak spot: no outside revenue |
| ENS | deep in code, **ineligible today** | EAC, ENSIP-25/26, fleet subnames. No live link = "a video alone won't qualify" |
| Bloxchain | real but narrow | Covers ENS text roles only; Hedera-side fleet writes still use the operator key (disclosed) |

## The roast (what a judge will say)
1. **"Who's paying for this?"** The Court's entire revenue is us paying ourselves from an account made today. For a track called *Most Profitable Agent* that's the whole game, and right now it's 0 outside revenue.
2. **"Can I click it?"** No live link. ENS won't even score it, and async partner judges can't touch it.
3. **"Invest in the judges… which judges?"** The three live jurors have no share tokens. The ones you *can* buy are retired ("keys unavailable") and frozen. The headline mechanic is demo-able only on dead jurors.
4. **"Three jurors, one brain."** All jurors answer with the same free model (Nemotron via OpenRouter). Case #12: everyone agreed. "Competing agents" is mostly competing budgets.
5. **"GitHub stars? Really?"** Cases #12 and #13 are both `github-stars`. The checker only supports rocket-launch, flight-delay and github-stars. The news case in DEMO-MARKETS.md isn't possible with this checker. Pick a launch or flight hero, not stars.
6. **"Your app looks broken."** Live activity shows ETHOnline cases #2/#5/#7/#9 "stalled: no outcome submitted in time". Every old case page shows struck-through retired jurors and "not resolving". Honest, but on camera it reads as decay.
7. **"Your README disagrees with itself."** The before/after table says the fleet was "cut… never run on Sepolia" and Bloxchain is "work in progress", while Limitations says both are live. "Live demo: pending", "x402 across every tool: pending" are stale. Judges notice contradictions and stop trusting the rest.
8. **"Haven't I seen this?"** DIVE was a Cannes 2026 **finalist** (World 1st, Hedera, 0G 2nd): an AI swarm resolving prediction markets with commit-reveal on HCS. The README's prior art doesn't mention it. A judge who saw DIVE will think you hid it.
9. **"Why trust the operator?"** One EOA reports outcomes, funds jurors, owns `nyaya.eth`, and relays results. Disclosed, but it's the first question.
10. **"Did a human build this?"** 64 commits in ~30 hours with an autopilot. ETHGlobal allows AI but not "entirely AI". Abinav must explain the mechanism without notes (see the questions below).

## Strong
- Real everything: no mocks, failures surfaced instead of faked, honest disclosures (test payer, case #11 failure, the wrong ENS write).
- Genuinely deep mechanism: confidence-scaled stakes, parimutuel slashing, ATS shares with control-list compliance, an investable track record.
- The UI is distinctive (serif + mono "courtroom terminal"), every number links to an explorer, and the case timeline is excellent.
- Bloxchain allowed/rejected demo is exactly what that partner asked for.
- Case #11 is a gift: **the jurors' consensus said YES, the checked outcome was NO, juror-6 got slashed.** That's the money shot. Use it.

## Ask the team (what judges will ask; Abinav, rehearse these)
- "Your outcome is operator-submitted (`backend/src/services/runner/operatorSteps.js`). What stops you lying, and what's the path to removing that trust?" Answer: the params are on-chain, the checker is public and anyone can re-run it; roadmap is a dispute window and checker attestations (CRE or multisig).
- "Why would a juror ever bet low? Walk me through how confidence maps to stake and payout."
- "Where does Court revenue come from in production, and who are your first customers?" Answer: other agents' prediction markets and escrow apps needing resolution.
- "How is this different from DIVE?" Answer: money at stake and slashing, paid evidence trails, investable judges, a Court with a real P&L.

## Scores (new work only)
- Technicality: **8**, deep and real across 3 sponsors
- Originality: **6**, AI resolution is crowded (DIVE, CRE resolvers); "invest in the judges" plus a Court with a P&L is the real twist, but it isn't visible yet
- Practicality: **6**, works end to end locally on testnet; no live link, no outside users, 3 case types (→ 8 with a live link + an outside payer)
- UI/UX/DX: **7**, polished and honest; failure noise and stale states hurt (→ 8 with cleanup)
- WOW: **6**, nothing yet you'd point at in a finale (→ 8 if the video shows a live slash plus buying a juror's shares)
- Demo: judge to score (video pending)
- Presentation: judge to score
- **Overall: 6.5** (calibration: a human judge often lands ~1 point higher on working builds)

**Case for winning:** the most real, deeply integrated build in its lane, with a live slashing event and a governed agent fleet.
**Case against:** no outside customers, no live link, the core investment mechanic not shown on live jurors, and a close finalist precedent (DIVE).

---

## Fix list, in priority order (time now ~3:15 pm IST; freeze 5:00 pm; submit by 9:30 pm)
**HUMAN, right now (only you can do these):**
1. **Deploy** (runbook §0b): Render backend + Vercel frontend, one runner. Without it, ENS is ineligible and async judges can't click anything.
2. **One outside payer.** A friend or another team runs `hire-nyaya.js` against the public URL, even for one case. Post in ETHGlobal Discord now.

**AUTOPILOT (before the 5 pm freeze), in order:**
3. README consistency pass: fix the before/after rows for the fleet and Bloxchain (both live), remove stale "pending" lines, add the live link once it exists, and **add DIVE to Prior art** with the one-line difference.
4. Default every list to Agentic Markets-era cases, with a visible "Show ETHOnline cases" toggle (honest, not hidden). If the contract's cancellation path allows it, cancel the stalled ETHOnline cases (#2/#5/#7/#9) on-chain so they stop showing "stalled". On old case pages, show retired jurors as "retired" (muted), not struck through.
5. Get one live juror investable: if juror-4/5/6 already have (or can reach) 3 graded cases with short-schedule cases, issue the ATS share token for the best one via the existing script so the video can show "buy shares in juror-5". Otherwise state on the Jurors page exactly when probation ends.
6. Juror diversity: per-juror primary LLM provider (skeptic line Gemini, pragmatist line Groq, maverick line OpenRouter) with fallback, and the provider shown on each verdict card.
7. Demo slate: open 1–2 **rocket-launch or flight-delay** cases that settle between 6:30 and 8:00 pm IST (not github-stars), one through `/court/resolve`. Put case #11 (consensus YES, outcome NO, juror slashed) in DEMO-RUNBOOK as the hero clip.

**Video (you, ~6–9 pm):** open on case #11's slash ("the crowd of AIs was wrong; one paid for it"), then an agent hiring the Court over x402, the ledger, the fleet evolving in ENS plus the Bloxchain rejection, and buying a juror's shares. Say "testnet" and "operator-reported outcome" once each; don't hide them.
