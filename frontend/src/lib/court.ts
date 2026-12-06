// Court API types (docs/API-COURT.md) and polling hooks. Every value is read from the backend, which reads
// the chain or the HCS mirror node. Failures are kept as ApiError so the UI can show the real reason.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useWaitForTransactionReceipt, useWriteContract } from 'wagmi';
import { BaseError, ContractFunctionRevertedError, decodeEventLog } from 'viem';
import { ApiError, request } from './api';
import { NYAYA_RESOLVER_ABI } from './abi';
import { HEDERA_CHAIN_ID } from './chains';
import type { ActivityEvent, Case, CaseEra, ChainConfig, FleetAudit, FleetResponse, JurorMarket } from '../types';

export type CourtCaseStatus = 'opened' | 'investigating' | 'committed' | 'revealed' | 'outcome' | 'settled' | 'cancelled';
export type PricingMode = 'normal' | 'raised' | 'closed';
export type Ruling = 'yes' | 'no' | 'none';

/** `preferred` is the juror's own primary provider (fleet strategy llmPrimary); `fallback` says another provider answered. */
export interface LlmInfo { provider: string; model: string; preferred?: string; fallback?: boolean }

export interface QuoteResponse {
  quoteId: string;
  expiresAt: string;
  feeTinybar: string;
  bountyTinybar: string;
  marginTinybar: string;
  pricingMode: PricingMode;
  normalized: {
    caseType: string;
    question: string;
    onChainQuestion?: string;
    params: Record<string, unknown> | null;
    resolutionSource?: string;
    commitDeadline: number;
    resolutionTime: number;
  };
  schedule: { commitDeadlineISO: string; resolutionTimeISO: string; note?: string };
  llm: LlmInfo;
}

export interface LlmAttempt { provider: string; model?: string; error: string }

export interface CourtCaseSummary {
  caseId: string | null;
  question: string;
  caseType: string;
  status: string;
  openedBy: string;
  openTx: string | null;
  payment?: { txId: string; amountTinybar: string };
  createdAt: string;
  lastError?: string;
}

export interface EvidenceCall {
  tool: string;
  /** What the x402 payment settled (0 when the payment failed). */
  costTinybar: string;
  txId?: string | null;
  ok: boolean;
  error?: string;
  /** Tagged treasury withdrawal for this call on NyayaResolver (counts toward on-chain x402Spend even if the call failed). */
  withdrawnTinybar?: string | null;
  withdrawTx?: string | null;
}

export interface CaseJuror {
  address: string;
  ensName: string | null;
  evidenceCalls: EvidenceCall[];
  committed: boolean;
  commitTx?: string;
  revealed: boolean;
  ruling?: Ruling;
  confidenceBps?: number;
  stakeTinybar?: string;
  evidenceCid?: string;
  revealTx?: string;
  llm?: LlmInfo;
  declined?: { reason: string };
}

export interface SettlementRow {
  juror: string;
  ensName?: string | null;
  result?: 'correct' | 'incorrect' | 'unrevealed' | 'no_commitment' | 'cancelled';
  stakeTinybar: string;
  x402SpendTinybar: string;
  rewardTinybar: string;
  slashedTinybar: string;
  netTinybar: string;
  returnBps: number;
  shareSkimTinybar: string;
  settleTx: string;
}

export interface CourtCaseDetail {
  caseId: string;
  question: string | null;
  onChainQuestion?: string | null;
  params?: Record<string, unknown> | null;
  caseType: string | null;
  status: CourtCaseStatus;
  opener: string;
  bountyTinybar: string;
  bountySource: 'court' | 'wallet';
  openTx: string | null;
  payment?: { txId: string; payer: string; amountTinybar: string };
  schedule: { commitDeadline: string; resolutionTime: string };
  jurors: CaseJuror[];
  /** ruling 'tie' = equal top stakes: no stake-weighted answer, confidenceBps is null (caseStatus.js). */
  consensus?:
    | { ruling: Ruling; confidenceBps: number; stakeWeight: number }
    | { ruling: 'tie'; tiedRulings: Ruling[]; confidenceBps: null; stakeWeight: number };
  outcome?: { ruling: Ruling; label: string; submitTx: string; evidenceCid?: string };
  settlement?: SettlementRow[];
  cancelTx?: string;
  hcs: { verdictTopic: string | null; ledgerTopic: string | null };
  era?: CaseEra;
}

