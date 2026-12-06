import { Link } from 'react-router-dom';
import { isCourtCost, useActivityFeed, useFleetAudit, useJurorList, useNow, usePolled, type LedgerResponse, type Polled } from '../lib/court';
import type { Case } from '../types';
import { toMillis } from '../lib/format';
import { Ago, AccountLink, ErrorState, Hbar, LiveDot, Panel, Skeleton, SlowNotice, TopicLink, TxLink, describeError } from './kit';
import { PreEventChip, PreEventToggle, STAGE_TEXT, chainCaseStage, displayQuestion, isPreEvent, stalledText, useShowPreEvent } from './case-status';
import { EnsName } from './fleet';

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

/** Where an unsettled on-chain case stands: the shared stage rule (chainCaseStage) used by every page. */
function docketState(c: Case, now: number): { label: string; tone: string; title?: string } {
  const st = chainCaseStage(c, now);
  return { label: STAGE_TEXT[st], tone: st === 'stalled' || st === 'awaiting_settlement' || st === 'awaiting_outcome' ? 'text-pending' : 'text-ink-2', title: st === 'stalled' ? stalledText(c.resolvesAt, c.era, now) : undefined };
}

/** Cases still open on NyayaResolver, so the panel never claims an empty docket while cases are unsettled. */
function OpenDocket({ cases, now }: { cases: Case[]; now: number }) {
  return (
    <div className="border-b border-line px-6 py-4">
      <p className="text-label uppercase text-ink-3">On the docket: {cases.length} unsettled case{cases.length === 1 ? '' : 's'} on NyayaResolver</p>
      <ul className="mt-2 flex flex-col gap-1.5">
        {cases.map(c => {
          const st = docketState(c, now);
          return (
            <li key={c.id} className="grid grid-cols-[auto_1fr_auto] items-baseline gap-x-4 text-micro">
              <Link to={`/cases/${c.id}`} className="font-mono text-ink hover:text-accent">#{c.id}</Link>
              <span className="flex min-w-0 items-baseline gap-2"><span className="truncate text-ink-2" title={displayQuestion(c.title)}>{displayQuestion(c.title)}</span><PreEventChip era={c.era} /></span>
              <span className={`font-mono ${st.tone}`} title={st.title}>{st.label}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Live feed: NyayaResolver events (GET /activity, Hedera testnet) merged with Court ledger entries (HCS). */
export function LiveActivityPanel({ ledger, limit = 10, cases: casesProp }: { ledger?: Polled<LedgerResponse>; limit?: number; cases?: Polled<Case[]> }) {
  const feed = useActivityFeed(limit);
  const jurors = useJurorList();
  const audit = useFleetAudit();
  const ownCases = usePolled<Case[]>(casesProp ? null : '/cases', 30_000);
  const cases = casesProp ?? ownCases;
  const now = useNow(5000);
  const [showPreEvent, setShowPreEvent] = useShowPreEvent();
  // List filter only: rows for pre-event (ETHOnline prior work) cases are hidden unless the toggle is on.
  const preEventIds = new Set((cases.data ?? []).filter(c => isPreEvent(c.era)).map(c => c.id));
  const hiddenCase = (id: string | null) => !showPreEvent && id !== null && preEventIds.has(String(id));
  const unsettled = (cases.data ?? []).filter(c => c.status !== 'resolved' && !hiddenCase(c.id));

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
  const shown = rows.filter(r => !hiddenCase(r.caseId)).slice(0, limit);

  const stale = feed.error && feed.data;
  return (
    <Panel
      pad={false}
      title="Live activity"
      aside={feed.error && !feed.data ? <LiveDot state="offline">Feed offline</LiveDot> : stale ? <LiveDot state="stale" /> : feed.data ? <LiveDot state="live">Polling Hedera testnet</LiveDot> : null}
    >
      {preEventIds.size > 0 && (
        <div className="flex justify-end border-b border-line px-6 py-2">
          <PreEventToggle count={preEventIds.size} show={showPreEvent} onChange={setShowPreEvent} />
        </div>
      )}
      {unsettled.length > 0 && <OpenDocket cases={unsettled} now={now} />}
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
          <p className="font-serif text-h3 text-ink">
            {cases.data && unsettled.length === 0 ? 'Nothing on the docket' : 'No recent resolver events'}{!showPreEvent && preEventIds.size > 0 ? ' (ETHOnline cases hidden)' : ''}
          </p>
          <p className="mt-1 max-w-xl text-body text-ink-2">
            {unsettled.length > 0
              ? 'The unsettled cases above have had no new commit, reveal or settlement in the recent event window. '
              : cases.error && !cases.data
                ? `The case list could not be read (${describeError(cases.error, 'cases').detail}), so open cases cannot be ruled out. `
                : cases.data
                  ? showPreEvent || preEventIds.size === 0 ? 'Every case on NyayaResolver is settled. ' : 'Every Agentic Markets case on NyayaResolver is settled. '
                  : 'Checking the case list on NyayaResolver… '}
            A new case, commit or reveal shows up here within seconds. <Link to="/hire" className="link-ext">Hire the Court</Link> to start one.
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
                      {r.actor ? <span className="font-mono text-num text-ink">{nameOf(r.actor) ? <EnsName name={nameOf(r.actor)} audit={audit.data} /> : <AccountLink id={r.actor} />}</span> : <span className="text-ink">Resolver</span>}{' '}
                      {r.verb}
                    </>
                  ) : (
                    r.entry.type === 'cost' && !isCourtCost(r.entry) ? (
                      <>
                        <span className="font-mono text-num text-ink">{r.entry.juror ? (nameOf(r.entry.juror) ? <EnsName name={nameOf(r.entry.juror)} audit={audit.data} /> : <AccountLink id={r.entry.juror} />) : r.entry.payer ? <AccountLink id={r.entry.payer} /> : 'A juror (wallet not recorded)'}</span>{' '}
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
