import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { apiRoot } from '../lib/api';
import { HEDERA_CHAIN_ID } from '../lib/chains';
import {
  useChainConfigQ,
  useCourtLedger,
  useHealth,
  useNow,
  useOpenCase,
  useQuote,
  type PricingMode,
  type QuoteResponse,
  type QuoteState,
} from '../lib/court';
import { absoluteApiBase, countdown, explorerUrl, hbarText } from '../lib/format';
import { useWallet } from '../lib/wallet';
import {
  AccountLink,
  ChainBadge,
  CodeSnippet,
  DefList,
  ErrorState,
  ExtLink,
  Hbar,
  LABEL,
  Label,
  Panel,
  Skeleton,
  SlowNotice,
  StatusPill,
  TxLink,
  describeError,
} from './kit';
import { Button, Spinner } from './ui';

const SUPPORTED: Array<[string, string]> = [
  ['rocket-launch', 'Did a specific launch happen in its window? Checked against Launch Library 2.'],
  ['flight-delay', 'Is a specific aircraft (by ICAO24 transponder) still on the ground at the resolution time? Checked against OpenSky.'],
  ['github-stars', 'Will a repository reach a star threshold by the resolution time? Checked against the GitHub API.'],
];
const CHECKER_URL = 'https://github.com/R-Abinav/nyaya/blob/main/packages/contracts/script/resolver/resolutionChecker.ts';
const HIRE_SCRIPT_URL = 'https://github.com/R-Abinav/nyaya/blob/main/backend/scripts/hire-nyaya.js';

export function PricingModePill({ mode }: { mode: PricingMode }) {
  if (mode === 'closed') return <StatusPill tone="slashed">Closed</StatusPill>;
  if (mode === 'raised') return <StatusPill tone="pending">Raised margin</StatusPill>;
  return <StatusPill tone="neutral" glyph="●">Normal</StatusPill>;
}

function PricingStrip() {
  const ledger = useCourtLedger();
  const health = useHealth();
  const court = health.data?.court;
  const pricing = ledger.data?.pricing;

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-md border border-line bg-surface px-5 py-3 text-micro">
      <span className="flex items-center gap-2">
        <Label>Pricing</Label>
        <span className="font-mono text-ink-3" title="Pricing is read from the Court ledger endpoint">GET /court/ledger</span>
        {ledger.loading && !ledger.data ? (
          <Skeleton className="h-4 w-48" />
        ) : pricing && !('error' in pricing) ? (
          <>
            <PricingModePill mode={pricing.mode} />
            <span className="text-ink-2">
              fee <Hbar tinybar={pricing.feeTinybar} /> = bounty <Hbar tinybar={pricing.bountyTinybar} /> + margin <Hbar tinybar={pricing.marginTinybar} />
            </span>
          </>
        ) : (
          <span className="text-slashed">
            unavailable:{' '}
            <span className="font-mono">
              {pricing && 'error' in pricing
                ? pricing.error
                : ledger.error
                  ? `the ledger endpoint answered ${describeError(ledger.error).code ?? 'an error'}${describeError(ledger.error).detail ? ` (${describeError(ledger.error).detail})` : ''}`
                  : 'no data'}
            </span>
          </span>
        )}
      </span>
      <span className="flex items-center gap-2">
        <Label>Court balance</Label>
        <span className="font-mono text-ink-3" title="Court account state is read from the health endpoint">GET /health</span>
        {health.loading && !health.data ? (
          <Skeleton className="h-4 w-28" />
        ) : court && 'balanceTinybar' in court ? (
          <>
            <Hbar tinybar={court.balanceTinybar} />
            <AccountLink id={court.accountId} />
          </>
        ) : (
          <span className="font-mono text-slashed">
            {court && 'error' in court ? court.error : health.error ? describeError(health.error).detail : 'unknown'}
          </span>
        )}
      </span>
      {pricing && !('error' in pricing) && court && 'balanceTinybar' in court ? (
        <span className="ml-auto text-ink-3">Prices follow the Court's live balance, read from the Hedera mirror node.</span>
      ) : !(ledger.loading && !ledger.data) && !(health.loading && !health.data) ? (
        <span className="ml-auto text-pending">Live pricing is not available right now, so no fee can be quoted from the Court's balance.</span>
      ) : null}
    </div>
  );
}