export type CostKind = 'bounty' | 'evidence' | 'inference' | 'gas';
export type CourtCostKind = 'bounty' | 'gas' | 'inference';
/** Mirrors backend ledger.js COURT_COST_KINDS: only these, when paidBy === 'court', count toward Court cost. */
export const COURT_COST_KINDS: readonly CourtCostKind[] = ['bounty', 'gas', 'inference'];

export interface LedgerEntry {
  sequenceNumber: number | string;
  consensusTimestamp: string;
  type: 'revenue' | 'cost';
  kind?: CostKind;
  /** Cost entries only. 'court' = the Court's own HBAR; 'juror' = a juror hot wallet paid (evidence over x402). */
  paidBy?: 'court' | 'juror';
  caseId: string | null;
  caseIdLinkedBy?: 'quoteId';
  quoteId?: string;
  courtCase?: boolean;
  amountTinybar: string;
  txId: string | null;
  txUrl: string | null;
  payer?: string;
  juror?: string;
  tool?: string;
  provider?: string;
  model?: string;
  breakdown?: Record<string, unknown>;
  note?: string;
  hcsUrl: string;
}

/** Same rule as backend readLedger(): a cost counts toward Court cost/margin only if the Court paid it. */
export function isCourtCost(e: LedgerEntry): boolean {
  return e.type === 'cost' && e.paidBy === 'court' && !!e.kind && (COURT_COST_KINDS as readonly string[]).includes(e.kind);
}

export interface LedgerResponse {
  topicId: string;
  topicUrl: string;
  court: { accountId: string; balanceTinybar?: string; error?: string };
  pricing: { mode: PricingMode; feeTinybar: string; bountyTinybar: string; marginTinybar: string } | { error: string };
  totals: {
    revenueTinybar: string;
    /** Court-paid costs only (bounty + gas + inference). */
    costTinybar: string;
    marginTinybar: string;
    /** byKind.evidence repeats jurorEvidence.spendTinybar for display only; it is NOT in costTinybar. */
    byKind: { bounty: string; gas: string; inference: string; evidence: string };
    court: { revenueTinybar: string; costTinybar: string; marginTinybar: string; byKind: { bounty: string; gas: string; inference: string } };
    jurorEvidence: { spendTinybar: string; calls: number; paidBy: string; note: string; nonCourtEntriesExcluded?: number };
    /** Court costs the ledger does not measure, so the margin is not complete. */
    excludes: string[];
  };
  entries: LedgerEntry[];
  ignored?: Array<{ sequenceNumber: number | string; reason: string }>;
  incompleteChunks?: unknown;
  truncated?: boolean;
  source?: string;
}

export interface HealthResponse {
  ok: boolean;
  court: { accountId: string; evmAddress: string; balanceTinybar: string } | { error: string; missing?: string[] };
  runner: {
    /** false when this API process runs with RUNNER_ENABLED=false (the runner lives on another host and shares the DB). */
    enabled?: boolean;
    running?: boolean;
    lastScanBlock?: string | null;
    lastTickAt?: string | null;
    activeCases?: number;
    error?: string;
    /** Last runner failure, kept until replaced: may be older than the last successful tick (see runnerErrorIsStale). */
    lastError?: RunnerError | null;
    jurorTasksRunning?: number;
    casesInFlight?: Array<{ caseId: string; caseType?: string; status?: string; lastError?: string | null }>;
  };
  topics: { ledger: string | null; verdicts: string | null };
  llm?: Array<{ provider: string; model: string; configured: boolean; dropped: unknown }>;
}

