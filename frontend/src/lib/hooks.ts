import { useCallback, useEffect, useRef, useState } from 'react';
import { useAccount, useReadContract, useReadContracts, useWriteContract, useWaitForTransactionReceipt } from 'wagmi';
import { BaseError, ContractFunctionRevertedError, parseEther } from 'viem';
import type { Case, JurorInfo, EvidenceTrail, JurorMarket, JurorReturnPoint, ChainConfig, DemoJob, ActivityEvent } from '../types';
import { JUROR_SHARE_MARKET_ABI, ATS_TOKEN_ABI } from './abi';
import { HEDERA_CHAIN_ID } from './chains';
import { ApiError, request } from './api';

// ─── Cases ───────────────────────────────────────────────────────────────

export function useMarkets() { // Renamed internally to Cases, but keep export name temporarily to avoid cascade failure
  const [markets, setMarkets] = useState<Case[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const data = await request<Case[]>('/cases');
      setMarkets(data);
      setError(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load cases');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { markets, loading, error, reload: load };
}

export function useMarket(id: string) {
  const [market, setMarket] = useState<Case | undefined>();
  const [loading, setLoading] = useState(!!id);
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    if (!id) return; // no real case id to fetch yet (e.g. a juror with no lastCaseId) — not an error
    try {
      setLoading(true);
      const data = await request<Case>(`/cases/${id}`);
      setMarket(data);
      setError(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load case');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  return { market, loading, error, reload: load };
}

// ─── Jurors & Reasoning ──────────────────────────────────────────────────

/**
 * Thin juror identity list, for callers that only need id/name/ensName/address (e.g. JurorPipeline).
 * Reads from the real GET /jurors endpoint and narrows it down — this is what fixes the address-missing
 * mismatch /api/juror/info used to have: JurorInfo has always declared `address` as required, but that
 * older endpoint never actually returned one.
 */
export function useJurors() {
  const { jurors: marketJurors, loading, error } = useJurorsMarket();
  const jurors: JurorInfo[] = marketJurors.map(j => ({ id: j.id, name: j.name, ensName: j.ensName, address: j.address }));
  return { jurors, loading, error };
}

/** The full juror-as-investable-asset list: real identity, real on-chain stats, real share price. Polls
 *  every 12s so price genuinely ticks rather than sitting static — but only the *first* load shows a
 *  loading state; a background refresh updates data quietly. */
export function useJurorsMarket() {
  const [jurors, setJurors] = useState<JurorMarket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const loadedOnceRef = useRef(false);

  const load = useCallback(async () => {
    try {
      if (!loadedOnceRef.current) setLoading(true);
      const data = await request<{ jurors: JurorMarket[] }>('/jurors');
      setJurors(data.jurors || []);
      setError(undefined);
    } catch (e) {
      console.error(e);
      setError(e instanceof Error ? e.message : 'Unknown error');
    } finally {
      loadedOnceRef.current = true;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 12_000);
    return () => clearInterval(timer);
  }, [load]);

  return { jurors, loading, error, reload: load };
}

/** One juror's full market view. */
export function useJurorMarket(jurorId: string) {
  const [juror, setJuror] = useState<JurorMarket>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  // A 404 ("Unknown juror") is permanent: no retry button and no further polling for this id.
  const [notFound, setNotFound] = useState(false);
  const loadedOnceRef = useRef(false);
  const notFoundRef = useRef(false);

  const load = useCallback(async () => {
    if (notFoundRef.current) return;
    try {
      if (!loadedOnceRef.current) setLoading(true);
      setJuror(await request<JurorMarket>(`/jurors/${jurorId}`));
      setError(undefined);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        notFoundRef.current = true;
        setNotFound(true);
      }
      setError(e instanceof Error ? e.message : 'Unknown error');
    } finally {
      loadedOnceRef.current = true;
      setLoading(false);
    }
  }, [jurorId]);

  useEffect(() => {
    notFoundRef.current = false;
    setNotFound(false);
    void load();
    const timer = setInterval(() => void load(), 12_000);
    return () => clearInterval(timer);
  }, [load]);

  return { juror, loading, error, notFound, reload: load };
}

/** Real per-case return checkpoints for one juror, chronological. Empty array is a real, valid state for
 *  a juror with no settled cases yet — not an error. */
export function useJurorHistory(jurorId: string) {
  const [history, setHistory] = useState<JurorReturnPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const data = await request<{ history: JurorReturnPoint[] }>(`/jurors/${jurorId}/history`);
        if (!cancelled) setHistory(data.history || []);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Unknown error');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [jurorId]);

  return { history, loading, error };
}

export function useJurorReasoning(caseId: string, jurorId: string) {
  const [trail, setTrail] = useState<EvidenceTrail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  /** The backend's own 404 message ("No reasoning trail for juror X on case N."), verbatim. */
  const [notFound, setNotFound] = useState<string>();

  const load = useCallback(async () => {
    try {
      setLoading(true);
      try {
        setTrail(await request<EvidenceTrail>(`/juror/reasoning/${caseId}/${jurorId}`));
        setNotFound(undefined);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) {
          setTrail(null);
          setNotFound(typeof e.body?.error === 'string' ? e.body.error : e.message);
          setError(undefined);
          return;
        }
        throw e;
      }
      setError(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error fetching reasoning');
    } finally {
      setLoading(false);
    }
  }, [caseId, jurorId]);

  useEffect(() => {
    void load();
  }, [load]);

  return { trail, loading, error, notFound, reload: load };
}

// ─── Chain config ─────────────────────────────────────────────────────────

/** Real deployed contract addresses for wallet-signed transactions, fetched fresh from the backend (which
 *  reads the same deployments/hedera.json every other real chain read in this project uses) — never
 *  written into frontend source. */
export function useChainConfig() {
  const [config, setConfig] = useState<ChainConfig>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await request<ChainConfig>('/config/chain');
        if (!cancelled) setConfig(data);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Unknown error');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  return { config, loading, error };
}

// ─── Buying shares (real, on Hedera, via the connected wallet) ────────────────

export type BuySharesPhase = 'idle' | 'awaiting_signature' | 'pending' | 'success' | 'reverted' | 'error';

// keccak256("AccountIsBlocked(address)").slice(0, 10) — a real, computed selector (confirmed tonight while
// building the resolution-checker proof), not a placeholder. Used as a fallback when viem can't label the
// revert by name (e.g. if the ABI it was given doesn't happen to include the error definition).
const ACCOUNT_IS_BLOCKED_SELECTOR = '0x796c1f0d';

function describeBuyError(err: unknown): { message: string; isComplianceBlock: boolean } {
  if (err instanceof BaseError) {
    const revertError = err.walk(e => e instanceof ContractFunctionRevertedError);
    if (revertError instanceof ContractFunctionRevertedError) {
      const errorName = revertError.data?.errorName;
      if (errorName === 'AccountIsBlocked') {
        return {
          message: "This address is blocked from holding this juror's shares — ATS's real compliance control rejects a juror (or its hot wallet) buying its own shares. This is expected behavior, not a bug.",
          isComplianceBlock: true,
        };
      }
      if (errorName === 'InsufficientReserve') {
        const [reserve, needed] = (revertError.data?.args ?? []) as bigint[];
        const fmt = (t: bigint | undefined) => (t === undefined ? '?' : `${(Number(t) / 1e8).toFixed(4)} HBAR`);
        return {
          message: `Reverted: InsufficientReserve. This juror's redemption reserve holds ${fmt(reserve)}, the sale needs ${fmt(needed)}. A sale the reserve can't cover reverts in full; try fewer shares.`,
          isComplianceBlock: false,
        };
      }
      if (errorName) return { message: `Trade reverted: ${errorName}`, isComplianceBlock: false };
      const raw = (revertError.data as { data?: string } | undefined)?.data;
      if (typeof raw === 'string' && raw.startsWith(ACCOUNT_IS_BLOCKED_SELECTOR)) {
        return { message: "This address is blocked from holding this juror's shares (compliance control).", isComplianceBlock: true };
      }
    }
    return { message: err.shortMessage || err.message, isComplianceBlock: false };
  }
  return { message: err instanceof Error ? err.message : 'Transaction failed', isComplianceBlock: false };
}

/**
 * Buys shares in a juror for real, on Hedera, via the connected wallet — never routed through the
 * backend. Tracks the real gap between submit and confirmation (a real signed Hedera transaction, not an
 * optimistic instant-success UI): 'awaiting_signature' -> 'pending' (real tx hash, unconfirmed) ->
 * 'success' | 'reverted'. The compliance-block revert (a juror's own key/hot wallet buying its own shares)
 * is decoded into a specific, readable message, not a generic wallet error.
 */
export function useBuyShares(marketAddress: string | undefined) {
  const { writeContractAsync, data: hash, reset: resetWrite } = useWriteContract();
  const { isLoading: isConfirming, isSuccess, isError: receiptFailed } = useWaitForTransactionReceipt({
    hash,
    chainId: HEDERA_CHAIN_ID,
  });
  const [phase, setPhase] = useState<BuySharesPhase>('idle');
  const [error, setError] = useState<string>();
  const [isComplianceBlock, setIsComplianceBlock] = useState(false);

  useEffect(() => {
    if (!hash) return;
    if (isConfirming) setPhase('pending');
    else if (isSuccess) setPhase('success');
    else if (receiptFailed) {
      setPhase('reverted');
      setError('Transaction reverted on-chain.');
    }
  }, [hash, isConfirming, isSuccess, receiptFailed]);

  async function buy(jurorAddress: string, tradeValueHbar: number) {
    setPhase('awaiting_signature');
    setError(undefined);
    setIsComplianceBlock(false);
    if (!marketAddress) {
      setPhase('error');
      setError('Contract address not loaded yet — try again in a moment.');
      return;
    }
    try {
      const tradeValue = parseEther(String(tradeValueHbar));
      const fee = (tradeValue * 200n) / 10000n; // TRADE_FEE_BPS, matches JurorShareMarket.sol exactly
      await writeContractAsync({
        address: marketAddress as `0x${string}`,
        abi: [...JUROR_SHARE_MARKET_ABI, ...ATS_TOKEN_ABI.filter(entry => entry.type === 'error')],
        functionName: 'buy',
        args: [jurorAddress as `0x${string}`, tradeValue],
        value: tradeValue + fee,
        chainId: HEDERA_CHAIN_ID,
      });
      // phase advances to 'pending'/'success' via the effect above once `hash` is set.
    } catch (err) {
      const { message, isComplianceBlock: blocked } = describeBuyError(err);
      setPhase('error');
      setError(message);
      setIsComplianceBlock(blocked);
    }
  }

  function reset() {
    setPhase('idle');
    setError(undefined);
    setIsComplianceBlock(false);
    resetWrite();
  }

  return { buy, phase, error, isComplianceBlock, hash, reset };
}

/**
 * Sells shares back to JurorShareMarket.sell(juror, shares) from the connected wallet. The market burns the
 * shares (it holds ROLE_CONTROLLER on the token, so no approval is needed) and pays tradeValue − 2% from that
 * juror's redemption reserve. Phase follows the real receipt, including an on-chain revert.
 */
export function useSellShares(marketAddress: string | undefined) {
  const { writeContractAsync, data: hash, reset: resetWrite } = useWriteContract();
  const receipt = useWaitForTransactionReceipt({ hash, chainId: HEDERA_CHAIN_ID });
  const [phase, setPhase] = useState<BuySharesPhase>('idle');
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!hash) return;
    if (receipt.isLoading) setPhase('pending');
    else if (receipt.isSuccess) {
      if (receipt.data?.status === 'reverted') {
        setPhase('reverted');
        setError('Transaction reverted on-chain.');
      } else setPhase('success');
    } else if (receipt.isError) {
      setPhase('error');
      setError(receipt.error?.message ?? 'Could not read the transaction receipt.');
    }
  }, [hash, receipt.isLoading, receipt.isSuccess, receipt.isError, receipt.data, receipt.error]);

  async function sell(jurorAddress: string, sharesRaw: bigint) {
    setPhase('awaiting_signature');
    setError(undefined);
    if (!marketAddress) {
      setPhase('error');
      setError('Contract address not loaded yet — try again in a moment.');
      return;
    }
    try {
      await writeContractAsync({
        address: marketAddress as `0x${string}`,
        abi: [...JUROR_SHARE_MARKET_ABI, ...ATS_TOKEN_ABI.filter(entry => entry.type === 'error')],
        functionName: 'sell',
        args: [jurorAddress as `0x${string}`, sharesRaw],
        chainId: HEDERA_CHAIN_ID,
      });
    } catch (err) {
      setPhase('error');
      setError(describeBuyError(err).message);
    }
  }

  function reset() {
    setPhase('idle');
    setError(undefined);
    resetWrite();
  }

  return { sell, phase, error, hash, reset };
}