// ─── Quote result ───────────────────────────────────────────────────────────

function QuoteCard({ quote, now }: { quote: QuoteResponse; now: number }) {
  const left = new Date(quote.expiresAt).getTime() - now;
  const n = quote.normalized;
  return (
    <Panel
      pad={false}
      title={
        <div className="flex items-center gap-3">
          <h3 className="font-serif text-h3 text-ink">Quote</h3>
          <span className="font-mono text-micro text-ink-3" title={quote.quoteId}>{quote.quoteId}</span>
        </div>
      }
      aside={left > 0 ? <span className="font-mono text-pending">expires in {countdown(left)}</span> : <StatusPill tone="neutral">Expired</StatusPill>}
    >
      <div className="px-6 py-2">
        <DefList
          rows={[
            ['Case type', n.caseType],
            ['Normalised', <span className="font-serif text-[17px] leading-6 text-ink">{n.question}</span>],
            ['Checker params', n.params ? <code className="text-ink-2">{JSON.stringify(n.params)}</code> : <span className="text-ink-3">none</span>],
            ['Resolution', <span className="flex flex-wrap gap-x-3">{n.resolutionSource && <span className="text-ink-2">{n.resolutionSource}</span>}<ExtLink href={CHECKER_URL}>public resolutionChecker.ts</ExtLink></span>],
            ['Commit by', <span>{new Date(quote.schedule.commitDeadlineISO).toUTCString().replace('GMT', 'UTC')}</span>],
            ['Resolves', <span>{new Date(quote.schedule.resolutionTimeISO).toUTCString().replace('GMT', 'UTC')}</span>],
            [
              'Fee',
              <span className="flex flex-wrap items-center gap-x-2">
                <Hbar tinybar={quote.feeTinybar} className="text-ink" />
                <span className="text-ink-3">= bounty</span> <Hbar tinybar={quote.bountyTinybar} />
                <span className="text-ink-3">+ margin</span> <Hbar tinybar={quote.marginTinybar} />
              </span>,
            ],
            ['Pricing mode', <PricingModePill mode={quote.pricingMode} />],
            ['Screened with', <span>{quote.llm.model} <span className="text-ink-3">via {quote.llm.provider}</span></span>],
          ]}
        />
        {quote.schedule.note && <p className="pb-3 pt-1 text-micro text-ink-3">{quote.schedule.note}</p>}
      </div>
    </Panel>
  );
}