/** Shape of runner.lastError in GET /health (backend caseRunner). Older builds sent a bare string. */
export interface RunnerError { scope?: string; message: string; at?: string }

/** The message of a runner error, whatever shape it arrives in. Never "[object Object]". */
export function runnerErrorText(e: RunnerError | string | null | undefined): string | null {
  if (!e) return null;
  if (typeof e === 'string') return e;
  const msg = typeof e.message === 'string' && e.message ? e.message : JSON.stringify(e);
  return e.scope ? `${e.scope}: ${msg}` : msg;
}

/** A runner error is stale (no longer a reason for "Degraded") when it is older than 15 minutes, or when the
 *  runner has completed a tick more than 5 minutes after it. An error with no timestamp is never stale. */
export function runnerErrorIsStale(e: RunnerError | string | null | undefined, lastTickAt: string | null | undefined, now: number): boolean {
  if (!e || typeof e === 'string' || !e.at) return false;
  const at = new Date(e.at).getTime();
  if (!Number.isFinite(at)) return false;
  if (now - at > 15 * 60_000) return true;
  const tick = lastTickAt ? new Date(lastTickAt).getTime() : NaN;
  return Number.isFinite(tick) && tick - at > 5 * 60_000;
}

// ─── Generic polled GET ─────────────────────────────────────────────────────

export interface Polled<T> {
  data: T | undefined;
  error: ApiError | Error | undefined;
  loading: boolean;
  /** true once a first load has been pending for 10s: the UI swaps the skeleton for "still waiting on …". */
  slow: boolean;
  updatedAt: number | undefined;
  reload: () => void;
}

/** GET `path` (null = skip) and refresh every `pollMs` (0 = once). Only the first load shows loading;
 *  later refreshes replace data quietly. A failed refresh keeps the error visible next to the last data. */
export function usePolled<T>(path: string | null, pollMs = 0): Polled<T> {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<ApiError | Error>();
  const [loading, setLoading] = useState(Boolean(path));
  const [slow, setSlow] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number>();
  const [nonce, setNonce] = useState(0);
  const pathRef = useRef(path);

  useEffect(() => {
    if (pathRef.current !== path) {
      pathRef.current = path;
      setData(undefined);
      setError(undefined);
    }
    if (!path) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    let first = true;
    setLoading(true);
    setSlow(false);
    const slowTimer = setTimeout(() => { if (!cancelled) setSlow(true); }, 10_000);

    let timer: ReturnType<typeof setTimeout> | undefined;
    let firstAttempts = 0;
    // One request at a time: the next poll is scheduled only after the current one settles, so a slow,
    // stale response can never land after (and overwrite) a newer one.
    async function load() {
      let retrying = false;
      try {
        const result = await request<T>(path as string);
        if (cancelled) return;
        setData(result);
        setError(undefined);
        setUpdatedAt(Date.now());
      } catch (e) {
        if (cancelled) return;
        // A first load that hits a transient failure (API unreachable, a proxy 5xx with no JSON body) is retried
        // twice with a short backoff while the skeleton stays up, so a momentary blip does not flash an
        // error before the data arrives. A real, repeated failure is still shown after the retries.
        // A 5xx with a JSON body is the backend's own answer (e.g. court_not_configured), not a blip: shown at once.
        const transient = e instanceof ApiError ? e.status === 0 || (e.status >= 500 && !e.body) : true;
        if (first && transient && firstAttempts < 2) {
          firstAttempts += 1;
          retrying = true;
          timer = setTimeout(() => void load(), 1000 * firstAttempts);
          return;
        }
        setError(e instanceof Error ? e : new Error(String(e)));
      } finally {
        if (!retrying && !cancelled && first) {
          first = false;
          setLoading(false);
          setSlow(false);
          clearTimeout(slowTimer);
        }
        if (!retrying && !cancelled && pollMs > 0) timer = setTimeout(() => void load(), pollMs);
      }
    }
    void load();
    return () => {
      cancelled = true;
      clearTimeout(slowTimer);
      if (timer) clearTimeout(timer);
    };
  }, [path, pollMs, nonce]);

  const reload = useCallback(() => setNonce(n => n + 1), []);
  return { data, error, loading, slow, updatedAt, reload };
}

