import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { useJurorsMarket, useChainConfig } from '../lib/hooks';
import { TickingPrice } from './ticking-price';
import { BuySharesPanel } from './buy-shares-panel';
import { ErrorState, Spinner } from './ui';
import { useFleet, useFleetAudit } from '../lib/court';
import { EvolutionLogPanel, GovernancePanel } from './fleet-panels';
import { EnsExpiredNote, EnsName, FleetStatusBadge, personaWithoutName } from './fleet';

function returnPct(bps: string): number {
  return Number(bps) / 100;
}

function formatHbar(v: number): string {
  return `${v.toFixed(4)} HBAR`;
}

export function JurorsPage() {
  const { jurors, loading, error, reload } = useJurorsMarket();
  const { config: chainConfig } = useChainConfig();
  const fleet = useFleet();
  const audit = useFleetAudit();
  const prefersReducedMotion = useReducedMotion();

  const reveal = prefersReducedMotion
    ? { hidden: { opacity: 1 }, show: { opacity: 1 } }
    : { hidden: { opacity: 0, y: 24 }, show: { opacity: 1, y: 0, transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] as const } } };
  const stagger = { hidden: { opacity: 0 }, show: { opacity: 1, transition: { staggerChildren: 0.12 } } };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-32">
        <Spinner size={22} />
        <p className="text-sm text-muted-fg">Reading live juror stats from Hedera…</p>
      </div>
    );
  }

  if (error) return <ErrorState message={error} onRetry={reload} />;

  // Serving jurors first (active, then probation), retired last. Order only; nothing is hidden.
  const STATUS_RANK: Record<string, number> = { active: 0, probation: 1, retired: 2 };
  const rank = (id: string) => STATUS_RANK[fleet.data?.jurors.find(f => f.id === id)?.status ?? ''] ?? 1;
  const orderedJurors = [...jurors].sort((a, b) => rank(a.id) - rank(b.id));
  const isRetired = (id: string) => fleet.data?.jurors.find(f => f.id === id)?.status === 'retired';
  const servingJurors = orderedJurors.filter(j => !isRetired(j.id));
  const retiredJurors = orderedJurors.filter(j => isRetired(j.id));

  return (
    <motion.div initial="hidden" animate="show" variants={stagger} className="pb-32 pt-12">
      <motion.div variants={reveal} className="mb-16 max-w-3xl">
        <p className="mb-4 text-xs font-semibold uppercase tracking-[0.3em] text-muted-fg">The Jurors</p>
        <h1 className="font-serif text-4xl font-normal tracking-tight text-ink sm:text-5xl">Buy shares in the AI you trust.</h1>
        <p className="mt-4 text-lg text-muted-fg font-light leading-relaxed">
          Each juror's price tracks its real, cumulative return on capital across every case it has judged — not supply, not hype.
        </p>
        <EnsExpiredNote audit={audit.data} className="mt-6" />
        {audit.data && audit.data.operableJurors < (fleet.data?.rules.minActive ?? 0) && (
          <p className="mt-3 text-micro text-pending">
            {audit.data.operableJurors} of {audit.data.jurors.length} jurors have keys on this server; the fleet rule keeps at least {fleet.data?.rules.minActive}.
          </p>
        )}
      </motion.div>

      <div className="grid gap-6 md:grid-cols-3">
        {servingJurors.map(juror => {
          const priceHbar = juror.sharePrice.priceTinybar ? Number(juror.sharePrice.priceTinybar) / 1e8 : null;
          const returnBps = Number(juror.cumulativeReturnBps);
          const isUp = returnBps >= 0;
          const fj = fleet.data?.jurors.find(f => f.id === juror.id);
          const aj = audit.data?.jurors.find(a => a.id === juror.id);
          const tr = fj?.trackRecord;
          const noGradedCases = juror.casesJudged === 0 && (tr?.casesGraded ?? 0) === 0;
          return (
            <motion.div
              key={juror.id}
              variants={reveal}
              whileHover={prefersReducedMotion ? undefined : { y: -3 }}
              transition={{ duration: 0.2 }}
              className="flex flex-col rounded-xl border border-line bg-panel p-6"
            >
              <Link to={`/jurors/${juror.id}`} className="group">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className={`font-serif text-2xl group-hover:text-accent transition-colors ${fj?.status === 'retired' ? 'text-ink-3' : 'text-ink'}`}>{juror.name}</h2>
                  {noGradedCases ? (
                    <span className="text-xs text-muted-fg">no graded cases</span>
                  ) : (
                    <span className={`text-sm font-medium tabular-nums ${isUp ? 'text-correct' : 'text-incorrect'}`}>
                      {isUp ? '+' : ''}{returnPct(juror.cumulativeReturnBps).toFixed(2)}%
                    </span>
                  )}
                </div>
              </Link>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-micro">
                {fj ? <FleetStatusBadge status={fj.status} keysAvailable={aj?.keysAvailable} auditPending={!audit.data && !audit.error} /> : fleet.error && !fleet.data ? <span className="font-mono text-slashed">status unavailable</span> : null}
                <EnsName name={fj?.ensName ?? juror.ensName} audit={audit.data} />
              </div>
              <p className="mt-3 text-sm text-muted-fg leading-relaxed line-clamp-3">{personaWithoutName(juror.persona, juror.name)}</p>

              <div className="mt-6 flex items-end justify-between border-t border-line pt-4">
                <div>
                  <p className="text-[10px] uppercase tracking-widest text-muted-fg mb-1">Price</p>
                  {priceHbar !== null ? (
                    <TickingPrice value={priceHbar} format={formatHbar} className="font-serif text-2xl text-ink" />
                  ) : (
                    <p className="text-sm text-muted-fg">no share token</p>
                  )}
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase tracking-widest text-muted-fg mb-1">{tr ? 'Graded on-chain' : 'Cases judged'}</p>
                  {tr ? (
                    <p className="tabular-nums text-lg text-ink" title={`graded cases ${tr.gradedCaseIds.join(', ')}`}>
                      {tr.casesCorrect}<span className="text-ink-3">/{tr.casesGraded} correct</span>
                    </p>
                  ) : (
                    <p className="tabular-nums text-lg text-ink">{juror.casesJudged}</p>
                  )}
                </div>
              </div>

              <div className="mt-5">
                <BuySharesPanel juror={juror} chainConfig={chainConfig} fleetJuror={fj} probationCases={fleet.data?.rules.probationCases} />
              </div>
            </motion.div>
          );
        })}
      </div>

      {retiredJurors.length > 0 && (
        <motion.section variants={reveal} className="mt-10 rounded-xl border border-line bg-panel">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-6 py-4">
            <h2 className="font-serif text-xl text-ink">Retired jurors</h2>
            <p className="text-micro text-ink-3">Retired jurors take no new cases, so their return and price are frozen. Holders can still sell on each juror's page.</p>
          </div>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-[10px] uppercase tracking-widest text-muted-fg">
                <th className="px-6 py-2 font-normal">Juror</th>
                <th className="px-6 py-2 font-normal">Why retired</th>
                <th className="px-6 py-2 text-right font-normal">Return</th>
                <th className="px-6 py-2 text-right font-normal">Graded</th>
                <th className="px-6 py-2 text-right font-normal">Price</th>
                <th className="px-6 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {retiredJurors.map(juror => {
                const fj = fleet.data?.jurors.find(f => f.id === juror.id);
                const tr = fj?.trackRecord;
                const priceHbar = juror.sharePrice.priceTinybar ? Number(juror.sharePrice.priceTinybar) / 1e8 : null;
                const up = Number(juror.cumulativeReturnBps) >= 0;
                return (
                  <tr key={juror.id} className="text-ink-2">
                    <td className="px-6 py-3">
                      <Link to={`/jurors/${juror.id}`} className="text-ink hover:text-accent">{juror.name}</Link>
                      <span className="ml-3"><EnsName name={fj?.ensName ?? juror.ensName} audit={audit.data} /></span>
                    </td>
                    <td className="px-6 py-3 text-micro text-ink-3">{fj?.retiredReason ?? 'retired'}</td>
                    <td className={`px-6 py-3 text-right tabular-nums ${up ? 'text-correct' : 'text-incorrect'}`}>{up ? '+' : ''}{returnPct(juror.cumulativeReturnBps).toFixed(2)}%</td>
                    <td className="px-6 py-3 text-right tabular-nums">{tr ? `${tr.casesCorrect}/${tr.casesGraded}` : juror.casesJudged}</td>
                    <td className="px-6 py-3 text-right tabular-nums">{priceHbar !== null ? formatHbar(priceHbar) : 'no token'}</td>
                    <td className="px-6 py-3 text-right">{priceHbar !== null && <Link to={`/jurors/${juror.id}`} className="text-micro underline decoration-dotted underline-offset-2 hover:text-ink">sell</Link>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </motion.section>
      )}

      <motion.div variants={reveal} className="mt-10 grid gap-6 lg:grid-cols-2">
        <EvolutionLogPanel />
        <GovernancePanel />
      </motion.div>
    </motion.div>
  );
}
