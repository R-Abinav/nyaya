import { Fragment, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useChainConfigQ, useCourtCase, useFleet, useFleetAudit, useHealth, useJurorList, useNow, usePolled, type CaseJuror, type EvidenceCall, type LlmInfo, type CourtCaseDetail, type SettlementRow } from '../lib/court';
import { ApiError } from '../lib/api';
import { bpsToPct, countdown, evidenceUrl, explorerUrl } from '../lib/format';
import type { Case, CaseEra, FleetAudit, FleetResponse } from '../types';
import { CaseStatusPill, PreEventChip, RulingWord, courtCaseStage, stalledText } from './case-status';
import { EnsName } from './fleet';
import {
  AccountLink,
  DefList,
  ErrorState,
  ExtLink,
  Hbar,
  LABEL,
  Label,
  Pct,
  Skeleton,
  SlowNotice,
  StatusPill,
  TD,
  TH,
  TopicLink,
  TxLink,
  Utc,
} from './kit';

// ─── Timeline primitives ────────────────────────────────────────────────────

type StepState = 'done' | 'active' | 'future' | 'failed' | 'cancelled';

function Node({ state }: { state: StepState }) {
  const cls: Record<StepState, string> = {
    done: 'border-ink bg-ink',
    active: 'border-pending bg-canvas step-node-active',
    future: 'border-line-strong bg-canvas',
    failed: 'border-slashed bg-slashed/20',
    cancelled: 'border-neutral/60 bg-canvas',
  };
  return (
    <span className={`relative z-[1] flex h-4 w-4 items-center justify-center rounded-full border-2 ${cls[state]}`} aria-hidden>
      {state === 'active' && <span className="h-1.5 w-1.5 rounded-full bg-pending" />}
      {state === 'failed' && <span className="text-[9px] leading-none text-slashed">✕</span>}
    </span>
  );
}