export const useCourtLedger = () => usePolled<LedgerResponse>('/court/ledger', 20_000);
export const useCourtCases = () => usePolled<{ cases: CourtCaseSummary[] }>('/court/cases', 20_000);
export const useHealth = () => usePolled<HealthResponse>('/health', 15_000);

export function useCourtCase(id: string) {
  return usePolled<CourtCaseDetail>(id ? `/court/cases/${encodeURIComponent(id)}` : null, 15_000);
}

/** Tiny ticking clock so countdowns and "12s ago" labels stay current. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

// ─── Quote ───────────────────────────────────────────────────────────────────

export type QuoteState =
  | { phase: 'idle' }
  | { phase: 'loading'; question: string }
  | { phase: 'quoted'; quote: QuoteResponse; question: string }
  | { phase: 'rejected'; reason: string; llm?: LlmInfo; question: string }
  | { phase: 'closed'; reason: string; balanceTinybar?: string; bountyTinybar?: string; requiredTinybar?: string }
  | { phase: 'llm_unavailable'; attempts: LlmAttempt[] }
  | { phase: 'error'; error: ApiError | Error };

/** The quote request (LLM screening in the request path) is abandoned after this long, with a clear message. */
export const QUOTE_TIMEOUT_MS = 45_000;

export function useQuote() {
  const [state, setState] = useState<QuoteState>({ phase: 'idle' });
  const inflight = useRef<AbortController | null>(null);

  useEffect(() => () => inflight.current?.abort(), []);

  const ask = useCallback(async (question: string) => {
    inflight.current?.abort();
    const ctrl = new AbortController();
    inflight.current = ctrl;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, QUOTE_TIMEOUT_MS);
    setState({ phase: 'loading', question });
    try {
      const quote = await request<QuoteResponse>('/court/quote', { method: 'POST', body: JSON.stringify({ question }), signal: ctrl.signal });
      if (inflight.current !== ctrl) return;
      setState({ phase: 'quoted', quote, question });
    } catch (e) {
      if (inflight.current !== ctrl) return; // superseded by a newer request, or the page unmounted
      if (timedOut) {
        setState({
          phase: 'error',
          error: new Error(`The quote request got no answer within ${QUOTE_TIMEOUT_MS / 1000} s, so it was abandoned. Nothing was charged: a quote is free. The free LLM screening is probably rate-limited or slow right now; try again.`),
        });
        return;
      }
      if (e instanceof ApiError && e.body) {
        const b = e.body as Record<string, unknown>;
        if (e.code === 'rejected') {
          setState({ phase: 'rejected', reason: String(b.reason ?? ''), llm: b.llm as LlmInfo | undefined, question });
          return;
        }
        if (e.code === 'court_closed') {
          setState({
            phase: 'closed',
            reason: String(b.reason ?? ''),
            balanceTinybar: b.balanceTinybar as string | undefined,
            bountyTinybar: b.bountyTinybar as string | undefined,
            requiredTinybar: b.requiredTinybar as string | undefined,
          });
          return;
        }
        if (e.code === 'llm_unavailable') {
          setState({ phase: 'llm_unavailable', attempts: (b.attempts as LlmAttempt[]) ?? [] });
          return;
        }
      }
      setState({ phase: 'error', error: e instanceof Error ? e : new Error(String(e)) });
    } finally {
      clearTimeout(timer);
    }
  }, []);

  const reset = useCallback(() => {
    inflight.current?.abort();
    inflight.current = null;
    setState({ phase: 'idle' });
  }, []);
  return { state, ask, reset };
}

// ─── Other live reads used by the Court pages ───────────────────────────────

