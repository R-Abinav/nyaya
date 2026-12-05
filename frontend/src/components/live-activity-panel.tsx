import { Link } from 'react-router-dom';
import { isCourtCost, useActivityFeed, useJurorList, useNow, type LedgerResponse, type Polled } from '../lib/court';
import { toMillis } from '../lib/format';
import { Ago, AccountLink, ErrorState, Hbar, LiveDot, Panel, Skeleton, SlowNotice, TopicLink, TxLink, describeError } from './kit';

const VERB: Record<string, string> = {
  CaseOpened: 'opened the case',
  Committed: 'committed a hidden verdict',
  Revealed: 'revealed its verdict',
  OutcomeSubmitted: 'outcome submitted (operator-reported)',
  CaseSettled: 'case settled',
};

type Row =
  | { kind: 'chain'; key: string; at: number; caseId: string | null; actor: string | null; verb: string; txHash: string }
  | { kind: 'ledger'; key: string; at: number; caseId: string | null; entry: LedgerResponse['entries'][number]; topicId: string };

/** Live feed: NyayaResolver events (GET /activity, Hedera testnet) merged with Court ledger entries (HCS). */
export function LiveActivityPanel({ ledger, limit = 10 }: { ledger?: Polled<LedgerResponse>; limit?: number }) {
  const feed = useActivityFeed(limit);
  const jurors = useJurorList();
  const now = useNow(5000);

  const nameOf = (addr: string | null) => {
    if (!addr) return null;
    const a = addr.toLowerCase();
    const j = jurors.data?.jurors.find(x => x.address.toLowerCase() === a || x.hotWallet?.toLowerCase() === a);
    return j?.ensName ?? null;
  };

  const rows: Row[] = [];
  for (const e of feed.data?.events ?? []) {
    rows.push({ kind: 'chain', key: `${e.txHash}-${e.type}-${e.juror ?? ''}`, at: (e.timestamp ?? 0) * 1000, caseId: e.caseId, actor: e.juror, verb: VERB[e.type] ?? e.type, txHash: e.txHash });
  }
  for (const entry of ledger?.data?.entries ?? []) {
    rows.push({ kind: 'ledger', key: `hcs-${entry.sequenceNumber}`, at: toMillis(entry.consensusTimestamp), caseId: entry.caseId, entry, topicId: ledger!.data!.topicId });
  }
  rows.sort((a, b) => b.at - a.at);
  const shown = rows.slice(0, limit);

  const stale = feed.error && feed.data;
  return (
    <Panel
      pad={false}
      title="Live activity"
      aside={feed.error && !feed.data ? <LiveDot state="offline">Feed offline</LiveDot> : stale ? <LiveDot state="stale" /> : feed.data ? <LiveDot state="live">Polling Hedera testnet</LiveDot> : null}
    >
      {feed.loading && !feed.data ? (
        <ul className="divide-y divide-line">
          {Array.from({ length: 5 }, (_, i) => (
            <li key={i} className="px-6 py-3.5">
              <Skeleton className="h-3 w-48" />
              <Skeleton className="mt-2 h-3.5 w-80" />
            </li>
          ))}
          {feed.slow && <li className="px-6 py-3"><SlowNotice source="NyayaResolver events via the Hedera JSON-RPC relay" /></li>}
        </ul>
      ) : feed.error && !feed.data ? (
        <div className="p-6">
          <ErrorState error={feed.error} what="resolver events" onRetry={feed.reload} />
        </div>
      ) : shown.length === 0 ? (
        <div className="px-6 py-8">
          <p className="font-serif text-h3 text-ink">Nothing on the docket in the recent window</p>
          <p className="mt-1 max-w-xl text-body text-ink-2">
            The feed reads NyayaResolver events from the last 200,000 Hedera blocks. A new case, commit or reveal shows up here within seconds.{' '}
            <Link to="/hire" className="link-ext">Hire the Court</Link> to start one.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {shown.map(r => (
            <li key={r.key} className="grid grid-cols-[1fr_auto] items-center gap-x-6 px-6 py-3 transition-colors hover:bg-raised">
              <div className="min-w-0">
                <p className="truncate text-micro text-ink-3">
                  {r.caseId ? <Link to={`/cases/${r.caseId}`} className="hover:text-ink">Case #{r.caseId}</Link> : 'No case id'}
                  {r.kind === 'ledger' && <> · Court ledger <TopicLink topicId={r.topicId} seq={r.entry.sequenceNumber}>seq {r.entry.sequenceNumber}</TopicLink></>}
                </p>
                <p className="mt-0.5 truncate text-ui font-normal text-ink-2">
                  {r.kind === 'chain' ? (
                    <>
                      {r.actor ? <span className="font-mono text-num text-ink">{nameOf(r.actor) ?? <AccountLink id={r.actor} />}</span> : <span className="text-ink">Resolver</span>}{' '}
                      {r.verb}
                    </>
                  ) : (
                    r.entry.type === 'cost' && !isCourtCost(r.entry) ? (
                      <>
                        <span className="font-mono text-num text-ink">{r.entry.juror ? nameOf(r.entry.juror) ?? <AccountLink id={r.entry.juror} /> : r.entry.payer ? <AccountLink id={r.entry.payer} /> : 'A juror (wallet not recorded)'}</span>{' '}
                        paid {r.entry.kind}{r.entry.tool ? <span className="font-mono text-ink-3"> {r.entry.tool}</span> : null} <Hbar tinybar={r.entry.amountTinybar} /> <span className="text-ink-3">from its own wallet, not Court cost</span>
                      </>
                    ) : (
                      <>
                        <span className="text-ink">Court</span>{' '}
                        {r.entry.type === 'revenue' ? (
                          <>earned <Hbar tinybar={r.entry.amountTinybar} signed /> {r.entry.payer && <>from <span className="font-mono text-num">{r.entry.payer}</span></>}</>
                        ) : (
                          <>paid {r.entry.kind} <Hbar tinybar={`-${r.entry.amountTinybar}`} signed />{r.entry.amountTinybar === '0' && r.entry.note && <span className="text-ink-3"> {r.entry.note}</span>}</>
                        )}
                      </>
                    )
                  )}
                </p>
              </div>
              <div className="flex items-center gap-4">
                {r.at > 0 && <Ago value={r.at} now={now} />}
                {r.kind === 'chain' ? <TxLink hash={r.txHash} label="HashScan" /> : r.entry.txId ? <TxLink hash={r.entry.txId} label="HashScan" /> : <span className="font-mono text-micro text-ink-3">no tx</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {ledger?.error && !ledger.data && (
        <p className="border-t border-line px-6 py-3 text-micro text-ink-3">
          Court ledger entries are not merged in: <span className="font-mono text-ink-2">{describeError(ledger.error).title.toLowerCase()}, {describeError(ledger.error).detail}</span>
        </p>
      )}
    </Panel>
  );
}
