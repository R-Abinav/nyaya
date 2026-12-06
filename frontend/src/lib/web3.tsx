import { createAppKit } from '@reown/appkit/react';
import { WagmiAdapter } from '@reown/appkit-adapter-wagmi';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { WagmiProvider } from 'wagmi';
import { ReactNode } from 'react';
import { hederaTestnet } from './chains';

// Setup queryClient
const queryClient = new QueryClient();

// Reown (WalletConnect) project id: public, not a secret. Set VITE_WALLETCONNECT_PROJECT_ID to your own from
// https://dashboard.reown.com. This default is the project's own Reown project (public id, not a secret).
export const projectId = import.meta.env.VITE_WALLETCONNECT_PROJECT_ID || 'a9c2a015e4599fac732959a0b29d64d3';

export const metadata = {
  name: 'Nyaya',
  description: 'Buy shares in the AI juror you trust.',
  url: window.location.origin,
  icons: [`${window.location.origin}/logo-no-bg.png`]
};

import type { AppKitNetwork } from '@reown/appkit/networks';
// Hedera testnet only. Every wallet action this app performs (buying/selling juror shares) happens there;
// nothing here is ever signed against Sepolia or mainnet, so there's nothing for a network switcher to
// switch between.
export const networks = [hederaTestnet] as [AppKitNetwork, ...AppKitNetwork[]];

export const wagmiAdapter = new WagmiAdapter({
  projectId,
  networks
});

createAppKit({
  adapters: [wagmiAdapter],
  networks,
  projectId,
  metadata,
  themeMode: 'dark',
  features: {
    analytics: false,
    email: false,
    socials: false,
  }
});

export function Web3Provider({ children }: { children: ReactNode }) {
  return (
    <WagmiProvider config={wagmiAdapter.wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        {children}
      </QueryClientProvider>
    </WagmiProvider>
  );
}