function QuoteResult({ state, now, slow }: { state: QuoteState; now: number; slow: boolean }) {
  switch (state.phase) {
    case 'idle':
      return (
        <div className="rounded-md border border-dashed border-line-strong px-6 py-8">
          <p className="font-serif text-h3 text-ink">Your quote appears here</p>
          <p className="mt-1 max-w-[60ch] text-body text-ink-2">
            Quotes are free. The Court rewrites your question into a form its public resolution script can re-check, fixes the schedule, and
            prices it from its live balance.
          </p>
        </div>
      );
    case 'loading':
      return (
        <div className="rounded-md border border-line bg-surface p-6">
          <p className="mb-4 font-mono text-micro text-ink-3">screening with the fastest free LLM first (Groq), then OpenRouter, then Gemini…</p>
          <div className="flex flex-col gap-3">
            {['w-1/3', 'w-2/3', 'w-1/2', 'w-3/5', 'w-2/5'].map((w, i) => (
              <div key={i} className="flex gap-4">
                <Skeleton className="h-3 w-28 shrink-0" />
                <Skeleton className={`h-3 ${w}`} />
              </div>
            ))}
          </div>
          {slow && <div className="mt-4"><SlowNotice source="POST /court/quote (LLM screening)" /></div>}
        </div>
      );
    case 'quoted':
      return <QuoteCard quote={state.quote} now={now} />;
    case 'rejected':
      return (
        <div role="alert" className="rounded-md border border-slashed/50 bg-slashed/[0.05] p-6">
          <StatusPill tone="slashed">Rejected</StatusPill>
          <blockquote className="mt-4 border-l-2 border-slashed/60 pl-4 font-serif text-[18px] leading-7 text-ink">{state.reason || 'No reason returned.'}</blockquote>
          {state.llm && <p className="mt-3 font-mono text-micro text-ink-3">screened with {state.llm.model} via {state.llm.provider}</p>}
          <p className="mt-4 text-body text-ink-2">
            The Court only takes questions a public script can re-check from public data. Opinions, price moves and coin flips are refused.
            Try one of the supported types listed on the left.
          </p>
        </div>
      );
    case 'closed':
      return (
        <div role="alert" className="rounded-md border border-pending/50 bg-pending/[0.05] p-6">
          <StatusPill tone="pending">Court closed</StatusPill>
          <p className="mt-3 text-body text-ink">The Court cannot fund another bounty right now ({state.reason}).</p>
          <DefList
            rows={[
              ['Court balance', <Hbar tinybar={state.balanceTinybar} />],
              ['Bounty', <Hbar tinybar={state.bountyTinybar} />],
              state.requiredTinybar ? ['Needed (bounty + gas)', <Hbar tinybar={state.requiredTinybar} />] : null,
            ]}
          />
          <p className="mt-3 text-micro text-ink-3">It reopens once fees or a top-up bring the balance back above the bounty plus gas headroom.</p>
        </div>
      );
    case 'llm_unavailable':
      return (
        <div role="alert" className="rounded-md border border-slashed/50 bg-slashed/[0.05] p-6">
          <StatusPill tone="slashed">Screening failed</StatusPill>
          <p className="mt-3 text-body text-ink">Every free LLM provider failed, so the question could not be screened. Nothing was charged.</p>
          <ul className="mt-3 divide-y divide-line rounded border border-line">
            {state.attempts.length === 0 && <li className="px-3 py-2 font-mono text-micro text-ink-3">no attempts reported</li>}
            {state.attempts.map((a, i) => (
              <li key={i} className="grid grid-cols-[120px_1fr] gap-3 px-3 py-2 font-mono text-micro">
                <span className="text-ink">{a.provider}</span>
                <span className="break-words text-ink-2">{a.model ? `${a.model}: ` : ''}{a.error}</span>
              </li>
            ))}
          </ul>
        </div>
      );
    case 'error':
      return <ErrorState error={state.error} what="a quote" verify={<>Source: <span className="font-mono">POST /court/quote</span>. The pricing strip above reads <span className="font-mono">GET /court/ledger</span> and <span className="font-mono">GET /health</span>, so its errors can differ.</>} />;
  }
}

// ─── Humans: sign openCase ─────────────────────────────────────────────────

