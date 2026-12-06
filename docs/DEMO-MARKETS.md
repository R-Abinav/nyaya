# Demo markets brief (added Dec 6, ~2:30 pm IST): read this before preparing the demo

Abinav records the video around **5:30–9:00 pm IST on Dec 6 (12:00–15:30 UTC, 7:00–10:30 am EST)**. Code freeze is still 5:00 pm IST.
This brief decides **which cases to open for the demo**. Open them early enough that they settle *during* the recording window. Use only the existing evidence tools (launch, flight, weather, news, GitHub). **Don't build new tools now.**

## What winning prediction-market demos looked like (from their showcase videos)
- **DIVE** (Cannes 2026 finalist; World 1st, Hedera, 0G 2nd). Very close to Nyaya: AI agents commit-reveal on real-world outcomes.
  - It opened on **famous real resolution disputes** (a Kalshi market that resolved on a technicality, a Polymarket result moved by a large token holder, a market resolved "No" after the subject died): "truth depends on who controls the oracle".
  - Its markets were **headline current events**: an EU carbon border tax deadline, the EU AI Act, oil price thresholds, a Fed decision, ceasefire and Strait of Hormuz questions, NBA and NHL games.
  - Its best screen showed, for each market, the per-agent votes, **the agents' discussion transcript**, **a list of cited sources**, the consensus gauge, a dispute timeline (round 1 no consensus → round 2 resolved) and each agent's reputation going up or down.
- **Canary** (Chainlink CRE winner): one hero market, "Will USDe lose its $1 peg by Dec 31, 2026?", with a **"How this resolves" box** (oracle, threshold, expiry), and **settlement triggered live on camera**.
- **PulsePlay** (HackMoney 2026 finalist): live sports plays (a baseball game, a football match) with odds moving in real time.
- **JetLagged** (Buenos Aires finalist): create a market from a real flight number, then buy shares. Everyone understands it in one second.

**The pattern:** one real-world question anyone understands, settlement visible on screen, and transparent "how it resolves" plus evidence. **GitHub stars is not a hero market.** Keep it only as a quick extra if needed.

## The demo slate to prepare (all real, live testnet)
1. **Hero A: a real event that settles during the recording.** Pick whichever is available, in this order:
   - a **rocket launch** scheduled between about 10:00 and 15:00 UTC Dec 6 (query Launch Library for upcoming launches; SpaceX Starlink launches are frequent): "Will <mission> lift off before <time> UTC?"
   - a **long-haul flight** landing between 12:00 and 15:00 UTC that OpenSky tracks well (Europe or US arrivals have better coverage than India; a Mumbai or Delhi departure is a nice touch): "Will <flight> land at <airport> within 30 minutes of schedule on Dec 6?"

   Set `resolutionTime` shortly after the event so the runner settles it while Abinav records.
2. **Hero B: a contested news question, showing jurors disagree and one gets slashed.** Use NewsData to find a real, recent question with a clear deadline that has **already passed or passes today**, several reputable sources, and some nuance (partly implemented, delayed, announced but not in force), so jurors may split.
   - **Avoid** opinion questions, death-related markets and anything the resolution script can't check from public sources.
   - Open it early enough that commit, reveal and settlement finish before 5:00 pm IST if possible, so a slashed juror and its reasoning trail are on screen in the recording.
3. **The agent path: the Court hired by an agent.** At least one of the above is opened through `POST /court/resolve` paid over x402 (ideally by an outside account; see HUMAN NEEDED), so the HCS ledger shows revenue in the same video.
4. **Optional quick extra: local flavour.** "Will Mumbai's max temperature on Dec 6 exceed <threshold> °C?" (Open-Meteo), settling the same day.

