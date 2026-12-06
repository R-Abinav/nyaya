// Shared design-system components (docs/design/DESIGN.md §4). Every value these render is passed in from an
// API or chain read; nothing here supplies a number of its own.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError } from '../lib/api';
import type { Polled } from '../lib/court';
import {
  HASHSCAN,
  MINUS,
  bpsToPct,
  explorerUrl,
  hbarParts,
  shortHash,
  timeAgo,
  utcParts,
  utcText,
} from '../lib/format';

export const LABEL = 'text-label uppercase text-ink-3';

// ─── Layout primitives ──────────────────────────────────────────────────────

export function Label({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`${LABEL} ${className}`}>{children}</span>;
}

export function Panel({
  title,
  aside,
  children,
  className = '',
  pad = true,
  tone,
}: {
  title?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  pad?: boolean;
  tone?: 'slashed' | 'pending' | 'neutral';
}) {
  const border = tone === 'slashed' ? 'border-slashed/50' : tone === 'pending' ? 'border-pending/50' : tone === 'neutral' ? 'border-neutral/50' : 'border-line';
  return (
    <section className={`rounded-md border ${border} bg-surface ${className}`}>
      {(title || aside) && (
        <header className="flex min-h-[52px] items-center justify-between gap-4 border-b border-line px-6 py-3">
          {typeof title === 'string' ? <h3 className="font-serif text-h3 text-ink">{title}</h3> : title}
          {aside && <div className="flex items-center gap-3 text-micro text-ink-3">{aside}</div>}
        </header>
      )}
      <div className={pad ? 'p-6' : ''}>{children}</div>
    </section>
  );
}

export function PageTitle({ title, children, aside }: { title: string; children?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-6">
      <div className="max-w-3xl">
        <h1 className="font-serif text-h1 text-ink">{title}</h1>
        {children && <div className="mt-3 text-body text-ink-2">{children}</div>}
      </div>
      {aside && <div className="flex flex-wrap items-center gap-4 text-micro text-ink-3">{aside}</div>}
    </div>
  );
}

/** HashScan-style definition list: small-caps labels in a fixed left column, values in mono. */
export function DefList({ rows, labelWidth = 'w-40' }: { rows: Array<[ReactNode, ReactNode] | null | false>; labelWidth?: string }) {
  return (
    <dl className="divide-y divide-line">
      {rows.filter(Boolean).map((row, i) => {
        const [k, v] = row as [ReactNode, ReactNode];
        return (
          <div key={i} className="flex gap-4 py-2.5">
            <dt className={`${LABEL} ${labelWidth} shrink-0 pt-0.5`}>{k}</dt>
            <dd className="min-w-0 flex-1 break-words font-mono text-num text-ink">{v}</dd>
          </div>
        );
      })}
    </dl>
  );
}

// ─── Numbers ────────────────────────────────────────────────────────────────

/** HBAR amount from tinybar: significant digits in text-1, trailing zeros and ℏ dimmed, full value on hover. */
export function Hbar({
  tinybar,
  decimals = 4,
  signed = false,
  className = '',
  unit = true,
}: {
  tinybar: string | number | bigint | null | undefined;
  decimals?: number;
  signed?: boolean;
  className?: string;
  unit?: boolean;
}) {
  if (tinybar === null || tinybar === undefined || tinybar === '') return <span className={`font-mono text-ink-3 ${className}`}>—</span>;
  const p = hbarParts(tinybar, decimals);
  if (!p) return <span className={`font-mono ${className}`}>{String(tinybar)}</span>;
  const tone = !signed || p.zero ? '' : p.negative ? 'text-slashed' : 'text-accent';
  const sign = signed && !p.zero ? (p.negative ? MINUS : '+') : p.negative ? MINUS : '';
  return (
    <span className={`whitespace-nowrap font-mono tnum ${tone} ${className}`} title={p.full}>
      {sign}
      {p.int}
      {decimals > 0 && (
        <>
          .{p.sig}
          <span className={tone ? 'opacity-60' : 'text-ink-3'}>{p.zeros}</span>
        </>
      )}
      {unit && <span className="ml-px text-ink-3">ℏ</span>}
    </span>
  );
}

