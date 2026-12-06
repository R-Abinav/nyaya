import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { JurorMarket, ChainConfig, FleetJuror } from '../types';
import { formatUnits, parseUnits } from 'viem';
import { useBuyShares, useSellShares, useShareBalance } from '../lib/hooks';
import { HEDERA_CHAIN_ID } from '../lib/chains';
import { explorerUrl } from '../lib/format';
import { ExtLink } from './kit';
import { useWallet } from '../lib/wallet';
import { Button, Input } from './ui';
import { TxHashLink } from './tx-hash-link';

/**
 * Buys shares in one juror for real, on Hedera, via the connected wallet. Never routed through the
 * backend — the backend only ever provides read-only price/address data (useChainConfig/useJurorsMarket).
 * Shows the real gap between submit and confirmation, and a specific message for the compliance-block
 * revert, per the four UX requirements this was built against.
 */
export function BuySharesPanel({
  juror,
  chainConfig,
  fleetJuror,
  probationCases,
}: {
  juror: JurorMarket;
  chainConfig: ChainConfig | undefined;
  /** Registry entry from GET /fleet: status and on-chain graded count, used to explain a missing token honestly. */
  fleetJuror?: FleetJuror;
  /** GET /fleet rules.probationCases: graded cases a probation juror needs before it can be promoted. */
  probationCases?: number;
}) {
  const { isConnected, isWrongNetwork, connect, switchToHedera, isSwitching } = useWallet();
  const marketAddress = chainConfig?.contracts.JurorShareMarket ?? undefined;
  const { buy, phase, error, isComplianceBlock, hash, reset } = useBuyShares(marketAddress);
  const [amount, setAmount] = useState('1');

  const priceHbar = juror.sharePrice.priceTinybar ? Number(juror.sharePrice.priceTinybar) / 1e8 : null;
  const tradeValue = Number(amount) || 0;
  const fee = tradeValue * 0.02;
  const estimatedShares = priceHbar && juror.sharePrice.decimals !== null && tradeValue > 0
    ? (tradeValue / priceHbar).toFixed(2)
    : null;

  const status = fleetJuror?.status;
  if (!juror.sharePrice.registered) {
    const graded = fleetJuror?.trackRecord?.casesGraded;
    return (
      <div className="flex flex-col gap-2 rounded-lg border border-dashed border-line p-4">
        <p className="text-sm font-medium text-ink">No share token: nothing to buy</p>
        {status === 'probation' ? (
          <p className="text-xs text-muted-fg">
            This juror is on probation. It has no ATS share token, so its shares can't be bought or sold.
            {probationCases !== undefined && (
              <> Probation ends after {probationCases} graded case{probationCases === 1 ? '' : 's'}{graded !== undefined ? ` (${graded} so far, read from NyayaResolver)` : ''}.</>
            )}{' '}
            A token is issued only after that, as a separate operator step, not automatically.
          </p>
        ) : status === 'retired' ? (
          <p className="text-xs text-muted-fg">This juror is retired and never had a share token, so there is nothing to buy.</p>
        ) : (
          <p className="text-xs text-muted-fg">JurorShareMarket has no share token registered for this juror. Issuing one is a separate operator step.</p>
        )}
      </div>
    );
  }

  // Retired (GET /fleet): no new cases, so the price can no longer move on new verdicts. Buying is disabled here;
  // selling stays open so holders can exit at the current price.
  const isRetired = status === 'retired';
  const retiredNote = isRetired ? (
    <p className="rounded-lg border border-line px-3 py-2 text-xs text-muted-fg">
      Retired{fleetJuror?.retiredReason ? ` (${fleetJuror.retiredReason})` : ''}: this juror takes no new cases, so its return, and the price
      that follows it, will not change from new verdicts. Buying is disabled for that reason; holders can still sell below.
    </p>
  ) : null;

  const venue = (
    <p className="text-xs text-muted-fg">
      Trades settle on Hedera testnet (chain {HEDERA_CHAIN_ID}) through{' '}
      {marketAddress ? <ExtLink href={explorerUrl('contract', marketAddress)} className="font-mono">JurorShareMarket</ExtLink> : 'JurorShareMarket'}.
    </p>
  );

  if (!isConnected) {
    return (
      <div className="flex flex-col gap-3">
        {retiredNote}
        <Button onClick={() => void connect()} className="w-full">
          {isRetired ? 'Connect wallet to sell shares' : 'Connect wallet to trade shares'}
        </Button>
        {venue}
        <p className="text-xs text-muted-fg">
          Buying: you pay the trade value plus a 2% fee; 70% of the trade value funds the juror's treasury and 30% its redemption reserve.
          Selling: connect a wallet that holds this juror's shares and sell them back to the market at the current price, minus 2%, paid from
          this juror's redemption reserve. A sale the reserve can't cover reverts in full.
        </p>
      </div>
    );
  }

  if (isWrongNetwork) {
    return (
      <div className="rounded-lg border border-amber-400/30 bg-amber-400/5 p-4">
        <p className="text-sm font-medium text-ink">Wrong network</p>
        <p className="mt-1 text-xs text-muted-fg">Juror shares only trade on Hedera testnet. Switch your wallet's network to continue.</p>
        <Button className="mt-3 w-full" onClick={() => switchToHedera()} disabled={isSwitching}>
          {isSwitching ? 'Switching…' : 'Switch to Hedera testnet'}
        </Button>
      </div>
    );
  }

  const isBusy = phase === 'awaiting_signature' || phase === 'pending';

  return (
    <div className="flex flex-col gap-3">
      {retiredNote}
      {venue}
      {isRetired ? (
        <Button disabled className="w-full" title="This juror is retired and takes no new cases">
          Buying disabled: juror retired
        </Button>
      ) : (
      <>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <Input
          type="number"
          min="0.01"
          step="0.01"
          value={amount}
          onChange={e => setAmount(e.target.value)}
          disabled={isBusy}
          aria-label="HBAR amount to spend"
        />
        <span className="flex items-center px-2 text-sm text-muted-fg">HBAR</span>
      </div>
      {estimatedShares && (
        <p className="text-xs text-muted-fg">
          ≈ {estimatedShares} shares at {priceHbar?.toFixed(4)} HBAR/share, plus {fee.toFixed(4)} HBAR fee (2%)
        </p>
      )}

      <Button
        onClick={() => void buy(juror.address, tradeValue)}
        disabled={isBusy || tradeValue <= 0}
        className="w-full"
      >
        {phase === 'awaiting_signature' ? 'Confirm in wallet…' : phase === 'pending' ? 'Confirming on-chain…' : `Buy ${juror.name.replace('The ', '')} shares`}
      </Button>
      </>
      )}

      <AnimatePresence mode="wait">
        {phase === 'pending' && hash && (
          <motion.div
            key="pending"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="flex items-center gap-2 rounded-lg border border-accent/20 bg-accent/5 px-3 py-2 text-xs text-accent"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse" />
            Waiting for confirmation — <TxHashLink hash={hash} />
          </motion.div>
        )}
        {phase === 'success' && hash && (
          <motion.div
            key="success"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="rounded-lg border border-correct/20 bg-correct/5 px-3 py-2 text-xs text-correct"
          >
            Confirmed — <TxHashLink hash={hash} />
            <button className="ml-2 underline" onClick={reset}>Buy more</button>
          </motion.div>
        )}
        {(phase === 'error' || phase === 'reverted') && error && (
          <motion.div
            key="error"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className={`rounded-lg border px-3 py-2 text-xs ${isComplianceBlock ? 'border-amber-400/30 bg-amber-400/5 text-amber-300' : 'border-incorrect/20 bg-incorrect/5 text-incorrect'}`}
          >
            {isComplianceBlock && <p className="mb-1 font-medium">Compliance control triggered</p>}
            {error}
            <button className="ml-2 underline" onClick={reset}>Dismiss</button>
          </motion.div>
        )}
      </AnimatePresence>

      <SellShares juror={juror} marketAddress={marketAddress} priceHbar={priceHbar} />
    </div>
  );
}

