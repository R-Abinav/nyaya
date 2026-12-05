import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { formatUnits } from 'viem';
import { useWallet, useHederaBalance } from '../lib/wallet';
import { HEDERA_CHAIN_ID } from '../lib/chains';
import { ChainBadge } from './kit';

// The manual demo trigger (/admin/demo) is deliberately not in the nav: it stays reachable by URL only.
const NAV_LINKS = [
  ['/', 'Home'],
  ['/hire', 'Hire the Court'],
  ['/cases', 'Cases'],
  ['/ledger', 'Ledger'],
  ['/jurors', 'Jurors'],
  ['/my-positions', 'My positions'],
] as const;

// wagmi's useBalance returns {value, decimals}; the Hashio relay reports 18-decimal weibars.
function formatHbarBalance(value: bigint, decimals: number): string {
  const num = Number(formatUnits(value, decimals));
  return num < 0.0001 && num > 0 ? '<0.0001' : num.toFixed(4);
}

function WalletWidget() {
  const { address, isConnected, isConnecting, isWrongNetwork, isSwitching, connect, disconnect, switchToHedera } = useWallet();
  const { balance, isLoading: balanceLoading } = useHederaBalance();

  if (!isConnected) {
    return (
      <button
        type="button"
        onClick={() => void connect()}
        disabled={isConnecting}
        className="h-8 rounded-md border border-line-strong px-3 text-ui text-ink transition-colors hover:border-ink-3 hover:bg-raised disabled:opacity-50"
      >
        {isConnecting ? 'Connecting…' : 'Connect wallet'}
      </button>
    );
  }

  if (isWrongNetwork) {
    return (
      <button
        type="button"
        onClick={() => switchToHedera()}
        disabled={isSwitching}
        className="h-8 rounded-md border border-pending/60 px-3 text-ui text-pending transition-colors hover:bg-pending/10"
      >
        {isSwitching ? 'Switching…' : 'Wrong network · switch to Hedera testnet'}
      </button>
    );
  }

  return (
    <div className="flex h-8 items-center overflow-hidden rounded-md border border-line-strong">
      <span className="px-3 font-mono text-num text-ink-2" title={address}>
        <span className="text-ink-3">0x</span>
        {address?.slice(2, 6)}…{address?.slice(-4)}
      </span>
      {/* Live HBAR balance from the Hedera testnet RPC via wagmi; never a placeholder. */}
      <span className="border-l border-line-strong px-3 font-mono text-num text-ink tnum">
        {balanceLoading && !balance ? '…' : balance ? formatHbarBalance(balance.value, balance.decimals) : '—'}
        <span className="text-ink-3">ℏ</span>
      </span>
      <button type="button" onClick={disconnect} className="border-l border-line-strong px-3 text-micro text-ink-3 hover:bg-raised hover:text-ink" title="Disconnect wallet">
        Disconnect
      </button>
    </div>
  );
}

export function Layout() {
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    setMenuOpen(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `relative flex h-16 items-center px-3 text-ui transition-colors duration-150 ${
      isActive ? 'text-ink after:absolute after:inset-x-3 after:bottom-0 after:h-px after:bg-accent' : 'text-ink-3 hover:text-ink'
    }`;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-content items-center gap-8 px-6 xl:px-0">
          <NavLink to="/" className="flex items-center gap-2.5" aria-label="Nyaya home">
            <img src="/logo-no-bg.png" alt="" className="h-6 w-6 object-contain" />
            <span className="font-serif text-[22px] font-medium leading-none tracking-tight text-ink">Nyaya</span>
          </NavLink>

          <nav className="hidden flex-1 items-center md:flex" aria-label="Main">
            {NAV_LINKS.map(([to, label]) => (
              <NavLink key={to} to={to} end={to === '/'} className={linkClass}>
                {label}
              </NavLink>
            ))}
          </nav>

          <div className="ml-auto hidden items-center gap-3 md:flex">
            <ChainBadge chain="Hedera testnet" chainId={HEDERA_CHAIN_ID} />
            <WalletWidget />
          </div>

          <button
            type="button"
            aria-label="Toggle navigation"
            aria-expanded={menuOpen}
            className="ml-auto rounded p-2 text-ink-3 hover:bg-raised hover:text-ink md:hidden"
            onClick={() => setMenuOpen(o => !o)}
          >
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden>
              {menuOpen ? (
                <path d="M3 3L15 15M15 3L3 15" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              ) : (
                <path d="M2 5h14M2 9h14M2 13h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              )}
            </svg>
          </button>
        </div>
        {menuOpen && (
          <div className="border-t border-line px-6 pb-4 md:hidden">
            <nav className="flex flex-col" aria-label="Main mobile">
              {NAV_LINKS.map(([to, label]) => (
                <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `py-2.5 text-ui ${isActive ? 'text-ink' : 'text-ink-3'}`}>
                  {label}
                </NavLink>
              ))}
            </nav>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <ChainBadge chain="Hedera testnet" chainId={HEDERA_CHAIN_ID} />
              <WalletWidget />
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-content px-6 pb-24 pt-12 xl:px-0">
        <Outlet />
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-content flex-wrap items-center justify-between gap-4 px-6 py-6 text-micro text-ink-3 xl:px-0">
          <p>
            Money, stakes, shares and the Court ledger live on Hedera testnet. Juror identity lives in ENS on Sepolia. One operator key relays
            public results between them; it is not a bridge.
          </p>
          <p>Outcomes are operator-reported via a public resolution script.</p>
        </div>
      </footer>
    </div>
  );
}
