import { Link } from 'react-router-dom';
import { useChainCases, useChainConfigQ, useCourtLedger, useFleet, useFleetAudit, useHealth, useJurorList, useNow, runnerErrorIsStale, runnerErrorText, type LedgerEntry, type LedgerResponse } from '../lib/court';
import { ensExpiredText, ensParentState } from './fleet';
import { chainCaseStage } from './case-status';
import { explorerUrl, timeAgo } from '../lib/format';
import { ExtLink, Hbar, LiveDot, StatTile, TopicLink } from './kit';
import { LiveActivityPanel } from './live-activity-panel';

/** The ENS parent, derived from the jurors' own ENS names as /jurors returns them (e.g. juror-a.<parent>).
 *  null if they disagree or none has a subname. */
function ensParentOf(names: Array<string | null | undefined>): string | null {
  const parents = new Set(names.filter((n): n is string => !!n && n.split('.').length > 2).map(n => n.slice(n.indexOf('.') + 1)));
  return parents.size === 1 ? [...parents][0] : null;
}

function RunnerStatus() {
  const health = useHealth();
  const now = useNow(5000);
  if (health.loading && !health.data) return <span className="font-mono text-micro text-ink-3">checking the case runner…</span>;
  if (!health.data) return <LiveDot state="offline">API unreachable</LiveDot>;
  const r = health.data.runner;
  // runner.lastError is {scope, message, at}; it stays set after the runner recovers, so an old one is shown
  // muted as history, never as a reason for "Degraded".
  const lastErr = runnerErrorText(r.lastError);
  const lastErrAt = r.lastError && typeof r.lastError === 'object' ? r.lastError.at : undefined;
  const lastErrStale = runnerErrorIsStale(r.lastError, r.lastTickAt, now);
  const lastErrLine = lastErr ? (
    <span className={`max-w-[44ch] truncate text-right font-mono text-micro ${lastErrStale ? 'text-ink-3' : 'text-pending'}`} title={lastErr}>
      {lastErrStale ? 'earlier runner error' : 'runner error'}{lastErrAt ? ` ${timeAgo(lastErrAt, now)}` : ''}: {lastErr}
    </span>
  ) : null;
  // /health answers ok:false when a part of the stack is down or unconfigured: never show a green LIVE then.
  if (!health.data.ok) {
    const reasons: string[] = [];
    const court = health.data.court;
    if (court && 'error' in court) reasons.push(court.error);
    if (!health.data.topics?.ledger) reasons.push('HCS ledger topic not configured');
    if (!health.data.topics?.verdicts) reasons.push('HCS verdict topic not configured');
    if (!r.running) reasons.push(`runner: ${r.error ?? 'not running'}`);
    if (lastErr && !lastErrStale) reasons.push(`runner error: ${lastErr}`);
    const reason = reasons.length ? reasons.join(' · ') : '/health returned ok: false with no reason';
    return (
      <span className="flex max-w-[44ch] flex-col items-end gap-1 text-right" title={reason}>
        <span className="flex items-center gap-3">
          <LiveDot state="stale">Degraded</LiveDot>
          {r.running && <span className="font-mono text-micro text-ink-3">{r.lastTickAt ? `runner tick ${timeAgo(r.lastTickAt, now)}` : 'runner polling'}</span>}
        </span>
        <span className="font-mono text-micro text-pending">{reason}</span>
        {lastErrStale && lastErrLine}
      </span>
    );
  }
  if (r.running) {
    return (
      <span className="flex flex-col items-end gap-1">
        <span className="flex items-center gap-3">
          <LiveDot state="live" />
          <span className="font-mono text-micro text-ink-3">{r.lastTickAt ? `runner tick ${timeAgo(r.lastTickAt, now)}` : 'runner polling'}</span>
        </span>
        {lastErrLine}
      </span>
    );
  }
  return (
    <span className="flex items-center gap-3" title={r.error}>
      <LiveDot state="offline">Runner offline</LiveDot>
      <span className="font-mono text-micro text-ink-3">{r.error ?? 'not running'}</span>
    </span>
  );
}

const STEPS: Array<[string, string, string]> = [
  ['Quote', 'Ask a question. The Court screens it and prices it from its live balance. Free.', '/hire'],
  ['Pay over x402', 'An agent pays the fee on Hedera testnet; a person can open the case from a wallet.', '/hire'],
  ['Jurors buy evidence', 'Each juror pays per evidence call over x402 and records every call.', '/cases'],
  ['Commit, then reveal', 'Verdicts are committed hidden with a stake sized to confidence, then revealed.', '/cases'],
  ['Outcome and settlement', 'The operator reports the outcome, checked by a public resolution script anyone can re-run. Correct jurors split the pool; wrong ones are slashed.', '/ledger'],
];

