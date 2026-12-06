// Fleet page panels: the evolution log (GET /fleet/evolution: fleet.json decisions + HCS fleet events) and the
// Bloxchain governance panel (GET /fleet/governance: the governed account on Sepolia and its allowed/rejected
// actions, re-verified live by the backend). Nothing here is supplied locally; empty means the backend said so.
import { useState } from 'react';
import { usePolled } from '../lib/court';
import { ExtLink, HashChip, Load, Panel, Skeleton, StatusPill, TopicLink, TxLink, Utc } from './kit';

interface EvolutionRecord {
  at: string;
  type: string;
  juror?: string | null;
  ensName?: string | null;
  parent?: string | null;
  parentId?: string | null;
  reason?: string | null;
  errors?: unknown[];
  caseId?: string | number | null;
  txs?: Record<string, unknown>;
  error?: string | null;
  ensError?: string | null;
}

interface EvolutionResponse {
  log: EvolutionRecord[];
  hcs: { topicId?: string; topicUrl?: string; events?: Array<{ sequenceNumber?: number; consensusTimestamp?: string; [k: string]: unknown }>; error?: string } | null;
}

interface GovernedAction {
  label: string;
  tx: string;
  explorer: string;
  functionSignature: string;
  targetName: string;
  outerStatus: 'success' | 'reverted';
  innerStatus: string | null;
  reason: string | null;
  reasonSource: string | null;
  enforcedBy: string;
  at: string;
  verified: boolean;
  chainStatus: string | null;
  error: string | null;
}

interface GovernanceResponse {
  deployed: boolean;
  reason?: string;
  error?: string | null;
  account?: string;
  accountExplorer?: string;
  deployTx?: string | null;
  packages?: Record<string, string> | null;
  official?: { catalog: string; BasicFactory: string } | null;
  timeLockPeriodSec?: string | null;
  allowed?: GovernedAction | null;
  rejected?: GovernedAction | null;
  actionCount?: number;
}

// Same rule as the backend (fleet/index.js): ENS / EAC / ERC-8004 / parent-name keys are Sepolia, the rest Hedera.
const SEPOLIA_KEY = /^(ens|eac|erc8004|parent|jurors\.|mockUsdc)/;

/** Flattens a txs object ({ ensStatus: '0x…', parent: { renew: '0x…' } }) into [label, hash] pairs. */
function flattenTxs(txs: Record<string, unknown> | undefined, prefix = ''): Array<[string, string]> {
  if (!txs) return [];
  const out: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(txs)) {
    const label = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string' && /^0x[0-9a-fA-F]{64}$/.test(v)) out.push([label, v]);
    else if (v && typeof v === 'object') out.push(...flattenTxs(v as Record<string, unknown>, label));
  }
  return out;
}

const TYPE_TONE: Record<string, 'accent' | 'pending' | 'slashed' | 'neutral'> = {
  spawn: 'accent',
  promote: 'accent',
  retire: 'neutral',
  ens_recover: 'pending',
};

