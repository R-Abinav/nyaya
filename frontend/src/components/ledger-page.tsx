import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { isCourtCost, useCourtLedger, useHealth, type LedgerEntry } from '../lib/court';
import { HASHSCAN } from '../lib/format';
import { PricingModePill } from './hire-page';
import { AccountLink, ErrorState, ExtLink, Hbar, LABEL, Label, PageTitle, Skeleton, SkeletonRows, SlowNotice, StatTile, StatusPill, TD, TH, TopicLink, TxLink, Utc } from './kit';
import { LedgerChart } from './ledger-chart';

function Counterparty({ e }: { e: LedgerEntry }) {
  if (e.type === 'revenue') return e.payer ? <AccountLink id={e.payer} /> : <span className="text-ink-3">unknown payer</span>;
  if (e.kind === 'inference') return <span className="font-mono text-micro text-ink-2">{e.model ?? 'model'} <span className="text-ink-3">via {e.provider ?? '?'}</span></span>;
  if (e.kind === 'evidence' && e.paidBy !== 'court') {
    const wallet = e.juror ?? e.payer;
    return (
      <span className="flex flex-col">
        <span className="text-micro text-ink-3">paid by juror {wallet ? <AccountLink id={wallet} /> : <span className="text-ink-3">(wallet not recorded)</span>}</span>
        {e.tool && <span className="font-mono text-micro text-ink-3">{e.tool}</span>}
      </span>
    );
  }
  if (e.juror) return <span className="flex flex-col"><AccountLink id={e.juror} />{e.tool && <span className="font-mono text-micro text-ink-3">{e.tool}</span>}</span>;
  if (e.kind === 'bounty') return <span className="text-micro text-ink-2">NyayaResolver (case bounty)</span>;
  if (e.kind === 'gas') return <span className="text-micro text-ink-2">Hedera network fees{e.breakdown ? ` (${Object.keys(e.breakdown).filter(k => k !== 'unmeasured').join(' + ') || 'see message'})` : ''}</span>;
  return <span className="text-ink-3">—</span>;
}