function HumanPanel({ quote, now }: { quote: QuoteResponse | undefined; now: number }) {
  const config = useChainConfigQ();
  const wallet = useWallet();
  const tx = useOpenCase();
  const resolver = config.data?.contracts.NyayaResolver ?? undefined;
  // A new quote means a new case to sign: drop the previous quote's tx hash, phase and error.
  const resetTx = useRef(tx.reset);
  resetTx.current = tx.reset;
  const quoteId = quote?.quoteId;
  useEffect(() => {
    resetTx.current();
  }, [quoteId]);

  if (!quote) {
    return (
      <div className="px-6 py-8">
        <p className="font-serif text-h3 text-ink">Get a quote first</p>
        <p className="mt-1 text-body text-ink-2">
          Opening a case from your wallet uses the quote's normalised question and schedule. You pay the bounty directly; the Court's fee
          does not apply.
        </p>
      </div>
    );
  }

  const n = quote.normalized;
  const onChainQuestion = n.onChainQuestion ?? (n.params ? `${n.question} [params:${JSON.stringify(n.params)}]` : n.question);
  const deadlinePassed = n.commitDeadline * 1000 <= now;
  const busy = tx.phase === 'awaiting_signature' || tx.phase === 'pending';

  return (
    <div className="flex flex-col gap-5 p-6">
      <div>
        <div className="flex items-center justify-between gap-3">
          <p className="text-ui text-ink">You are signing</p>
          <ChainBadge chain="Hedera testnet" chainId={HEDERA_CHAIN_ID} warn={wallet.isWrongNetwork} />
        </div>
        <div className="mt-3 rounded-md border border-line bg-canvas p-4 font-mono text-[12px] leading-5">
          <p className="text-ink">
            NyayaResolver.<span className="text-accent">openCase</span>(
          </p>
          <div className="pl-4 text-ink-2">
            <p><span className="text-ink-3">caseType</span> "{n.caseType}",</p>
            <p className="break-words"><span className="text-ink-3">question</span> "{onChainQuestion}",</p>
            <p><span className="text-ink-3">commitDeadline</span> {n.commitDeadline},</p>
            <p><span className="text-ink-3">resolutionTime</span> {n.resolutionTime}</p>
          </div>
          <p className="text-ink">)</p>
        </div>
        <div className="mt-3">
          <DefList
            labelWidth="w-28"
            rows={[
              ['Value', <span><Hbar tinybar={quote.bountyTinybar} className="text-ink" /> <span className="text-ink-3">the bounty: split among correct jurors pro rata to stake. If no juror is correct, or the case is cancelled, it is credited back to you (refundOf) and you withdraw it with withdrawRefund().</span></span>],
              ['To', config.data ? (resolver ? <ExtLink href={explorerUrl('contract', resolver)} className="font-mono">{resolver}</ExtLink> : <span className="text-slashed">NyayaResolver address missing from deployments</span>) : config.error ? <span className="text-slashed">{describeError(config.error).detail}</span> : <Skeleton className="h-3 w-40" />],
              ['Chain', <span>Hedera testnet <span className="text-ink-3">chain id {HEDERA_CHAIN_ID}</span></span>],
              ['From', wallet.address ? <AccountLink id={wallet.address} label={wallet.address} /> : <span className="text-ink-3">your wallet (not connected)</span>],
              ['Bounty source', <span className="text-ink-2">external opener (your wallet), recorded on-chain</span>],
            ]}
          />
        </div>
      </div>

      {deadlinePassed && tx.phase === 'idle' && (
        <p className="rounded border border-pending/50 px-3 py-2 text-micro text-pending">This quote's commit deadline has passed. The contract would revert with BadSchedule. Get a fresh quote.</p>
      )}

      {!wallet.isConnected ? (
        <Button onClick={() => void wallet.connect()} disabled={wallet.isConnecting}>
          {wallet.isConnecting ? 'Connecting…' : 'Connect wallet to open the case'}
        </Button>
      ) : wallet.isWrongNetwork ? (
        <Button variant="secondary" className="border-pending/60 text-pending" onClick={() => wallet.switchToHedera()} disabled={wallet.isSwitching}>
          {wallet.isSwitching ? 'Switching…' : 'Switch wallet to Hedera testnet (296)'}
        </Button>
      ) : (
        <Button
          disabled={!resolver || busy || deadlinePassed || tx.phase === 'confirmed'}
          onClick={() =>
            resolver &&
            void tx.open({ resolver, caseType: n.caseType, question: onChainQuestion, commitDeadline: n.commitDeadline, resolutionTime: n.resolutionTime, bountyTinybar: quote.bountyTinybar })
          }
        >
          {busy && <Spinner size={14} />}
          {tx.phase === 'awaiting_signature' ? 'Confirm in your wallet…' : tx.phase === 'pending' ? 'Waiting for Hedera consensus…' : `Open case on Hedera testnet · ${hbarText(quote.bountyTinybar)}`}
        </Button>
      )}

      {tx.hash && (
        <div className={`rounded-md border px-4 py-3 ${tx.phase === 'confirmed' ? 'border-accent/40' : tx.phase === 'reverted' || tx.phase === 'error' ? 'border-slashed/50' : 'border-pending/50'}`}>
          <div className="flex items-center justify-between gap-3">
            {tx.phase === 'confirmed' ? <StatusPill tone="accent">Confirmed</StatusPill> : tx.phase === 'reverted' ? <StatusPill tone="slashed">Reverted</StatusPill> : tx.phase === 'error' ? <StatusPill tone="slashed">Failed</StatusPill> : <StatusPill tone="pending">Pending</StatusPill>}
            <TxLink hash={tx.hash} state={tx.phase === 'pending' ? 'pending' : tx.phase === 'reverted' ? 'failed' : 'ok'} />
          </div>
          {tx.phase === 'confirmed' && (
            <p className="mt-2 text-body text-ink-2">
              {tx.caseId ? (
                <>Case <Link to={`/cases/${tx.caseId}`} className="link-ext font-mono">#{tx.caseId}</Link> is open on NyayaResolver.</>
              ) : (
                'Confirmed, but no CaseOpened event was found in the receipt. Check the transaction on HashScan.'
              )}
            </p>
          )}
        </div>
      )}
      {tx.error && <p className="break-words font-mono text-micro text-slashed">{tx.error}</p>}
      {(tx.phase === 'error' || tx.phase === 'reverted') && <button type="button" onClick={tx.reset} className="self-start text-micro text-ink-3 underline decoration-dotted hover:text-ink">Reset</button>}
    </div>
  );
}

