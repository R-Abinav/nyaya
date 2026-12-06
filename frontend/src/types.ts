// ─── Core domain types ────────────────────────────────────────────────────────

export type CaseStatus = 'upcoming' | 'active' | 'resolved';

/** Which build opened a case, from the backend (GET /cases, /cases/:id, /court/cases/:id). preEvent true =
 *  opened before the Agentic Markets event start block (ETHOnline prior work); null = could not be told. */
export interface CaseEra {
  preEvent: boolean | null;
  label: string;
  note?: string;
  openBlock?: number | null;
  eventStartBlock?: number | null;
}

/** Real, on-chain-sourced per-juror participation in a case — commit/reveal tx hashes and ruling, from
 *  GET /cases/:id. A juror who never committed on this case simply isn't in this array. */
export interface CaseJurorParticipation {
  jurorId: string;
  jurorName: string;
  address: string;
  commitTx: string;
  revealTx: string | null;
  ruling: number | null; // 0: None, 1: No, 2: Yes
}

export interface Case {
  id: string;
  title: string;        // the question
  caseType: string;
  status: CaseStatus;
  startsAt: string;     // commitDeadline
  resolvesAt: string;   // resolutionTime
  bounty: number;       // in HBAR
  bountyHbar: number;   // the case bounty in HBAR (stakes are per commitment)
  outcome: number;      // 0: None, 1: No, 2: Yes
  jurors?: CaseJurorParticipation[];
  submitOutcomeTx?: string | null;
  settleTx?: string | null;
  era?: CaseEra;
}

export interface JurorInfo {
  id: string;
  name: string;
  ensName: string;
  address: string;
}

/** Real share price/supply for one juror, from JurorShareMarket + its ATS token. `registered: false`
 *  means this juror has no share token yet — a real state, not an error. There is one price, never a
 *  separate buy/sell price: the contract has no bid/ask spread, only a flat 2% trade fee. */
export interface JurorShareInfo {
  registered: boolean;
  tokenAddress: string | null;
  priceTinybar: string | null;
  decimals: number | null;
  totalSupply: string | null;
}

/** A juror as an investable asset — GET /jurors and GET /jurors/:id. */
export interface JurorMarket {
  id: string;
  name: string;
  ensName: string;
  address: string;
  hotWallet: string;
  persona: string;
  casesJudged: number;
  lastCaseId: string | null;
  cumulativeReturnBps: string;
  sharePrice: JurorShareInfo;
}

/** One real settlement checkpoint for a juror's return-over-time chart — GET /jurors/:id/history. */
export interface JurorReturnPoint {
  caseId: string;
  blockNumber: number;
  timestamp: number; // unix seconds
  result: number; // 0 Correct, 1 Incorrect, 2 Unrevealed, 3 NoCommitment, 4 Cancelled
  stake: string;
  x402Spend: string;
  reward: string;
  net: string;
  returnBps: string;
}

/** Real chain config the frontend needs for wallet-signed transactions — GET /config/chain. Never
 *  written into frontend source; always fetched fresh from the same deployments file the backend reads. */
export interface ChainConfig {
  chainId: number;
  rpcUrl: string;
  contracts: {
    JurorShareMarket: string | null;
    JurorTreasury: string | null;
    NyayaResolver: string | null;
  };
}

/** The demo-trigger job's real phase, polled from GET /demo/run-case/:jobId. Mirrors runFullCase.js's own
 *  internal phases exactly — never a bare "running" spinner state. */
export type DemoJobPhase =
  | 'opening'
  | 'investigating'
  | 'awaiting_reveal_window'
  | 'revealing'
  | 'awaiting_resolution_window'
  | 'resolving'
  | 'settling'
  | 'settled'
  | 'failed';

export interface DemoJurorDecision {
  jurorName: string;
  outcome: 'committed' | 'declined';
  confidenceBps: number;
  stakeHbar?: number;
}

/** One real on-chain event, from GET /activity — backs the live activity panel. */
export interface ActivityEvent {
  type: 'Committed' | 'Revealed' | 'OutcomeSubmitted' | 'CaseSettled' | 'CaseOpened';
  caseId: string | null;
  juror: string | null;
  txHash: string;
  blockNumber: number;
  timestamp: number | null;
}

export interface DemoJob {
  id: string;
  phase: DemoJobPhase;
  caseId: string | null;
  caseType: string;
  question: string | null;
  jurorDecisions: DemoJurorDecision[];
  txHashes: Record<string, string | Record<string, string>>;
  ruling: number | null;
  error: string | null;
  startedAt: string;
  completedAt: string | null;
  log: string[];
}

