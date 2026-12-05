require('dotenv').config();

module.exports = {
  PORT: process.env.PORT || 3000,
  // Base URL the juror agent's real x402 evidence calls hit — the same server process hosts both the
  // agent and the /evidence/search-news gateway route (see x402HederaGateway.js), so this defaults to
  // loopback on PORT rather than a second deployed service.
  EVIDENCE_GATEWAY_BASE_URL: process.env.EVIDENCE_GATEWAY_BASE_URL || `http://localhost:${process.env.PORT || 3000}`,
  ADMIN_API_KEY: process.env.ADMIN_API_KEY,
  JWT_SECRET: process.env.JWT_SECRET || 'development-only-change-me',
  ADMIN_EMAIL: process.env.ADMIN_EMAIL,
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,

  // OpenRouter for LLM (NVIDIA Nemotron)
  OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
  OPENROUTER_API_URL: 'https://openrouter.ai/api/v1/chat/completions',
  OPENROUTER_MODEL: process.env.OPENROUTER_MODEL || 'nvidia/nemotron-3.5-lightning:free',
  // Groq (OpenAI-compatible). openai/gpt-oss-120b: Groq production model, free plan, supports tool use.
  GROQ_API_KEY: process.env.GROQ_API_KEY,
  GROQ_API_URL: 'https://api.groq.com/openai/v1/chat/completions',
  GROQ_MODEL: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
  // Google AI Studio via its OpenAI-compatible endpoint. gemini-3.8-flash: stable, free tier.
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  GEMINI_API_URL: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
  GEMINI_MODEL: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
  LLM_TIMEOUT_MS: Number(process.env.LLM_TIMEOUT_MS || 25000),

  // Evidence APIs - all free, live, real data sources

  // Launch Library 2 (thespacedevs.com) - rocket launch data
  // No API key needed for basic use, rate-limited for unauthenticated requests
  LAUNCH_LIBRARY_API_URL: 'https://ll.thespacedevs.com/2.2.0',

  // OpenSky Network - live flight status via ADS-B
  // 4,000 free credits/day
  OPENSKY_API_URL: 'https://opensky-network.org/api',

  // Open-Meteo - weather data
  // Completely free, no API key needed
  OPEN_METEO_API_URL: 'https://api.open-meteo.com/v1',

  // GitHub API - repository data
  // Free public API, rate-limited for unauthenticated requests
  GITHUB_API_URL: 'https://api.github.com',
  GITHUB_TOKEN: process.env.GITHUB_TOKEN,

  // News APIs - contextual evidence (optional)
  // NewsAPI.org: 100 requests/day free tier
  NEWS_API_KEY: process.env.NEWS_API_KEY,
  // NewsData.io: 200 requests/day free tier
  NEWSDATA_API_KEY: process.env.NEWSDATA_API_KEY,
  FIRECRAWL_API: process.env.FIRECRAWL_API,
  ADMIN_SHARE_PERCENT: process.env.ADMIN_SHARE_PERCENT || '10',

  // Real Hedera testnet connection, shared with packages/contracts.
  HEDERA_RPC_URL: process.env.HEDERA_RPC_URL || 'https://testnet.hashio.io/api',
  HEDERA_MIRROR_NODE: process.env.HEDERA_MIRROR_NODE || 'https://testnet.mirrornode.hedera.com',

  // The resolver operator key (submitOutcome/settle). Read only by the services that need it.
  OPERATOR_PRIVATE_KEY: process.env.OPERATOR_PRIVATE_KEY,

  // --- The Court agent: its own Hedera account (ECDSA), earns fees over x402 and pays juror bounties. ---
  COURT_ACCOUNT_ID: process.env.COURT_ACCOUNT_ID,
  COURT_PRIVATE_KEY: process.env.COURT_PRIVATE_KEY,
  // Economic model (tinybar; 1 HBAR = 100,000,000 tinybar). fee = bounty + margin.
  COURT_FEE_TINYBAR: process.env.COURT_FEE_TINYBAR || '130000000',
  COURT_BOUNTY_TINYBAR: process.env.COURT_BOUNTY_TINYBAR || '100000000',
  // Adaptive pricing: below this Court balance the margin is raised to COURT_RAISED_FEE_TINYBAR - bounty.
  COURT_LOW_BALANCE_TINYBAR: process.env.COURT_LOW_BALANCE_TINYBAR || '1000000000',
  COURT_RAISED_FEE_TINYBAR: process.env.COURT_RAISED_FEE_TINYBAR || '160000000',
  // Gas + HCS fee headroom the Court keeps on top of the next bounty before it will quote at all.
  COURT_GAS_HEADROOM_TINYBAR: process.env.COURT_GAS_HEADROOM_TINYBAR || '50000000',
  // Case schedule. NyayaResolver._open requires commitDeadline > block.timestamp and
  // resolutionTime > commitDeadline, so both must be positive. Short so a case settles in ~10-15 min.
  COURT_COMMIT_WINDOW_SEC: Number(process.env.COURT_COMMIT_WINDOW_SEC || 360),
  COURT_RESOLUTION_DELAY_SEC: Number(process.env.COURT_RESOLUTION_DELAY_SEC || 240),
  // Rocket launches resolve only after their real launch window closes; refuse ones further out than this.
  COURT_MAX_HORIZON_SEC: Number(process.env.COURT_MAX_HORIZON_SEC || 3 * 24 * 3600),
  COURT_QUOTE_TTL_SEC: Number(process.env.COURT_QUOTE_TTL_SEC || 600),
  // Public base URL used to build statusUrl in /court/resolve responses (falls back to the request host).
  PUBLIC_API_URL: process.env.PUBLIC_API_URL,

  // HCS topics (created by scripts/createTopics.js, Court key = admin + submit key).
  HCS_LEDGER_TOPIC_ID: process.env.HCS_LEDGER_TOPIC_ID,
  HCS_VERDICT_TOPIC_ID: process.env.HCS_VERDICT_TOPIC_ID,

  // Each juror's real, on-chain-registered private keys. Never in source, never committed —
  // these come from backend/.env, which is gitignored the same way the contracts package's is.
  JUROR_SKEPTIC_PK: process.env.JUROR_SKEPTIC_PK,
  JUROR_SKEPTIC_HOT_PK: process.env.JUROR_SKEPTIC_HOT_PK,
  JUROR_PRAGMATIST_PK: process.env.JUROR_PRAGMATIST_PK,
  JUROR_PRAGMATIST_HOT_PK: process.env.JUROR_PRAGMATIST_HOT_PK,
  JUROR_MAVERICK_PK: process.env.JUROR_MAVERICK_PK,
  JUROR_MAVERICK_HOT_PK: process.env.JUROR_MAVERICK_HOT_PK,

  // The agent's own Pinata key, for pinning its reveal-time reasoning trail to IPFS. Deliberately separate
  // from the operator's own key (OPERATOR_PINATA_JWT, in packages/contracts/.env, used by the
  // resolution-checker) — confirmed isolated, neither side can read the other's key.
  AGENT_PINATA_JWT: process.env.AGENT_PINATA_JWT,

  // Legacy APIs (for price checks, etc.)
  COINGECKO_API_URL: 'https://api.coingecko.com/api/v3',
};
