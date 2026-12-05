# Court API contract (shared by backend + frontend)

Base URL: `VITE_API_URL` (frontend) / `http://localhost:3000` locally. All amounts are **tinybar strings** (1 HBAR = 100,000,000 tinybar). Every tx/ID field comes from chain or the mirror node, never from a constant.

## Internal module interfaces (backend)

```js
// backend/src/services/llmService.js
complete({ messages, tools, preferFast = false, maxTokens, temperature, jsonMode = false })
  -> Promise<{ message: { content, tool_calls }, provider: 'openrouter'|'groq'|'gemini', model: string, attempts: Array<{provider, model, error}> }>
// Provider chain: openrouter → groq → gemini (preferFast: groq → openrouter → gemini).
// Moves on on HTTP 429/5xx/timeout, small exponential backoff. Throws LlmUnavailableError (with .attempts) if all fail.
// Identical-prompt cache (in-memory, keyed by hash of provider-agnostic request) — never caches errors.

// backend/src/services/court/ledger.js
logRevenue({ caseId, payer, amountTinybar, txId })                       -> Promise<{ sequenceNumber, topicId, consensusTimestamp }>
logCost({ caseId, kind: 'bounty'|'evidence'|'inference', amountTinybar, txId, juror?, tool?, provider?, model? }) -> same
// Throws if HCS_LEDGER_TOPIC_ID / Court key are missing. Callers must record the failure (not swallow it).

// backend/src/services/court/verdictLog.js
logVerdict({ caseId, juror, ruling, confidenceBps, stake, evidenceCid, revealTx }) -> Promise<{ sequenceNumber, topicId }>
logFleetEvent({ type: 'retire'|'spawn'|'probation_end', juror, ensName, reason, txs }) -> same
publishEvidenceTrail({ caseId, juror, trail }) -> Promise<{ uri: 'hcs://<topicId>/<seq>' }>   // replaces Pinata when no JWT
```

## HTTP endpoints

### `GET /health`
`{ ok, court: { accountId, evmAddress, balanceTinybar } | { error }, runner: { running, lastScanBlock, lastTickAt, activeCases } | { error }, topics: { ledger, verdicts } }`

### `POST /court/quote` (free)
Body `{ question: string }`.
- 200 `{ quoteId, expiresAt, feeTinybar, bountyTinybar, marginTinybar, pricingMode: 'normal'|'raised'|'closed', normalized: { caseType, question, params, resolutionSource, commitDeadline, resolutionTime }, schedule: { commitDeadlineISO, resolutionTimeISO }, llm: { provider, model } }`
- 422 `{ error: 'rejected', reason, llm: { provider, model } }` — opinion / coin flip / unsupported type.
- 503 `{ error: 'court_closed', reason: 'insufficient funds', balanceTinybar, bountyTinybar }`
- 503 `{ error: 'llm_unavailable', attempts }`

Supported `caseType` = exactly the types the public resolution checker (`packages/contracts/script/resolver/resolutionChecker.ts` `determineOutcome`) can re-check: `rocket-launch` (params `{launchId}`), `flight-delay` (`{icao24}`), `github-stars` (`{owner, repo, threshold}`). Anything else (incl. general news, opinions, price moves, coin flips) → 422. `normalized.params` carries the checker params; the on-chain `question` string ends with ` [params:<json>]` so anyone can re-run the checker from chain data alone.

### `POST /court/resolve` (x402-gated, Hedera testnet, payTo = COURT_ACCOUNT_ID, price = quote fee)
Body `{ quoteId }`. Without payment → 402 with x402 requirements. With valid payment:
`{ caseId, openTx, statusUrl, payment: { txId, payer }, ledger: { revenueSeq, bountySeq } }`

### `GET /court/cases` → `{ cases: [ { caseId, question, caseType, status, openedBy, openTx, createdAt } ] }`

### `GET /court/cases/:id`
```
{ caseId, question, caseType, status: 'opened'|'investigating'|'committed'|'revealed'|'outcome'|'settled'|'cancelled',
  opener, bountyTinybar, bountySource: 'court'|'wallet', openTx, payment?: { txId, payer, amountTinybar },
  schedule: { commitDeadline, resolutionTime },
  jurors: [ { address, ensName, evidenceCalls: [ { tool, costTinybar, txId, ok, error? } ],
              committed: bool, commitTx?, revealed: bool, ruling?, confidenceBps?, stakeTinybar?, evidenceCid?, revealTx?,
              llm?: { provider, model }, declined?: { reason } } ],
  consensus?: { ruling, confidenceBps, stakeWeight },             // from on-chain Revealed events
  outcome?: { ruling, label: 'operator-reported via public resolution script', submitTx },
  settlement?: [ { juror, stakeTinybar, x402SpendTinybar, rewardTinybar, slashedTinybar, netTinybar, returnBps, shareSkimTinybar, settleTx } ],
  hcs: { verdictTopic, ledgerTopic } }
```

### `GET /court/ledger`
Reads the ledger topic from the **mirror node** (source of truth; DB is a cache).
`{ topicId, topicUrl, court: { accountId, balanceTinybar }, pricing: { mode, feeTinybar, bountyTinybar, marginTinybar },
   totals: { revenueTinybar, costTinybar, marginTinybar, byKind: { bounty, evidence, inference } },
   entries: [ { sequenceNumber, consensusTimestamp, type: 'revenue'|'cost', kind?, caseId, amountTinybar, txId, txUrl, payer?, juror?, hcsUrl } ] }`

### `GET /court/verdicts` → entries from the verdict topic (verdicts + fleet events), same mirror-node shape.