function Step({ state, title, right, children, last = false }: { state: StepState; title: ReactNode; right?: ReactNode; children?: ReactNode; last?: boolean }) {
  const connector = state === 'done' ? 'border-solid border-line-strong' : 'border-dashed border-line-strong';
  const titleTone =
    state === 'done' ? 'text-ink' : state === 'active' ? 'text-pending' : state === 'failed' ? 'text-slashed' : state === 'cancelled' ? 'text-neutral line-through decoration-neutral/60' : 'text-ink-3';
  return (
    <li className="relative grid grid-cols-[16px_1fr] gap-x-5">
      <div className="flex flex-col items-center pt-1">
        <Node state={state} />
        {!last && <span className={`mt-1 w-0 flex-1 border-l ${connector}`} />}
      </div>
      <div className={`min-w-0 ${last ? 'pb-1' : 'pb-8'}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h4 className={`font-serif text-h3 ${titleTone}`}>{title}</h4>
          {right && <div className="flex items-center gap-3 text-micro text-ink-3">{right}</div>}
        </div>
        {children && <div className={`mt-2 ${state === 'cancelled' ? 'opacity-60' : ''}`}>{children}</div>}
      </div>
    </li>
  );
}

// ─── Helpers ────────────────────────────────────────────────────────────────

const ORDER = ['opened', 'investigating', 'committed', 'revealed', 'outcome', 'settled'] as const;

/** "decided with <model> via <provider>". When the provider is not the first configured one in the server's
 *  current chain (GET /health llm), a fallback answered, and the line says so. */
function LlmLine({ llm, primary }: { llm: LlmInfo; primary: string | undefined }) {
  const fallback = primary !== undefined && llm.provider !== primary;
  return (
    <>
      decided with <span className="font-mono text-ink-2">{llm.model}</span> via {llm.provider}
      {fallback && <span className="text-pending" title={`The server's juror LLM chain starts with ${primary}; this juror's answer came from ${llm.provider}, a fallback.`}> (fallback; primary is {primary})</span>}
    </>
  );
}

/** Lower-cased addresses (main + hot wallet) of jurors the fleet registry (GET /fleet) marks retired. */
function retiredAddresses(fleet: FleetResponse | undefined): Set<string> {
  const out = new Set<string>();
  for (const f of fleet?.jurors ?? []) {
    if (f.status !== 'retired') continue;
    out.add(f.address.toLowerCase());
    if (f.hotWallet) out.add(f.hotWallet.toLowerCase());
  }
  return out;
}

/** ENS name through EnsName (muted + "not resolving" while nyaya.eth is expired), else the account.
 *  A juror the registry marks retired is shown muted with a small "retired" badge (never struck through):
 *  its past on-chain record on this case is still real. link=false where the name already sits inside a link
 *  to the juror page (no nested anchors). */
function jurorName(j: { ensName?: string | null; address?: string; juror?: string }, audit: FleetAudit | undefined, link = true, retired?: Set<string>) {
  const addr = j.address ?? j.juror ?? '';
  const isRetired = !!addr && !!retired?.has(addr.toLowerCase());
  const name = j.ensName ? <EnsName name={j.ensName} audit={audit} link={link} className={`text-num ${isRetired ? 'text-ink-3' : 'text-ink'}`} /> : <AccountLink id={addr} />;
  if (!isRetired) return name;
  return (
    <span className="inline-flex items-center gap-2 text-ink-3">
      {name}
      <span title="Retired in the fleet registry (GET /fleet): takes no new cases" className="inline-flex h-5 items-center rounded border border-line px-1.5 font-mono text-[10px] uppercase tracking-wide text-ink-3">retired</span>
    </span>
  );
}

function Evidence({ cid }: { cid: string | undefined }) {
  if (!cid) return <span className="font-mono text-micro text-ink-3">no evidence CID</span>;
  const e = evidenceUrl(cid);
  return <ExtLink href={e.href} className="font-mono text-micro" title={cid}>{e.label}</ExtLink>;
}

/** " (402)" when the error text carries an HTTP status, so a failed payment reads e.g. "payment failed (402)". */
function paymentFailCode(error: string | undefined): string {
  const m = error?.match(/returned (\d{3})/);
  return m ? ` (${m[1]})` : '';
}

/** What a call cost on-chain: the tagged treasury withdrawal when one was made (withdrawTx present), else the
 *  settled x402 amount. Newer calls carry withdrawnTinybar '0' even when nothing was withdrawn, so the tx decides. */
const hasWithdrawal = (e: EvidenceCall) => !!e.withdrawTx && e.withdrawnTinybar != null;
const callSpend = (e: EvidenceCall) => BigInt((hasWithdrawal(e) ? e.withdrawnTinybar : e.costTinybar) ?? '0');

function EvidenceCalls({ juror, era, settlementRow }: { juror: CaseJuror; era: CaseEra | undefined; settlementRow: SettlementRow | undefined }) {
  if (juror.evidenceCalls.length === 0) {
    if (juror.declined) return null;
    if (era?.preEvent) {
      // The ETHOnline build did not record per-call evidence; the on-chain spend is the resolver's tagged withdrawal.
      const spend = settlementRow?.x402SpendTinybar;
      return (
        <p className="text-micro text-ink-3">
          Evidence calls not recorded by the ETHOnline build
          {spend && spend !== '0' ? <>; on-chain evidence withdrawal: <Hbar tinybar={spend} className="text-ink-2" /></> : spend === '0' ? '; on-chain evidence withdrawal: none' : '; no settlement row, so the on-chain evidence withdrawal is not shown here'}.
        </p>
      );
    }
    return <p className="text-micro text-ink-3">No paid evidence calls recorded.</p>;
  }
  return (
    <table className="mt-1 w-full border-collapse text-left">
      <tbody>
        {juror.evidenceCalls.map((c, i) => (
          <tr key={i} className="border-t border-line first:border-t-0">
            <td className="py-1.5 pr-4 font-mono text-num text-ink-2">{c.tool}</td>
            <td className="w-44 py-1.5 pr-4 text-right">
              {hasWithdrawal(c) ? (
                <span className="text-micro text-ink-3" title="Tagged treasury withdrawal on NyayaResolver for this call">
                  withdrawn <Hbar tinybar={c.withdrawnTinybar} decimals={8} className="text-ink-2" />
                  {' · '}<TxLink hash={c.withdrawTx} label="tx" />
                </span>
              ) : (
                <Hbar tinybar={c.costTinybar} decimals={8} />
              )}
            </td>
            <td className="w-36 py-1.5 pr-4">{c.txId ? <TxLink hash={c.txId} label="x402 tx" /> : <span className="font-mono text-micro text-ink-3">no x402 tx</span>}</td>
            <td className="w-48 py-1.5 text-right">
              {c.ok ? <span className="font-mono text-micro text-ink-3">ok</span> : <span className="font-mono text-micro text-slashed" title={c.error}>{c.txId ? '✕ failed' : `✕ payment failed${paymentFailCode(c.error)}`}{c.error ? `: ${c.error}` : ''}</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ─── Settlement table ───────────────────────────────────────────────────────

function SettlementTable({ rows, cancelled, era, audit, retired }: { rows: SettlementRow[]; cancelled: boolean; era: CaseEra | undefined; audit: FleetAudit | undefined; retired: Set<string> }) {
  const preEvent = era?.preEvent === true;
  const sum = (k: keyof SettlementRow) => rows.reduce((a, r) => a + BigInt(r[k] as string), 0n).toString();
  return (
    <div className="overflow-hidden rounded-md border border-line bg-surface">
      <div className="flex items-center justify-between border-b border-line px-6 py-3.5">
        <h3 className="font-serif text-h3 text-ink">Settlement</h3>
        <span className="text-micro text-ink-3">from JurorSettled and Skimmed events on NyayaResolver</span>
      </div>
      <table className="w-full border-collapse text-left">
        <thead>
          <tr>
            <th className={TH}>Juror</th>
            <th className={`${TH} text-center`}>Result</th>
            <th className={`${TH} text-right`}>Stake</th>
            <th className={`${TH} text-right`}>{preEvent ? <span title={era?.note}>Evidence spend*</span> : 'x402 spend'}</th>
            <th className={`${TH} text-right`}>Reward</th>
            <th className={`${TH} text-right`}>Slashed</th>
            <th className={`${TH} text-right`}>Net / return</th>
            <th className={`${TH} text-right`}>Share skim</th>
            <th className={TH}>Tx</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(r => {
            const slashed = r.result === 'incorrect' || r.result === 'unrevealed';
            const refunded = r.result === 'cancelled' || cancelled;
            return (
              <tr key={r.juror} className={`transition-colors hover:bg-raised ${slashed ? 'shadow-[inset_2px_0_0_rgb(var(--slashed))]' : ''}`}>
                <td className={TD}>{jurorName(r, audit, true, retired)}</td>
                <td className={`${TD} text-center`}>
                  {slashed ? (
                    <StatusPill tone="slashed">Slashed{r.result === 'unrevealed' ? ' · no reveal' : ''}</StatusPill>
                  ) : refunded ? (
                    <StatusPill tone="neutral">Refunded</StatusPill>
                  ) : r.result === 'correct' ? (
                    <StatusPill tone="accent" glyph="✓">Correct</StatusPill>
                  ) : (
                    <StatusPill tone="neutral" glyph="◌">{(r.result ?? 'unknown').replace('_', ' ')}</StatusPill>
                  )}
                </td>
                <td className={`${TD} text-right`}><Hbar tinybar={r.stakeTinybar} /></td>
                <td className={`${TD} text-right`}><Hbar tinybar={r.x402SpendTinybar} /></td>
                <td className={`${TD} text-right`}><Hbar tinybar={r.rewardTinybar} /></td>
                <td className={`${TD} text-right`}>{r.slashedTinybar === '0' ? <Hbar tinybar="0" className="text-ink-3" /> : <Hbar tinybar={`-${r.slashedTinybar}`} signed />}</td>
                <td className={`${TD} text-right`}>
                  <div className="flex flex-col items-end leading-5">
                    <Hbar tinybar={r.netTinybar} signed />
                    <Pct bps={r.returnBps} className="text-micro" />
                  </div>
                </td>
                <td className={`${TD} text-right`}><Hbar tinybar={r.shareSkimTinybar} /></td>
                <td className={TD}><TxLink hash={r.settleTx} /></td>
              </tr>
            );
          })}
          <tr className="font-medium">
            <td className="border-t border-line-strong px-4 py-3 text-ui text-ink-2" colSpan={2}>Total</td>
            <td className="border-t border-line-strong px-4 py-3 text-right"><Hbar tinybar={sum('stakeTinybar')} /></td>
            <td className="border-t border-line-strong px-4 py-3 text-right"><Hbar tinybar={sum('x402SpendTinybar')} /></td>
            <td className="border-t border-line-strong px-4 py-3 text-right"><Hbar tinybar={sum('rewardTinybar')} /></td>
            <td className="border-t border-line-strong px-4 py-3 text-right"><Hbar tinybar={sum('slashedTinybar')} /></td>
            <td className="border-t border-line-strong px-4 py-3 text-right"><Hbar tinybar={sum('netTinybar')} signed /></td>
            <td className="border-t border-line-strong px-4 py-3 text-right"><Hbar tinybar={sum('shareSkimTinybar')} /></td>
            <td className="border-t border-line-strong px-4 py-3" />
          </tr>
        </tbody>
      </table>
      <p className="border-t border-line px-6 py-3 text-micro text-ink-3">
        Payout is stake-weighted parimutuel: correct jurors split the pool in proportion to stake; wrong or unrevealed jurors lose their stake.
        Return = net over capital (stake plus {preEvent ? 'evidence' : 'x402'} spend).
      </p>
      {!preEvent && (
        <p className="border-t border-line px-6 py-3 text-micro text-ink-3">
          x402 spend = juror treasury withdrawals tagged to this case (on-chain); a withdrawal counts even if the evidence call then failed.
        </p>
      )}
      {preEvent && (
        <p className="border-t border-line px-6 py-3 text-micro text-ink-3">
          <span className="text-ink-2">* {era?.label ?? 'Pre-event case'}.</span> {era?.note ?? 'Opened before the Agentic Markets build.'}
        </p>
      )}
    </div>
  );
}

// ─── Page ───────────────────────────────────────────────────────────────────

function CaseSkeleton({ slow }: { slow: boolean }) {
  return (
    <div className="flex flex-col gap-6">
      <Skeleton className="h-4 w-20" />
      <Skeleton className="h-8 w-3/4" />
      <Skeleton className="h-4 w-1/2" />
      <div className="grid grid-cols-12 gap-6">
        <div className="col-span-8 flex flex-col gap-6 rounded-md border border-line bg-surface p-6">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="flex gap-5"><Skeleton className="h-4 w-4 rounded-full" /><div className="flex-1"><Skeleton className="h-5 w-40" /><Skeleton className="mt-2 h-3 w-2/3" /></div></div>
          ))}
        </div>
        <div className="col-span-4 rounded-md border border-line bg-surface p-6"><Skeleton className="h-16 w-full" /></div>
      </div>
      {slow && <SlowNotice source="NyayaResolver events (one eth_getLogs over the case window)" />}
    </div>
  );
}

/** Case ids on NyayaResolver are positive integers. Anything else is rejected before any request. */
const CASE_ID_RE = /^[1-9]\d*$/;

export function CaseDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const validId = CASE_ID_RE.test(id);
  const q = useCourtCase(validId ? id : '');
  const now = useNow(1000);

  if (!validId) {
    return (
      <div>
        <Link to="/cases" className="mb-6 inline-flex items-center gap-1.5 text-ui text-ink-3 transition-colors hover:text-ink">
          <span aria-hidden>←</span> Cases
        </Link>
        <div role="alert" className="rounded-md border border-line bg-surface px-6 py-5">
          <p className="font-serif text-h3 text-ink">“{id}” is not a valid case id</p>
          <p className="mt-1 text-body text-ink-2">
            Case ids on NyayaResolver are whole numbers starting at 1, as in /cases/1. <Link to="/cases" className="link-ext">See every case</Link>.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <Link to="/cases" className="mb-6 inline-flex items-center gap-1.5 text-ui text-ink-3 transition-colors hover:text-ink">
        <span aria-hidden>←</span> Cases
      </Link>
      {q.loading && !q.data ? (
        <CaseSkeleton slow={q.slow} />
      ) : !q.data && q.error instanceof ApiError && q.error.status === 404 ? (
        <CaseNotFound id={id} code={q.error.code} />
      ) : !q.data ? (
        <ErrorState error={q.error} what={`case #${id}`} onRetry={q.reload} />
      ) : (
        <>
          {q.error && <ErrorState compact className="mb-4" error={q.error} what="a fresh read (showing the last good one)" onRetry={q.reload} />}
          <CaseView c={q.data} now={now} />
        </>
      )}
    </div>
  );
}

