import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { CourtCaseDetail, Ruling } from '../lib/court';
import type { Case, CaseEra } from '../types';
import { StatusPill, type PillTone } from './kit';

// Case states (Court API + DB index states). Cancelled is neutral, never red: it must not read as a slash.
const CASE_STATUS: Record<string, { tone: PillTone; label: string; glyph?: string }> = {
  paid: { tone: 'pending', label: 'Paid, opening' },
  opened: { tone: 'pending', label: 'Opened' },
  investigating: { tone: 'pending', label: 'Investigating' },
  committed: { tone: 'pending', label: 'Committed' },
  revealed: { tone: 'pending', label: 'Revealed' },
  outcome: { tone: 'pending', label: 'Outcome in' },
  settled: { tone: 'settled', label: 'Settled' },
  cancelled: { tone: 'neutral', label: 'Cancelled' },
  open_failed: { tone: 'slashed', label: 'Open failed' },
  // Derived from the case's own schedule + flags (caseStage below)
  stalled: { tone: 'pending-outline', label: 'Stalled', glyph: '◌' },
  awaiting_settlement: { tone: 'pending', label: 'Outcome in, awaiting settlement' },
  awaiting_outcome: { tone: 'pending', label: 'Awaiting outcome' },
  // GET /cases (chain list) coarse states
  upcoming: { tone: 'pending', label: 'Commit open' },
  active: { tone: 'pending', label: 'In progress' },
  resolved: { tone: 'settled', label: 'Resolved' },
};

export function CaseStatusPill({ status }: { status: string }) {
  const s = CASE_STATUS[status] ?? { tone: 'neutral' as PillTone, label: status, glyph: '◌' };
  return <StatusPill tone={s.tone} glyph={s.glyph}>{s.label}</StatusPill>;
}

export function RulingWord({ ruling, className = '' }: { ruling: Ruling | string | undefined; className?: string }) {
  if (!ruling) return <span className="font-mono text-ink-3">—</span>;
  return <span className={`font-mono font-medium uppercase text-ink ${className}`}>{ruling}</span>;
}

/** On-chain Ruling enum (GET /cases `outcome`): 0 None, 1 No, 2 Yes. */
export const RULING_FROM_ENUM: Record<number, Ruling> = { 0: 'none', 1: 'no', 2: 'yes' };

// ─── One shared stage rule for every page (home, /cases, case detail, live feed) ──────────────

/**
 * Where a case stands, from the resolver's own flags and schedule:
 *  - settled / cancelled: final
 *  - awaiting_settlement: an outcome is on-chain but the case is not settled yet
 *  - awaiting_outcome: past its resolution time with no outcome yet, but still inside the contract's 24h
 *    GRACE_PERIOD in which the runner submits it (Agentic Markets cases only)
 *  - stalled: no outcome and past the grace period (cancel() is callable), or a pre-event case past its
 *    resolution time (the runner never drives those)
 *  - commit_open / reveal_window: still inside its schedule
 */
export type CaseStage = 'commit_open' | 'reveal_window' | 'awaiting_outcome' | 'awaiting_settlement' | 'stalled' | 'settled' | 'cancelled';

/** NyayaResolver.GRACE_PERIOD: submitOutcome is accepted in [resolutionTime, resolutionTime + 24h). */
export const GRACE_PERIOD_MS = 24 * 3600 * 1000;

export function caseStage(
  s: { settled: boolean; cancelled: boolean; outcomeReported: boolean; commitDeadline: string; resolutionTime: string; preEvent?: boolean | null },
  now: number,
): CaseStage {
  if (s.settled) return 'settled';
  if (s.cancelled) return 'cancelled';
  if (s.outcomeReported) return 'awaiting_settlement';
  const resolveMs = new Date(s.resolutionTime).getTime();
  if (now >= resolveMs) {
    return s.preEvent !== true && now < resolveMs + GRACE_PERIOD_MS ? 'awaiting_outcome' : 'stalled';
  }
  if (now < new Date(s.commitDeadline).getTime()) return 'commit_open';
  return 'reveal_window';
}

/** GET /cases list item: status 'resolved' = settled or cancelled on-chain; a cancelled case has outcome 0. */
export function chainCaseStage(c: Case, now: number): CaseStage {
  const done = c.status === 'resolved';
  return caseStage(
    { settled: done && c.outcome !== 0, cancelled: done && c.outcome === 0, outcomeReported: c.outcome !== 0, commitDeadline: c.startsAt, resolutionTime: c.resolvesAt, preEvent: c.era?.preEvent },
    now,
  );
}

