# P1 research notes (ENS records, ERC-8004, Bloxchain) — fetched 2026-12-05

## ENS record keys (use EXACTLY these; never invent keys)
- **ENSIP-25** (agent registry link): text key `agent-registration[<ERC-7930 registry address>][<agentId>]`, value `"1"`.
  - Sepolia ERC-8004 IdentityRegistry `0x8004A818BFB912233c491871b3d84c89A494BD9e` (verified on-chain: proxy, `getVersion()`="2.0.0", `name()`="AgentIdentity").
  - ERC-7930 encoding for Sepolia (chainId 0xaa36a7): `0x0001000003aa36a714` + 20-byte address (lowercase) →
    `0x0001000003aa36a7148004a818bfb912233c491871b3d84c89a494bd9e` (derived from the ENSIP-25 mainnet example layout: version 0x0001, chainType 0x0000, chainRefLen 0x03, chainRef, addrLen 0x14, addr).
- **ENSIP-26**: `agent-context` (entry point; free-form text/Markdown/JSON) and `agent-endpoint[<protocol>]` with protocols `mcp`, `a2a`, `web` (URL values).
- **ENSIP-31**: `payment-preference` — an ENSIP-24 *data* record (not a text record), value = concatenated ERC-7930 entries. Native HBAR on Hedera testnet (EVM chainId 296 = 0x0128): version 0x0001, chainType 0x0000, chainRefLen 0x02, chainRef 0x0128, addrLen 0x00 → `0x00010000020128` + `00` = `0x0001000002012800` (derived, not checked against a reference encoder). Only write it if the deployed resolver supports ENSIP-24 `data()`; otherwise state the gap honestly.

## ERC-8004 (Sepolia)
- IdentityRegistry `0x8004A818BFB912233c491871b3d84c89A494BD9e`, ReputationRegistry `0x8004B663056A597Dffe9eCcC1965A193B7388713`.
- `register(string agentURI) returns (uint256 agentId)`; `setAgentURI(uint256,string)`; `setMetadata(uint256,string,bytes)`.

## Bloxchain (Sepolia, catalog `createx-v1.1.0`, official-deployed-addresses.json updated 2026-12-02)
| Contract | Address |
|---|---|
| BasicFactory | `0xd0b7fb73518a6f02a06213c909ecb9f410c48da8` (code verified) |
| BasicAccount (template) | `0xcd82b509a099b69e612ebc8c20bbe9f900b17402` (code verified) |
| EngineBlox | `0x3500b5a7b73d691b32cec7bb7346dc16e78808a3` |
| SecureOwnableDefinitions | `0x45daf8a1ad56f9d6095df38e562dddcdbc2652e7` |
| RuntimeRBACDefinitions | `0xebf95ea80e5a5576f49b1458babbe5694e01c895` |
| GuardControllerDefinitions | `0xc3978841885f8c6f7b408b7264c63842d66d0b2c` |
- npm: `@bloxchain/sdk@2.0.2` (peer viem ^2.49.4), `@bloxchain/contracts@2.0.0`.
- `BasicFactory.cloneBlox(initialOwner, broadcaster, recovery, timeLockPeriodSec)` — must be sent by `initialOwner` EOA with explicit gas limit (Sepolia overlay maxTxGas 100000000). Timelock 1–90 days.
- Allowed action = GuardController target+selector whitelist AND RuntimeRBAC role grant. Unlisted target reverts `TargetNotWhitelisted`; ungranted signer reverts `NoPermission(signer)`. Time-locked requests are "held" until releaseTime (cancellable).
- Docs still to read when implementing: `docs/guard-controller.md`, `docs/runtime-rbac.md` in the Bloxchain-Protocol repo.
