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
 *  - stalled: not settled, not cancelled, no outcome, and past its resolution time
 *  - commit_open / reveal_window: still inside its schedule
 */
export type CaseStage = 'commit_open' | 'reveal_window' | 'awaiting_settlement' | 'stalled' | 'settled' | 'cancelled';

export function caseStage(
  s: { settled: boolean; cancelled: boolean; outcomeReported: boolean; commitDeadline: string; resolutionTime: string },
  now: number,
): CaseStage {
  if (s.settled) return 'settled';
  if (s.cancelled) return 'cancelled';
  if (s.outcomeReported) return 'awaiting_settlement';
  if (now >= new Date(s.resolutionTime).getTime()) return 'stalled';
  if (now < new Date(s.commitDeadline).getTime()) return 'commit_open';
  return 'reveal_window';
}

/** GET /cases list item: status 'resolved' = settled or cancelled on-chain; a cancelled case has outcome 0. */
export function chainCaseStage(c: Case, now: number): CaseStage {
  const done = c.status === 'resolved';
  return caseStage(
    { settled: done && c.outcome !== 0, cancelled: done && c.outcome === 0, outcomeReported: c.outcome !== 0, commitDeadline: c.startsAt, resolutionTime: c.resolvesAt },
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
    },
    now,
  );
}

export const STAGE_TEXT: Record<CaseStage, string> = {
  commit_open: 'commit window open',
  reveal_window: 'reveal window, awaiting resolution time',
  awaiting_settlement: 'outcome reported by operator, awaiting settlement',
  stalled: 'stalled: past resolution time, no outcome submitted',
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
  return `Past resolution time ${by}, no outcome submitted${era?.preEvent ? '; the runner does not drive pre-event cases' : ''}.`;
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