function LedgerTable({ entries, topicId }: { entries: LedgerEntry[]; topicId: string }) {
  const [desc, setDesc] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const rows = [...entries].sort((a, b) => (desc ? Number(b.sequenceNumber) - Number(a.sequenceNumber) : Number(a.sequenceNumber) - Number(b.sequenceNumber)));
  return (
    <table className="w-full border-collapse text-left">
      <thead>
        <tr>
          <th className={`${TH} w-24`}>
            <button type="button" onClick={() => setDesc(d => !d)} className="uppercase hover:text-ink" aria-label="Sort by sequence number">
              Seq {desc ? '▾' : '▴'}
            </button>
          </th>
          <th className={`${TH} w-56`}>Time (UTC)</th>
          <th className={`${TH} w-28 text-center`}>Type</th>
          <th className={`${TH} w-28`}>Kind</th>
          <th className={`${TH} w-20`}>Case</th>
          <th className={TH}>Counterparty</th>
          <th className={`${TH} w-36 text-right`}>Amount</th>
          <th className={`${TH} w-32`}>Tx</th>
          <th className={`${TH} w-10`} />
        </tr>
      </thead>
      <tbody>
        {rows.map(e => {
          const key = String(e.sequenceNumber);
          const expanded = open === key;
          const jurorPaid = e.type === 'cost' && !isCourtCost(e);
          return (
            <Fragment key={key}>
              <tr className="transition-colors hover:bg-raised">
                <td className={TD}><TopicLink topicId={topicId} seq={e.sequenceNumber} consensusTimestamp={e.consensusTimestamp}>{e.sequenceNumber}</TopicLink></td>
                <td className={`${TD} text-micro text-ink-2`}><Utc value={e.consensusTimestamp} /></td>
                <td className={`${TD} text-center`}>{e.type === 'revenue' ? <StatusPill tone="accent" glyph="+">Revenue</StatusPill> : jurorPaid ? <StatusPill tone="neutral" glyph="·">Juror paid</StatusPill> : <StatusPill tone="neutral" glyph="−">Court cost</StatusPill>}</td>
                <td className={`${TD} font-mono text-micro text-ink-2`}>{e.kind ?? '—'}</td>
                <td className={TD}>{e.caseId ? <Link to={`/cases/${e.caseId}`} className="font-mono text-num text-ink-2 hover:text-accent">#{e.caseId}</Link> : <span className="text-ink-3">—</span>}</td>
                <td className={TD}><Counterparty e={e} /></td>
                <td className={`${TD} text-right`}>
                  {e.type === 'revenue' ? (
                    <Hbar tinybar={e.amountTinybar} signed />
                  ) : jurorPaid ? (
                    <span className="flex flex-col items-end"><Hbar tinybar={e.amountTinybar} className="text-ink-3" /><span className="text-micro text-ink-3">not Court cost</span></span>
                  ) : e.amountTinybar === '0' && e.note ? (
                    <span className="font-mono text-num text-ink-2">0 <span className="text-ink-3">{e.note}</span></span>
                  ) : (
                    <Hbar tinybar={`-${e.amountTinybar}`} signed />
                  )}
                </td>
                <td className={TD}>{e.txId ? <TxLink hash={e.txId} /> : <span className="font-mono text-micro text-ink-3">{e.kind === 'inference' ? 'no tx (inference)' : 'no tx'}</span>}</td>
                <td className={TD}>
                  <button type="button" onClick={() => setOpen(expanded ? null : key)} aria-expanded={expanded} aria-label={`Show decoded HCS message ${key}`} className="font-mono text-micro text-ink-3 hover:text-ink">
                    {expanded ? '−' : '+'}
                  </button>
                </td>
              </tr>
              {expanded && (
                <tr>
                  <td colSpan={9} className="border-b border-line bg-canvas px-4 py-3">
                    <div className="flex items-start justify-between gap-4">
                      <pre className="scroll-thin overflow-x-auto font-mono text-[12px] leading-5 text-ink-2">{JSON.stringify(e, null, 2)}</pre>
                      <ExtLink href={e.hcsUrl} className="shrink-0 text-micro">message on HashScan</ExtLink>
                    </div>
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

export function LedgerPage() {
  const ledger = useCourtLedger();
  const health = useHealth();
  const d = ledger.data;
  const t = d?.totals;
  const loading = ledger.loading && !d;
  const revenue = t ? BigInt(t.revenueTinybar) : 0n;
  const cost = t ? BigInt(t.costTinybar) : 0n;
  const marginBps = t && revenue > 0n ? Number((BigInt(t.marginTinybar) * 10_000n) / revenue) : null;

  // Balance: from the ledger response, else from /health (both read the mirror node live).
  const hc = health.data?.court;
  const balance = d?.court.balanceTinybar ?? (hc && 'balanceTinybar' in hc ? hc.balanceTinybar : undefined);
  const accountId = d?.court.accountId ?? (hc && 'accountId' in hc ? hc.accountId : undefined);
  const balanceError = d?.court.error ? new Error(d.court.error) : hc && 'error' in hc ? new Error(hc.missing?.length ? `Court not configured on this server: missing ${hc.missing.join(', ')}` : hc.error) : health.error;
  const pricing = d?.pricing;

  return (
    <div className="flex flex-col gap-8">
      <PageTitle
        title="The Court ledger"
        aside={
          d ? (
            <>
              <span>topic <TopicLink topicId={d.topicId} /></span>
              <span>source: {d.source ?? 'mirror node'}</span>
            </>
          ) : (
            <span>source: HCS ledger topic via the Hedera mirror node</span>
          )
        }
      >
        Every fee the Court earns and every cost it pays (bounties, gas, inference), plus the evidence calls jurors pay for themselves, is written to a Hedera Consensus Service topic. This page reads
        it back from the public mirror node.
      </PageTitle>

      {ledger.error && !d && (
        <ErrorState
          error={ledger.error}
          what="the Court ledger"
          onRetry={ledger.reload}
          verify={health.data?.topics.ledger ? <>Verify the topic directly on <ExtLink href={`${HASHSCAN}/topic/${health.data.topics.ledger}`}>HashScan</ExtLink>.</> : 'Once the topic exists, every entry is public on HashScan.'}
        />
      )}

      <section className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <StatTile
          label="Court balance"
          loading={!balance && ((ledger.loading && !d) || (health.loading && !health.data))}
          error={balanceError}
          onRetry={() => { ledger.reload(); health.reload(); }}
          value={balance ? <Hbar tinybar={balance} /> : undefined}
          sub="live, mirror node"
          source={accountId ? <AccountLink id={accountId} label={`account ${accountId}`} /> : <span className="text-ink-3">Court account</span>}
        />
        <StatTile label="Revenue" loading={loading} slow={ledger.slow} error={ledger.error} onRetry={ledger.reload} value={t ? <Hbar tinybar={t.revenueTinybar} /> : undefined} sub={d ? `${d.entries.filter(e => e.type === 'revenue').length} paid cases` : undefined} source={d ? <TopicLink topicId={d.topicId}>HCS topic</TopicLink> : undefined} />
        <StatTile label="Cost" loading={loading} slow={ledger.slow} error={ledger.error} onRetry={ledger.reload} value={t ? <Hbar tinybar={t.costTinybar} /> : undefined} sub={d ? `${d.entries.filter(isCourtCost).length} Court-paid entries` : undefined} source={d ? <TopicLink topicId={d.topicId}>HCS topic</TopicLink> : undefined} />
        <StatTile label="Margin" loading={loading} slow={ledger.slow} error={ledger.error} onRetry={ledger.reload} value={t ? <Hbar tinybar={t.marginTinybar} signed /> : undefined} sub={marginBps !== null ? `${(marginBps / 100).toFixed(1)}% of revenue` : t ? 'no revenue yet' : undefined} source={<span className="text-ink-3">revenue − Court cost{t?.excludes?.length ? ' · not complete, see below' : ''}</span>} />
        <StatTile
          label="Pricing mode"
          loading={loading}
          error={pricing && 'error' in pricing ? new Error(pricing.error) : ledger.error}
          onRetry={ledger.reload}
          value={pricing && !('error' in pricing) ? <PricingModePill mode={pricing.mode} /> : undefined}
          sub={pricing && !('error' in pricing) ? <>fee <Hbar tinybar={pricing.feeTinybar} /> · bounty <Hbar tinybar={pricing.bountyTinybar} /></> : undefined}
          source={<Link to="/hire" className="link-ext">Get a quote</Link>}
        />
      </section>

      {t && t.excludes?.length > 0 && (
        <section aria-label="What the margin leaves out" className="-mt-4 rounded-md border border-pending/40 bg-surface px-6 py-4">
          <p className="text-ui text-ink">The margin is not complete. These Court costs are not measured on the ledger yet:</p>
          <ul className="mt-2 list-disc pl-5 text-micro text-ink-2">
            {t.excludes.map(x => <li key={x}>{x}</li>)}
          </ul>
        </section>
      )}

      <section className="grid grid-cols-12 gap-6">
        <div className="col-span-12 rounded-md border border-line bg-surface p-6 lg:col-span-8">
          <div className="mb-4 flex items-baseline justify-between">
            <h3 className="font-serif text-h3 text-ink">Revenue vs cost</h3>
            <span className="text-micro text-ink-3">cumulative, HBAR</span>
          </div>
          {loading ? (
            <>
              <Skeleton className="h-72 w-full" />
              {ledger.slow && <div className="mt-3"><SlowNotice source="the HCS ledger topic on the mirror node" /></div>}
            </>
          ) : !d ? (
            <div className="flex h-72 items-center justify-center rounded border border-dashed border-line-strong px-8 text-center">
              <p className="max-w-md text-body text-ink-3">No chart without the ledger topic. The error above says what the server is missing.</p>
            </div>
          ) : d.entries.length === 0 ? (
            <div className="flex h-72 flex-col items-start justify-center rounded border border-dashed border-line-strong px-8">
              <p className="font-serif text-h3 text-ink">No ledger entries yet</p>
              <p className="mt-1 text-body text-ink-2">The first paid case writes seq 1 to <TopicLink topicId={d.topicId} />. <Link to="/hire" className="link-ext">Hire the Court</Link>.</p>
            </div>
          ) : (
            <LedgerChart entries={d.entries} />
          )}
        </div>
        <div className="col-span-12 rounded-md border border-line bg-surface p-6 lg:col-span-4">
          <h3 className="mb-4 font-serif text-h3 text-ink">Cost by kind</h3>
          {loading ? (
            <div className="flex flex-col gap-4">{[0, 1, 2].map(i => <Skeleton key={i} className="h-8 w-full" />)}</div>
          ) : !t ? (
            <p className="text-body text-ink-3">Unavailable until the ledger can be read.</p>
          ) : (
            <>
              <ul className="flex flex-col gap-5">
                {(['bounty', 'gas', 'inference'] as const).map(k => {
                  const raw = t.court?.byKind?.[k] ?? t.byKind[k];
                  if (raw === undefined) {
                    return <li key={k} className="text-micro text-slashed">{k}: not in the server response</li>;
                  }
                  const v = BigInt(raw);
                  const pct = cost > 0n ? Math.min(100, Number((v * 1000n) / cost) / 10) : 0;
                  const freeNote = k === 'inference' && v === 0n ? d?.entries.find(e => e.kind === 'inference' && e.amountTinybar === '0' && e.note)?.note : undefined;
                  return (
                    <li key={k}>
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-ui text-ink-2">{k}</span>
                        <span className="flex items-baseline gap-3">
                          {freeNote ? <span className="font-mono text-num text-ink">0 <span className="text-ink-3">{freeNote}</span></span> : <Hbar tinybar={raw} />}
                          <span className="w-12 text-right font-mono text-micro text-ink-3">{cost > 0n ? `${pct.toFixed(0)}%` : ''}</span>
                        </span>
                      </div>
                      <div className="mt-2 h-1 rounded-full bg-raised">
                        <div className="h-1 rounded-full bg-ink-3" style={{ width: `${pct}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-5 border-t border-line pt-4">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-ui text-ink-2">evidence <span className="text-micro text-ink-3">paid by jurors, not the Court</span></span>
                  {t.jurorEvidence ? <Hbar tinybar={t.jurorEvidence.spendTinybar} className="text-ink-2" /> : <Hbar tinybar={t.byKind.evidence} className="text-ink-2" />}
                </div>
                <p className="mt-1 text-micro text-ink-3">
                  {t.jurorEvidence ? `${t.jurorEvidence.calls} x402 calls from juror hot wallets. ` : ''}Not part of Court cost or margin.
                  {t.jurorEvidence?.nonCourtEntriesExcluded ? ` ${t.jurorEvidence.nonCourtEntriesExcluded} entries from non-Court cases left out.` : ''}
                </p>
              </div>
            </>
          )}
          <p className="mt-6 text-micro text-ink-3">Inference on free LLM tiers is recorded as 0, never estimated. Shares are of Court cost (bounty + gas + inference).</p>
        </div>
      </section>

      <section className="overflow-hidden rounded-md border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line px-6 py-3.5">
          <h3 className="font-serif text-h3 text-ink">Entries</h3>
          <span className="text-micro text-ink-3">{d ? <>each row is one HCS message on <TopicLink topicId={d.topicId} /></> : <span className={LABEL}>HCS messages</span>}</span>
        </div>
        {loading ? (
          <table className="w-full"><tbody><SkeletonRows cols={8} rows={6} /></tbody></table>
        ) : !d ? (
          <div className="px-6 py-8"><Label>No entries</Label><p className="mt-1 text-body text-ink-3">The ledger could not be read, so there are no rows to show.</p></div>
        ) : d.entries.length === 0 ? (
          <div className="px-6 py-8"><p className="font-serif text-h3 text-ink">No ledger entries yet.</p><p className="mt-1 text-body text-ink-2">The first paid case writes seq 1.</p></div>
        ) : (
          <LedgerTable entries={d.entries} topicId={d.topicId} />
        )}
        {d?.truncated && <p className="border-t border-line px-6 py-3 font-mono text-micro text-pending">The mirror node read was truncated; older messages are on HashScan.</p>}
      </section>
    </div>
  );
}