/** The connected wallet's raw share balance for one juror's ATS token (balanceOf, read on Hedera). */
export function useShareBalance(tokenAddress: string | null | undefined) {
  const { address, isConnected } = useAccount();
  return useReadContract({
    address: tokenAddress as `0x${string}`,
    abi: ATS_TOKEN_ABI,
    functionName: 'balanceOf',
    args: [address as `0x${string}`],
    chainId: HEDERA_CHAIN_ID,
    query: { enabled: isConnected && !!address && !!tokenAddress },
  });
}

// ─── Demo trigger ──────────────────────────────────────────────────────────

const ADMIN_KEY_STORAGE_KEY = 'nyaya-admin-key';

/** Never bundled or written into source — the operator types this in once per browser session and it lives only
 *  in sessionStorage, the same pattern the (now-removed) admin login flow used for its own token. */
export function getStoredAdminKey(): string {
  try {
    return sessionStorage.getItem(ADMIN_KEY_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredAdminKey(key: string): void {
  try {
    sessionStorage.setItem(ADMIN_KEY_STORAGE_KEY, key);
  } catch {
    // sessionStorage unavailable (private mode, etc.) — the demo panel will just re-prompt each time.
  }
}

const EMPTY_JOB_LOG: string[] = [];

/**
 * Drives and polls the real demo-trigger job — openCase -> real agent investigation -> reveal ->
 * resolution-checker -> settle, the exact sequence proven live for case 6. Surfaces the job's real phase
 * (not a bare spinner) by polling GET /demo/run-case/:jobId, which mirrors runFullCase.js's own internal
 * phases.
 */
export function useDemoJob() {
  const [job, setJob] = useState<DemoJob | null>(null);
  const [error, setError] = useState<string>();
  const [starting, setStarting] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();

  const poll = useCallback(async (jobId: string) => {
    try {
      const data = await request<DemoJob>(`/demo/run-case/${jobId}`, { headers: { 'x-admin-key': getStoredAdminKey() } });
      setJob(data);
      if (data.phase !== 'settled' && data.phase !== 'failed') {
        timerRef.current = setTimeout(() => void poll(jobId), 4000);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Polling failed');
    }
  }, []);

  async function start() {
    setStarting(true);
    setError(undefined);
    try {
      const data = await request<{ jobId: string; phase: DemoJob['phase'] }>('/demo/run-case', { method: 'POST', headers: { 'x-admin-key': getStoredAdminKey() } });
      setJob({
        id: data.jobId, phase: data.phase, caseId: null, caseType: 'github-stars', question: null,
        jurorDecisions: [], txHashes: {}, ruling: null, error: null,
        startedAt: new Date().toISOString(), completedAt: null, log: EMPTY_JOB_LOG,
      });
      void poll(data.jobId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to start demo job');
    } finally {
      setStarting(false);
    }
  }

  useEffect(() => () => clearTimeout(timerRef.current), []);

  return { job, error, starting, start };
}

// ─── My positions (real ATS token balances, connected wallet) ────────────────

export interface MyShareholding {
  juror: JurorMarket;
  shares: number;
  valueHbar: number;
}

/**
 * Real share balances for the connected wallet, read directly off each juror's ATS token via
 * balanceOf(address) — never routed through the backend. Only jurors
 * with a registered token are queried; a juror the wallet holds zero shares of is simply left out, same
 * as the "no shares owned" empty state already expects.
 */
export function useMyShares(jurors: JurorMarket[]) {
  const { address, isConnected } = useAccount();
  const registered = jurors.filter(j => j.sharePrice.registered && j.sharePrice.tokenAddress);

  const { data, isLoading, refetch } = useReadContracts({
    contracts: registered.map(j => ({
      address: j.sharePrice.tokenAddress as `0x${string}`,
      abi: ATS_TOKEN_ABI,
      functionName: 'balanceOf' as const,
      args: [address as `0x${string}`],
      chainId: HEDERA_CHAIN_ID,
    })),
    query: { enabled: isConnected && !!address && registered.length > 0 },
  });

  const holdings: MyShareholding[] = [];
  if (data) {
    registered.forEach((juror, i) => {
      const result = data[i];
      if (result?.status !== 'success' || !juror.sharePrice.decimals) return;
      const raw = result.result as bigint;
      if (raw === 0n) return;
      const shares = Number(raw) / 10 ** juror.sharePrice.decimals;
      const priceHbar = juror.sharePrice.priceTinybar ? Number(juror.sharePrice.priceTinybar) / 1e8 : 0;
      holdings.push({ juror, shares, valueHbar: shares * priceHbar });
    });
  }

  return { holdings, loading: isConnected && isLoading, refetch };
}

// ─── Live activity ──────────────────────────────────────────────────────────

/** Real recent on-chain events, polled every 10s — no new indexing layer, just GET /activity. */
export function useActivity(limit = 15) {
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const loadedOnceRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        if (!loadedOnceRef.current) setLoading(true);
        const data = await request<{ events: ActivityEvent[] }>(`/activity?limit=${limit}`);
        if (!cancelled) {
          setEvents(data.events || []);
          setError(undefined);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Unknown error');
      } finally {
        loadedOnceRef.current = true;
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    const timer = setInterval(load, 10_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [limit]);

  return { events, loading, error };
}
