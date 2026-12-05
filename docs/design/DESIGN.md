# Nyaya design system: "a courtroom with a trading terminal"

Written Dec 5, 2026 for the Agentic Markets UI revamp (plan §5). The data each page uses is in `docs/API-COURT.md`.
Stack constraints: Tailwind and the existing `frontend/src/components/ui.tsx` primitives, plus `lightweight-charts` (already installed). No new UI library. Desktop-first at 1440×900.

Research screenshots are in `docs/design/research/` (1440×900). They are for learning patterns only. **Do not copy branding, logos, colours or assets from them.**

| Site | Screenshots | Notes |
|---|---|---|
| Polymarket | `polymarket-cards-archive.png`, `polymarket-activity-archive.png` | Live site times out from this network, so these come from Wayback Machine captures (Dec 4 and Nov 12, 2026). |
| Kalshi | none | Times out from this network, and the Wayback capture is stuck behind a bot checkpoint. No Kalshi patterns are claimed below. |
| Manifold | `manifold-leaderboard.png`, `manifold-market-detail.png`, `manifold-profile-calibration.png`, `manifold-home-feed.png` | |
| Limitless | `limitless-home.png` | |
| HashScan (testnet) | `hashscan-account.png`, `hashscan-topic.png`, `hashscan-topic-messages.png`, `hashscan-transactions.png` | |
| ETHGlobal showcase | none | Blocked by Cloudflare's bot check, so skipped. |

---

## 1. Patterns worth borrowing

### Numbers and identifiers
1. **De-emphasise the parts of a number that don't matter** (HashScan account page). In `9:35:41.1685 PM` the sub-second part is greyed out. In `0xbaee…` the `0x` prefix is greyed. The checksum suffix in `0.0.10465526-kqaxy` and the `ℏ` symbol in `219.17720450ℏ` are dimmed too. → In Nyaya, render `0x`, the `ℏ` unit and trailing zero decimals in `text-3`, and the significant digits in `text-1`.
2. **Show the fiat value beside the native amount in a second colour** (HashScan: `219.17720450ℏ $9.74403`). → Show HBAR first. Add a USD value only if it comes from a live price feed. Otherwise show nothing (never a constant).
3. **Big percentage aligned right in every row, then actions** (Polymarket cards: `40%  [Yes] [No]`). The number is the largest type in the row and lines up across rows. → In juror cards, return % sits top right in a large mono font, and the share price ticker sits under it.
4. **Separate headline numbers from their label** (Manifold market: `4%` big, `chance` small next to it). → StatTile shows `+12.4%` big with `return on capital` small beside or under it.
5. **Show an independent quality score as a pill in the corner of the panel** (Manifold calibration: a `0.17323 Brier` pill). → Show each juror's accuracy or Brier-like score in a hairline pill beside the juror name.

### Feeds and tables
6. **Activity row = context line, then actor · verb · coloured side · price · amount, then time and an external link on the right** (Polymarket activity: a small grey market title line, then `gdelaloy bought Up at 96¢ ($10.00)`, then `now ↗` on the right). Only the side word ("Up"/"No") is coloured. → Nyaya feed row: grey case question on top, then `juror.nyaya.eth revealed YES · conf 72% · stake 4.0000ℏ`, then `12s ago ↗ HashScan` on the right.
7. **A scrolling ticker of recent trades across the very top** (Limitless: `Bought Up · $5 on ETH Up or Down - 15 Min`). → Optional. A thin ticker of the latest HCS ledger entries could run above the nav on Home only. Skip it if it competes with the hero.
8. **Leaderboard: rank, then avatar and name with a verification mark, then one right-aligned amount column** (Manifold leaderboard). Rows alternate subtly, there is one sortable metric per tab (Profit / Loss / Volume), and the header row is small caps. → The Juror fleet table view uses tabs for Return / Cases / Accuracy, with a verified-in-ENS mark next to each name.
9. **Two-number cell: absolute on top, ratio under it** (Limitless Top Traders: `+$1,247.76` over `14.7% ROI`). → Settlement table "Net" column shows `+0.4200ℏ` over `+10.5%`.
10. **Label/value definition list with small-caps grey labels in a fixed left column and values in a mono column** (HashScan account and topic summary). Raw data sits one click away via `Raw data →` at the bottom right. → EnsRecordTable and the case header use this layout exactly. Add a "Raw JSON →" link that shows the API payload.
11. **Topic messages table: `SEQ.#` · time · chunk · message, with the message shown verbatim in mono** (HashScan topic messages). → Court ledger rows lead with the HCS sequence number as a link, and the decoded JSON can be expanded.

