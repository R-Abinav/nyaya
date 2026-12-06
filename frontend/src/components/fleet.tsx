// Fleet status, live wallet balances and ENS state for juror cards and the juror page. Every value here comes
// from GET /fleet (registry + on-chain track record) or GET /fleet/audit (mirror-node balances, key
// availability, nyaya.eth on Sepolia). Nothing is supplied locally.
import type { Polled } from '../lib/court';
import type { FleetAudit, FleetAuditJuror, FleetJuror } from '../types';
import { AccountLink, ExtLink, Hbar, Skeleton, StatusPill, describeError, type PillTone } from './kit';

/** Decimal HBAR string from the mirror node ("0.20422274") to an exact tinybar string, without floats. */
export function hbarToTinybar(hbar: string | null | undefined): string | null {
  if (hbar === null || hbar === undefined || !/^-?\d+(\.\d+)?$/.test(hbar)) return null;
  const neg = hbar.startsWith('-');
  const [int, frac = ''] = hbar.replace('-', '').split('.');
  const tinybar = BigInt(int) * 100_000_000n + BigInt((frac + '00000000').slice(0, 8));
  return `${neg ? '-' : ''}${tinybar}`;
}

/** Live ENS parent state from the audit. null = not known (audit loading or failed), never assumed. */
export function ensParentState(audit: FleetAudit | undefined): { name: string; registered: boolean; expiresOn: string | null } | null {
  const p = audit?.sepolia?.parent;
  if (!p || typeof p.registered !== 'boolean') return null;
  return { name: p.name ?? 'ENS parent', registered: p.registered, expiresOn: p.expiresAt ? p.expiresAt.slice(0, 10) : null };
}

export function ensExpiredText(s: { name: string; expiresOn: string | null }): string {
  return `${s.name} expired on Sepolia${s.expiresOn ? ` (${s.expiresOn})` : ''}. Names don't resolve until it is renewed.`;
}

/** Amber note shown wherever a juror ENS name appears while the parent name is not registered. */
export function EnsExpiredNote({ audit, className = '' }: { audit: FleetAudit | undefined; className?: string }) {
  const s = ensParentState(audit);
  const readError = audit && (typeof audit.sepolia?.error === 'string' ? audit.sepolia.error : audit.sepolia === null || !audit.sepolia?.parent ? 'no ENS parent state returned' : null);
  if (!s && readError) {
    return (
      <p role="alert" className={`flex items-start gap-2 rounded border border-slashed/50 bg-slashed/[0.06] px-3 py-2 text-micro text-slashed ${className}`}>
        <span aria-hidden>✕</span>
        <span>Couldn't read nyaya.eth on Sepolia ({readError}). Whether juror names resolve is unknown.</span>
      </p>
    );
  }
  if (!s || s.registered) return null;
  return (
    <p role="status" className={`flex items-start gap-2 rounded border border-pending/50 bg-pending/[0.06] px-3 py-2 text-micro text-pending ${className}`}>
      <span aria-hidden>◐</span>
      <span>{ensExpiredText(s)}</span>
    </p>
  );
}

/** A juror's ENS name. Linked to the ENS app only when the audit confirms the parent is registered; struck
 *  through and labelled when it is expired; plain text when the state is not known yet. */
export function EnsName({ name, audit, className = '', link = true }: { name: string | null | undefined; audit: FleetAudit | undefined; className?: string; link?: boolean }) {
  if (!name) return <span className={`font-mono text-ink-3 ${className}`}>no ENS name</span>;
  const s = ensParentState(audit);
  if (s && !s.registered) {
    return (
      <span className={`font-mono ${className}`} title={ensExpiredText(s)}>
        <span className="text-ink-3 line-through decoration-pending/70">{name}</span>
        <span className="ml-2 text-pending">not resolving</span>
      </span>
    );
  }
  if (s?.registered && link) return <ExtLink href={`https://sepolia.app.ens.domains/${name}`} className={`font-mono ${className}`}>{name}</ExtLink>;
  return <span className={`font-mono ${className}`}>{name}</span>;
}

const STATUS_TONE: Record<string, PillTone> = { active: 'accent', probation: 'pending', retired: 'neutral' };

/** Registry status. When the live audit says this server has no keys for the juror, the registry status is
 *  shown muted next to an amber "inoperable" pill, so a green ACTIVE never sits beside "keys unavailable". */