/** Every case on NyayaResolver (GET /cases reads caseCount + each struct from chain). */
export const useChainCases = () => usePolled<Case[]>('/cases', 30_000);
export const useJurorList = () => usePolled<{ jurors: JurorMarket[] }>('/jurors', 30_000);
export const useChainConfigQ = () => usePolled<ChainConfig>('/config/chain');
export const useActivityFeed = (limit = 12) => usePolled<{ events: ActivityEvent[] }>(`/activity?limit=${limit}`, 12_000);

// ─── Open a case with the connected wallet (NyayaResolver.openCase{value: bounty}) ─────────────

export type OpenCasePhase = 'idle' | 'awaiting_signature' | 'pending' | 'confirmed' | 'reverted' | 'error';

/** Hashio's JSON-RPC relay prices msg.value in 18-decimal weibars; the contract sees 8-decimal tinybar. */
export const TINYBAR_TO_WEIBAR = 10_000_000_000n;

export function useOpenCase() {
  const { writeContractAsync, data: hash, reset: resetWrite } = useWriteContract();
  const receipt = useWaitForTransactionReceipt({ hash, chainId: HEDERA_CHAIN_ID });
  const [phase, setPhase] = useState<OpenCasePhase>('idle');
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!hash) return;
    if (receipt.isLoading) setPhase('pending');
    else if (receipt.isSuccess) setPhase(receipt.data?.status === 'reverted' ? 'reverted' : 'confirmed');
    else if (receipt.isError) {
      setPhase('error');
      setError(receipt.error?.message ?? 'Could not read the transaction receipt.');
    }
  }, [hash, receipt.isLoading, receipt.isSuccess, receipt.isError, receipt.data, receipt.error]);

  let caseId: string | undefined;
  if (receipt.data) {
    for (const log of receipt.data.logs) {
      try {
        const ev = decodeEventLog({ abi: NYAYA_RESOLVER_ABI, data: log.data, topics: log.topics });
        if (ev.eventName === 'CaseOpened') caseId = (ev.args as { caseId: bigint }).caseId.toString();
      } catch {
        // not a resolver event
      }
    }
  }

  async function open(args: { resolver: string; caseType: string; question: string; commitDeadline: number; resolutionTime: number; bountyTinybar: string }) {
    setPhase('awaiting_signature');
    setError(undefined);
    try {
      await writeContractAsync({
        address: args.resolver as `0x${string}`,
        abi: NYAYA_RESOLVER_ABI,
        functionName: 'openCase',
        args: [args.caseType, args.question, BigInt(args.commitDeadline), BigInt(args.resolutionTime)],
        value: BigInt(args.bountyTinybar) * TINYBAR_TO_WEIBAR,
        chainId: HEDERA_CHAIN_ID,
      });
    } catch (err) {
      setPhase('error');
      if (err instanceof BaseError) {
        const revert = err.walk(e => e instanceof ContractFunctionRevertedError);
        if (revert instanceof ContractFunctionRevertedError && revert.data?.errorName) {
          setError(
            revert.data.errorName === 'BadSchedule'
              ? 'Reverted: BadSchedule. The commit deadline in this quote has already passed; get a fresh quote.'
              : `Reverted: ${revert.data.errorName}`,
          );
        } else setError(err.shortMessage || err.message);
      } else setError(err instanceof Error ? err.message : String(err));
    }
  }

  function reset() {
    setPhase('idle');
    setError(undefined);
    resetWrite();
  }

  return { open, phase, error, hash, caseId, reset };
}

// ─── Fleet registry + live audit ────────────────────────────────────────────

/** Fleet registry: status, generation, lineage, on-chain track record (GET /fleet). */
export const useFleet = () => usePolled<FleetResponse>('/fleet', 30_000);
/** Live audit: juror key availability, main/hot HBAR balances (mirror node), nyaya.eth state on Sepolia. */
export const useFleetAudit = () => usePolled<FleetAudit>('/fleet/audit', 60_000);