export interface ToolCall {
  toolName: string;
  args: any;
  result: any;
  cost: number;
  paymentStatus: string;
}

export interface EvidenceTrail {
  toolCalls: ToolCall[];
  totalSpent: number;
  reasoning?: string;
  stopReason?: string;
  verdict?: number;
  bettingFraction?: number;
  outcome?: 'committed' | 'declined';
  selectedOutcome?: string;
  declineReason?: string;
  /** true while the commit window is open: ruling, confidence and analysis are withheld by the backend. */
  sealed?: boolean;
  sealedUntil?: number;
  /** Exact spend as a tinybar string, when the backend sends it (preferred over the float totalSpent). */
  totalSpentTinybar?: string;
  confidenceBps?: number;
  /** Which free LLM answered the final turn. */
  llm?: { provider: string; model: string };
  /** Per-turn record; attempts lists providers that failed before the one that answered (a fallback). */
  llmTurns?: Array<{ turn: number; provider: string; model: string; at?: string; attempts?: Array<{ provider: string; model?: string; error?: string }> }>;
}

// ─── Fleet (GET /fleet, GET /fleet/audit) ────────────────────────────────────

export type FleetStatus = 'active' | 'probation' | 'retired';

/** Juror track record read from NyayaResolver/JurorTreasury by the backend. Tinybar values are strings. */
export interface FleetTrackRecord {
  address: string;
  registered: boolean;
  hotWalletOnChain: string | null;
  casesGraded: number;
  casesCorrect: number;
  gradedCaseIds: number[];
  cumulativeReturnBps: number;
  cumulativeNetTinybar: string;
  cumulativeCapitalTinybar: string;
  treasuryBalanceTinybar: string;
  shareToken: string | null;
}

export interface FleetStatusChange {
  status?: string;
  at?: string;
  reason?: string;
  [k: string]: unknown;
}

/** One juror in the fleet registry — GET /fleet. */
export interface FleetJuror {
  id: string;
  name: string;
  ensName: string | null;
  status: FleetStatus | string;
  generation: number;
  parent: string | null;
  strategy: {
    evidenceBudgetTinybar: string;
    confidenceCeilingBps: number;
    preferredTools: string[];
    persona: string;
  } | null;
  mutation: unknown;
  address: string;
  hotWallet: string | null;
  shareToken: string | null;
  erc8004AgentId: string | null;
  retiredReason: string | null;
  retiredAt: string | null;
  statusHistory: FleetStatusChange[];
  ensPending: unknown;
  txs: Record<string, unknown>;
  hashscan: string;
  trackRecord: FleetTrackRecord | null;
}

export interface FleetResponse {
  jurors: FleetJuror[];
  caseCount: number;
  source: { resolver: string; treasury: string; chainId: number };
  trackRecordError: string | null;
  rules: { retireReturnBps: number; minGraded: number; probationCases: number; minActive: number };
}

export interface FleetAccountBalance {
  accountId: string | null;
  hbar: string | null;
  error?: string;
}

/** Live Sepolia state of an ENS name (nyaya.eth or a juror subname), read by GET /fleet/audit. */
export interface EnsNameState {
  name?: string;
  ensName?: string;
  label?: string;
  status: string;
  registered: boolean;
  expiry: string | null;
  expiresAt: string | null;
  secondsLeft?: number;
  latestOwner?: string | null;
  isAvailable?: boolean;
  isRenewable?: boolean;
  gracePeriodLeftSec?: number;
  resolver?: string;
  [k: string]: unknown;
}

export interface FleetAuditJuror {
  id: string;
  ensName: string | null;
  status: string;
  address: string;
  hotWallet: string | null;
  keysAvailable: boolean;
  balances: { main: FleetAccountBalance | null; hot: FleetAccountBalance | null } | null;
  onChain: FleetTrackRecord | null;
}

export interface FleetAudit {
  at: string;
  operatorKeyConfigured: boolean;
  operatorKeyAddress: string | null;
  hedera: Record<string, unknown>;
  sepolia: {
    rpc: string;
    parent: EnsNameState | null;
    subnames?: Record<string, EnsNameState>;
    [k: string]: unknown;
  } | null;
  jurors: FleetAuditJuror[];
  operableJurors: number;
  attention: string[];
  trackRecordError: string | null;
}