export function FleetStatusBadge({ status, keysAvailable, auditPending = false }: { status: string | undefined; keysAvailable?: boolean; auditPending?: boolean }) {
  if (!status) return null;
  // Until /fleet/audit answers, don't show a green "active" that the key audit might contradict a moment later.
  if (auditPending && keysAvailable === undefined && status !== 'retired') {
    return <StatusPill tone="neutral" glyph="◌">{status} · checking keys</StatusPill>;
  }
  if (keysAvailable === false && status !== 'retired') {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <StatusPill tone="neutral" glyph="○" className="opacity-70">{status} in registry</StatusPill>
        <StatusPill tone="pending">inoperable: keys unavailable</StatusPill>
      </span>
    );
  }
  return <StatusPill tone={STATUS_TONE[status] ?? 'neutral'} glyph={status === 'retired' ? '⊘' : undefined}>{status}</StatusPill>;
}

function Balance({ label, bal }: { label: string; bal: { accountId: string | null; hbar: string | null; error?: string } | null | undefined }) {
  const tinybar = hbarToTinybar(bal?.hbar);
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[10px] uppercase tracking-widest text-muted-fg">{label}</p>
      {tinybar ? <Hbar tinybar={tinybar} className="text-ink" /> : <span className="font-mono text-micro text-slashed">{bal?.error ?? 'balance not returned'}</span>}
      {bal?.accountId && <p className="mt-0.5 truncate text-micro"><AccountLink id={bal.accountId} /></p>}
    </div>
  );
}

/** Generation, live main + hot balances and the keys flag for one juror. */
export function JurorFleetFacts({
  fleet,
  fleetJuror,
  audit,
  auditJuror,
}: {
  fleet: Polled<unknown>;
  fleetJuror: FleetJuror | undefined;
  audit: Polled<FleetAudit>;
  auditJuror: FleetAuditJuror | undefined;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-4">
        <div>
          <p className="mb-1 text-[10px] uppercase tracking-widest text-muted-fg">Generation</p>
          {fleetJuror ? (
            <p className="font-mono text-ink">
              {fleetJuror.generation}
              {fleetJuror.parent && <span className="text-micro text-ink-3"> of {fleetJuror.parent}</span>}
            </p>
          ) : fleet.loading && !fleet.data ? (
            <Skeleton className="h-4 w-8" />
          ) : (
            <span className="font-mono text-micro text-ink-3">{fleet.error ? 'fleet unavailable' : 'not in fleet'}</span>
          )}
        </div>
        {audit.loading && !audit.data ? (
          <>
            <div><p className="mb-1 text-[10px] uppercase tracking-widest text-muted-fg">Main wallet</p><Skeleton className="h-4 w-20" /></div>
            <div><p className="mb-1 text-[10px] uppercase tracking-widest text-muted-fg">Hot wallet</p><Skeleton className="h-4 w-20" /></div>
          </>
        ) : auditJuror ? (
          <>
            <Balance label="Main wallet" bal={auditJuror.balances?.main} />
            <Balance label="Hot wallet" bal={auditJuror.balances?.hot} />
          </>
        ) : (
          <p className="col-span-2 font-mono text-micro text-slashed">
            {audit.error ? `balances unavailable: ${describeError(audit.error, 'fleet audit').detail}` : 'not in the fleet audit'}
          </p>
        )}
      </div>
      {auditJuror && auditJuror.keysAvailable === false && (
        <p role="status" className="flex items-start gap-2 rounded border border-pending/50 bg-pending/[0.06] px-3 py-2 text-micro text-pending">
          <span aria-hidden>◐</span>
          <span>Keys unavailable on this server: this juror cannot investigate, commit or reveal until its keys are restored or it is retired.</span>
        </p>
      )}
      {fleetJuror?.status === 'retired' && (
        <p className="text-micro text-ink-3">
          Retired{fleetJuror.retiredAt ? ` ${fleetJuror.retiredAt.slice(0, 10)}` : ''}{fleetJuror.retiredReason ? `: ${fleetJuror.retiredReason}` : ''}
        </p>
      )}
    </div>
  );
}

/** Strip a leading "<Name> — " / "<Name>: " from persona text so the card doesn't repeat the heading. */
export function personaWithoutName(persona: string, name: string): string {
  const p = persona.trim();
  if (!name || !p.toLowerCase().startsWith(name.toLowerCase())) return p;
  const rest = p.slice(name.length).replace(/^\s*[—–:,-]\s*/, '');
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : p;
}