export function Pct({ bps, signed = true, className = '' }: { bps: number | string | null | undefined; signed?: boolean; className?: string }) {
  if (bps === null || bps === undefined) return <span className={`font-mono text-ink-3 ${className}`}>—</span>;
  const n = Number(bps);
  const tone = !signed || n === 0 ? 'text-ink-2' : n > 0 ? 'text-accent' : 'text-slashed';
  return <span className={`font-mono tnum ${tone} ${className}`}>{bpsToPct(n, signed)}</span>;
}

export function Utc({ value, className = '' }: { value: string | number | Date | null | undefined; className?: string }) {
  if (value === null || value === undefined) return <span className="text-ink-3">—</span>;
  const p = utcParts(value);
  if (!p) return <span className={className}>{String(value)}</span>;
  return (
    <span className={`whitespace-nowrap font-mono tnum ${className}`} title={utcText(value)}>
      {p.main}
      {p.sub && <span className="text-ink-3">{p.sub}</span>}
      <span className="text-ink-3"> UTC</span>
    </span>
  );
}

export function Ago({ value, now, className = '' }: { value: string | number | Date; now: number; className?: string }) {
  return (
    <span className={`whitespace-nowrap font-mono text-micro text-ink-3 ${className}`} title={utcText(value)}>
      {timeAgo(value, now)}
    </span>
  );
}

// ─── Links, hashes ──────────────────────────────────────────────────────────

export function ExtLink({ href, children, className = '', title }: { href: string; children: ReactNode; className?: string; title?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" title={title} className={`link-ext ${className}`}>
      {children}
      <span aria-hidden className="ml-0.5 no-underline">↗</span>
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function useCopy() {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1200);
    });
  };
  return { copied, copy };
}

/** Short hash/ID/address; click copies the full value. */
export function HashChip({ value, head = 6, tail = 4, className = '' }: { value: string; head?: number; tail?: number; className?: string }) {
  const { copied, copy } = useCopy();
  const short = shortHash(value, head, tail);
  const hasPrefix = short.startsWith('0x');
  return (
    <button
      type="button"
      onClick={() => copy(value)}
      title={`${value} (click to copy)`}
      className={`whitespace-nowrap font-mono text-num tnum text-ink-2 transition-colors hover:text-ink ${className}`}
    >
      {copied ? (
        <span className="text-accent">copied</span>
      ) : hasPrefix ? (
        <>
          <span className="text-ink-3">0x</span>
          {short.slice(2)}
        </>
      ) : (
        short
      )}
    </button>
  );
}

type Chain = 'hedera' | 'sepolia';

export function txHref(hash: string, chain: Chain = 'hedera'): string {
  return chain === 'sepolia' ? explorerUrl('sepolia-tx', hash) : explorerUrl('tx', hash);
}

/** Explorer link for a tx. HashScan for Hedera ids and Hedera EVM hashes, Etherscan for Sepolia. */
export function TxLink({
  hash,
  chain = 'hedera',
  label,
  state = 'ok',
  className = '',
}: {
  hash: string | null | undefined;
  chain?: Chain;
  label?: ReactNode;
  state?: 'ok' | 'pending' | 'failed';
  className?: string;
}) {
  if (!hash) {
    if (state === 'pending') return <span className={`inline-flex items-center gap-1.5 font-mono text-micro text-pending ${className}`}><span className="pending-dot h-1.5 w-1.5 rounded-full bg-pending" />pending</span>;
    return <span className={`font-mono text-micro text-ink-3 ${className}`}>no tx</span>;
  }
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      {state === 'pending' && <span className="pending-dot h-1.5 w-1.5 rounded-full bg-pending" aria-label="pending" />}
      {state === 'failed' && <span className="font-mono text-micro text-slashed">failed</span>}
      <ExtLink href={txHref(hash, chain)} title={`${hash} on ${chain === 'sepolia' ? 'Sepolia Etherscan' : 'HashScan (Hedera testnet)'}`} className="font-mono text-num tnum">
        {label ?? shortHash(hash, 6, 4)}
      </ExtLink>
    </span>
  );
}