/** A 404 from /court/cases/:id: say plainly the id is not on the resolver, with the live case count. No retry:
 *  retrying a case id that does not exist cannot help. */
function CaseNotFound({ id, code }: { id: string; code: string }) {
  const list = usePolled<Case[]>('/cases');
  const n = list.data?.length;
  return (
    <div role="alert" className="rounded-md border border-line bg-surface px-6 py-5">
      <p className="font-serif text-h3 text-ink">
        Case #{id} doesn't exist on NyayaResolver{n !== undefined ? ` (${n} case${n === 1 ? '' : 's'} so far)` : ''}
      </p>
      <p className="mt-1 text-body text-ink-2">
        {n !== undefined ? (
          <>{n > 0 ? `Case ids run from #1 to #${n}. ` : 'No case has been opened yet. '}<Link to="/cases" className="link-ext">See every case</Link>.</>
        ) : list.error ? (
          <>The case count couldn't be read either. <Link to="/cases" className="link-ext">See every case</Link>.</>
        ) : (
          'Reading the case count from NyayaResolver…'
        )}
      </p>
      <p className="mt-3 font-mono text-micro text-ink-3">API answered 404 {code}</p>
    </div>
  );
}

function CaseView({ c, now }: { c: CourtCaseDetail; now: number }) {
  const [raw, setRaw] = useState(false);
  const audit = useFleetAudit().data;
  const retired = retiredAddresses(useFleet().data);
  // First configured provider in the server's current juror LLM chain (GET /health), to flag a fallback answer.
  const primaryLlm = useHealth().data?.llm?.find(p => p.configured)?.provider;
  const stage = courtCaseStage(c, now);
  const stalled = stage === 'stalled';
  const preEvent = c.era?.preEvent === true;
  const settlementRowFor = (addr: string) => c.settlement?.find(r => r.juror.toLowerCase() === addr.toLowerCase());
  const settledSpend = (c.settlement ?? []).reduce((a, r) => a + BigInt(r.x402SpendTinybar || '0'), 0n);
  const jurorsQ = useJurorList();
  const resolverAddr = useChainConfigQ().data?.contracts.NyayaResolver ?? null;
  const cancelled = c.status === 'cancelled';
  const commitMs = new Date(c.schedule.commitDeadline).getTime() - now;
  const resolveMs = new Date(c.schedule.resolutionTime).getTime() - now;

  // How far the case got (from data, so a cancelled case still shows what happened before the cancel).
  const reached = cancelled
    ? c.outcome ? 4 : c.jurors.some(j => j.revealed) ? 3 : c.jurors.some(j => j.committed) ? 2 : c.jurors.some(j => j.evidenceCalls.length || j.declined) ? 1 : 0
    : ORDER.indexOf(c.status as (typeof ORDER)[number]);

  const stepState = (i: number): StepState => {
    if (cancelled) return i <= reached ? 'done' : 'cancelled';
    if (i < reached) return 'done';
    if (i === reached) return i === 5 ? 'done' : i === 0 ? 'done' : 'active';
    if (i === reached + 1 && reached === 0) return 'active';
    return 'future';
  };

  const committed = c.jurors.filter(j => j.committed);
  const revealed = c.jurors.filter(j => j.revealed);
  // The reveal window closes at the resolution time. After that, a committed juror with no reveal did not
  // reveal (slashed once the case settles), it is no longer "hidden until reveal".
  const revealClosed = resolveMs <= 0;
  const settled = c.status === 'settled';
  const noReveal = (j: CaseJuror) => j.committed && !j.revealed && revealClosed && !cancelled;
  const investigators = c.jurors.filter(j => j.evidenceCalls.length > 0 || j.declined);
  const totalSpend = c.jurors.reduce((a, j) => a + j.evidenceCalls.reduce((s, e) => s + callSpend(e), 0n), 0n);
  const questionMissing = !c.question;
  // The resolver says an outcome exists (status outcome/settled) but the API returned no OutcomeSubmitted data.
  // Show that plainly, never as "pending", so the status badge and the outcome panel cannot contradict.
  const outcomeMissing = !c.outcome && (c.status === 'outcome' || c.status === 'settled');
  const backendErrors = Object.entries(c as unknown as Record<string, unknown>)
    .filter(([k, v]) => /error$/i.test(k) && typeof v === 'string' && v)
    .map(([k, v]) => `${k}: ${v as string}`);
  const outcomeMissingText = `NyayaResolver marks this case ${c.status}, but the API returned no OutcomeSubmitted event for it, so the reported outcome and its submit tx are not available here.${backendErrors.length ? ` Backend: ${backendErrors.join('; ')}` : ''}`;
  // Detected from data, never from the case id: no resolution params and an outcome evidence file that is the
  // same CID a juror revealed means the outcome was not produced by a separate re-checkable resolution run.
  const outcomeCid = c.outcome?.evidenceCid;
  const outcomeReusesJurorEvidence = !c.params && !!outcomeCid && c.jurors.some(j => j.evidenceCid === outcomeCid);
  const registry = jurorsQ.data?.jurors ?? [];
  const jurorPageId = (addr: string) => registry.find(r => r.address.toLowerCase() === addr.toLowerCase())?.id;

  return (
    <div className="flex flex-col gap-8">
      <header>
        <div className="flex flex-wrap items-start justify-between gap-6">
          <h2 className={`max-w-[48ch] font-serif text-h2 ${questionMissing ? 'text-ink-2' : 'text-ink'} ${cancelled ? 'text-ink-2' : ''}`}>
            {c.question ?? `Case #${c.caseId}`}
          </h2>
          <div className="flex shrink-0 items-center gap-2">
            <PreEventChip era={c.era} />
            <CaseStatusPill status={stalled ? 'stalled' : stage === 'awaiting_settlement' || stage === 'awaiting_outcome' ? stage : c.status} />
          </div>
        </div>
        {stalled && (
          <p role="status" className="mt-3 flex items-start gap-2 rounded border border-pending/50 bg-pending/[0.06] px-3 py-2 text-micro text-pending">
            <span aria-hidden>◌</span>
            <span>Stalled. {stalledText(c.schedule.resolutionTime, c.era, now)}</span>
          </p>
        )}
        {questionMissing && (
          <p className="mt-2 text-micro text-ink-3">The CaseOpened event for this case was not found in the scanned event window, so its question text is not shown. Its on-chain state below is live.</p>
        )}
        <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-micro text-ink-3">
          <span className="font-mono text-ink-2">case #{c.caseId}</span>
          {c.caseType && <span className="font-mono">{c.caseType}</span>}
          <span>opened by <AccountLink id={c.opener} /></span>
          <span>bounty <Hbar tinybar={c.bountyTinybar} className="text-ink-2" /> from {c.bountySource === 'court' ? 'the Court' : "the opener's wallet (opened directly on the Resolver, not a Court case)"}</span>
          <span>open tx <TxLink hash={c.openTx} /></span>
          {c.hcs.verdictTopic ? <span>verdict log <TopicLink topicId={c.hcs.verdictTopic} /></span> : <span>verdict log: HCS topic not configured on this server</span>}
          <button type="button" onClick={() => setRaw(r => !r)} className="ml-auto underline decoration-dotted underline-offset-2 hover:text-ink">{raw ? 'Hide raw JSON' : 'Raw JSON'}</button>
        </p>
        {raw && (
          <pre className="scroll-thin mt-3 max-h-80 overflow-auto rounded-md border border-line bg-canvas p-4 font-mono text-[12px] leading-5 text-ink-2">{JSON.stringify(c, null, 2)}</pre>
        )}
      </header>

      {cancelled && (
        <div className="flex flex-wrap items-center gap-4 rounded-md border border-neutral/40 bg-neutral/[0.06] px-6 py-4">
          <StatusPill tone="neutral">Cancelled</StatusPill>
          <p className="text-body text-ink-2">No outcome was reported within the grace period, so the case was cancelled and every committed stake was refunded in full. Nobody was slashed.</p>
          {c.cancelTx && <span className="ml-auto text-micro text-ink-3">cancel tx <TxLink hash={c.cancelTx} /></span>}
        </div>
      )}

      <div className="grid grid-cols-12 gap-6">
        <section className="col-span-12 rounded-md border border-line bg-surface p-6 lg:col-span-8">
          <p className={`${LABEL} mb-6`}>Timeline</p>
          <ol>
            <Step state={stepState(0)} title="Opened" right={<TxLink hash={c.openTx} />}>
              <p className="text-body text-ink-2">
                {c.payment ? (
                  <>Paid <Hbar tinybar={c.payment.amountTinybar} className="text-ink" /> by <AccountLink id={c.payment.payer} /> over x402 (<TxLink hash={c.payment.txId} label="payment tx" />). </>
                ) : (
                  <>Opened directly on NyayaResolver by <AccountLink id={c.opener} />. </>
                )}
                Bounty <Hbar tinybar={c.bountyTinybar} className="text-ink" /> funded by {c.bountySource === 'court' ? 'the Court' : 'the opener\'s wallet'}.
              </p>
            </Step>

            <Step
              state={stepState(1)}
              title="Jurors investigate"
              right={
                investigators.length > 0 ? (
                  <span title="Per call: the tagged treasury withdrawal when one was made, else the settled x402 amount">x402 spend <Hbar tinybar={totalSpend} decimals={8} /></span>
                ) : preEvent && c.settlement?.length ? (
                  <span title={c.era?.note}>on-chain evidence withdrawals <Hbar tinybar={settledSpend} /></span>
                ) : undefined
              }
            >
              {preEvent && c.era?.note && (
                <p className="mb-3 rounded border border-line bg-canvas px-3 py-2 text-micro text-ink-3">
                  <span className="text-ink-2">{c.era.label}.</span> {c.era.note}
                </p>
              )}
              {c.jurors.length === 0 ? (
                <p className="text-micro text-ink-3">
                  {commitMs > 0 ? `No juror has bought evidence yet. Commit window closes in ${countdown(commitMs)}.` : 'No juror activity was recorded for this case.'}
                </p>
              ) : (
                <div className="flex flex-col gap-4">
                  {c.jurors.map(j => (
                    <div key={j.address} className="rounded border border-line px-4 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        {jurorPageId(j.address) ? <Link to={`/jurors/${jurorPageId(j.address)}`} className="hover:underline">{jurorName(j, audit, false, retired)}</Link> : jurorName(j, audit, true, retired)}
                        {j.llm && <span className="text-micro text-ink-3"><LlmLine llm={j.llm} primary={primaryLlm} /></span>}
                      </div>
                      {j.declined && <p className="mt-1 text-micro text-pending">◌ declined to rule: {j.declined.reason}</p>}
                      <EvidenceCalls juror={j} era={c.era} settlementRow={settlementRowFor(j.address)} />
                    </div>
                  ))}
                </div>
              )}
            </Step>

            <Step
              state={stepState(2)}
              title="Committed, verdicts hidden"
              right={<span>commit deadline <Utc value={c.schedule.commitDeadline} /></span>}
            >
              {committed.length === 0 ? (
                <p className="text-micro text-ink-3">{commitMs > 0 ? `Commit window open for ${countdown(commitMs)}.` : 'No commitments.'}</p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {committed.map(j => (
                    <li key={j.address} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-6">
                      {jurorName(j, audit, true, retired)}
                      <span className="text-micro text-ink-3">stake <Hbar tinybar={j.stakeTinybar} className="text-ink-2" /></span>
                      {j.revealed ? (
                        <span className="font-mono text-micro text-ink-3">revealed below</span>
                      ) : noReveal(j) ? (
                        <span className={`font-mono text-micro ${settled ? 'text-slashed' : 'text-ink-3'}`} title="The reveal window closed at the resolution time without a reveal from this juror.">
                          {settled ? '✕ did not reveal · slashed' : '○ did not reveal'}
                        </span>
                      ) : cancelled ? (
                        <span className="font-mono text-micro text-ink-3">not revealed · refunded</span>
                      ) : (
                        <span className="font-mono text-micro text-pending">◐ hidden until reveal</span>
                      )}
                      <TxLink hash={j.commitTx} label="commit tx" />
                    </li>
                  ))}
                </ul>
              )}
            </Step>

            <Step state={stepState(3)} title="Revealed" right={revealed.length > 0 ? <span>{revealed.length} of {committed.length} revealed</span> : undefined}>
              {revealed.length > 0 && committed.some(noReveal) && (
                <p className="mb-2 text-micro text-ink-3">
                  The reveal window closed at the resolution time. {committed.filter(noReveal).length} committed juror{committed.filter(noReveal).length === 1 ? '' : 's'} did not reveal
                  {settled ? ', so that stake was slashed at settlement.' : '. If the case settles, an unrevealed stake is slashed; if it is cancelled instead, every stake is refunded.'}
                </p>
              )}
              {revealed.length === 0 ? (
                <p className="text-micro text-ink-3">{committed.length > 0 ? (resolveMs <= 0 ? `The reveal window closed at the resolution time; none of the ${committed.length} committed juror${committed.length === 1 ? '' : 's'} revealed.` : 'Waiting for committed jurors to reveal.') : resolveMs <= 0 ? 'No commitments, so nothing was revealed.' : 'Nothing to reveal yet.'}</p>
              ) : (
                <ul className="flex flex-col divide-y divide-line">
                  {revealed.map(j => (
                    <li key={j.address} className="py-2 first:pt-0">
                      <div className="grid grid-cols-[1fr_64px_96px_120px_auto] items-center gap-4">
                        {jurorName(j, audit, true, retired)}
                        <RulingWord ruling={j.ruling} />
                        <span className="text-micro text-ink-3">conf <span className="font-mono text-ink-2">{j.confidenceBps !== undefined ? bpsToPct(j.confidenceBps) : '—'}</span></span>
                        <span className="text-right text-micro text-ink-3">stake <Hbar tinybar={j.stakeTinybar} className="text-ink-2" /></span>
                        <TxLink hash={j.revealTx} label="reveal tx" />
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-4 text-micro text-ink-3">
                        <span>evidence <Evidence cid={j.evidenceCid} /></span>
                        {j.llm && <span><LlmLine llm={j.llm} primary={primaryLlm} /></span>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Step>

            <Step state={c.consensus ? 'done' : stepState(3) === 'cancelled' ? 'cancelled' : 'future'} title="Fast consensus answer">
              {c.consensus ? (
                <p className="text-body text-ink-2">
                  {c.consensus.ruling === 'tie' ? (
                    <>Tie between {c.consensus.tiedRulings.map((r, i) => <Fragment key={r}>{i > 0 && ' and '}<RulingWord ruling={r} /></Fragment>)}: equal revealed stake on each side, so there is no stake-weighted answer. Each side carries {bpsToPct(c.consensus.stakeWeight)} of revealed stake.</>
                  ) : (
                    <><RulingWord ruling={c.consensus.ruling} /> with {c.consensus.confidenceBps != null ? `${bpsToPct(c.consensus.confidenceBps)} stake-weighted confidence` : 'no confidence figure reported'}, carrying {bpsToPct(c.consensus.stakeWeight)} of revealed stake.</>
                  )}{' '}
                  Available as soon as jurors reveal, before the outcome is in.
                </p>
              ) : (
                <p className="text-micro text-ink-3">Computed from on-chain Revealed events once at least one juror reveals.</p>
              )}
            </Step>

            <Step
              state={c.outcome || outcomeMissing ? 'done' : cancelled ? 'cancelled' : reached >= 3 ? 'active' : 'future'}
              title="Outcome, operator-reported"
              right={<span>resolves <Utc value={c.schedule.resolutionTime} /></span>}
            >
              {c.outcome ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <RulingWord ruling={c.outcome.ruling} />
                  <span className="text-micro text-ink-3">{c.outcome.label}</span>
                  <TxLink hash={c.outcome.submitTx} label="submitOutcome tx" />
                  {c.outcome.evidenceCid && <Evidence cid={c.outcome.evidenceCid} />}
                  {outcomeReusesJurorEvidence && (
                    <p className="mt-2 w-full rounded border border-line bg-canvas px-3 py-2 text-micro text-ink-3">
                      Outcome evidence file is the same as the juror's evidence file
                      {preEvent ? '; this was an ETHOnline payout test case.' : ', and the case has no resolution params, so the outcome cannot be re-checked by a public script.'}
                    </p>
                  )}
                </div>
              ) : outcomeMissing ? (
                <p className="text-micro text-pending">Outcome not available. {outcomeMissingText}</p>
              ) : (
                <p className="text-micro text-ink-3">
                  {cancelled ? 'No outcome was reported.' : stalled ? <span className="text-pending">{stalledText(c.schedule.resolutionTime, c.era, now)}</span> : resolveMs > 0 ? `Resolution time in ${countdown(resolveMs)}. The operator then runs the public resolution script and submits its answer.` : 'Waiting for the operator to submit the public resolution script\'s answer.'}
                </p>
              )}
            </Step>

            <Step state={c.status === 'settled' ? 'done' : cancelled ? 'cancelled' : c.outcome ? 'active' : 'future'} title="Settled" last>
              {c.settlement ? <p className="text-micro text-ink-3">See the settlement table below.</p> : <p className="text-micro text-ink-3">{cancelled ? 'Stakes refunded instead of settled.' : 'Pays out after the outcome is submitted.'}</p>}
            </Step>
          </ol>
        </section>

        <aside className="col-span-12 flex flex-col gap-6 lg:col-span-4">
          <div className="rounded-md border border-line bg-surface p-6">
            <Label>Consensus (fast)</Label>
            {c.consensus ? (
              <>
                {c.consensus.ruling === 'tie' ? (
                  <>
                    <p className="mt-2 font-mono text-stat-xl text-ink">TIE</p>
                    <p className="mt-1 text-micro text-ink-3">between {c.consensus.tiedRulings.map(r => r.toUpperCase()).join(' and ')}, {bpsToPct(c.consensus.stakeWeight)} of revealed stake each, from Revealed events. No confidence figure for a tie.</p>
                  </>
                ) : (
                  <>
                    <p className="mt-2 flex items-baseline gap-3 font-mono text-stat-xl text-ink">
                      <span className="uppercase">{c.consensus.ruling}</span>
                      {c.consensus.confidenceBps != null && <span className="text-stat text-ink-2">{bpsToPct(c.consensus.confidenceBps)}</span>}
                    </p>
                    <p className="mt-1 text-micro text-ink-3">stake-weighted, {bpsToPct(c.consensus.stakeWeight)} of revealed stake, from Revealed events</p>
                  </>
                )}
              </>
            ) : (
              <p className="mt-2 text-body text-ink-3">{cancelled ? 'No reveals before the cancel.' : 'No reveals yet.'}</p>
            )}
          </div>

          <div className={`rounded-md border p-6 ${c.outcome ? 'border-line bg-surface' : cancelled ? 'border-neutral/40 bg-surface' : outcomeMissing ? 'border-slashed/40 bg-surface' : 'border-pending/40 bg-surface'}`}>
            <Label>Outcome</Label>
            {c.outcome ? (
              <>
                <p className="mt-2 font-mono text-stat-xl uppercase text-ink">{c.outcome.ruling}</p>
                <p className="mt-1 text-micro text-ink-3">{c.outcome.label}</p>
                {outcomeReusesJurorEvidence && <p className="mt-2 text-micro text-ink-3">No resolution params; outcome evidence is the juror's own file (see timeline).</p>}
              </>
            ) : cancelled ? (
              <p className="mt-2 text-body text-neutral">None. Case cancelled.</p>
            ) : outcomeMissing ? (
              <>
                <p className="mt-2"><StatusPill tone="slashed" glyph="✕">Not available</StatusPill></p>
                <p className="mt-2 text-micro text-ink-3">{outcomeMissingText}</p>
                {resolverAddr && <p className="mt-2 text-micro"><ExtLink href={explorerUrl('contract', resolverAddr)}>NyayaResolver events on HashScan</ExtLink></p>}
              </>
            ) : stalled ? (
              <>
                <p className="mt-2"><CaseStatusPill status="stalled" /></p>
                <p className="mt-2 text-micro text-ink-3">{stalledText(c.schedule.resolutionTime, c.era, now)}</p>
              </>
            ) : (
              <>
                <p className="mt-2"><StatusPill tone="pending">Pending</StatusPill></p>
                <p className="mt-2 text-micro text-ink-3">Operator-reported via public resolution script{resolveMs > 0 ? `, after ${new Date(c.schedule.resolutionTime).toUTCString().replace('GMT', 'UTC')}` : ''}.</p>
              </>
            )}
          </div>

          <div className="rounded-md border border-line bg-surface">
            <p className={`${LABEL} border-b border-line px-6 py-3`}>Jurors on this case ({c.jurors.length})</p>
            {c.jurors.length === 0 ? (
              <p className="px-6 py-4 text-micro text-ink-3">None yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {c.jurors.map(j => {
                  const s = c.settlement?.find(r => r.juror.toLowerCase() === j.address.toLowerCase());
                  const pid = jurorPageId(j.address);
                  return (
                    <li key={j.address} className="flex items-center justify-between gap-3 px-6 py-3">
                      {pid ? <Link to={`/jurors/${pid}`} className="hover:underline">{jurorName(j, audit, false, retired)}</Link> : jurorName(j, audit, true, retired)}
                      {s ? <Pct bps={s.returnBps} className="text-num" /> : j.revealed ? <RulingWord ruling={j.ruling} className="text-micro" /> : noReveal(j) ? <span className={`font-mono text-micro ${settled ? 'text-slashed' : 'text-ink-3'}`}>{settled ? '✕ no reveal' : '○ did not reveal'}</span> : j.committed ? <span className="font-mono text-micro text-pending">◐ hidden</span> : j.declined ? <span className="font-mono text-micro text-ink-3">declined</span> : <span className="font-mono text-micro text-ink-3">investigating</span>}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="rounded-md border border-line bg-surface px-6 py-2">
            <DefList
              labelWidth="w-28"
              rows={[
                ['Commit by', <Utc value={c.schedule.commitDeadline} />],
                ['Resolves', <Utc value={c.schedule.resolutionTime} />],
                ['Params', c.params ? <code className="text-micro text-ink-2">{JSON.stringify(c.params)}</code> : <span className="text-ink-3">none</span>],
                ['Ledger topic', c.hcs.ledgerTopic ? <TopicLink topicId={c.hcs.ledgerTopic} /> : <span className="text-ink-3">not configured</span>],
              ]}
            />
          </div>
        </aside>
      </div>

      {c.settlement && c.settlement.length > 0 && <SettlementTable rows={c.settlement} cancelled={cancelled} era={c.era} audit={audit} retired={retired} />}
      {c.status === 'settled' && !c.settlement && (
        <div className="rounded-md border border-line bg-surface px-6 py-5">
          <p className="font-serif text-h3 text-ink">Settled, but the per-juror rows are not in the scanned window</p>
          <p className="mt-1 text-body text-ink-2">
            The resolver marks this case settled. Its JurorSettled events are older than the block window the API scans, so the per-juror table cannot be shown here. Verify the opener's history on <ExtLink href={explorerUrl('account', c.opener)}>HashScan</ExtLink>.
          </p>
        </div>
      )}
    </div>
  );
}
