// Fleet status, live wallet balances and ENS state for juror cards and the juror page. Every value here comes
// from GET /fleet (registry + on-chain track record) or GET /fleet/audit (mirror-node balances, key
// availability, nyaya.eth on Sepolia). Nothing is supplied locally.
import type { Polled } from '../lib/court';
import type { FleetAudit, FleetAuditJuror, FleetJuror } from '../types';
import { explorerUrl, shortHash } from '../lib/format';
import { AccountLink, DefList, ExtLink, Hbar, Panel, Skeleton, StatusPill, TxLink, describeError, type PillTone } from './kit';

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

/** A juror's ENS name. Linked to the ENS app only when the audit confirms the parent is registered; muted
 *  and labelled "not resolving" when it is expired (never struck through, which reads as retired); plain text
 *  when the state is not known yet. */
export function EnsName({ name, audit, className = '', link = true }: { name: string | null | undefined; audit: FleetAudit | undefined; className?: string; link?: boolean }) {
  if (!name) return <span className={`font-mono text-ink-3 ${className}`}>no ENS name</span>;
  const s = ensParentState(audit);
  if (s && !s.registered) {
    return (
      <span className={`font-mono ${className}`} title={ensExpiredText(s)}>
        <span className="text-ink-3">{name}</span>
        <span className="ml-2 text-pending">not resolving</span>
      </span>
    );
  }
  if (s?.registered && link) return <ExtLink href={ENS_RESOLVER_URL} title={ENS_DEPLOYMENT_NOTE} className={`font-mono ${className}`}>{name}</ExtLink>;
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
      {auditJuror && auditJuror.keysAvailable === false && fleetJuror?.status !== 'retired' && (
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

// ─── ENS records (Sepolia) ──────────────────────────────────────────────────

/** What each Sepolia tx key in GET /fleet `txs` did, per backend/src/services/fleet (spawn, ens-recover,
 *  retire/promote). Unknown keys are shown by their raw key name, never guessed. */
const ENS_TX_LABEL: Record<string, string> = {
  ensSubname: 'subname registered',
  ensRecords: 'records written (status, persona, strategy, generation, parent, agent context)',
  'eac.profile': "EAC grant: juror key may write its own 'profile' record",
  'eac.strategy': "EAC grant: juror key may write its own 'strategy' record",
  erc8004: 'ERC-8004 agent registration',
  'ensRecover.subname': 'subname re-registered (ens-recover)',
  'ensRecover.records': 'records rewritten (ens-recover)',
};

const TX_HASH = /^0x[0-9a-fA-F]{64}$/;

/** Full UTC date with the year (expiries are a year out, so "Dec 6" alone would mislead). */
function utcFull(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)} UTC`;
}

function daysLeft(iso: string): number | null {
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : Math.floor((t - Date.now()) / 86_400_000);
}

function ensTxLabel(key: string): string {
  if (ENS_TX_LABEL[key]) return ENS_TX_LABEL[key];
  const status = key.match(/^ensStatus:(.+)$/);
  if (status) return `'status' record set to ${status[1]}`;
  const eac = key.match(/^(?:ensRecover\.)?eac\.(.+)$/);
  if (eac) return `EAC grant: juror key may write its own '${eac[1]}' record`;
  return key;
}

/** Sepolia txs from a fleet entry. Entries whose "hash" is not a tx hash (e.g. a recorded timestamp) are left out. */
function sepoliaTxs(txs: Record<string, unknown> | undefined): Array<{ key: string; hash: string }> {
  if (!txs) return [];
  const out: Array<{ key: string; hash: string }> = [];
  for (const [key, v] of Object.entries(txs)) {
    const t = v as { hash?: unknown; chain?: unknown } | null;
    if (t && typeof t === 'object' && t.chain === 'sepolia' && typeof t.hash === 'string' && TX_HASH.test(t.hash)) out.push({ key, hash: t.hash });
  }
  return out;
}

/** A juror's ENS name on Sepolia: live registration state from GET /fleet/audit (sepolia.subnames) and the
 *  record-writing txs from GET /fleet. The API does not return record values, so none are shown: the ENS app
 *  link reads them live. */
export function EnsRecordsPanel({
  jurorId,
  name,
  fleetJuror,
  fleet,
  audit,
}: {
  jurorId: string;
  name: string | null | undefined;
  fleetJuror: FleetJuror | undefined;
  fleet: Polled<unknown>;
  audit: Polled<FleetAudit>;
}) {
  const sub = audit.data?.sepolia?.subnames?.[jurorId];
  const parent = audit.data?.sepolia?.parent;
  const txs = sepoliaTxs(fleetJuror?.txs);
  const recoveredAt = (fleetJuror?.txs?.['ensRecover.at'] as { hash?: unknown } | undefined)?.hash;
  const appUrl = name ? ENS_RESOLVER_URL : null;

  return (
    <Panel
      pad={false}
      title="ENS records (Sepolia)"
      aside={appUrl ? <ExtLink href={appUrl} title={ENS_DEPLOYMENT_NOTE}>records contract on Etherscan</ExtLink> : undefined}
    >
      <div className="px-6 py-2">
        <p className="pt-2 text-micro text-ink-3">{ENS_DEPLOYMENT_NOTE}</p>
        {!name ? (
          <p className="py-2 text-micro text-ink-3">This juror has no ENS name in the fleet registry.</p>
        ) : (
          <DefList
            labelWidth="w-32"
            rows={[
              ['Name', appUrl ? <ExtLink href={appUrl} className="font-mono">{name}</ExtLink> : name],
              [
                'Status',
                sub ? (
                  <span className="inline-flex items-center gap-2">
                    <StatusPill tone={sub.registered ? 'accent' : 'pending'}>{sub.status}</StatusPill>
                    {parent && !parent.registered && <span className="text-micro text-pending">parent {parent.name ?? ''} is {parent.status}: the name does not resolve</span>}
                  </span>
                ) : audit.loading && !audit.data ? (
                  <Skeleton className="h-4 w-24" />
                ) : (
                  <span className="text-micro text-slashed">
                    {audit.error ? `not read: ${describeError(audit.error, 'fleet audit').detail}` : 'not returned by GET /fleet/audit'}
                  </span>
                ),
              ],
              !sub ? null : [
                'Expires',
                sub.expiresAt ? (
                  <span>
                    {utcFull(sub.expiresAt)}
                    {(() => {
                      const d = daysLeft(sub.expiresAt);
                      return d === null ? null : <span className={d < 0 ? 'text-slashed' : 'text-ink-3'}> · {d < 0 ? `expired ${-d} days ago` : `${d} days left`}</span>;
                    })()}
                    {parent?.expiresAt && parent.expiresAt !== sub.expiresAt ? <span className="text-ink-3"> · parent {parent.name} {utcFull(parent.expiresAt)}</span> : ''}
                  </span>
                ) : <span className="text-ink-3">no expiry returned</span>,
              ],
              sub?.latestOwner
                ? ['Owner', <ExtLink href={explorerUrl('sepolia-address', sub.latestOwner)} className="font-mono" title={`${sub.latestOwner} on Sepolia Etherscan`}>{shortHash(sub.latestOwner, 6, 4)}</ExtLink>]
                : null,
              typeof sub?.resolver === 'string'
                ? [
                    'Resolver',
                    <span>
                      <ExtLink href={explorerUrl('sepolia-address', sub.resolver)} className="font-mono" title={`${sub.resolver} on Sepolia Etherscan`}>{shortHash(sub.resolver, 6, 4)}</ExtLink>
                      {typeof sub.resolverIsOurs === 'boolean' && <span className={`ml-2 text-micro ${sub.resolverIsOurs ? 'text-ink-3' : 'text-pending'}`}>{sub.resolverIsOurs ? "Nyaya's resolver" : 'not the Nyaya resolver'}</span>}
                    </span>,
                  ]
                : null,
              fleetJuror?.erc8004AgentId ? ['ERC-8004 id', <span>agent #{fleetJuror.erc8004AgentId}</span>] : null,
              [
                'Record txs',
                txs.length ? (
                  <ul className="flex flex-col gap-1">
                    {txs.map(t => (
                      <li key={t.key} className="flex flex-wrap items-baseline justify-between gap-x-4">
                        <span className="font-sans text-micro text-ink-2">{ensTxLabel(t.key)}</span>
                        <TxLink hash={t.hash} chain="sepolia" />
                      </li>
                    ))}
                    {typeof recoveredAt === 'string' && !TX_HASH.test(recoveredAt) && !Number.isNaN(Date.parse(recoveredAt)) && (
                      <li className="font-sans text-micro text-ink-3">ens-recover ran {utcFull(recoveredAt)}</li>
                    )}
                  </ul>
                ) : fleet.loading && !fleet.data ? (
                  <Skeleton className="h-4 w-40" />
                ) : (
                  <span className="text-micro text-ink-3">{fleet.error ? 'fleet registry unavailable' : 'no Sepolia txs recorded for this juror'}</span>
                ),
              ],
            ]}
          />
        )}
        <p className="border-t border-line py-3 text-micro text-ink-3">
          Record values are not returned by this API; the ENS app reads them live from Sepolia. Each tx above is the write that set them.
        </p>
      </div>
    </Panel>
  );
}

/** Our names live on the ENSv2 Sepolia deployment the project was built on. The ENS app and explorer now show
 *  the ENSv2 public-beta deployment (started fresh on Oct 1, 2026), where these names were never registered, so
 *  they would wrongly read "doesn't exist" there. Links go to the contract that actually holds the records. */
export const ENS_ETH_REGISTRY = '0xBDC85dD5b15D7ecb354cd7cb6f2c50b4f2c4F0E2';
export const ENS_RESOLVER = '0xa8B68dE34484752B6BbA123d53A3445cB79b79a7';
export const ENS_RESOLVER_URL = `https://sepolia.etherscan.io/address/${ENS_RESOLVER}`;
export const ENS_DEPLOYMENT_NOTE =
  'Registered on the ENSv2 Sepolia deployment this project was built on (ETHRegistry 0xBDC8…F0E2) and read live from it. ' +
  'The ENS app and explorer now show the ENSv2 public beta, a fresh deployment from Oct 1, where these names do not exist.';