/** Account or EVM address on HashScan (Hedera testnet). */
export function AccountLink({ id, label, className = '' }: { id: string | null | undefined; label?: ReactNode; className?: string }) {
  if (!id) return <span className="font-mono text-micro text-ink-3">unknown</span>;
  return (
    <ExtLink href={explorerUrl('account', id)} title={`${id} on HashScan`} className={`font-mono text-num tnum ${className}`}>
      {label ?? (id.startsWith('0x') ? shortHash(id, 6, 4) : id)}
    </ExtLink>
  );
}

export function TopicLink({ topicId, seq, consensusTimestamp, children }: { topicId: string; seq?: number | string; consensusTimestamp?: string; children?: ReactNode }) {
  // With the message's consensus timestamp, HashScan opens the exact message transaction; without it, the mirror node does.
  const href = seq === undefined
    ? explorerUrl('topic', topicId)
    : consensusTimestamp ? `${HASHSCAN}/transaction/${consensusTimestamp}` : explorerUrl('message', topicId, seq);
  return (
    <ExtLink href={href} className="font-mono text-num tnum" title={seq !== undefined ? `HCS topic ${topicId} message #${seq}` : `HCS topic ${topicId} on HashScan`}>
      {children ?? (seq !== undefined ? `#${seq}` : topicId)}
    </ExtLink>
  );
}

// ─── State indicators ───────────────────────────────────────────────────────

export type PillTone = 'accent' | 'pending' | 'pending-outline' | 'slashed' | 'neutral' | 'settled';

const PILL: Record<PillTone, string> = {
  accent: 'bg-accent/[0.12] text-accent',
  pending: 'bg-pending/[0.12] text-pending',
  'pending-outline': 'border border-pending/60 text-pending',
  slashed: 'bg-slashed/[0.12] text-slashed',
  neutral: 'bg-neutral/[0.12] text-neutral',
  settled: 'bg-line text-ink',
};
const GLYPH: Record<PillTone, string> = { accent: '●', pending: '◐', 'pending-outline': '◐', slashed: '✕', neutral: '⊘', settled: '✓' };

export function StatusPill({ tone, children, glyph, className = '' }: { tone: PillTone; children: ReactNode; glyph?: string; className?: string }) {
  return (
    <span className={`inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded px-2 text-label uppercase ${PILL[tone]} ${className}`}>
      <span aria-hidden className="text-[10px] leading-none">{glyph ?? GLYPH[tone]}</span>
      {children}
    </span>
  );
}

export function LiveDot({ state, children }: { state: 'live' | 'stale' | 'offline'; children?: ReactNode }) {
  const dot = state === 'live' ? 'bg-accent live-dot' : state === 'stale' ? 'bg-pending' : 'bg-slashed';
  const text = state === 'live' ? 'text-accent' : state === 'stale' ? 'text-pending' : 'text-slashed';
  return (
    <span className={`inline-flex items-center gap-2 text-label uppercase ${text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden />
      {children ?? (state === 'live' ? 'Live' : state === 'stale' ? 'Stale' : 'Offline')}
    </span>
  );
}

export function ChainBadge({ chain, chainId, warn }: { chain: string; chainId?: number; warn?: boolean }) {
  return (
    <span className={`inline-flex h-7 items-center gap-2 rounded border px-2.5 text-micro ${warn ? 'border-pending/60 text-pending' : 'border-line-strong text-ink-2'}`}>
      <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${warn ? 'bg-pending' : 'bg-ink-3'}`} />
      {chain}
      {chainId !== undefined && <span className="font-mono text-ink-3">{chainId}</span>}
    </span>
  );
}