/** Sell back to JurorShareMarket.sell(juror, shares). Balance is the wallet's live balanceOf on the ATS token. */
function SellShares({ juror, marketAddress, priceHbar }: { juror: JurorMarket; marketAddress: string | undefined; priceHbar: number | null }) {
  const decimals = juror.sharePrice.decimals;
  const balance = useShareBalance(juror.sharePrice.tokenAddress);
  const { sell, phase, error, hash, reset } = useSellShares(marketAddress);
  const [amount, setAmount] = useState('');
  const raw = balance.data as bigint | undefined;
  // Exact decimal string (no float rounding, no 1e-8 notation) so "max" always parses back to <= raw.
  const heldText = raw !== undefined && decimals !== null ? formatUnits(raw, decimals) : undefined;
  const held = heldText !== undefined ? Number(heldText) : undefined;
  let sharesRaw: bigint | null = null;
  try {
    sharesRaw = decimals !== null && Number(amount) > 0 ? parseUnits(amount, decimals) : null;
  } catch {
    sharesRaw = null;
  }
  const tooMany = sharesRaw !== null && raw !== undefined && sharesRaw > raw;
  const proceeds = priceHbar !== null && Number(amount) > 0 ? Number(amount) * priceHbar * 0.98 : null;
  const isBusy = phase === 'awaiting_signature' || phase === 'pending';

  return (
    <div className="mt-3 flex flex-col gap-2 border-t border-line pt-4">
      <p className="text-[10px] uppercase tracking-widest text-muted-fg">Sell shares</p>
      <p className="text-xs text-muted-fg">
        You hold{' '}
        {balance.isLoading ? '…' : balance.error ? <span className="text-incorrect">balance unreadable: {balance.error.message.split('\n')[0]}</span> : held !== undefined ? <span className="font-mono text-ink">{heldText}</span> : '—'}{' '}
        shares (balanceOf on the juror's ATS token).
      </p>
      {held !== undefined && held > 0 && (
        <>
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Input type="number" min="0" step={decimals ? 1 / 10 ** decimals : 1} value={amount} onChange={e => setAmount(e.target.value)} disabled={isBusy} aria-label="Shares to sell" placeholder="shares" />
            <button type="button" className="px-2 text-xs text-muted-fg underline decoration-dotted hover:text-ink" onClick={() => setAmount(heldText ?? '')} disabled={isBusy}>max</button>
          </div>
          {proceeds !== null && (
            <p className="text-xs text-muted-fg">≈ {proceeds.toFixed(4)} HBAR after the 2% fee, at {priceHbar?.toFixed(4)} HBAR/share, paid from this juror's redemption reserve</p>
          )}
          {tooMany && <p className="text-xs text-incorrect">More than you hold.</p>}
          <Button onClick={() => sharesRaw && void sell(juror.address, sharesRaw)} disabled={isBusy || !sharesRaw || tooMany} className="w-full">
            {phase === 'awaiting_signature' ? 'Confirm in wallet…' : phase === 'pending' ? 'Confirming on-chain…' : 'Sell shares'}
          </Button>
        </>
      )}
      {phase === 'pending' && hash && <p className="text-xs text-pending">Waiting for confirmation — <TxHashLink hash={hash} /></p>}
      {phase === 'success' && hash && (
        <p className="text-xs text-correct">
          Sold — <TxHashLink hash={hash} />
          <button className="ml-2 underline" onClick={() => { reset(); setAmount(''); void balance.refetch(); }}>Done</button>
        </p>
      )}
      {(phase === 'error' || phase === 'reverted') && error && (
        <p className="text-xs text-incorrect">
          {error}
          <button className="ml-2 underline" onClick={reset}>Dismiss</button>
        </p>
      )}
    </div>
  );
}
