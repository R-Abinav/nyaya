# Wallets (public addresses only)

Private keys live only in the gitignored `backend/.env`. Every row links to a public explorer.

| Role | EVM address | Hedera account | Link |
|---|---|---|---|
| Operator (Resolver / JurorTreasury / ShareMarket operator, `nyaya.eth` owner on Sepolia) | `0xbaeE5F07C834F3d6e04beA62db4f305EE4151a59` | `0.0.10465526` | [HashScan](https://hashscan.io/testnet/account/0.0.10465526) · [Etherscan](https://sepolia.etherscan.io/address/0xbaeE5F07C834F3d6e04beA62db4f305EE4151a59) |
| Court agent (x402 payTo for `/court/resolve`, opens cases, HCS submit key) | `0xd944730cf01986f011a4047f59c3e3985e7edebc` | `0.0.11759453` | [HashScan](https://hashscan.io/testnet/account/0.0.11759453) |
| **Builder-funded test payer** (hires the Court in our own tests; **not outside revenue**) | `0x9cb340b4e465a3727997f92bc1f1545a940558b8` | `0.0.11759750` | [HashScan](https://hashscan.io/testnet/account/0.0.11759750) |
| juror-4.nyaya.eth main (gen 1, from juror-a) | `0xDaB0Fbe4567C2e2d4676191E2aDd2F1a4eE5AA92` | `0.0.11759652` | [HashScan](https://hashscan.io/testnet/account/0.0.11759652) |
| juror-4 hot wallet (x402 payer) | `0xFfaf8176BCb37727B4c7e074C890eaf9fdA4D1E1` | `0.0.11759655` | [HashScan](https://hashscan.io/testnet/account/0.0.11759655) |
| juror-5.nyaya.eth main (gen 1, from juror-b) | `0xc48f1Af9818c8942E4eaC2482395eC903e1A2F59` | `0.0.11759682` | [HashScan](https://hashscan.io/testnet/account/0.0.11759682) |
| juror-5 hot wallet | `0xB5B67b83aAf6f9046B00ba6327BE565753578f5e` | `0.0.11759684` | [HashScan](https://hashscan.io/testnet/account/0.0.11759684) |
| juror-6.nyaya.eth main (gen 1, from juror-c) | `0xF42317C36F1d9cB1D03Be829707815738e4d53eC` | `0.0.11759704` | [HashScan](https://hashscan.io/testnet/account/0.0.11759704) |
| juror-6 hot wallet | `0x027C3Aee1289E1e5C3bF3619FfD33A3061666b05` | `0.0.11759708` | [HashScan](https://hashscan.io/testnet/account/0.0.11759708) |
| Retired (keys unavailable): juror-a / b / c (ETHOnline jurors) | see `backend/src/config/fleet.json` | 0.0.10500931 / 0.0.10521853 / 0.0.10521874 | history and shares kept |

HCS topics: ledger [`0.0.11759454`](https://hashscan.io/testnet/topic/0.0.11759454), verdicts [`0.0.11759456`](https://hashscan.io/testnet/topic/0.0.11759456).