## UI changes worth making before the freeze (only if P0 is green)
Polish these on the **case detail page**. They're what made DIVE's demo look strong:
- A **"How this resolves" box** on every case: data source, threshold, deadline, resolution script, and the label "operator-reported via public resolution script".
- **Per-juror verdict cards:** ruling, confidence, stake, paid evidence calls (tool + cost + x402 tx), and the **sources each juror cited**, with links.
- The **reasoning trail as a readable transcript** (from the HCS or IPFS evidence), not raw JSON.
- A **consensus gauge** (stake-weighted YES vs NO) and a **timeline** (opened → evidence → committed → revealed → consensus → outcome → settled/slashed).
- Each juror's **return going up or down** after settlement, linking to the Fleet page.
- The **home page "Live cases" grid** in the familiar prediction-market card style: question, status, consensus percentage, time left. Real cases only.

## For DEMO-RUNBOOK.md
- List the exact case IDs for Hero A, Hero B and the agent-path case, their expected settlement times in IST, and the URLs to open, in the video order.
- Suggested opening line for Abinav (first 20 seconds), framed like DIVE's problem slide but honest: "Prediction markets keep fighting over what actually happened. Nyaya is a court that agents hire: AI jurors buy evidence, stake on a verdict, and get graded. And you invest in the judges, not the outcomes."
- Differentiate from DIVE in one line on screen: Nyaya's jurors **put money on every verdict and get slashed when wrong**, **pay for their own evidence over x402**, are **investable through share tokens**, and the Court **earns real revenue** from the agents that hire it.

---

## Engineering notes (checked against the code at 14:50 IST, Dec 6)
- **Supported case types today:** `rocket-launch`, `flight-delay`, `github-stars` only. That covers the Court intake (`backend/src/services/court/intake.js` `CASE_TYPES`) and the resolution checker (`backend/src/services/runner/resolutionChecker.js`). Hero A works on existing code.
- **Hero B (news) and item 4 (weather) have no resolution checker.** The jurors can *research* with `search_news` / `get_weather`, but the outcome can't be checked by a public script yet. Non-negotiable #4 (reproducible resolution) forbids opening one without a checker.
  - **Weather** (Open-Meteo daily max for a date and city, compared with a threshold) is deterministic and small to add. Adding it means a case type plus a checker, not a new evidence tool. A threshold near the forecast is also the cheapest honest way to get a juror split and a slash on screen.
  - **News** needs a resolution rule a script can apply to public data. If no such rule can be written for a chosen question, don't open it.
  - **Fallback for "jurors disagree":** a borderline `flight-delay` (a flight often landing about 20–40 min late against a 30-minute threshold).
- **Timing:** Hero A's launch window is 10:00–15:00 UTC, and it's already ~09:20 UTC. Opening Hero A is the most time-critical item on this list.

---

## The finale sequence (Abinav, 15:15 IST): the 60–90 seconds the video is built around
1. **Another team's agent hires Nyaya** over x402. Their account, not ours, shows up as revenue on the HCS ledger.
2. The jurors, now on **different models**, investigate, paying for evidence, and **disagree**.
3. The outcome comes in, **one juror gets slashed**, and its return drops on screen.
4. Abinav **buys shares in the juror that was right**, and its price reflects the new track record.

Case #11 already proves step 3 happened (consensus YES, outcome NO, juror-6 slashed). If the live run isn't ready, the video opens on it.
**Don't show:** github-stars as a hero, ETHOnline-era stalled cases, "keys unavailable" warnings. Say "money on Hedera, identity on ENS" once; don't explain the two chains further.

### Timing constraint for step 4 (checked in code)
- A probation juror is promoted after `FLEET_PROBATION_CASES` = **3 graded cases** (`backend/src/services/fleet/config.js`). Promotion does **not** issue the ATS share token: that's a separate operator step (`packages/contracts/script/ats`), not run automatically.
- `autopilot.sh` exits at **17:00 IST**. Case #13 settles at 18:41 IST, after the autopilot has stopped. So if the 3rd graded case is #13, nobody issues the token before the recording.
- **Plan:** open a short-schedule rocket-launch or flight-delay case that **settles by ~16:15 IST**. Then promote the juror that qualifies, issue its ATS share token with the existing script, and check one real buy works on the share market, all **before 16:50 IST**. If that can't make it, write down exactly which commands are left, so Abinav's interactive session can run them after case #13 settles.
