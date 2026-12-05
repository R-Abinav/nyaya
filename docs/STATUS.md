# Nyaya — status for Abinav
Updated: 2026-12-05 23:00 IST

## ⚠️ Blocking: backend/.env still has no keys (checked 22:50 IST)
Empty: `OPERATOR_PRIVATE_KEY`, `SEPOLIA_RPC_URL`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `NEWSDATA_API_KEY`.
Until they're filled, nothing can be signed on Hedera or Sepolia, and no juror or intake LLM call can run.
**One key unlocks most of it:** with `OPERATOR_PRIVATE_KEY` (for `0xbaeE5F07C834F3d6e04beA62db4f305EE4151a59`, Hedera `0.0.10465526`, ~219 HBAR) the autopilot creates the Court account, spawns and funds new jurors, and creates the HCS topics itself.
Exact steps: docs/PROGRESS.md → HUMAN NEEDED.

## ⚠️ nyaya.eth has EXPIRED on Sepolia (expired 2026-10-10)
The juror subnames don't resolve, and anyone could register the name. That blocks the ENS prize until it's fixed. Renew it in the ENS Sepolia app if you can, or fill `OPERATOR_PRIVATE_KEY` + `SEPOLIA_RPC_URL` and fund the operator with Sepolia ETH. The autopilot will then renew it and re-create the subnames.

## What works now (code, verified without keys)
- Court API: `/court/quote`, x402-gated `/court/resolve` (a real 402 challenge from Blocky402), `/court/cases/:id` reading real on-chain cases, `/court/ledger` reading the HCS mirror node.
- Every evidence tool is behind real x402. The dummy payment path is deleted.
- LLM fallback chain OpenRouter → Groq → Gemini, recording which provider and model answered.
- Legacy outcome betting removed; no seeded balances.

## Being built now (iteration 7)
- P0-5 automatic case runner + `GET /health`
- UI revamp: Home, Hire the Court, Case detail, Court ledger
- P1-1 juror fleet (retire/spawn in ENS, juror identities from a data file)
- P1-2 Bloxchain governed account scripts (Sepolia)

## Latest E2E report
- none yet (the first full pass runs after these land)

## Risks
- Keys arriving late compress the on-chain evidence (outside payer, settled case, ENS fleet change, Bloxchain allowed/rejected txs) into Dec 6 morning.
- The Hedera "Most Profitable Agent" prize needs a payment from a **non-builder** account; that needs another team or person to run `backend/scripts/hire-nyaya.js`.
