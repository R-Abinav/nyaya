import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useChainCases, useChainConfigQ, useCourtCases, useNow, type CourtCaseSummary } from '../lib/court';
import { countdown, explorerUrl } from '../lib/format';
import type { Case } from '../types';
import { CaseStatusPill, RULING_FROM_ENUM, RulingWord } from './case-status';
import { AccountLink, ErrorState, ExtLink, Hbar, PageTitle, SkeletonRows, SlowNotice, TD, TH, TxLink, Utc, describeError } from './kit';

type Filter = 'all' | 'open' | 'resolved' | 'cancelled';

function bucket(c: Case): Exclude<Filter, 'all'> {
  if (c.status !== 'resolved') return 'open';
  return c.outcome === 0 ? 'cancelled' : 'resolved';
}

function QuestionCell({ c }: { c: Case }) {
  const missing = c.title === `Case #${c.id}` && c.caseType === 'unknown';
  if (missing) {
    return <span className="text-ink-3">Question not found in the scanned event window</span>;
  }
  return <span className="line-clamp-2 font-serif text-[16px] leading-6 text-ink">{c.title.replace(/ \[params:\{.*\}\]$/, '')}</span>;
}

export function CasesPage() {
  const chain = useChainCases();
  const court = useCourtCases();
  const config = useChainConfigQ();
  const [filter, setFilter] = useState<Filter>('all');
  const now = useNow(1000);
  const navigate = useNavigate();

  const courtById = new Map<string, CourtCaseSummary>();
  for (const c of court.data?.cases ?? []) if (c.caseId) courtById.set(c.caseId, c);
  const unopened = (court.data?.cases ?? []).filter(c => !c.caseId);

  const all = [...(chain.data ?? [])].sort((a, b) => Number(b.id) - Number(a.id));
  const counts = { all: all.length, open: 0, resolved: 0, cancelled: 0 };
  for (const c of all) counts[bucket(c)]++;
  const rows = filter === 'all' ? all : all.filter(c => bucket(c) === filter);
  const resolver = config.data?.contracts.NyayaResolver;

  return (
    <div>
      <PageTitle
        title="Cases"
        aside={resolver && <span>read from <ExtLink href={explorerUrl('contract', resolver)} className="font-mono">NyayaResolver</ExtLink> on Hedera testnet</span>}
      >
        Every case on the resolver, newest first. Cases hired through the Court API show who paid over x402.
      </PageTitle>

      {court.error && (
        <ErrorState compact className="mb-4" error={court.error} what="Court payment records" onRetry={court.reload} verify="On-chain cases below are unaffected; only the x402 payer column is missing." />
      )}

      {unopened.length > 0 && (
        <div className="mb-6 rounded-md border border-slashed/40 bg-surface">
          <p className="border-b border-line px-6 py-3 text-ui text-slashed">✕ Paid but not opened on-chain ({unopened.length})</p>
          <ul className="divide-y divide-line">
            {unopened.map(c => (
              <li key={c.payment?.txId ?? c.createdAt} className="grid grid-cols-[1fr_auto] gap-6 px-6 py-3">
                <div className="min-w-0">
                  <p className="truncate font-serif text-[16px] text-ink">{c.question}</p>
                  {c.lastError && <p className="mt-0.5 truncate font-mono text-micro text-slashed" title={c.lastError}>{c.lastError}</p>}
                </div>
                <div className="flex items-center gap-4 text-micro">
                  <CaseStatusPill status={c.status} />
                  {c.payment && <><Hbar tinybar={c.payment.amountTinybar} /><TxLink hash={c.payment.txId} label="payment" /></>}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mb-3 flex items-center gap-1" role="tablist" aria-label="Filter cases">
        {(['all', 'open', 'resolved', 'cancelled'] as Filter[]).map(f => (
          <button
            key={f}
            role="tab"
            aria-selected={filter === f}
            onClick={() => setFilter(f)}
            className={`h-8 rounded px-3 text-ui transition-colors ${filter === f ? 'bg-raised text-ink' : 'text-ink-3 hover:text-ink'}`}
          >
            {f === 'all' ? 'All' : f === 'open' ? 'In progress' : f === 'resolved' ? 'Resolved' : 'Cancelled'}
            {chain.data && <span className="ml-2 font-mono text-micro text-ink-3">{counts[f]}</span>}
          </button>
        ))}
      </div>

      <div className="overflow-hidden rounded-md border border-line bg-surface">
        {chain.error && !chain.data ? (
          <div className="p-6">
            <ErrorState error={chain.error} what="cases from NyayaResolver" onRetry={chain.reload} verify={resolver ? <>Verify on <ExtLink href={explorerUrl('contract', resolver)}>HashScan</ExtLink></> : undefined} />
          </div>
        ) : (
          <table className="w-full border-collapse text-left">
            <thead>
              <tr>
                <th className={`${TH} w-20`}>Case</th>
                <th className={TH}>Question</th>
                <th className={`${TH} w-32`}>Type</th>
                <th className={`${TH} w-36 text-center`}>Status</th>
                <th className={`${TH} w-28 text-right`}>Bounty</th>
                <th className={`${TH} w-44`}>Hired via</th>
                <th className={`${TH} w-48`}>Commit closes / resolves</th>
              </tr>
            </thead>
            <tbody>
              {chain.loading && !chain.data ? (
                <SkeletonRows cols={7} rows={6} />
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-10">
                    <p className="font-serif text-h3 text-ink">{all.length === 0 ? 'No cases on the resolver yet' : 'No cases in this filter'}</p>
                    <p className="mt-1 text-body text-ink-2">
                      {all.length === 0 ? <>The first paid question opens case #1. <Link to="/hire" className="link-ext">Hire the Court</Link>.</> : 'Pick another filter above.'}
                    </p>
                  </td>
                </tr>
              ) : (
                rows.map(c => {
                  const cc = courtById.get(c.id);
                  const b = bucket(c);
                  const commitMs = new Date(c.startsAt).getTime() - now;
                  return (
                    <tr
                      key={c.id}
                      onClick={() => navigate(`/cases/${c.id}`)}
                      className={`cursor-pointer transition-colors hover:bg-raised ${b === 'cancelled' ? 'text-ink-3' : ''}`}
                    >
                      <td className={TD}>
                        <Link to={`/cases/${c.id}`} onClick={e => e.stopPropagation()} className="font-mono text-num text-ink hover:text-accent">#{c.id}</Link>
                      </td>
                      <td className={`${TD} max-w-0`}><QuestionCell c={c} /></td>
                      <td className={`${TD} font-mono text-micro text-ink-2`}>{c.caseType}</td>
                      <td className={`${TD} text-center`}>
                        {b === 'resolved' ? (
                          <span className="inline-flex items-center gap-2"><CaseStatusPill status="settled" /><RulingWord ruling={RULING_FROM_ENUM[c.outcome]} className="text-micro" /></span>
                        ) : b === 'cancelled' ? (
                          <CaseStatusPill status="cancelled" />
                        ) : (
                          <CaseStatusPill status={cc?.status && cc.status !== 'opened' ? cc.status : c.status} />
                        )}
                      </td>
                      <td className={`${TD} text-right`}><Hbar tinybar={Math.round(c.bounty * 1e8)} /></td>
                      <td className={`${TD} text-micro`} onClick={e => e.stopPropagation()}>
                        {cc ? (
                          <span className="flex flex-col gap-0.5">
                            <span className="text-ink-2">Court API, x402</span>
                            <span className="flex items-center gap-2"><AccountLink id={cc.openedBy} />{cc.payment && <TxLink hash={cc.payment.txId} label="paid" />}</span>
                          </span>
                        ) : (
                          <span className="text-ink-3">opened directly on-chain</span>
                        )}
                      </td>
                      <td className={`${TD} text-micro`}>
                        {b === 'open' && commitMs > 0 ? (
                          <span className="font-mono text-pending">commit closes in {countdown(commitMs)}</span>
                        ) : (
                          <Utc value={c.resolvesAt} className="text-ink-2" />
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        )}
        {chain.slow && chain.loading && <div className="border-t border-line px-6 py-3"><SlowNotice source="NyayaResolver via the Hedera JSON-RPC relay" /></div>}
        {chain.error && chain.data && (
          <p className="border-t border-line px-6 py-3 font-mono text-micro text-pending">refresh failed, showing the last good read: {describeError(chain.error).detail}</p>
        )}
      </div>
    </div>
  );
}