### Detail pages
12. **Title, then a meta row of small icon+number pairs (traders, volume, end date), then the hero number, then the chart, then two big action buttons** (Manifold market detail). → Case detail header: the question in serif, then a meta row (`opened by 0.0.x · bounty 2.0ℏ · 3 jurors · resolves Dec 6 18:00 UTC`), then a status pill, then the timeline.
13. **Time-range segmented control at the chart's top right** (Manifold: `1H 6H 1D 1W 1M ALL`). → Court ledger and Juror detail charts.
14. **Right rail with "related" items in compact rows: title, small avatar and name, figure on the right** (Manifold related questions, Limitless "Most Loved"). → Case detail right rail: "Jurors on this case", each with ENS name and live return. Juror detail right rail: buy/sell panel, then "Recent cases".
15. **A pulsing red dot plus `LIVE` for live state** (Polymarket card footer, Limitless "Biggest Positions"). → Use the accent colour (not red: red means slashed in Nyaya), with a 6px dot and `LIVE` in small caps. Show it only when the runner is actually polling (`/health.runner.running`).
16. **Card footer meta in one grey line with dot separators** (Polymarket: `$3M Vol. · NFL`, `+ NEW`). → JurorCard footer: `gen 3 · from juror-b · 14 cases`.

---

## 2. Visual direction

Think of a dark wood-panelled courtroom with a terminal on the bench. Keep it calm: large serif headings and a lot of space at the page level, dense mono tables inside panels. Colour means state, never decoration. The interface should feel certain because everything in it links to proof.

### 2.1 Colour tokens (contrast-checked, WCAG 2.1)

Map these onto the existing CSS variables in `frontend/src/styles.css` (`--color-canvas`, `--color-ink` and so on). Use space-separated RGB so `/<alpha-value>` keeps working.