// ─── Agents: x402 endpoint + snippets ──────────────────────────────────────

function AgentPanel({ quote, question }: { quote: QuoteResponse | undefined; question: string }) {
  const health = useHealth();
  const base = absoluteApiBase(apiRoot);
  const court = health.data?.court;
  const payTo = court && 'accountId' in court ? court.accountId : null;
  const asked = question.trim();
  // JSON-escape backslashes and double quotes first, then escape single quotes for the single-quoted shell string.
  const q = asked.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/'/g, "'\\''");
  // Step 1 stores the quote id in a shell variable; step 2 sends it inside double quotes so $QUOTE_ID expands.
  // With a live quote on screen, step 1 is just that id (the request has already been made).
  const step1 = quote
    ? `# 1. Quote (free): already fetched above
QUOTE_ID='${quote.quoteId}'`
    : asked
      ? `# 1. Quote (free); needs jq to pull out the quote id
QUOTE_ID=$(curl -s -X POST ${base}/court/quote \\
  -H 'Content-Type: application/json' \\
  -d '{"question": "${q}"}' | jq -r .quoteId)
echo "$QUOTE_ID"`
      : `# 1. Quote (free); needs jq to pull out the quote id.
#    Type your question in the box on the left and this line fills in, e.g.
#    -d '{"question": "Will torvalds/linux have at least 250000 stars by <date>?"}'
QUOTE_ID=$(curl -s -X POST ${base}/court/quote \\
  -H 'Content-Type: application/json' \\
  -d '{"question": "<your question here>"}' | jq -r .quoteId)
echo "$QUOTE_ID"`;

  const curl = `${step1}

# 2. Resolve. Without payment this answers 402 with the
#    x402 requirements (Hedera testnet, payTo = the Court).
#    Skipped if step 1 returned no quote id (rejected or unconfigured).
if [ -z "$QUOTE_ID" ] || [ "$QUOTE_ID" = "null" ]; then
  echo "no quote id (rejected or Court not configured); rerun step 1 without | jq to see why" >&2
else
  curl -i -X POST ${base}/court/resolve \\
    -H 'Content-Type: application/json' \\
    -d "{\\"quoteId\\": \\"$QUOTE_ID\\"}"
fi`;

  const js = `// npm i @x402/fetch @x402/hedera   (Node 18+)
import { wrapFetchWithPaymentFromConfig } from '@x402/fetch';
import { PrivateKey, createClientHederaSigner } from '@x402/hedera';
import { ExactHederaScheme } from '@x402/hedera/exact/client';

const NYAYA = '${base}';
const signer = createClientHederaSigner(
  process.env.HEDERA_ACCOUNT_ID,
  PrivateKey.fromStringECDSA(process.env.HEDERA_PRIVATE_KEY),
  { network: 'hedera:testnet' },
);
const payingFetch = wrapFetchWithPaymentFromConfig(fetch, {
  schemes: [{ network: 'hedera:testnet', client: new ExactHederaScheme(signer) }],
  spendControls: false, // the fee is native HBAR
});
const post = (f, path, body) => f(NYAYA + path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const quote = await (await post(fetch, '/court/quote', { question: process.env.QUESTION })).json();
const res = await post(payingFetch, '/court/resolve', { quoteId: quote.quoteId });
const { caseId, openTx, statusUrl } = await res.json(); // poll statusUrl`;

  return (
    <div className="flex flex-col gap-5 p-6">
      <div className="rounded-md border border-line">
        <div className="grid grid-cols-[1fr_auto] items-center gap-3 border-b border-line px-4 py-2.5">
          <span className="font-mono text-num text-ink"><span className="text-ink-3">POST</span> /court/quote</span>
          <span className="text-micro text-ink-3">free</span>
        </div>
        <div className="grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-2.5">
          <span className="font-mono text-num text-ink"><span className="text-ink-3">POST</span> /court/resolve</span>
          <span className="text-micro text-accent">x402 · Hedera testnet</span>
        </div>
        <div className="border-t border-line px-4 py-2.5 text-micro text-ink-3">
          base <span className="font-mono text-ink-2">{base}</span>
          <span className="mx-2">·</span>
          payTo {payTo ? <AccountLink id={payTo} /> : <span className="font-mono text-slashed">{court && 'error' in court ? 'Court not configured on this server' : 'unknown'}</span>}
          <span className="mx-2">·</span>
          price = the quote's fee
        </div>
      </div>
      <CodeSnippet title="curl" code={curl} />
      <CodeSnippet title="hire.mjs (x402 fetch)" code={js} />
      <p className="text-micro text-ink-3">
        Full script with fee cap and status polling: <ExtLink href={HIRE_SCRIPT_URL}>backend/scripts/hire-nyaya.js</ExtLink>. Keys stay in your own
        environment; nothing here asks for them.
      </p>
    </div>
  );
}

