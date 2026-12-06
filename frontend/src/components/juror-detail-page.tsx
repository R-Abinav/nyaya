import { useParams, Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { useJurorMarket, useJurorHistory, useChainConfig, useMarket } from '../lib/hooks';
import { ReturnChart } from './return-chart';
import { BuySharesPanel } from './buy-shares-panel';
import { TickingPrice } from './ticking-price';
import { JurorPipeline } from './agent-pipeline';
import { ErrorState, Spinner, EmptyState } from './ui';
import { useChainCases, useFleet, useFleetAudit, type Polled } from '../lib/court';
import type { Case } from '../types';
import { EnsExpiredNote, EnsName, EnsRecordsPanel, FleetStatusBadge, JurorFleetFacts, personaWithoutName } from './fleet';

function BackToJurors() {
  return (
    <Link to="/jurors" className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-fg hover:text-ink transition-colors w-fit group">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden className="group-hover:-translate-x-0.5 transition-transform">
        <path d="M9 11L5 7L9 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      All jurors
    </Link>
  );
}

/** Which of this juror's cases the backend marks as pre-event (ETHOnline prior work), from GET /cases era.
 *  Case ids come from the juror's own on-chain history and graded-case list; nothing is listed by hand. */
function PreEventDisclosure({ caseIds, cases }: { caseIds: string[]; cases: Polled<Case[]> }) {
  if (caseIds.length === 0) return null;
  if (!cases.data) {
    return cases.error ? (
      <p className="text-micro text-slashed">Couldn't read case eras from GET /cases, so whether this track record includes pre-event cases is unknown.</p>
    ) : null;
  }
  const byId = new Map(cases.data.map(c => [c.id, c]));
  const pre = caseIds.map(id => byId.get(id)).filter((c): c is Case => !!c && c.era?.preEvent === true);
  const unknown = caseIds.filter(id => byId.get(id)?.era?.preEvent == null).length;
  if (pre.length === 0 && unknown === 0) return null;
  const note = pre.find(c => c.era?.note)?.era?.note;
  return (
    <details className="rounded border border-line px-3 py-2 text-micro text-ink-3">
      <summary className="cursor-pointer text-ink-2">
        Track record includes {pre.length} pre-event (ETHOnline) case{pre.length === 1 ? '' : 's'}, of {caseIds.length} on record
        {unknown > 0 ? `; era unknown for ${unknown}` : ''}
      </summary>
      <ul className="mt-2 flex flex-col gap-1">
        {pre.map(c => (
          <li key={c.id} className="flex gap-2">
            <Link to={`/cases/${c.id}`} className="font-mono text-ink hover:text-accent">#{c.id}</Link>
            <span className="truncate" title={c.title}>{c.title}</span>
          </li>
        ))}
      </ul>
      {note && <p className="mt-2">{note}</p>}
    </details>
  );
}

function formatHbar(v: number): string {
  return `${v.toFixed(4)} HBAR`;
}

export function JurorDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { juror, loading, error, notFound, reload } = useJurorMarket(id);
  const { history, loading: historyLoading } = useJurorHistory(id);
  const { config: chainConfig } = useChainConfig();
  const fleet = useFleet();
  const audit = useFleetAudit();
  // Only fetch the case if this juror has actually judged one — a fresh juror's lastCaseId is null, and
  // useMarket('') would otherwise fire a request for a case that doesn't exist.
  const { market: lastCase } = useMarket(juror?.lastCaseId ?? '');
  const chainCases = useChainCases();
  const prefersReducedMotion = useReducedMotion();

  const reveal = prefersReducedMotion
    ? { hidden: { opacity: 1 }, show: { opacity: 1 } }
    : { hidden: { opacity: 0, y: 20 }, show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] as const } } };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-32">
        <Spinner size={22} />
        <p className="text-sm text-muted-fg">Reading {id}'s live stats from Hedera…</p>
      </div>
    );
  }

  if (error || !juror) {
    return (
      <div className="flex flex-col gap-6 pt-8">
        <BackToJurors />
        {notFound ? (
          <div role="alert" className="rounded-md border border-line bg-surface px-6 py-5">
            <p className="font-serif text-h3 text-ink">No juror called {id}</p>
            <p className="mt-1 text-body text-ink-2">The API answered 404 for this id, so there is nothing to retry. <Link to="/jurors" className="link-ext">See every juror</Link>.</p>
            {error && <p className="mt-3 font-mono text-micro text-ink-3">{error}</p>}
          </div>
        ) : (
          <ErrorState message={error ?? 'Juror not found'} onRetry={reload} />
        )}
      </div>
    );
  }

  const fj = fleet.data?.jurors.find(f => f.id === juror.id);
  const aj = audit.data?.jurors.find(a => a.id === juror.id);

  const jurorCaseIds = [...new Set([...history.map(h => String(h.caseId)), ...(fj?.trackRecord?.gradedCaseIds ?? []).map(String)])].sort((a, b) => Number(a) - Number(b));

  const priceHbar = juror.sharePrice.priceTinybar ? Number(juror.sharePrice.priceTinybar) / 1e8 : null;
  const returnPct = Number(juror.cumulativeReturnBps) / 100;
  const isUp = returnPct >= 0;
  // A juror with no graded case has no return yet: show that, not a "+0.00%" that reads like a result.
  const noGradedCases = juror.casesJudged === 0 && (fj?.trackRecord?.casesGraded ?? 0) === 0;

  return (
    <motion.div initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.1 } } }} className="flex flex-col gap-8 pb-32 pt-8">
      <motion.div variants={reveal}>
        <BackToJurors />
      </motion.div>

      <motion.div variants={reveal} className="grid gap-8 lg:grid-cols-[1.4fr_1fr]">
        <div className="flex flex-col gap-6">
          <div>
            <div className="flex flex-wrap items-center gap-4">
              <h1 className="font-serif text-4xl text-ink sm:text-5xl">{juror.name}</h1>
              {fj ? <FleetStatusBadge status={fj.status} keysAvailable={aj?.keysAvailable} auditPending={!audit.data && !audit.error} /> : fleet.error && !fleet.data ? <span className="font-mono text-micro text-slashed">status unavailable</span> : null}
            </div>
            <p className="mt-2 text-xs"><EnsName name={fj?.ensName ?? juror.ensName} audit={audit.data} /></p>
            <EnsExpiredNote audit={audit.data} className="mt-3 max-w-xl" />
            <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-fg">{personaWithoutName(juror.persona, juror.name)}</p>
          </div>

          <div className="max-w-xl">
            <JurorFleetFacts fleet={fleet} fleetJuror={fj} audit={audit} auditJuror={aj} />
          </div>

          <div className="grid grid-cols-3 gap-4 border-y border-line py-5">
            <div>
              <p className="text-[10px] uppercase tracking-widest text-muted-fg mb-1.5">Price</p>
              {priceHbar !== null ? (
                <TickingPrice value={priceHbar} format={formatHbar} className="font-serif text-2xl text-ink" />
              ) : (
                <p className="pt-1.5 text-sm text-muted-fg" title="JurorShareMarket has no share token registered for this juror">no share token</p>
              )}
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-widest text-muted-fg mb-1.5">Cumulative return</p>
              {noGradedCases ? (
                <p className="pt-1.5 text-sm text-muted-fg">no graded cases yet</p>
              ) : (
                <p className={`font-serif text-2xl tabular-nums ${isUp ? 'text-correct' : 'text-incorrect'}`}>
                  {isUp ? '+' : ''}{returnPct.toFixed(2)}%
                </p>
              )}
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-widest text-muted-fg mb-1.5">{fj?.trackRecord ? 'Graded on-chain' : 'Cases judged'}</p>
              {fj?.trackRecord ? (
                <p className="font-serif text-2xl tabular-nums text-ink" title={`graded cases ${fj.trackRecord.gradedCaseIds.join(', ')}`}>
                  {fj.trackRecord.casesCorrect}<span className="text-ink-3">/{fj.trackRecord.casesGraded} correct</span>
                </p>
              ) : (
                <p className="font-serif text-2xl tabular-nums text-ink">{juror.casesJudged}</p>
              )}
            </div>
          </div>

          {!historyLoading && <PreEventDisclosure caseIds={jurorCaseIds} cases={chainCases} />}

          <div>
            <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted-fg">Return on capital over time</p>
            {historyLoading ? (
              <div className="flex h-56 items-center justify-center"><Spinner size={18} /></div>
            ) : (
              <ReturnChart history={history} />
            )}
          </div>
        </div>

        <div className="rounded-xl border border-line bg-panel p-6">
          <p className="mb-4 text-xs font-semibold uppercase tracking-widest text-muted-fg">Buy shares</p>
          <BuySharesPanel juror={juror} chainConfig={chainConfig} fleetJuror={fj} probationCases={fleet.data?.rules.probationCases} />
        </div>
      </motion.div>

      <motion.div variants={reveal}>
        <EnsRecordsPanel jurorId={juror.id} name={fj?.ensName ?? juror.ensName} fleetJuror={fj} fleet={fleet} audit={audit} />
      </motion.div>

      <motion.div variants={reveal}>
        <h2 className="mb-4 text-xs font-semibold text-muted-fg uppercase tracking-widest">
          Most recent investigation
        </h2>
        {!juror.lastCaseId ? (
          <EmptyState
            title="No cases judged yet"
            description="This juror hasn't investigated a case yet. Its reasoning trail will appear here after its first real investigation."
          />
        ) : (
          <JurorPipeline
            juror={{ id: juror.id, name: juror.name, ensName: juror.ensName, address: juror.address }}
            caseId={juror.lastCaseId}
            caseOutcome={lastCase?.outcome}
          />
        )}
      </motion.div>
    </motion.div>
  );
}