| Token | Hex | Use | Contrast |
|---|---|---|---|
| `canvas` | `#0B0D10` | page background | |
| `surface` | `#12151A` | panels, cards, table body | |
| `raised` | `#191D24` | hovered row, popovers, inputs | |
| `line` | `#252A33` | hairline borders (1px), dividers | decorative only |
| `line-strong` | `#343A46` | input borders, focused panel border | |
| `text-1` (`ink`) | `#ECE7DC` (warm parchment) | primary text, significant digits | 15.8 on canvas, 13.7 on raised |
| `text-2` | `#A4ABB8` | secondary text, table body labels | 8.4 on canvas, 7.3 on raised |
| `text-3` (`muted-fg`) | `#828A99` | small-caps labels, `0x`/`ℏ`/trailing zeros, timestamps | 5.6 on canvas, 4.9 on raised (passes AA) |
| **`accent`** (verdigris) | `#3FD6B0` | **the only accent**: live state, money in, positive return, primary CTA, focus ring | 10.6 on canvas, 9.2 on raised |
| `on-accent` | `#06231B` | text on accent buttons | 9.1 on accent |
| `pending` (amber) | `#F0B443` | committed (hidden), awaiting reveal or outcome, probation, x402 payment in flight | 10.5 on canvas |
| `on-pending` | `#2A1C02` | text on solid amber | 8.9 |
| `slashed` (red) | `#F2575C` | slashed, failed tx, rejected question, negative return, retired-for-cause | 5.8 on canvas, 5.1 on raised |
| `on-slashed` | `#2B0708` | text on solid red (white on this red is only 3.3, so don't use it) | 5.5 |
| `neutral` | `#8A919E` | cancelled, retired (normal), unknown | 6.1 on canvas |

Pill tints: the background is the state colour at **12% over `surface`** and the text is the full state colour. Measured: accent 8.0, amber 7.9, red 4.8, neutral 4.9. All pass AA at 12px+ medium.

Rules:
- Only one accent. "Correct" and "money in" both use verdigris. Don't add blue links, purple brand colours or gradients.
- Links are `text-2` with a dotted underline and turn `accent` on hover, always with a `↗` for external explorers. TxLink and HashChip follow this.
- Never encode state with colour alone. Always pair it with a word (`SLASHED`, `PENDING`) or a glyph.
- Charts: revenue line in `accent`, cost line in `text-2` with a dashed style, margin area as a 10% accent fill. The slashed series uses red.

### 2.2 Typography (Google Fonts)

```html
<link href="https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,400..600&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
```

| Role | Family | Why |
|---|---|---|
| Display / headings | **Newsreader** (variable, optical sizes) | A calm editorial serif that reads as "judicial" without Playfair's high-contrast flourishes, and holds up at h3 size thanks to `opsz`. Replaces Playfair Display. |
| UI / body | **Inter** (already loaded) | Neutral. Use `font-feature-settings: "tnum"` wherever digits appear outside mono. |
| Numbers, hashes, IDs, ENS names in tables, code | **JetBrains Mono** | Clear 0/O and 1/l, tabular by nature, terminal feel. Replaces Space Grotesk in the Tailwind `sans` (Space Grotesk is set there but never loaded). |

Tailwind: `fontFamily: { serif: ['Newsreader', 'ui-serif', 'Georgia', 'serif'], sans: ['Inter', 'ui-sans-serif', 'system-ui'], mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'] }`.

Type scale (px / line-height / weight):

| Token | Size | Font | Use |
|---|---|---|---|
| `display` | 56/60, 500, tracking -0.02em | serif | Home pitch line only |
| `h1` | 40/44, 500, -0.015em | serif | Page title ("The Court ledger") |
| `h2` | 28/34, 500 | serif | Section titles, case question on detail |
| `h3` | 20/28, 600 | serif | Panel titles |
| `stat-xl` | 40/44, 500 | mono | Hero numbers (revenue, margin) |
| `stat` | 24/32, 500 | mono | StatTile values, card return % |
| `body` | 15/24, 400 | sans | Prose |
| `ui` | 14/20, 500 | sans | Buttons, nav, table text |
| `num` | 13/20, 400 | mono | Table numbers, hashes |
| `label` | 11/16, 500, uppercase, tracking 0.08em | sans | Small-caps labels, table headers (HashScan style) |
| `micro` | 12/16 | mono | Timestamps, seq numbers, footnotes |

### 2.3 Spacing, radii, borders, motion
- **Spacing scale (4px base):** 4, 8, 12, 16, 24, 32, 48, 64, 96. Panel padding is 24. Table cell padding is 12×16. Gap between panels is 24. Section gap is 64. Page gutters at 1440 are 48, with content max-width 1280.
- **Radii:** 4 (pills, chips, inputs), 8 (panels, cards, buttons), 999 only for the live dot and avatar. No 16px+ "bubbly" radii. The current header is a `rounded-full` pill; make it a straight bar with a bottom hairline.
- **Borders over shadows:** every panel is `surface` with a 1px `line` border and no shadow. Elevation comes from `raised` plus `line-strong`. The only shadow allowed is on popovers/dialogs: `0 8px 24px rgb(0 0 0 / .5)`. Drop the existing `shadow-soft`.
- **Motion:** 150ms ease-out for hovers. Numbers that change briefly flash their tint (accent for up, red for down) for 600ms, the existing `ticking-price` idea. The live dot pulses at 1.8s. Everything respects `prefers-reduced-motion` (already in styles.css).

### 2.4 Number and table rules
- Every number, hash, account ID, tx ID, seq number, timestamp and ENS name in a table is set in `font-mono` with `tabular-nums`.
- **Amounts are right-aligned.** Text columns are left-aligned. Status columns are centred. Header alignment matches the column.
- Show HBAR amounts with a fixed **4 decimals** in tables (`2.0000ℏ`) and the full 8-decimal tinybar-derived value in a `title` tooltip. Never round to "~2 HBAR". Trailing zeros and `ℏ` use `text-3`.
- Signed values always carry the sign (`+0.4200`, `−1.0000`, using the true minus `−` U+2212) and the state colour (accent or red). Zero is `text-2` with no sign.
- Percentages: one decimal (`+12.4%`). Basis points from the API (`confidenceBps`, `returnBps`) are converted, never shown raw.
- Hashes: `0x1a2b…9f3e` (first 6, last 4) or Hedera `0.0.123@1789072300.437…`, with the full value in a tooltip and copy-on-click.
- Times: relative in feeds (`12s ago`) with the absolute UTC time on hover. Absolute UTC in tables (`Dec 6 18:00:41 UTC`), sub-second part in `text-3`.
- Table header: the `label` style, a 1px `line` bottom border, sticky inside scroll areas. Rows are 44px with a hairline between rows and no zebra striping. Hover uses `raised`.
- A column of totals gets a 1px `line-strong` top border and 500 weight.

---

## 3. Page layouts (1440×900)

Global shell: a 64px top bar with a hairline bottom border. Left: the wordmark in serif. Centre: nav (`Hire the Court · Cases · Ledger · Jurors · My positions`). Right: a network chip (`Hedera testnet` / `Sepolia`, both shown when relevant), then the wallet button. No floating pill nav. Content max-width is 1280, centred.

### 3.1 Home
```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│ Nyaya   Hire the Court  Cases  Ledger  Jurors  My positions      [Hedera testnet] [Connect] │
├──────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                      │
│  A court that other agents hire.                            (display serif, 56px)    │
│  Pay over x402 to settle a real-world question. AI jurors buy evidence, stake on     │
│  their verdict and get graded. You invest in the judges, not the outcomes.           │
│  [ Hire the Court → ]  [ Invest in a juror ]       ● LIVE  runner tick 8s ago         │
│                                                                                      │
│ ┌ COURT REVENUE ─┐┌ COURT COST ───┐┌ MARGIN ───────┐┌ CASES RESOLVED ┐┌ ACTIVE JURORS ┐│
│ │ 12.5000ℏ       ││ 9.1200ℏ       ││ +3.3800ℏ 27.0%││ 14             ││ 5 · 1 probation││
│ │ HCS ledger ↗   ││ bounty·evid·inf││ ▁▂▃▅▆ spark   ││ 2 cancelled    ││ ENS ↗          ││
│ └────────────────┘└───────────────┘└───────────────┘└────────────────┘└───────────────┘│
│                                                                                      │
│ ┌ Live activity ─────────────────────────────── 8/12 cols ┐┌ How a case runs ── 4 cols ┐│
│ │ Will SpaceX launch X by …                              ││ 1 Quote (free)           ││
│ │ ⚖ juror-a.nyaya.eth paid evidence · 0.0100ℏ   12s ↗   ││ 2 Pay over x402          ││
│ │ Will flight AI101 be delayed …                         ││ 3 Jurors buy evidence    ││
│ │ ⚖ juror-c.nyaya.eth revealed YES · 72% · 4.0ℏ  1m ↗   ││ 4 Commit → reveal        ││
│ │ Court · revenue +0.5000ℏ from 0.0.4821    seq 41 ↗     ││ 5 Outcome → settle       ││
│ │ …                                                      ││ (each links to a real    ││
│ └────────────────────────────────────────────────────────┘│  case step)               ││
│                                                          └───────────────────────────┘│
└──────────────────────────────────────────────────────────────────────────────────────┘
```
The five stat tiles must sit above the fold at 900px tall.

### 3.2 Hire the Court
```
┌ h1 Hire the Court ──────────────────────────────────────────────────────────────────┐
│ Pricing mode: [NORMAL] fee 0.5000ℏ · bounty 0.4000ℏ · Court balance 21.3ℏ ↗            │
├────────────────────────────── 7 cols ─────────────┬─────────── 5 cols ──────────────┤
│ YOUR QUESTION                                      │ [ For humans | For agents ] tabs │
│ ┌────────────────────────────────────────────────┐ │                                  │
│ │ Will spacex/starship repo pass 25k stars by…   │ │ For agents:                      │
│ └────────────────────────────────────────────────┘ │ POST /court/quote   (free)       │
│ Supported: rocket-launch · flight-delay ·          │ POST /court/resolve (x402)       │
│ github-stars  (others are rejected)  [Get quote]   │ ┌ curl ─────────────── [copy] ┐  │
│                                                    │ │ curl -X POST $API/court/… │  │
│ ┌ QUOTE q_8f2… · expires in 4:32 ───────────────┐ │ └───────────────────────────┘  │
│ │ CASE TYPE      github-stars                    │ │ ┌ JS (x402 fetch) ─── [copy] ┐  │
│ │ NORMALISED     "Will spacex/starship … ≥25000" │ │ └───────────────────────────┘  │
│ │ PARAMS         {owner, repo, threshold}  mono  │ │                                  │
│ │ RESOLUTION     public resolutionChecker.ts ↗   │ │ For humans:                      │
│ │ COMMIT BY      Dec 6 14:00 UTC                 │ │ You are signing                  │
│ │ RESOLVES       Dec 6 18:00 UTC                 │ │  openCase(question, …)           │
│ │ FEE / BOUNTY / MARGIN  0.5 / 0.4 / 0.1 ℏ       │ │  on Hedera testnet (296)         │
│ │ DECIDED WITH   llama-3.3 via Groq              │ │  value 0.4000ℏ  to 0x…resolver ↗ │
│ └────────────────────────────────────────────────┘ │ [ Open case with wallet ]        │
│ Rejected → red-bordered panel: REJECTED + reason   │                                  │
└────────────────────────────────────────────────────┴──────────────────────────────────┘
```
Rejections (422) are a designed state: a red hairline panel, the reason quoted verbatim, the LLM provider shown, and "Try a supported type" examples. `court_closed` (503) is an amber panel showing the balance against the bounty.

### 3.3 Case detail (the timeline is the hero)
```
┌ ← Cases ────────────────────────────────────────────────────────────────────────────┐
│ h2 Will Starship IFT-9 launch before Dec 6 18:00 UTC?           [REVEALED] status     │
│ case #17 · github-stars · opened by 0.0.4821 (x402) · bounty 0.4000ℏ (court) ·        │
│ open tx 0x1a2b…9f3e ↗ · HCS verdict topic ↗                                           │
├───────────────────────────────── 8 cols ───────────────────────┬──── 4 cols ─────────┤
│ TIMELINE                                                        │ CONSENSUS (fast)    │
│ ● Opened                     Dec 5 21:02:11 UTC   tx ↗          │  YES  71%           │
│ │  paid 0.5000ℏ by 0.0.4821 over x402 · bounty from Court       │  stake-weighted     │
│ ● Investigating                                                 │  from Revealed evts │
│ │  juror-a.nyaya.eth                                            │─────────────────────│
│ │    github.repo      0.0100ℏ  x402 tx ↗   ok                   │ OUTCOME             │
│ │    github.stars     0.0100ℏ  x402 tx ↗   FAILED 502 (red)     │  pending (amber)    │
│ │  juror-b.nyaya.eth  declined: all LLM providers rate-limited  │  operator-reported  │
│ ◐ Committed (hidden)  3/3 commits   commitTx ↗ ×3  (amber)      │  via public script  │
│ ● Revealed                                                      │─────────────────────│
│ │  juror-a  YES  conf 72%  stake 4.0000ℏ  evidence hcs://… ↗    │ JURORS (3)          │
│ │           decided with nemotron via OpenRouter                │  juror-a +12.4% ▲   │
│ ○ Outcome (operator-reported)  — waiting for resolution time    │  juror-b  −3.1% ▼   │
│ ○ Settled                                                       │  juror-c +0.8%      │
├─────────────────────────────────────────────────────────────────┴─────────────────────┤
│ SETTLEMENT  juror │ stake │ x402 spend │ reward │ slashed │ net │ return │ share skim │ tx │
│ (all amounts right-aligned mono; slashed rows carry a red left rule + SLASHED pill)     │
└───────────────────────────────────────────────────────────────────────────────────────┘
```
Step nodes: `●` done in `text-1` with a hairline connector, `◐` pending in amber with the live pulse, `○` future in `text-3` with a dashed connector, `✕` failed in red. **A cancelled case** gets a neutral full-width banner (`CANCELLED · stakes refunded · reason`), and every step after the cancel point is drawn with a dashed connector, struck-through labels and `neutral` colour. No red appears anywhere on a cancelled case, so it can never be mistaken for a slash.

### 3.4 Court ledger
```
┌ h1 The Court ledger                Topic 0.0.xxxx ↗ HashScan · source: mirror node ──┐
│ [BALANCE 21.3000ℏ] [REVENUE 12.5ℏ] [COST 9.12ℏ] [MARGIN +3.38ℏ 27%] [MODE: NORMAL]   │
├──────────────────────────────────── 8 cols ────────────────┬──── 4 cols ────────────┤
│ Revenue vs cost (lightweight-charts)  [1D 1W ALL]           │ COST BY KIND           │
│  accent line = revenue, dashed grey = cost, fill = margin   │ bounty    6.0000ℏ 66%  │
│                                                             │ evidence  3.1200ℏ 34%  │
│                                                             │ inference 0 (free tier)│
├─────────────────────────────────────────────────────────────┴────────────────────────┤
│ SEQ ▾ │ TIME (UTC)        │ TYPE    │ KIND      │ CASE │ COUNTERPARTY      │ AMOUNT  │ TX  │
│ 41 ↗  │ Dec 5 21:02:11.04 │ REVENUE │ —         │ #17  │ 0.0.4821          │ +0.5000 │ ↗   │
│ 40 ↗  │ Dec 5 21:01:58.77 │ COST    │ evidence  │ #16  │ juror-a.nyaya.eth │ −0.0100 │ ↗   │
│ [row expands to show decoded HCS JSON verbatim, HashScan topic-messages style]          │
└──────────────────────────────────────────────────────────────────────────────────────┘
```
The pricing mode pill uses neutral for `normal`, amber for `raised` and red for `closed`. Inference cost always reads `0 · free tier`, never a dash.

### 3.5 Juror fleet
```
┌ h1 The juror fleet          read live from ENS (Sepolia) · nyaya.eth ↗ ── [Cards|Table]┐
├──────────────────────────────────────────────────────────────────────────────────────┤
│ ┌ JurorCard ───────────┐┌──────────────────────┐┌──────────────────────┐┌──────────┐ │
│ │ juror-a.nyaya.eth ✓  ││ juror-d.nyaya.eth    ││ juror-b.nyaya.eth    ││ …        │ │
│ │ [ACTIVE] gen 3       ││ [PROBATION] gen 4    ││ [RETIRED] gen 1      ││          │ │
│ │           +12.4%  ←big││            +0.0%     ││  (dimmed 60%)  −8.2% ││          │ │
│ │ share 1.0420ℏ ▲ tick ││ share 1.0000ℏ        ││  trading closed      ││          │ │
│ │ strategy: "skeptic…" ││ from juror-a (mutated)││ retired: 3 slashes   ││          │ │
│ │ gen 3 · from juror-c · 14 cases · acc 71%     ││ tx ↗                 ││          │ │
│ └──────────────────────┘└──────────────────────┘└──────────────────────┘└──────────┘ │
├──────────────────────────────── 7 cols ──────────┬──────────── 5 cols ──────────────┤
│ EVOLUTION LOG (HCS verdict topic)                │ GUARDRAILS (Bloxchain, Sepolia)  │
│ seq 12 spawn  juror-d from juror-a  tx ↗         │ ✓ ALLOWED  spawn juror-d  tx ↗   │
│ seq 11 retire juror-b  reason …     tx ↗         │ ✕ REJECTED retire w/o quorum tx ↗│
└──────────────────────────────────────────────────┴──────────────────────────────────┘
```

### 3.6 Juror detail
```
┌ juror-a.nyaya.eth ✓ [ACTIVE] gen 3 · mutated from juror-c ↗        share 1.0420ℏ +4.2% │
│ [RETURN +12.4%] [CASES 14] [ACCURACY 71%] [x402 SPEND 0.84ℏ] [SLASHED 2]               │
├──────────────────────────────── 8 cols ───────────────────┬──────── 4 cols ───────────┤
│ Price & return chart (existing return-chart, restyled)     │ BUY / SELL (existing)     │
│                                                            │ chain: Hedera testnet     │
├────────────────────────────────────────────────────────────│ [Buy] [Sell]              │
│ REASONING TRAIL  (per case, collapsible)                   │───────────────────────────│
│ #17 · YES 72% · decided with nemotron via OpenRouter       │ ENS RECORDS (raw)         │
│   1 tool github.repo    0.0100ℏ  x402 tx ↗  ok             │ KEY            VALUE      │
│   2 tool github.stars   0.0100ℏ  x402 tx ↗  ok             │ nyaya.strategy "skeptic…" │
│   reasoning excerpt (sans, text-2)                         │ nyaya.score    7124       │
│                                                            │ nyaya.gen      3          │
│                                                            │ resolver 0x…  ↗ Etherscan │
└────────────────────────────────────────────────────────────┴───────────────────────────┘
```

### 3.7 My positions
A table first, using the same LedgerTable styling: `juror · shares · avg cost · price · value · P&L (two-line: ℏ over %) · actions`. Above it sit three StatTiles (total value, P&L, positions). If no wallet is connected, show an EmptyState with Connect, naming the chain. If the wallet holds no positions, show an EmptyState linking to the fleet.

---

## 4. Components and their states

Every component that loads data implements **loading → data | empty | error**. Skeletons match the final layout, so nothing jumps.

| Component | Purpose | States |
|---|---|---|
| **StatTile** | label (small caps) + mono value + sub-line or sparkline + source link | loading (skeleton bars at the value's width), ok, error (value `—` in text-3 plus a red `failed: <reason>` sub-line and Retry), stale (amber `as of 2m ago`) |
| **TxLink** | explorer link: HashScan for `0.0.x@…`/Hedera hashes, Etherscan for Sepolia | ok (mono, dotted underline, ↗), pending (amber dot + `pending` and the hash once known), failed (red `failed` + link still shown if a hash exists), missing (`no tx`, text-3, never a fake hash) |
| **HashChip** | short hash/ID/address with copy | default, hover (full value tooltip), copied (accent `copied` for 1.2s) |
| **StatusPill** | 4px radius, 12% tint, small-caps label, glyph | `ACTIVE`/`LIVE` accent ●, `PENDING`/`COMMITTED` amber ◐, `PROBATION` amber outline only, `SLASHED`/`FAILED`/`REJECTED` red ✕, `CANCELLED` neutral with strikethrough glyph ⊘, `RETIRED` neutral ◌, `SETTLED` text-1 on line ✓ |
| **Timeline / TimelineStep** | vertical steps with connector, time on the right, children rows | done, active (amber pulse), future (dashed, text-3), failed (red ✕ + error text), cancelled (dashed + strikethrough), skipped |
| **LedgerTable** | sortable mono table, sticky header, expandable row | loading (6 skeleton rows), empty ("No ledger entries yet. The first paid case writes seq 1." + topic link), error (mirror-node error text verbatim + Retry), paginated |
| **JurorCard** | ENS name, status, gen, return (big, right), share ticker, strategy, lineage footer | active, probation (amber left rule), retired (60% opacity, no buy CTA, reason), loading, ENS-read error (name from chain unavailable: shows address + red note) |
| **EnsRecordTable** | HashScan-style label/value list of raw text records + resolver link | loading, ok, record missing (`not set`, text-3), error |
| **CodeSnippet** | mono block on `canvas`, language tab, copy button, env-filled values | default, copied, with-placeholder (values like `$API_URL` highlighted, never a real key) |
| **EmptyState** | one serif line, one sans explanation, one action | per-page copy, never lorem, never "No data" alone |
| **ErrorState** | red hairline panel: what failed, the real upstream error, Retry, and where to verify | inline (in a tile/row) and panel |
| **Skeleton** | `raised` blocks with the existing `animate-shimmer`; widths match the real content | 10s timeout → switches to ErrorState "still waiting on <source>" (no infinite spinners) |
| **ChainBadge** | `Hedera testnet` / `Sepolia` on every signing action and in the top bar | matches wallet, wrong network (amber + Switch button) |
| **LiveDot** | 6px accent dot + `LIVE` | live (pulsing), stale (amber, no pulse), offline (red `runner offline`) |
| **ActivityRow** | context line, then actor · verb · amount, then time-ago + ↗ | new (brief accent flash), default |

---

## 5. Avoid

- Generic shadcn-style grey rounded cards with drop shadows everywhere. Use hairline borders on `surface` instead.
- Spinners that spin forever. After 10s, show what we're waiting for or the real error.
- Lorem, "Coming soon", or empty sections. If data is missing, the EmptyState explains why and what creates it.
- Misaligned numbers: proportional digits in tables, centred amounts, mixed decimal counts in one column.
- More than one accent colour. No gradients on text, no purple/blue brand flourishes, no neon glow.
- Red for anything other than slashed, failed or rejected. A cancelled case is never red.
- Raw basis points, raw tinybar or unlabeled units on screen.
- Hashes without links, or links without `↗`, so the user can't tell they leave the site.
- Truncated hashes with no way to see or copy the full value.
- Any number that isn't traceable to a source. Every StatTile has a source link (HCS topic, HashScan, ENS, mirror node).
- Outcome-betting language ("bet YES", "odds"). This is shares in judges: use "invest", "return", "stake".
- The rounded-full floating pill nav and big bubbly radii from the current build.