function CostBreakdown({ totals: t, entries }: { totals: LedgerResponse['totals']; entries: LedgerEntry[] }) {
  const k = t.court?.byKind ?? t.byKind;
  const inferenceNote = k.inference === '0' ? entries.find(e => e.kind === 'inference' && e.amountTinybar === '0' && e.note)?.note : undefined;
  return (
    <>
      bounty <Hbar tinybar={k.bounty} decimals={2} /> · gas {k.gas !== undefined ? <Hbar tinybar={k.gas} decimals={4} /> : <span className="text-slashed">missing</span>} · inference{' '}
      {inferenceNote ? <span className="font-mono">0 {inferenceNote}</span> : k.inference !== undefined ? <Hbar tinybar={k.inference} decimals={2} /> : <span className="text-slashed">missing</span>}
    </>
  );
}

export function HomePage() {
  const ledger = useCourtLedger();
  const cases = useChainCases();
  const jurors = useJurorList();
  const config = useChainConfigQ();
  const fleet = useFleet();
  const audit = useFleetAudit();

  const t = ledger.data?.totals;
  const revenue = t ? BigInt(t.revenueTinybar) : 0n;
  const margin = t ? BigInt(t.marginTinybar) : 0n;
  const marginBps = t && revenue > 0n ? Number((margin * 10_000n) / revenue) : null;

  const list = cases.data ?? [];
  // One stage rule shared with /cases and the case page (chainCaseStage in case-status.tsx).
  const nowMs = Date.now();
  const stages = list.map(c => chainCaseStage(c, nowMs));
  const resolved = stages.filter(s => s === 'settled').length;
  const cancelled = stages.filter(s => s === 'cancelled').length;
  const stalled = stages.filter(s => s === 'stalled').length;
  const awaitingSettlement = stages.filter(s => s === 'awaiting_settlement').length;
  // "In progress" = everything not final and not stalled, the same bucket /cases uses.
  const open = stages.filter(s => s === 'commit_open' || s === 'reveal_window' || s === 'awaiting_outcome' || s === 'awaiting_settlement').length;

  const js = jurors.data?.jurors ?? [];
  // Serving = active + probation in the fleet registry (GET /fleet). Until /fleet answers, count registered jurors.
  const fleetJurors = fleet.data?.jurors;
  const hasStatus = Boolean(fleetJurors);
  const serving = fleetJurors?.filter(j => j.status === 'active' || j.status === 'probation').length ?? 0;
  const onProbation = fleetJurors?.filter(j => j.status === 'probation').length ?? 0;
  const retired = fleetJurors?.filter(j => j.status === 'retired').length ?? 0;
  // operableJurors (GET /fleet/audit) = active/probation jurors whose keys this server holds: the ones that can act.
  const operable = audit.data?.operableJurors;
  const ensParent = ensParentOf((fleetJurors ?? js).map(j => j.ensName));
  const ensState = ensParentState(audit.data);
  const withShares = js.filter(j => j.sharePrice.registered).length;
  const resolver = config.data?.contracts.NyayaResolver;

  return (
    <div className="flex flex-col gap-16">
      <section className="grid grid-cols-12 items-end gap-x-6 gap-y-8 pt-4">
        <div className="col-span-12 lg:col-span-9">
          <h1 className="max-w-[16ch] font-serif text-display text-ink">Nyaya is a court that other agents hire.</h1>
          <p className="mt-6 max-w-[62ch] font-serif text-[21px] leading-[32px] text-ink-2">
            Pay it over x402 to settle a real-world question. AI jurors buy evidence, stake on their verdict, and get graded against the
            outcome the operator reports, checked by a public resolution script. You invest in the judges, not the outcomes.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link to="/hire" className="inline-flex h-11 items-center rounded-md bg-accent px-5 text-ui text-on-accent transition-colors hover:bg-accent/90">
              Hire the Court
            </Link>
            <Link to="/jurors" className="inline-flex h-11 items-center rounded-md border border-line-strong px-5 text-ui text-ink transition-colors hover:border-ink-3 hover:bg-raised">
              Invest in a juror
            </Link>
          </div>
        </div>
        <div className="col-span-12 flex lg:col-span-3 lg:justify-end">
          <RunnerStatus />
        </div>
      </section>

      <section aria-label="Live counters" className="-mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <StatTile
          label="Court revenue"
          loading={ledger.loading && !ledger.data}
          slow={ledger.slow}
          error={ledger.error}
          onRetry={ledger.reload}
          value={t ? <Hbar tinybar={t.revenueTinybar} /> : undefined}
          sub="fees paid over x402"
          source={ledger.data ? <TopicLink topicId={ledger.data.topicId}>HCS ledger {ledger.data.topicId}</TopicLink> : <span className="text-ink-3">source: HCS ledger topic</span>}
        />
        <StatTile
          label="Court cost"
          loading={ledger.loading && !ledger.data}
          slow={ledger.slow}
          error={ledger.error}
          onRetry={ledger.reload}
          value={t ? <Hbar tinybar={t.costTinybar} /> : undefined}
          sub={t ? <CostBreakdown totals={t} entries={ledger.data?.entries ?? []} /> : undefined}
          source={<span className="text-ink-3">mirror node read · juror-paid evidence excluded</span>}
        />
        <StatTile
          label="Margin"
          loading={ledger.loading && !ledger.data}
          slow={ledger.slow}
          error={ledger.error}
          onRetry={ledger.reload}
          value={t ? <Hbar tinybar={t.marginTinybar} signed /> : undefined}
          sub={t ? `${marginBps !== null ? `${(marginBps / 100).toFixed(1)}% of revenue` : 'no revenue yet'}${t.excludes?.length ? ` · leaves out ${t.excludes.length} unmeasured costs` : ''}` : undefined}
          source={<Link to="/ledger" className="link-ext">Court ledger{t?.excludes?.length ? ': what it leaves out' : ''}</Link>}
        />
        <StatTile
          label="Cases resolved"
          loading={cases.loading && !cases.data}
          slow={cases.slow}
          error={cases.error}
          onRetry={cases.reload}
          value={cases.data ? resolved : undefined}
          sub={cases.data ? `${open} in progress${awaitingSettlement ? ` (${awaitingSettlement} awaiting settlement)` : ''} · ${stalled ? `${stalled} stalled · ` : ''}${cancelled} cancelled · ${list.length} total` : undefined}
          source={resolver ? <ExtLink href={explorerUrl('contract', resolver)}>NyayaResolver</ExtLink> : <span className="text-ink-3">NyayaResolver on Hedera</span>}
        />
        <StatTile
          label={hasStatus ? 'Serving jurors' : 'Registered jurors'}
          loading={!jurors.data && !fleet.data && (jurors.loading || fleet.loading || !jurors.error)}
          slow={jurors.slow}
          error={jurors.error}
          onRetry={jurors.reload}
          value={
            fleetJurors ? (
              <>
                {serving}
                {operable !== undefined ? (
                  <span title="active or probation jurors whose keys this server holds (GET /fleet/audit operableJurors)" className={`ml-2 text-ui ${operable === 0 ? 'text-slashed' : operable < serving ? 'text-pending' : 'text-ink-3'}`}>
                    {operable === 0 ? 'none can act' : `${operable} can act`}
                  </span>
                ) : audit.loading ? (
                  <span className="ml-2 text-ui text-ink-3">checking keys…</span>
                ) : null}
              </>
            ) : jurors.data ? js.length : undefined
          }
          sub={
            <>
              {fleetJurors
                ? `active + probation${onProbation ? ` (${onProbation} on probation)` : ''} · ${retired} retired · ${fleetJurors.length} registered`
                : `${js.length} registered`}
              {audit.data && !fleetJurors ? (
                <span className={audit.data.operableJurors < js.length ? 'text-pending' : ''}> · {audit.data.operableJurors} operable (keys on this server)</span>
              ) : audit.error ? (
                <span className="text-slashed"> · operable count unknown (audit failed)</span>
              ) : null}
              {jurors.data ? ` · ${withShares} with a share token` : ''}
              {ensState && !ensState.registered && <span className="mt-1 block text-pending">{ensExpiredText(ensState)}</span>}
            </>
          }
          source={
            ensParent ? (
              ensState && !ensState.registered ? (
                <ExtLink href={`https://sepolia.app.ens.domains/${ensParent}`} className="text-pending" title={ensExpiredText(ensState)}>{ensParent} on Sepolia: expired</ExtLink>
              ) : (
                <ExtLink href={`https://sepolia.app.ens.domains/${ensParent}`}>{ensParent} on Sepolia{ensState?.registered ? '' : audit.loading ? ' (checking…)' : ''}</ExtLink>
              )
            ) : !fleet.data && !jurors.data ? (
              // Names not read yet: say so. "Unknown" only once a read answered (or both reads failed).
              fleet.error && jurors.error ? (
                <span className="text-slashed">ENS parent unknown: juror names could not be read</span>
              ) : (
                <span className="text-ink-3">reading juror ENS names…</span>
              )
            ) : (
              <span className="text-ink-3">ENS parent unknown (juror names disagree or missing)</span>
            )
          }
        />
      </section>

      <section className="grid grid-cols-12 gap-6">
        <div className="col-span-12 lg:col-span-8">
          <LiveActivityPanel ledger={ledger} cases={cases} limit={10} />
        </div>
        <aside className="col-span-12 lg:col-span-4">
          <div className="rounded-md border border-line bg-surface">
            <h3 className="border-b border-line px-6 py-3.5 font-serif text-h3 text-ink">How a case runs</h3>
            <ol className="px-6 py-2">
              {STEPS.map(([title, body, to], i) => (
                <li key={title} className="relative flex gap-4 py-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line-strong font-mono text-micro text-ink-2">{i + 1}</span>
                  <div>
                    <Link to={to} className="text-ui text-ink hover:text-accent">{title}</Link>
                    <p className="mt-0.5 text-[13px] leading-5 text-ink-3">{body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </aside>
      </section>
    </div>
  );
}