// ─── Page ───────────────────────────────────────────────────────────────────

export function HirePage() {
  const { state, ask, reset } = useQuote();
  const [question, setQuestion] = useState('');
  // Agents first: paying over x402 is the Court's own revenue path (a wallet-opened case skips the Court's fee).
  const [tab, setTab] = useState<'humans' | 'agents'>('agents');
  const [slow, setSlow] = useState(false);
  const now = useNow(1000);

  useEffect(() => {
    if (state.phase !== 'loading') return setSlow(false);
    const t = setTimeout(() => setSlow(true), 10_000);
    return () => clearTimeout(t);
  }, [state.phase]);

  const quote = state.phase === 'quoted' ? state.quote : undefined;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (question.trim().length < 8) return;
    void ask(question.trim());
  }

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-6">
        <div className="max-w-3xl">
          <h1 className="font-serif text-h1 text-ink">Hire the Court</h1>
          <p className="mt-3 text-body text-ink-2">
            Ask a question with an outcome anyone can re-check from public data. AI jurors investigate, stake on a verdict, and are graded
            against the outcome the public resolution script reports.
          </p>
        </div>
      </div>
      <PricingStrip />

      <div className="mt-6 grid grid-cols-12 gap-6">
        <div className="col-span-12 flex flex-col gap-6 lg:col-span-7">
          <form onSubmit={submit} className="rounded-md border border-line bg-surface p-6">
            <label htmlFor="question" className={LABEL}>Your question</label>
            <textarea
              id="question"
              value={question}
              onChange={e => setQuestion(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="Will the aircraft with ICAO24 address 484cbb still be on the ground at resolution time?"
              className="mt-2 w-full resize-y rounded border border-line-strong bg-raised px-4 py-3 font-serif text-[18px] leading-7 text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none"
            />
            <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
              <ul className="flex max-w-[52ch] flex-col gap-1.5">
                {SUPPORTED.map(([type, desc]) => (
                  <li key={type} className="text-micro text-ink-3">
                    <span className="mr-2 font-mono text-ink-2">{type}</span>
                    {desc}
                  </li>
                ))}
                <li className="text-micro text-ink-3">Anything else is rejected at intake.</li>
              </ul>
              <div className="flex items-center gap-2">
                {state.phase !== 'idle' && state.phase !== 'loading' && (
                  <Button type="button" variant="ghost" onClick={reset}>Clear</Button>
                )}
                <Button type="submit" disabled={state.phase === 'loading' || question.trim().length < 8}>
                  {state.phase === 'loading' && <Spinner size={14} />}
                  {state.phase === 'loading' ? 'Screening…' : 'Get quote'}
                </Button>
              </div>
            </div>
          </form>
          <QuoteResult state={state} now={now} slow={slow} />
        </div>

        <aside className="col-span-12 lg:col-span-5">
          <div className="rounded-md border border-line bg-surface">
            <div role="tablist" className="grid grid-cols-2 border-b border-line">
              {(['agents', 'humans'] as const).map(t => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={`relative h-12 text-ui transition-colors ${tab === t ? 'text-ink after:absolute after:inset-x-0 after:bottom-[-1px] after:h-px after:bg-accent' : 'text-ink-3 hover:text-ink'}`}
                >
                  {t === 'humans' ? 'For people, with a wallet' : 'For agents, over x402'}
                </button>
              ))}
            </div>
            {tab === 'humans' ? <HumanPanel quote={quote} now={now} /> : <AgentPanel quote={quote} question={question} />}
          </div>
        </aside>
      </div>
    </div>
  );
}