// ─── Loading / empty / error ────────────────────────────────────────────────

export function Skeleton({ className = '' }: { className?: string }) {
  return (
    <span aria-hidden className={`relative block overflow-hidden rounded bg-raised ${className}`}>
      <span className="animate-shimmer absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-line-strong/40 to-transparent" />
    </span>
  );
}

/** Turns a failed API call into what failed and why, using the backend's own error body verbatim. */
export function describeError(err: unknown, what = 'this data'): { title: string; detail: string; code?: string } {
  if (err instanceof ApiError) {
    const b = err.body ?? {};
    const reason = typeof b.reason === 'string' ? b.reason : undefined;
    const missing = Array.isArray(b.missing) ? (b.missing as string[]) : [];
    switch (err.code) {
      case 'court_not_configured':
        return { title: 'Court not configured on this server', detail: missing.length ? `missing ${missing.join(', ')}` : err.message, code: err.code };
      case 'llm_unavailable':
        return { title: 'Every free LLM provider failed', detail: err.message, code: err.code };
      case 'upstream_unavailable':
        return { title: `Upstream source unavailable${typeof b.source === 'string' ? `: ${b.source}` : ''}`, detail: reason ?? err.message, code: err.code };
      case 'http_0':
        return { title: 'Cannot reach the Nyaya API', detail: err.message, code: err.code };
      default:
        return { title: `Could not load ${what}`, detail: reason ? `${err.code}: ${reason}` : err.message, code: err.code };
    }
  }
  return { title: `Could not load ${what}`, detail: err instanceof Error ? err.message : String(err) };
}

