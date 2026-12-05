import type { Ruling } from '../lib/court';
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