export function EvolutionLogPanel() {
  const q = usePolled<EvolutionResponse>('/fleet/evolution', 30_000);
  return (
    <Panel title="Evolution log" aside={<span>retire · promote · spawn decisions</span>}>
      <Load q={q} what="the fleet evolution log" source="the backend (/fleet/evolution)" skeleton={<Skeleton className="h-24 w-full" />}>
        {data => (
          <div className="flex flex-col gap-4">
            {data.hcs?.error ? (
              <p className="font-mono text-micro text-pending">HCS fleet events unavailable: {data.hcs.error}</p>
            ) : data.hcs?.topicId ? (
              <p className="text-micro text-ink-3">
                Fleet events are also published to HCS topic <TopicLink topicId={data.hcs.topicId}>{data.hcs.topicId}</TopicLink> ({data.hcs.events?.length ?? 0} so far).
              </p>
            ) : null}
            {data.log.length === 0 ? (
              <p className="text-sm text-ink-2">
                {data.hcs?.error
                  ? `No decisions in the local fleet log; HCS fleet events couldn't be read (${data.hcs.error}), so decisions published there can't be ruled out. `
                  : 'No fleet decisions yet. '}
                The fleet manager retires a juror whose return over its last graded cases falls below the
                threshold, promotes a probation juror after 3 graded cases, and spawns a strategy-mutated replacement under nyaya.eth.
                Writes need the operator key on this server.
              </p>
            ) : (
              <ol className="flex flex-col divide-y divide-line">
                {[...data.log].reverse().map((r, i) => {
                  const txs = flattenTxs(r.txs);
                  const failed = r.type.endsWith('_failed');
                  return (
                    <li key={`${r.at}-${i}`} className="flex flex-col gap-1.5 py-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <StatusPill tone={failed ? 'slashed' : TYPE_TONE[r.type] ?? 'neutral'}>{r.type.replace('_', ' ')}</StatusPill>
                        {r.juror && <span className="font-mono text-num text-ink">{r.ensName ?? r.juror}</span>}
                        {(r.parent || r.parentId) && <span className="text-micro text-ink-3">from {r.parent ?? r.parentId}</span>}
                        {r.caseId != null && <span className="text-micro text-ink-3">after case #{String(r.caseId)}</span>}
                        <Utc value={r.at} className="ml-auto text-micro text-ink-3" />
                      </div>
                      {r.reason && <p className="text-sm text-ink-2">{r.reason}</p>}
                      {(r.error || r.ensError) && <p className="font-mono text-micro text-slashed">{r.error ?? r.ensError}</p>}
                      {Array.isArray(r.errors) && r.errors.length > 0 && (
                        <ul className="font-mono text-micro text-slashed">
                          {r.errors.map((e, k) => <li key={k}>{typeof e === 'string' ? e : JSON.stringify(e)}</li>)}
                        </ul>
                      )}
                      {txs.length > 0 && <TxList txs={txs} />}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        )}
      </Load>
    </Panel>
  );
}

function ActionRow({ kind, a }: { kind: 'allowed' | 'rejected'; a: GovernedAction }) {
  return (
    <div className="flex flex-col gap-1.5 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <StatusPill tone={kind === 'allowed' ? 'accent' : 'slashed'}>{kind}</StatusPill>
        <span className="text-sm text-ink">{a.label}</span>
        <span className="font-mono text-micro text-ink-3">{a.functionSignature} on {a.targetName}</span>
        <span className="ml-auto inline-flex items-center gap-2">
          {a.outerStatus === 'reverted' && <span className="font-mono text-micro text-ink-3">reverted (expected)</span>}
          <TxLink hash={a.tx} chain="sepolia" />
        </span>
      </div>
      <p className="text-micro text-ink-3">
        enforced by {a.enforcedBy}
        {a.innerStatus ? ` · inner status ${a.innerStatus}` : ''}
        {a.reason ? ` · ${a.reason}${a.reasonSource ? ` (${a.reasonSource})` : ''}` : ''}
      </p>
      {a.verified ? (
        <p className="text-micro text-correct">receipt re-checked on Sepolia: {a.chainStatus}</p>
      ) : (
        <p className="font-mono text-micro text-slashed">not verified: {a.error}</p>
      )}
    </div>
  );
}

export function GovernancePanel() {
  const q = usePolled<GovernanceResponse>('/fleet/governance', 60_000);
  return (
    <Panel title="Governed authority (Bloxchain, Sepolia)" aside={<span>what the fleet manager may and may not do</span>}>
      <Load q={q} what="the Bloxchain governance state" source="the backend (/fleet/governance)" skeleton={<Skeleton className="h-20 w-full" />}>
        {g =>
          !g.deployed ? (
            <div className="flex flex-col gap-2">
              <StatusPill tone="slashed" glyph="✕">governed account not found by this backend</StatusPill>
              <p className="text-sm text-ink-2">{g.error ?? g.reason}</p>
              <p className="text-micro text-ink-3">
                The backend could not load the Bloxchain deployment record (packages/contracts/deployments/bloxchain-sepolia.json),
                so it can't show or re-verify the allowed and rejected fleet-manager actions here.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-micro text-ink-3">
                {g.account && g.accountExplorer && <span>account <ExtLink href={g.accountExplorer} className="font-mono"><HashChip value={g.account} /></ExtLink></span>}
                {g.deployTx && <span>deploy <TxLink hash={g.deployTx} chain="sepolia" /></span>}
                {g.packages && <span className="font-mono">{Object.entries(g.packages).map(([k, v]) => `${k}@${v}`).join(' · ')}</span>}
                {g.timeLockPeriodSec && <span>time lock {g.timeLockPeriodSec}s</span>}
              </div>
              <div className="flex flex-col divide-y divide-line">
                {g.allowed ? <ActionRow kind="allowed" a={g.allowed} /> : <p className="py-3 text-sm text-ink-2">No allowed action recorded yet.</p>}
                {g.rejected ? <ActionRow kind="rejected" a={g.rejected} /> : <p className="py-3 text-sm text-ink-2">No rejected action recorded yet.</p>}
              </div>
            </div>
          )
        }
      </Load>
    </Panel>
  );
}

/** A fleet event's transactions: a count with every tx one click away, instead of a wall of hashes. */
function TxList({ txs }: { txs: Array<[string, string]> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="text-micro text-ink-3">
      <button type="button" onClick={() => setOpen(o => !o)} className="underline decoration-dotted underline-offset-2 hover:text-ink">
        {open ? 'hide' : 'show'} {txs.length} on-chain tx{txs.length === 1 ? '' : 's'}
      </button>
      {open && (
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          {txs.map(([label, hash]) => (
            <span key={label} className="inline-flex items-center gap-1.5">
              {label} <TxLink hash={hash} chain={SEPOLIA_KEY.test(label) ? 'sepolia' : 'hedera'} />
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