/** Red hairline panel: what failed, the real upstream error, Retry, and where to verify. */
export function ErrorState({
  error,
  what,
  onRetry,
  verify,
  compact = false,
  className = '',
}: {
  error: unknown;
  what?: string;
  onRetry?: () => void;
  verify?: ReactNode;
  compact?: boolean;
  className?: string;
}) {
  const d = describeError(error, what);
  return (
    <div role="alert" className={`rounded-md border border-slashed/40 bg-slashed/[0.05] ${compact ? 'px-4 py-3' : 'px-6 py-5'} ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-ui text-slashed">
            <span aria-hidden>✕</span>
            {d.title}
          </p>
          <p className="mt-1 break-words font-mono text-micro text-ink-2">{d.detail}</p>
          {verify && <p className="mt-2 text-micro text-ink-3">{verify}</p>}
        </div>
        {onRetry && (
          <button type="button" onClick={onRetry} className="shrink-0 rounded border border-line-strong px-3 py-1 text-micro text-ink-2 transition-colors hover:border-ink-3 hover:text-ink">
            Retry
          </button>
        )}
      </div>
    </div>
  );
}

export function EmptyState({ title, children, action, className = '' }: { title: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col items-start gap-2 px-6 py-10 ${className}`}>
      <p className="font-serif text-h3 text-ink">{title}</p>
      {children && <div className="max-w-xl text-body text-ink-2">{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

/** "Still waiting on <source>" after 10s of loading, instead of a spinner forever. */
export function SlowNotice({ source }: { source: string }) {
  return (
    <p className="flex items-center gap-2 font-mono text-micro text-pending">
      <span className="pending-dot h-1.5 w-1.5 rounded-full bg-pending" aria-hidden />
      still waiting on {source} (over 10s)
    </p>
  );
}

/** Standard loading → error → data switch for a polled resource. */
export function Load<T>({
  q,
  what,
  source,
  skeleton,
  children,
  verify,
}: {
  q: Polled<T>;
  what: string;
  source: string;
  skeleton: ReactNode;
  children: (data: T) => ReactNode;
  verify?: ReactNode;
}) {
  if (q.loading && !q.data) return <>{q.slow ? <div className="flex flex-col gap-3">{skeleton}<SlowNotice source={source} /></div> : skeleton}</>;
  if (!q.data) return <ErrorState error={q.error} what={what} onRetry={q.reload} verify={verify} />;
  return (
    <>
      {q.error && <ErrorState error={q.error} what={`fresh ${what} (showing the last good read)`} onRetry={q.reload} compact className="mb-4" />}
      {children(q.data)}
    </>
  );
}

// ─── Stat tile ──────────────────────────────────────────────────────────────

export function StatTile({
  label,
  loading,
  slow,
  error,
  onRetry,
  value,
  sub,
  source,
  big = false,
}: {
  label: string;
  loading?: boolean;
  slow?: boolean;
  error?: unknown;
  onRetry?: () => void;
  value?: ReactNode;
  sub?: ReactNode;
  source?: ReactNode;
  big?: boolean;
}) {
  const failed = Boolean(!loading && value === undefined && error);
  return (
    <div className="flex min-h-[148px] flex-col justify-between gap-3 rounded-md border border-line bg-surface px-5 py-4">
      <Label>{label}</Label>
      <div>
        {loading ? (
          <>
            <Skeleton className={`${big ? 'h-10' : 'h-8'} w-36`} />
            <Skeleton className="mt-2 h-3 w-24" />
            {slow && <p className="mt-2 font-mono text-micro text-pending">still waiting (over 10s)</p>}
          </>
        ) : failed ? (
          <>
            <p className={`font-mono ${big ? 'text-stat-xl' : 'text-stat'} text-ink-3`}>—</p>
            <p className="mt-1 line-clamp-3 text-micro text-slashed" title={describeError(error).detail}>
              {describeError(error).title}: <span className="font-mono">{describeError(error).detail}</span>
            </p>
          </>
        ) : (
          <>
            <div className={`font-mono ${big ? 'text-stat-xl' : 'text-stat'} text-ink`}>{value}</div>
            {sub && <div className="mt-1 text-micro text-ink-3">{sub}</div>}
          </>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 text-micro">
        <span className="min-w-0 truncate">{source}</span>
        {failed && onRetry && (
          <button type="button" onClick={onRetry} className="text-ink-3 underline decoration-dotted underline-offset-2 hover:text-ink">
            Retry
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Code snippet ───────────────────────────────────────────────────────────

/** Mono block on canvas with a copy button. `$VARS` (never real keys) are lifted to text-1. */
export function CodeSnippet({ title, code }: { title: string; code: string }) {
  const { copied, copy } = useCopy();
  const parts = code.split(/(\$[A-Z_]+)/g);
  return (
    <div className="overflow-hidden rounded-md border border-line bg-canvas">
      <div className="flex items-center justify-between border-b border-line px-4 py-2">
        <span className="font-mono text-micro text-ink-3">{title}</span>
        <button type="button" onClick={() => copy(code)} className={`font-mono text-micro transition-colors ${copied ? 'text-accent' : 'text-ink-3 hover:text-ink'}`}>
          {copied ? 'copied' : 'copy'}
        </button>
      </div>
      <pre className="scroll-thin overflow-x-auto px-4 py-3 font-mono text-[12px] leading-5 text-ink-2">
        <code>
          {parts.map((p, i) => (/^\$[A-Z_]+$/.test(p) ? <span key={i} className="text-ink">{p}</span> : p))}
        </code>
      </pre>
    </div>
  );
}

// ─── Table helpers ──────────────────────────────────────────────────────────

export const TH = `${LABEL} sticky top-0 z-[1] border-b border-line bg-surface px-4 py-3 font-medium`;
export const TD = 'border-b border-line px-4 py-3 align-middle';

export function SkeletonRows({ rows = 6, cols }: { rows?: number; cols: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, r) => (
        <tr key={r}>
          {Array.from({ length: cols }, (_, c) => (
            <td key={c} className={TD}>
              <Skeleton className={`h-3.5 ${c === 0 ? 'w-10' : c % 3 === 0 ? 'w-24' : 'w-16'}`} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