/** GET /court/cases/:id. */
export function courtCaseStage(c: CourtCaseDetail, now: number): CaseStage {
  return caseStage(
    {
      settled: c.status === 'settled',
      cancelled: c.status === 'cancelled',
      outcomeReported: Boolean(c.outcome) || c.status === 'outcome',
      commitDeadline: c.schedule.commitDeadline,
      resolutionTime: c.schedule.resolutionTime,
      preEvent: c.era?.preEvent,
    },
    now,
  );
}

export const STAGE_TEXT: Record<CaseStage, string> = {
  commit_open: 'commit window open',
  reveal_window: 'reveal window, awaiting resolution time',
  awaiting_outcome: "past resolution time, awaiting the operator's outcome (24h window)",
  awaiting_settlement: 'outcome reported by operator, awaiting settlement',
  stalled: 'stalled: no outcome submitted in time',
  settled: 'settled',
  cancelled: 'cancelled',
};

/** Whole days since the resolution time (0 when under a day). */
export function daysPast(resolutionTime: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(resolutionTime).getTime()) / 86_400_000));
}

/** "past resolution time by N days, no outcome submitted[; the runner does not drive pre-event cases]". */
export function stalledText(resolutionTime: string, era: CaseEra | undefined, now: number): string {
  const d = daysPast(resolutionTime, now);
  const by = d >= 1 ? `by ${d} day${d === 1 ? '' : 's'}` : 'by under a day';
  const why = era?.preEvent
    ? '; the runner does not drive pre-event cases'
    : d >= 1 ? '; the 24h outcome window has closed, so anyone can cancel() and every stake is refunded' : '';
  return `Past resolution time ${by}, no outcome submitted${why}.`;
}

// ─── Pre-event (ETHOnline prior work) ───────────────────────────────────────

/** Chip for a case the backend says was opened before the Agentic Markets build. Hover shows era.note verbatim. */
export function PreEventChip({ era, className = '' }: { era: CaseEra | undefined; className?: string }) {
  if (!era?.preEvent) return null;
  return (
    <span
      title={era.note ?? era.label}
      className={`inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded border border-line-strong px-1.5 font-mono text-[10px] uppercase tracking-wide text-ink-3 ${className}`}
    >
      ETHOnline · prior work
    </span>
  );
}

// ─── Era filter: case lists default to Agentic Markets cases ────────────────

const ERA_STORAGE_KEY = 'nyaya.showPreEventCases';

function readStoredShowAll(): boolean {
  try {
    return window.localStorage.getItem(ERA_STORAGE_KEY) === 'all';
  } catch {
    return false;
  }
}

/** Whether case lists also show pre-event (ETHOnline prior work) cases. ?era=all in the URL wins; otherwise the
 *  last choice in localStorage. Default: hidden. Only list filtering; counters that sum on-chain values ignore it. */
export function useShowPreEvent(): [boolean, (v: boolean) => void] {
  const [params, setParams] = useSearchParams();
  const urlEra = params.get('era');
  const showAll = urlEra ? urlEra === 'all' : readStoredShowAll();
  const set = useCallback(
    (v: boolean) => {
      try {
        window.localStorage.setItem(ERA_STORAGE_KEY, v ? 'all' : 'agentic');
      } catch {
        // storage unavailable: the URL param still carries the choice
      }
      setParams(
        prev => {
          const next = new URLSearchParams(prev);
          if (v) next.set('era', 'all');
          else next.delete('era');
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  return [showAll, set];
}

/** A case is hidden by default only when the backend says it is pre-event. Unknown era (null) stays visible. */
export const isPreEvent = (era: CaseEra | undefined): boolean => era?.preEvent === true;

/** "Show ETHOnline cases (N)" toggle. Renders nothing when there are no pre-event cases. */
export function PreEventToggle({ count, show, onChange, className = '' }: { count: number; show: boolean; onChange: (v: boolean) => void; className?: string }) {
  if (count === 0) return null;
  return (
    <label className={`inline-flex cursor-pointer items-center gap-2 text-micro text-ink-3 hover:text-ink ${className}`} title="Cases opened before the Agentic Markets build (ETHOnline 2026 prior work), as marked by the backend from the open block">
      <input type="checkbox" checked={show} onChange={e => onChange(e.target.checked)} className="h-3.5 w-3.5 accent-current" />
      Show ETHOnline cases ({count})
    </label>
  );
}

/** The on-chain question without its machine-readable " [params:{...}]" suffix, for list display. The case page
 *  still shows the params themselves under "How this resolves". */
export function displayQuestion(title: string): string {
  return title.replace(/\s*\[params:\{.*\}\]\s*$/, '');
}
