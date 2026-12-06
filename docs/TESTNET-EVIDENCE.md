# Testnet evidence

Every claim here is a real transaction, on Hedera testnet or Sepolia as each section says.

**Step 12 redeployed everything.** Nearly every address below the current-deployment table is now historical: the transaction happened and the assertion was real, but the contract it ran against is not the one live today. Every section from here on is marked explicitly, so a reader always knows which rows describe the system as it stands now versus proof that predates it. Look a Hedera hash up on HashScan (`https://hashscan.io/testnet/transaction/<hash>`), a Sepolia hash on Etherscan (`https://sepolia.etherscan.io/tx/<hash>`).

## Current live deployment

From `packages/contracts/deployments/hedera.json` and `deployments/sepolia.json`, both unconditionally rewritten by step 12's deploy scripts (`npm run deploy:hedera`, `npm run deploy:sepolia`). The Hedera addresses below are the result of **two** redeploys after step 12's first pass — see "Fixing the orphaned ATS wiring" below for why, both real mistakes made and fixed in the same sitting, not hidden.

| Contract | Chain | Address |
|---|---|---|
| `JurorTreasury` | Hedera | `0x5e4926105e27561819D53b5D4128bE6D5549A79A` |
| `NyayaResolver` | Hedera | `0x5bcFdccdF1f9cFB1C240806D8C9539C098Cf47D1` — has `cancel` and `openCaseFromTreasury` from genesis |
| `JurorShareMarket` | Hedera | `0x732c1D6217dC40E0744023A586a8DcfA40fDF0e8` — third instance; `registerShareToken` now skips `addToControlList` for an address already listed, the fix a market redeploy needed |
| `JurorShareDistributor` (juror A) | Hedera | `0xf7e84ec94b66a560becaa32aa6bf4e56e20f4322` — fresh, bound to the current resolver, working |
| `nyaya.eth` | Sepolia | tokenId `49155000663129042724818658837135340840687891215554050414247186218822100058112` — **unchanged by the redeploy**, still the same registration from step 10 |
| Subregistry (`UserRegistry` proxy) | Sepolia | `0x3443Ac4C15D15f1fc35Aef542A77A22220631BDf` |
| Resolver (`PermissionedResolver` proxy) | Sepolia | `0xa8B68dE34484752B6BbA123d53A3445cB79b79a7` |
| `NyayaAnchor` | Sepolia | `0x651E71981Ac4618554cf63B0d2033C91226eB362` |

Juror A's ATS share token (`0x5cCdEAdc7859cB6AB9d5a8bB763ce9Ac3dB1D86c`, NYJA) is unchanged and not redeployed — the current market and distributor above are both correctly wired to it, proven in "Fixing the orphaned ATS wiring" below.

## Historical: proofs before the step 12 redeploy

These addresses are no longer live. A proof marked **(1) stands** exercised a mechanism that doesn't depend on which contract instance ran it — the transaction is real and the assertion holds regardless of the redeploy. A proof marked **(2) needs re-proving** exercised something specific to the now-superseded instance (a role grant, a wiring, an instance-specific defect) and should not be read as describing the current live system until it's re-run.

| Contract | Address | Status |
|---|---|---|
| `JurorTreasury` (Hedera, pre-step-12) | `0x2da722390d6cA31741619837cC7e9966cb00E39A` | Superseded. Steps 6/7's transactions against it: **(1) stands** — the treasury/lock/slash mechanism doesn't depend on instance identity |
| `NyayaResolver` (Hedera, pre-step-12) | `0xeD67F63B90Af9c436B36A37f048f259568F05ac5` | Superseded. **Predated both `cancel` and `openCaseFromTreasury`** — this was the whole reason step 9 and this redeploy exist. Step 6's settlement/skim proof: **(1) stands**. Cancellation and `openCaseFromTreasury` were never proven live at all (see the gap note in step 12's section) |
| `JurorShareMarket` (Hedera, pre-step-12) | `0xCa8f98130a054F7Ec42cf36416af9E4B892B0A28` | Superseded. Step 7's third-party-buy proof: **(1) stands** as a demonstration that buying mints correctly |
| `JurorTreasury` / `NyayaResolver` / `JurorShareMarket` (Hedera, step-12 first pass) | `0xF3C5a058938F64aBC5529Ef9b7417C4173EfB345` / `0xc15F9b225081A736dE71CC64667D12C41EBeb22A` / `0xD1F487e12a1aC24B127354c61D2D521E52E2F3d7` | Superseded within the same session, by two mistakes made fixing the orphaned ATS wiring (see below): a repair script wrongly permanently locked this resolver's `distributionAddress(jurorA)` to the old, incompatible distributor, and separately `registerShareToken` on this market reverted `ListedAccount` for juror A (already blocked from a prior registration). Never had a real transaction run against it for anything beyond the wiring calls that exposed both bugs — **no proof stands or needs re-proving against these addresses specifically**, they simply stopped being live before anything else happened |
| `JurorShareDistributor` (juror A, bound to the pre-step-12 resolver) | `0xd6b852e504c9d3df3a27297ef83236f2987da90e` | Superseded, permanently orphaned by design (its `resolver` is `immutable`). Step 6's declare/claim proof: **(1) stands** as evidence the mechanism works. Fixed going forward with a fresh distributor — see below, not a rewiring of this one |
| Juror A's ATS share token | `0x5cCdEAdc7859cB6AB9d5a8bB763ce9Ac3dB1D86c` | Not redeployed, not superseded — still the live token (NYJA). Step 7's compliance-blocking proof: **(1) stands**, since the control list lives on the token itself, independent of which market holds `ROLE_ISSUER`, and this is re-confirmed fresh against the current market below |
| `HederaSmoke` (step 2) | `0x8633049775ef7952DD6C169865D426D7818Fd505` | Always throwaway. **(1) stands**, trivially — it never claimed to be part of the live system |
| ATS factory / resolver | `0.0.9213391` / `0.0.9212226` | Not ours, not touched by this redeploy. **(1) stands** |
| `UserRegistry` proxy (Sepolia, pre-step-12 subregistry) | `0x26eb6BfF38771Bf71bc6f43d7740Df65D5Eba36c` | Superseded. Step 10's deploy/wire/subname/EAC proof: **(2) needs re-proving** — re-proven fresh in step 12's own section below, against the new instance |
| `PermissionedResolver` proxy (Sepolia, pre-step-12 resolver) | `0xd0Ad97B7D87417fD2b3D497bEc74E1055459C023` | Superseded. Same as above: **(2) needs re-proving** — done, see step 12 |
| `NyayaAnchor` (pre-step-12) | `0xAbAEb818767865CC9eE4CA2565D7B49f17a8A98D` | Superseded. Step 11's relay proof: **(1) stands** as evidence the relay mechanism and event shapes are correct; **(2) needs re-proving** for fresh data against the current anchor specifically, but there is nothing to relay yet — the new resolver has zero settled cases (`caseCount() == 0`, checked live), so there is no real Hedera activity to mirror until a case actually settles there |

**Juror subname tokenIds under the OLD (now-superseded) subregistry** — `juror-a.nyaya.eth` `50668348104621293528748333114381292679190162783697188807632269532739928064000`, `juror-b.nyaya.eth` `64354008148194235229762394817807961894461774901824453356376610598100110671872`, `juror-c.nyaya.eth` `33527154775277864832870978416866926625423354425139564372825219847453627383808` — belong to a registry that no longer manages nyaya.eth. Fresh tokenIds under the new subregistry are in step 12's own section.

Each juror's own address (`juror-a` `0x1bb269c63ea41458D6Bc886448200E3621347D30`, `juror-b` `0x86Ab16ed1B5278798C4bb0c11Daf3b83dD2F7D60`, `juror-c` `0xD6587a0b4022F4386424BA3c9E0bB7919De6Bc6d`) is unchanged — the same throwaway keys were reused across the redeploy, since a juror's identity doesn't depend on which registry instance manages its subname.

## Step 2: Foundry reaches Hedera

> **(1) Stands, unaffected by the step-12 redeploy.** `HederaSmoke` was always throwaway; this proves the toolchain, not any part of the live system.

Proves Foundry can deploy and transact through Hedera's JSON-RPC relay, before anything was built on top.

| What | Value |
|---|---|
| Contract | `HederaSmoke` at `0x8633049775ef7952DD6C169865D426D7818Fd505` |
| Deploy | `0x3315103fc029c487c6f1601b7b47533e7a40bc0021fb1e6ced825522f7b1c21f` |
| `ping` call | `0xb87ab4b09a8e487c673ff76b85a7b66c4c80755ee4710c87a9380d4f6b349093` |

Two things came out of this run, both now relied on by later code: contracts see **tinybars** (10¹⁰ weibars sent arrived as `msg.value == 1`), and `evm_version = "cancun"` really is supported, because `ping` executed an MCOPY instruction.

## Step 6: the skim reaches shareholders

> **(1) Stands as evidence the skim mechanism works** — declare-through-ATS, paid-by-distributor is real. **Ran against a superseded resolver** (`0xeD67F63B90Af9c436B36A37f048f259568F05ac5`, predated `cancel`/`openCaseFromTreasury`) **and a now-orphaned distributor**. The same mechanism is re-proven fresh against the current resolver and a fresh distributor in "Fixing the orphaned ATS wiring", below step 12.

The 20% skim leaves the resolver, is declared as a dividend on the live ATS token, and is claimed by a real holder. This is what makes "declared through ATS, paid by our distributor" a description of what happens rather than a plan.

| What | Value |
|---|---|
| `JurorShareDistributor` | `0xd6b852e504c9d3df3a27297ef83236f2987da90e` |
| Deploy | `0x62e39dde8b4b35742f800a275b3f23700a40efb18234e2fed90cd72e7e1bdf5f` |
| `grantRole(ROLE_CORPORATE_ACTION)` on the ATS token | `0x131e04882f4b7cebe16a162d55f1f3d77a2cb42f82ea0c1d868289243b35f9d2` |
| `setDistributionAddress` on the resolver | `0x82366ca86bdea08e9d2149185c7bfbf3cbba42b377fea55eb4000bc927f5e966` |
| The case that earned the skim | open `0x221827ee9fd362d09f0b4d82db8d60e94fdd339c30947154b2f1361c9741ab79`, commit `0x06d25f2a789862fa67622fd1c384b65040485feb99798d58519da1d60674f986`, reveal `0x1116f97e252ce2d5786bab2214af186de0a66903dac0a8af7f60231a924e0641`, outcome `0xab1314fab42a45aa0a5753aec59672dde95eaa7d31dc2585e1b27e8574dbd8a7`, settle `0xd455896bc62dde24b9d9e8592e60f56e9a8fe9a610ccdfb5238d0f2b980843f5` |
| `releaseDistribution` (skim leaves the resolver) | `0xea10ef5b9f2083889d3763f36f631c94c1328b7ad0d1133036487b3c8b947f22` |
| `declare` (ATS snapshots holders) | `0x12568cc43c822cbbb19f197936e6517f35556ea3881115597fcb25f25d63aeeb` |
| `claim` (holder receives HBAR) | `0x18008069ff01aab0bc09765812455dd32b42f61c50a4ea3f88c77f35fb8b00bb` |
| Skim declared / ATS said owed / holder received | 0.4 HBAR / 0.4 HBAR / 0.4 HBAR |

The case was real: a 2 HBAR bounty, the juror staking 2 HBAR, committing, revealing after the commit deadline passed, and the operator reporting the outcome after the resolution time. Settlement produced a 0.4 HBAR skim, which is 20% of the juror's 2 HBAR net profit. Each deadline was waited out in real time, because there is no `vm.warp` on a live network.

### What ATS's dividend actually did

`declare()` handed ATS a per-unit rate of `4000000000000000000000000` at 18 `amountDecimals`. ATS snapshotted the holder at 1,000 units and reported the entitlement as the exact fraction `40000000000000000000000000 / 1000000000000000000`, which is 40,000,000 tinybars, or 0.4 HBAR. The holder claimed and received exactly that.

ATS declared and computed; it moved nothing. This contract paid. That is "declared through ATS, paid by our distributor", as a description of transactions rather than a plan.

### The divergence result

Six behaviours checked against `test/mocks/MockAtsToken.sol`, and the mock matches real ATS on every one:

| Behaviour | Result |
|---|---|
| A record date of "now" is accepted | same, ATS stored `recordDate 1789232939` |
| `recordDateReached` is true immediately | same |
| The snapshot caught the existing holder | same, `balanceAtSnapshot 1000` |
| Entitlement matches the mock's formula | same, both 40,000,000 tinybars |
| The holder received what ATS said | same, 0.4 HBAR |
| Dividend ids are 1-based | same, id 1 |

The run first reported the fifth row as a difference. That was a unit bug in the reporting script, not in any contract: provider balances are weibar (18 decimals) while contract figures are tinybars (8), so an exactly correct payout appeared to differ by 10¹⁰. The script now converts before comparing.

## Step 7: ATS shares, issued and compliance-enforced

> **(1) Stands.** The compliance-blocking proof holds regardless of instance: `AccountIsBlocked` comes from the token's own control list, not from anything a market checks. The third-party-buy proof ran against a since-superseded market, but the same buy (and the compliance block) is re-proven fresh against the current market in "Fixing the orphaned ATS wiring", below step 12 — including a real bug that re-registering juror A on a new market surfaced and fixed.

The unit tests run against `test/mocks/MockAtsToken.sol`. These transactions are the same behaviour against the real Asset Tokenization Studio deployment on testnet.

| What | Value |
|---|---|
| Juror share token (ATS equity) | `0x5cCdEAdc7859cB6AB9d5a8bB763ce9Ac3dB1D86c`, "Nyaya Juror A Share" / NYJA |
| `deployEquity` | `0xfce22265fadc8c7a91bc835a3678610f22cdfb7d4caf8dea0481da28be95a452` |
| Registering the token with `JurorShareMarket` | `0x0aefae4d8fd5285dba2f733c2885d8d3603f4b9c79117a8ce4e131b59bff6ad1` |
| Third-party buy, succeeded | `0xfb537dbc3a49a0466b290f8fb999d05234a81b6ec49307bba194e88714a26cd1` |
| Blocked buy, juror's own key | `0xa7317029db1977d694aadc976a10b90de57f2c18ef6fbc1cdc8eaace78773d41`, status 0, `AccountIsBlocked(0xAD93109d571E527aA51Cc56A8E0682862866A69c)` |
| Blocked buy, juror's hot wallet | `0x9ef8dd9bb1f51a1ac81d07391ef806b154cdfdadbf28f9eaa8d16a04e672d80c`, status 0, `AccountIsBlocked(0x7a900064d35fed347BAc5418Bc5F6C5768622D8c)` |

Both rejections are on-chain with status 0, and the error was decoded from the mirror node's `error_message`, not only from a local `eth_call`. A judge can open either hash on HashScan.

Addresses involved: ATS factory `0.0.9213391`, ATS resolver `0.0.9212226` (alias `0xba2d5fc2083a0b8f164c50e65d782087fba18e0a`), juror key `0xAD93109d571E527aA51Cc56A8E0682862866A69c`, juror hot wallet `0x7a900064d35fed347BAc5418Bc5F6C5768622D8c`.

What the three trades establish together:

- **A third party can buy.** The buyer received 1,000 share units, minted by ATS at the market's request.
- **ATS's own compliance registry rejects the juror's addresses.** Both rejections come back as `AccountIsBlocked(address)` raised inside ATS, not from a check of ours. `JurorShareMarket` deliberately contains no matching check, so this is the compliance registry doing the work.
### The divergence result, which is why this run existed

`test/mocks/MockAtsToken.sol` reproduces ATS's `mint` as a role check followed by a compliance check. Real ATS runs six further checks before compliance: `onlyOperational`, `onlyActivated`, `onlyUnpaused`, `onlyWithoutMultiPartition`, `onlyUnrecoveredAddress` and `onlyWithinMaxSupply`. Any of those could have fired first and returned a different error, which would have meant the mock was testing a path real ATS never takes.

**None of them fired.** Both blocked buys came back with exactly `AccountIsBlocked(address)`, carrying the blocked address, from the compliance check. So the mock's role-then-compliance ordering is validated against the real contracts rather than assumed, and the fast unit tests exercise the same path production does. If a future ATS version changes that order, re-running `ats:prove` is what would catch it.

Reproduce with `npm run ats:issue` then `npm run ats:prove` in `packages/contracts`.

## Step 10: ENSv2 identity on Sepolia, real protocol contracts

> **(2) Needs re-proving, and already has been** — see step 12 below. Everything in this section ran against the subregistry/resolver instances step 12 superseded (`0x26eb6BfF...` / `0xd0Ad97B7...`). The one exception is registering `nyaya.eth` itself: that registration is **unchanged and still current** — step 12 reused its tokenId/expiry rather than re-registering, so "Registering nyaya.eth" below still describes the live name, just not the live subregistry/resolver.

First contact with Sepolia. Every address and function signature was verified against the real deployment before being called, not assumed from the SDK or the docs alone: see `.claude/rules/contracts.md`'s "ENS scripts" section for the two real surprises that verification caught (`getSubregistry`/`getResolver` taking a label, not a tokenId; a commit-reveal wait that needed to be timed from the chain, not from before the commit was sent).

### Registering nyaya.eth

| What | Value |
|---|---|
| Availability check | `isAvailable("nyaya")` → `true`, checked live before spending anything |
| Price | `getRegisterPrice("nyaya", 28 days, MockUSDC)` → base 613,701 + premium 0 = 613,701 units (6 decimals), paid in a free-mint testnet token — `register()` takes a strict `IERC20 paymentToken`, there is no native-ETH path |
| `commit` | `0xc2aed90c9cdecc57dd8f67450450a40abe9188797e77e8d1eee37eb33d7531b8` |
| `MockUSDC.mint` | `0xe51eb4701a503e220025009b36db6986c5ff8678c9533edb6165f05a3a223ed9` |
| `MockUSDC.approve` | `0xbc11aaef8ee3b96a12e232fa6f9362c2976d895a1404226e268c2d8338f44cce` |
| `register` | `0x0a7e46bcefe733e2e3ad3c80a8513936337d1aef69f978e8697face839ec784e` |

`nyaya.eth` registered to the operator with subregistry and resolver deliberately left at zero — see the rule file for why — for 28 days (`MIN_REGISTER_DURATION`), expiring 2026-10-10.

### Deploying and wiring our own subregistry and resolver

| What | Value |
|---|---|
| Deploy `UserRegistry` proxy via `VerifiableFactory` | `0xb0e175a751ad373ba306b9b780b4e07b6a706682c61aa4fbef051bd421acbe9c` |
| Deploy `PermissionedResolver` proxy via `VerifiableFactory` | `0x035d798d603fead4f5cf68a2ac09c923c621bae209c44722d680a166d2225933` |
| `ETHRegistry.setSubregistry(nyaya, ourRegistry)` | `0x82b885164496ec25d6ef994b2a6bc84578d55cec13b361cd1ce409c509b44a7e` |
| `ETHRegistry.setResolver(nyaya, ourResolver)` | `0xf0a0104d34f30efc716754b1e665c9b9c6f49754d2bca1844d2a15fa28e02d30` |

Both deploys were verified on-chain, not just by a successful receipt: each script reads back `roles(ROOT_RESOURCE, operator)` on the freshly deployed proxy and asserts it covers exactly the bitmap requested. Both wiring calls were verified by re-reading `getSubregistry("nyaya")` / `getResolver("nyaya")` afterward and confirming they return our addresses.

### Creating the three juror subnames

| Subname | tokenId | Juror key (throwaway) | `register` tx |
|---|---|---|---|
| `juror-a.nyaya.eth` | `50668348104621293528748333114381292679190162783697188807632269532739928064000` | `0x1bb269c63ea41458D6Bc886448200E3621347D30` | `0x18a71bde706ea914ea77cfe27cb1b6849568cb8bc9d602aee7d194e3df743b4c` |
| `juror-b.nyaya.eth` | `64354008148194235229762394817807961894461774901824453356376610598100110671872` | `0x86Ab16ed1B5278798C4bb0c11Daf3b83dD2F7D60` | `0xf0a35c460b9c0eb4268ed3aa6fb75482c57dee27687abeae955e375db222f44c` |
| `juror-c.nyaya.eth` | `33527154775277864832870978416866926625423354425139564372825219847453627383808` | `0xD6587a0b4022F4386424BA3c9E0bB7919De6Bc6d` | `0x63920fd4c6e7ef2e3f5b2b0661d81063d9ce124fe2de5dfc297faf448315adf9` |

Each juror key is a fresh throwaway account generated on the spot and printed once to the terminal; none is stored in `.env` or the repo, and none is reused elsewhere.

### Enhanced Access Control: grants and the proof

Grants — `PermissionedResolver.authorizeTextRoles(subname, key, jurorAddress, true)`, one per juror per key:

| Subname | `"profile"` grant tx | `"strategy"` grant tx |
|---|---|---|
| `juror-a.nyaya.eth` | `0x4b2b64a9f4ea2e44ad0c96c4f756fbc0485f5219ed7fdf5ec0dd1b1eae77031b` | `0x32f3f0fb05ad4b5184b391f51fc721108a95c8eec5430aca75cd985cf68eda76` |
| `juror-b.nyaya.eth` | `0xdee7200c99346450053517e720b31c675720e3bbce72caca051027384435fa36` | `0xc5feebee6011e560e9a13bc16aa570afcd37d2b76e917021cc0bd3751775fe85` |
| `juror-c.nyaya.eth` | `0xbe2b1cc0658208d9671b645eb9139b17c9b13902ee8d627b2ae8440eed950abe` | `0x03810e4f661a955bf210fadd65151cdf22b653957ca2341889c649671ab169f2` |

The proof, for all three jurors: the juror's own key writes `profile` (positive control — this must succeed, or a rejected `score` write would prove nothing), the same key attempts `score` (must fail, specifically), the operator writes `score` on the same subname (must succeed), and `text(node, "score")` is read back to confirm it holds the operator's value, not the juror's rejected attempt.

| Subname | Juror writes `profile` (succeeds) | Juror attempts `score` (fails) | Rejection error | Operator writes `score` (succeeds) |
|---|---|---|---|---|
| `juror-a.nyaya.eth` | `0x21c3e1de0988529dc231f339cf703c691fe82f6c1647c2915659b5ca112348ab` | `0xd63b7673e59eb2d0c821cce0f25660ec9d5f49f79214d09ca622b42c911bd7a3` (status 0) | `EACUnauthorizedAccountRoles` | `0x64c812fc8471459c2cafe0c623d2d0f32b7bc241ad2d0a85c3a17fd703104af1` |
| `juror-b.nyaya.eth` | `0xaa961ccfc790a7c11c64fd0c36028f5c2dfb7d9cbc43ab2b61f42d060e1d4431` | `0x464ec09cc29d918c8f274665eab25f43b10422913becffd6d5c0b5456317e383` (status 0) | `EACUnauthorizedAccountRoles` | `0x1d7184d4560cc7f7db9f285cd0b615555d3281e5fc8cd3b5738b45d84a50e3e8` |
| `juror-c.nyaya.eth` | `0xa3bb28d6ad52f471f4aedd25f25796c9ad6ad8a7aaea368ecfe341b27360c710` | `0x21d90077efc47b1edb88d9b441bc22b7530acc67d990b280df1e260f12178b58` (status 0) | `EACUnauthorizedAccountRoles` | `0x1c8a9fe0a584d95ab75061b74f53bc28854bcdc8996202aa42809451f8e00fb3` |

Every rejection is on-chain with status 0, and the specific error — `EACUnauthorizedAccountRoles`, not a bare revert — was decoded by replaying the same call as `eth_call` at the block the failed transaction landed in. A public Sepolia RPC endpoint supports this directly; Hedera's Hashio does not, which is why step 7's evidence needed the mirror node instead. All 12 assertions across the three jurors passed (`npm run ens:prove`'s own output).

Reproduce with, in order: `npm run ens:register`, `ens:subregistry`, `ens:resolver`, `ens:wire`, `ens:subnames`, `ens:eac`, then `JUROR_PK=<printed by ens:subnames> JUROR_B_PK=<...> JUROR_C_PK=<...> npm run ens:prove` in `packages/contracts`.

## Step 11: the Sepolia anchor, relaying real Hedera settlement data

> **(1) Stands as evidence the relay mechanism and event shapes are correct.** **Ran against a superseded anchor** (`0xAbAEb818...`, replaced by `0x651E7198...` in step 12). Not yet re-proven with fresh data against the current anchor — not because it's hard, but because there's nothing real to relay yet: the current live resolver has settled zero cases (`caseCount() == 0`, checked live on `0xc15F9b22...`). This section documents the mechanism working, not the current anchor's contents, which are empty.

`NyayaAnchor` deployed at `0xAbAEb818767865CC9eE4CA2565D7B49f17a8A98D` (deploy tx `0xa22022c7087c1ae478afaeaf804b1ecd855aed1776413b2e988e01dbda8bcf34`). No case was opened or settled fresh for this step: every event below mirrors real data already read directly off the Hedera resolver and distributor deployed at `0xeD67F63B90Af9c436B36A37f048f259568F05ac5` / `0xd6b852e504c9d3df3a27297ef83236f2987da90e` — the same step-6 case this file already documents, re-decoded from its own transaction receipts rather than retyped from the earlier prose, to catch a mismatch if one existed.

### Verdict and ReturnCheckpoint (mirrors the step-6 case, case 1, juror A)

Read live from Hedera before relaying: `JurorSettled` decoded from settle tx `0xd455896bc62dde24b9d9e8592e60f56e9a8fe9a610ccdfb5238d0f2b980843f5` (result `Correct`, stake 200,000,000 tinybars, x402Spend 0, net +200,000,000), `commitments(1, jurorA)` for the ruling (`Yes`, since `revealed = true`), and `cumulativeNet` / `cumulativeCapital` for juror A (200,000,000 / 200,000,000 — confirmed to be exactly this case's contribution and nothing later, see below).

| What | Value |
|---|---|
| `recordVerdict` (Sepolia) | `0x8671c9e0d83a7c9b57e106f049c60dd7a390e55c48d11af9f9603067cd71fccc` |
| `Verdict` fields emitted | `caseId=1, juror=0xAD93109d571E527aA51Cc56A8E0682862866A69c, result=Correct(0), ruling=Yes(2), stake=200000000, x402Spend=0, net=200000000` |
| `recordReturnCheckpoint` (Sepolia) | `0x7e57b376ef6844770c851d8f9be736cf170cab34e0ecb3cb2ff1ec9e32e01969` |
| `ReturnCheckpoint` fields emitted | `caseId=1, juror=0xAD93109d571E527aA51Cc56A8E0682862866A69c, cumulativeNet=200000000, cumulativeCapital=200000000` |
| Mirrors Hedera tx | `0xd455896bc62dde24b9d9e8592e60f56e9a8fe9a610ccdfb5238d0f2b980843f5` |

The relay script checked, before trusting the live cumulative totals, that no case after case 1 has settled or been cancelled for juror A. Juror A does have a commitment on case 2 (the grace-boundary proof's deliberately abandoned case, proving the defect `cancel` was later built to fix), but that case is neither settled nor cancelled — `cancel` doesn't even exist on this deployed resolver — so it cannot have touched the totals, and the check passed honestly rather than being skipped.

### Distribution (mirrors the step-6 dividend, dividend 1, juror A)

Read live from Hedera before relaying: `DividendDeclared` decoded from declare tx `0x12568cc43c822cbbb19f197936e6517f35556ea3881115597fcb25f25d63aeeb` (pot 40,000,000 tinybars, amountPerUnit 4,000,000,000,000,000,000,000,000 — the distributor's own fixed-point rate, not a tinybar figure), and `DividendClaimed` decoded from claim tx `0x18008069ff01aab0bc09765812455dd32b42f61c50a4ea3f88c77f35fb8b00bb` (holder `0x1BF897b2D08fd7Ef24323C2783eE4B1b3eab1624`, amount 40,000,000 tinybars).

| What | Value |
|---|---|
| `recordDistributionDeclared` (Sepolia) | `0x177d08f74581ac9e9f78bbc786e699b37cae6bf21a99deecf5f1839787a643bb` |
| `Distribution` fields emitted | `juror=0xAD93109d571E527aA51Cc56A8E0682862866A69c, dividendId=1, kind=Declared(0), holder=0x0, amount=40000000, amountPerUnit=4000000000000000000000000` |
| `recordDistributionClaimed` (Sepolia) | `0xe900adbdd07592d2a65ba58a2a8d7e452363bab3dd4a27bb2dabbe7ad19dfb77` |
| `Distribution` fields emitted | `juror=0xAD93109d571E527aA51Cc56A8E0682862866A69c, dividendId=1, kind=Claimed(1), holder=0x1BF897b2D08fd7Ef24323C2783eE4B1b3eab1624, amount=40000000, amountPerUnit=0` |
| Mirrors Hedera tx | declare `0x12568cc43c822cbbb19f197936e6517f35556ea3881115597fcb25f25d63aeeb`, claim `0x18008069ff01aab0bc09765812455dd32b42f61c50a4ea3f88c77f35fb8b00bb` |

### Non-operator rejection

A freshly generated, unrelated Sepolia address attempted `recordVerdict` directly against the deployed anchor (not a local test): tx `0x9f779a52c6d97ac6fa7c6d93953f9077325a343a15d8b02d443c7e1c53c7d232`, status 0, revert data `0x7c214f04` — the exact selector for `NotOperator()`, confirmed with `cast sig 'NotOperator()'`.

### What's proven against the real deployed anchor, and what's only proven locally

Real, on the deployed contract, with the transaction hashes above: all three event shapes fire with correct field values when relaying real Hedera data, and a non-operator is rejected with the specific error.

Only against the local forge test suite (`test/NyayaAnchor.t.sol`, 16 tests, not evidence on its own per this file's own rule): the constructor's zero-address guard, operator-gating on all four write functions individually, and the exact field values for every `Result`/`Ruling` combination the docs describe (`Unrevealed`, `NoCommitment`, `Cancelled`, and the sign of `net` in each case) — the real relay only exercised the `Correct` path, because that's the only settled case this project's real testnet history has. A mutation test (flipping the operator check and a `Claimed` field) confirmed the suite actually catches both classes of regression before either was restored.

Reproduce with `npm run anchor:relay-settlement` then `npm run anchor:relay-distribution` in `packages/contracts` (both default to the step-6 case; override with `HEDERA_CASE_ID`/`HEDERA_JUROR`/`HEDERA_SETTLE_TX` or `HEDERA_DECLARE_TX`/`HEDERA_CLAIM_TXS` for a different one).

## Step 12: deploy scripts, the redeploy, and the dry-run guard

### The dry-run guard, verified by actually running it both ways

`vm.isContext(VmSafe.ForgeContext.ScriptBroadcast)` had been flagged as untested since step 1. `script/verify-sepolia-deploy-guard.sh` forks live Sepolia with a local anvil (real ENSv2 contract code, zero real cost) and runs `DeploySepolia.s.sol` twice:

- **Without `--broadcast`:** `deployments/sepolia.json` was byte-for-byte unchanged (SHA-256 compared before and after) — `isContext` returned `false` inside the script, confirmed in its own trace output.
- **With `--broadcast`** (against the anvil fork only, never real Sepolia): the file changed, and every written address was well-formed. The written JSON's nested shape (`contracts.NyayaAnchor` etc., built with `vm.serializeString` nesting a sub-object under a parent key) was read back and checked field-by-field, not just diffed.

The real `deployments/sepolia.json` was backed up before either run and restored afterward unconditionally (a shell trap), regardless of pass or fail, since the broadcast run legitimately writes fork-only addresses that must never be mistaken for a real deployment.

This is a shell-level integration test, not a `forge test` — deliberately: `forge test`'s own execution context is neither `ScriptDryRun` nor `ScriptBroadcast`, so `isContext` can't be exercised meaningfully from inside a plain Solidity test. `test/DeploySepolia.t.sol` (4 tests) separately cross-checks the script's three role-bitmap literals against an independent bit-shift recomputation and against the exact decimal values step 10 confirmed on-chain — real coverage, but of the bitmaps, not the guard itself.

### Hedera: fresh JurorTreasury, NyayaResolver, JurorShareMarket

`npm run deploy:hedera` (`script/deploy-hedera.sh`, `forge create` + `cast send`, never `forge script` — Hashio still rejects the block-hash forking `forge script` depends on). Preflighted: operator held 8.74 HBAR, above the 5 HBAR floor, before anything was sent. Genesis withdrawal cap/window (10 HBAR / 1 hour) were read directly off the previous live treasury before being written into the script, not guessed.

| What | Value |
|---|---|
| `JurorTreasury` deploy | `0xceb5e30e3a3871f0f587a17bc43ddca4f118bd5a473f9bdf61b687cba9f229b5` → `0xF3C5a058938F64aBC5529Ef9b7417C4173EfB345` |
| `NyayaResolver` deploy | `0x2dd89833cdfab1e6f0886c1c1158c441de072eecf57562d6f6a1286e2f3c8286` → `0xc15F9b225081A736dE71CC64667D12C41EBeb22A` |
| `treasury.setResolver(resolver)` | `0x9d04caec9560e587f067e32a7c3e855a6480320bd0586cf7b065e6d362b1d8e7` |
| `JurorShareMarket` deploy | `0x2e26ebab5f012e944da5b58fe571998d7f43e387deb082187af9a3e06626976c` → `0xD1F487e12a1aC24B127354c61D2D521E52E2F3d7` |

Every address was parsed from `forge create --json`'s own `deployedTo`/`transactionHash` fields, never assumed from a hash format. Cross-wiring confirmed by re-reading, not just by a successful receipt: `treasury.resolver() == resolver`, `resolver.treasury() == treasury`, `market.resolver() == resolver`, `market.treasury() == treasury`, all read live after the fact. `resolver.GRACE_PERIOD()` and the presence of both `cancel` and `openCaseFromTreasury` in the compiled ABI confirm this is the post-step-9 resolver, not a repeat of the old one.

### Sepolia: fresh NyayaAnchor, subregistry, resolver — nyaya.eth reused, not re-registered

`npm run deploy:sepolia`, real broadcast, 14 transactions. `nyaya.eth`'s tokenId and expiry were read from the pre-existing `deployments/sepolia.json` and reused exactly; the three juror addresses were reused the same way.

| What | Value |
|---|---|
| `NyayaAnchor` deploy | `0x654830719c6cf65e18b774aa6a039655c4c1096ce0ee7f9552b67cb958329c71` → `0x651E71981Ac4618554cf63B0d2033C91226eB362` |
| Deploy subregistry (`VerifiableFactory.deployProxy`) | `0xb0efd0c16d87154ce53f2489f0b0a2074a2ed22baf0ae8777cdea592b4d7bf6e` → `0x3443Ac4C15D15f1fc35Aef542A77A22220631BDf` |
| Deploy resolver (`VerifiableFactory.deployProxy`) | `0xc2a90996535a7bd9e77231e6dd1a81158f45333676a402a76330fe90b37b76ff` → `0xa8B68dE34484752B6BbA123d53A3445cB79b79a7` |
| `ETHRegistry.setSubregistry(nyaya, newSubregistry)` | `0x211ad1e581035a751d9f4de32b4d184b560a83932038cc9e964616eb18bdc980` |
| `ETHRegistry.setResolver(nyaya, newResolver)` | `0xa1e9a69d473867db883ab2f4021f75859706a2598e40fbe747d7316f70150afc` |
| `register(juror-a)` | `0xfb5217def951ce55a8f1ce0ef1f0ef3cda03f7f49efd500025dfaa912b3f0e67`, tokenId `50668348104621293528748333114381292679190162783697188807632269532739928064000` |
| `authorizeTextRoles(juror-a, "profile")` | `0x2a5e3446868f34b250bc5d2acd7939182b8758cf49ab1d68ab377d69f4cf675c` |
| `authorizeTextRoles(juror-a, "strategy")` | `0x4e2d97d010225ce79e51ab123b3ffe49444a1e4bff4ba87afdcfa465a109fbbb` |
| `register(juror-b)` | `0x5553e6af4b981dcd4a19742a44a77a7de1e4e6c3f5b8be686cf8d2e1811a93ae`, tokenId `64354008148194235229762394817807961894461774901824453356376610598100110671872` |
| `authorizeTextRoles(juror-b, "profile")` | `0x7965153054fdf8495ae9ad3039e34f7fb2997129cdd53d76d7aff964c7733969` |
| `authorizeTextRoles(juror-b, "strategy")` | `0x23e080b406eb1d4e2e25817a769276d253102f1845efb72adc923e3f241efdad` |
| `register(juror-c)` | `0x6df438a9e1b2294ccf83e823c36ae63d4afebfe6d138eb32b56459938c565ea3`, tokenId `33527154775277864832870978416866926625423354425139564372825219847453627383808` |
| `authorizeTextRoles(juror-c, "profile")` | `0xade7fdcea8bb4cf4023fe733c84e41c25f598b16b10c3fdb0e910ce1ebe764df` |
| `authorizeTextRoles(juror-c, "strategy")` | `0x4afd6f6f8039b54dbc978a48f545703807e86f11a45434472b3d2b4d51d17f09` |

The three tokenIds are numerically identical to the ones under the old (superseded) subregistry — not a mistake: `LibLabel.id(label)` is a pure function of the label string, so a never-before-used label produces the same tokenId in any fresh registry instance. The number identifies the label, not a specific contract.

`getSubregistry("nyaya")` / `getResolver("nyaya")` were read back afterward directly against `ETHRegistry` on real Sepolia and confirmed to return the new addresses — not inferred from the transactions succeeding.

### EAC re-proven fresh against the new resolver instance

Since the resolver instance changed, the Enhanced Access Control split was re-checked for real rather than assumed to have carried over (it doesn't — EAC state lives on the resolver contract, and this one is new):

| What | Value |
|---|---|
| Juror A writes `profile` on the new resolver (must succeed) | `0x64b1cfd4d1b05007a8512fa79b84fa50bc3101561ec7f386ea8123a9b8ced09a`, status 1 |
| Juror A attempts `score` on the new resolver (must fail) | `0x1c57a0030aa1ca16548987d7c421053f1e88df52b69a92aa051436369a5eb276`, status 0 |
| Operator writes `score` on the new resolver (must succeed) | `0x0036392bff32cca71ea98b08f49b074d4b320927eb6020f67795bbf8cded9d1a`, status 1 |

Only juror A was re-checked (the cheapest sufficient proof that the redeploy's EAC grants took effect correctly); jurors B and C received the identical `authorizeTextRoles` calls in the same broadcast and there is no mechanism by which one juror's grant would land correctly while another's didn't.

### What this step leaves open

- **`openCaseFromTreasury` and `cancel` are still not proven live anywhere.** Both are covered by extensive forge tests (`NyayaResolverBountySources.t.sol`, `NyayaResolverCancellation.t.sol`) and both exist in the current live resolver from genesis, but a live cancellation proof needs `GRACE_PERIOD` (24 hours) to actually pass in real time, which didn't happen in this session. This is the single largest remaining gap between "the forge suite is green" and "proven on testnet," and it needs a dedicated run, not a rushed one.
- **The ATS/share-market wiring gap is fixed** — see "Fixing the orphaned ATS wiring" immediately below, with real transactions for the buy, the compliance block, and a full skim cycle.
- **The anchor now has real data it could mirror** (the case run for the skim proof below settled for real on the current live resolver), but relaying it wasn't asked for in this pass and hasn't been done — `caseCount()` is no longer zero, so this note is now about something not yet done rather than something that can't be done yet.

## Fixing the orphaned ATS wiring

Closing the gap step 12's own audit found, using the EXISTING ATS token for juror A (NYJA) throughout — nothing was re-issued. This took two real mistakes and two small redeploys to get right; both are recorded here rather than smoothed over, the same standard as the cancel/openCaseFromTreasury history earlier in this file.

### Mistake 1: a repair script pointed the new resolver's distribution at the wrong distributor

`resolver.setDistributionAddress(juror, to)` is a genuine one-time setter (`if (distributionAddress[juror] != address(0)) revert DistributionAddressAlreadySet()`) with no override, by design. A first repair script read a `distributors` entry that had been written into `deployments/hedera.json` purely as historical bookkeeping about the *old, orphaned* distributor, and mistook it for "already deployed, reuse it" — pointing the new resolver's `distributionAddress(jurorA)` at a distributor whose own `resolver` is immutably the *old* one. Confirmed on real chain state before doing anything else (`distributionAddress` == the old distributor; the old distributor's `resolver()` == the old, superseded resolver). Since `JurorTreasury.setResolver` is also one-time (already consumed) and `JurorShareMarket.resolver` is `immutable`, the only fix was a fresh treasury + resolver + market:

| What | Tx |
|---|---|
| `JurorTreasury` deploy | `0xb8a24ac7409f3558712d3123ef0183c48dd74f4efb151c6b649ed0d199edb1e3` → `0x5e4926105e27561819D53b5D4128bE6D5549A79A` |
| `NyayaResolver` deploy | `0x362ab3b42fa567a5db4d073a3a2482051e0248596656c1f28e0c4815702a0a35` → `0x5bcFdccdF1f9cFB1C240806D8C9539C098Cf47D1` |
| `treasury.setResolver` | `0xf41060e8c142bd005548a23f62f838ad47188d6e173027fc45b206359f9c440e` |
| `JurorShareMarket` deploy (before the second fix, below) | `0x51dc545b958ed1516a73de91f5d45a84ff17f28a3cfe062cb5fb7a585e0e11d2` → `0xAbAEb818767865CC9eE4CA2565D7B49f17a8A98D`, superseded again by mistake 2 |

A second, unrelated bug surfaced while checking the operator's balance for this redeploy: `deploy-hedera.sh`'s preflight divided a weibar balance (18 decimals, routinely ~5×10¹⁹) using bash's native `$(( ))` arithmetic, which is 64-bit signed and silently overflows past ~9.2×10¹⁸ — it reported an operator holding 55 HBAR as holding 0.12 HBAR and aborted. Fixed by doing that division in Python, which has no such limit; the rule file now names this explicitly for any future weibar-scale arithmetic.

The repair script's own safeguard, added the same day: before treating any address read from a deployments file as "already deployed, reuse it," it now reads the candidate's own immutable `resolver()` on-chain and only reuses it if that matches the current live resolver — otherwise it deploys fresh and logs why it rejected the candidate. This is what caught the mistake being about to repeat itself on the very next run and stopped it automatically.

### Mistake 2: registerShareToken can't re-list an already-blocked juror

Wiring the (correct, fresh) market to the token, `registerShareToken(jurorA, token)` reverted with ATS's `ListedAccount(jurorA)`. Confirmed directly: `isInControlList(jurorA)` and `isInControlList(hotWallet)` were both already `true` on the token, from the *original* registration — the control list lives on the token and survives a market redeploy, but `JurorShareMarket.registerShareToken`'s source called `token.addToControlList(...)` unconditionally, with no "already listed" check, so it reverts every time for a juror ever registered on any prior market. This is a real contract bug the redeploy exposed, not a wiring gap — fixed in `src/shares/JurorShareMarket.sol`: both `addToControlList` calls are now guarded by `isInControlList`, skipped if already true. `test/mocks/MockAtsToken.sol`'s `addToControlList` was also updated to revert `ListedAccount` for a duplicate, matching real ATS instead of silently succeeding, and a new test (`test_RegisteringTheSameJurorOnASecondMarketInstanceDoesNotRevert`) reproduces the exact scenario; a mutation check (removing the guard) confirmed the test catches the regression. A scan of the rest of `JurorShareMarket.sol` found no other external call with this same "unconditional, no already-done check" shape — `fund`, `contributeToCaseBountyTreasury`, `mint`, `burn`, and the ETH transfer in `sell` are all meant to run every time, not once.

Only `JurorShareMarket` needed a third deploy for this fix — the current resolver and treasury from mistake 1's redeploy were already correct and are reused as constructor args, no further cascade:

| What | Tx |
|---|---|
| `JurorShareMarket` deploy (fixed) | `0x92ef967b0ba99f12680f8abb370147a4e57a7974df532d8f8ff82de09f551b41` → `0x732c1D6217dC40E0744023A586a8DcfA40fDF0e8` |
| `grantRole(ISSUER)` on the token | `0xeda9bcc6509149c42f206f219b7bccc5bb4782bae7e8ed3ed5676660136b5178` |
| `grantRole(CONTROLLER)` on the token | `0x8d1784308bf3f771d382b8b64ef9b6997ca19034b2c8ee77478b974209d0997b` |
| `grantRole(CONTROL_LIST)` on the token | `0xffb8d6cbb228adafb3982e09d11b00695ff39030496c1cfb7c941e4e3d0baa34` |
| `treasury.registerJuror(jurorA, hotWallet)` on the new treasury | `0x9e1b83609f0bda47e19c69d570630873f3b7bc4bfb9199b7f7426a713eb5146f` — needed before `registerShareToken` would even reach the control-list check (`treasury.hotWalletOf` must resolve first) |
| `registerShareToken(jurorA, token)` | `0x1d220d09e14a67db6432d78a9fba1402759762ad8e2898f45e73d095ddce25ae` — succeeds now |
| Fresh `JurorShareDistributor` deploy, bound to the current resolver | `0x593622a7f9bee6d34fc500d8f6f6ff96f1a0dcb6386338637f15c09969c3afbe` → `0xf7e84ec94b66a560becaa32aa6bf4e56e20f4322` |
| `grantRole(CORPORATE_ACTION)` on the token, for the new distributor | `0x8543a8c139890f926d551777f44a473fdf67ee95f83694d6d6cfbb588028ce4c` |
| `setDistributionAddress(jurorA, newDistributor)` on the new resolver | `0xedc4acee65130f746fbee36c39fdf6599890c142009d22d4ba17e6970826b2db` |

### Proof: a real buy, the compliance block, and a full skim cycle — all against the current live contracts

| What | Value |
|---|---|
| Third-party buy, 10 HBAR trade | `0xdfe1a05533fe08231f4440b0ff2030d59bf8ec188e465839b04472e6ac4e06d4` — buyer received 1,000 NYJA units |
| Split landed exactly | `reserveOf(jurorA)` 300,000,000 tinybars (30%), `treasury.balanceOf(jurorA)` +700,000,000 (70%), `resolver.caseBountyTreasury()` +20,000,000 (2% fee) — read live on-chain, not inferred from the transaction succeeding |
| Blocked buy, juror's own key | `0x9dba9006bae4a2cb197dc472684565f73c32ec46bb27fa71528e691bccf98f00`, status 0, `AccountIsBlocked(0xAD93109d571E527aA51Cc56A8E0682862866A69c)` |
| Blocked buy, juror's hot wallet | `0x25a6179422a3158934b8b89c996c07d82c57e72c69ec8cec6eedb09bfbd906e3`, status 0, `AccountIsBlocked(0x7a900064d35fed347BAc5418Bc5F6C5768622D8c)` |
| The case that earned the skim (real, on the current resolver) | open `0xeddc90375f34f0ab2c3769d74513812afeb6f1ccc26bcf387ee8e19a88d5cf64`, commit `0x14b7dfe9f4347920131be756e8789e45d88da2b3c542c84060fc3f22573e0819`, reveal `0x02d887e430b9299a46e123a78ecd839c4cb2334b61bb5650eaf9795f705dece2`, outcome `0xc42e686b5b807a51b0be47d01a46b57debe0d1b326223a49cc91f1f8d33d42f6`, settle `0xddf0505e089961eaaa8152453c678769b1466027870221d8eeb8b89759d8754b` |
| `releaseDistribution` | `0x610dcd768e9eb266a2fc280b511d101a7fa7aa53a655180f8453c53ad0b1f0fe` — 0.4 HBAR skim |
| `declare` (ATS snapshots holders, dividend id 2 — this token's second dividend ever) | `0x89366784f3d62b58fb71e0312abe0798c3e7446f2069903dde413767dce13d2b` |
| `claim` | `0x5c6057d3bc410f2133cec318324623bc568a5b05564642d97e1b03060b10da5e` |
| Skim declared / ATS said owed / holder received | 0.4 HBAR / 0.2 HBAR / 0.2 HBAR — the buyer holds 1,000 of 2,000 total units, so owed exactly half the pot |

The divergence report (real ATS vs `test/mocks/MockAtsToken.sol`) passed on all six checks again, same as step 6's original run.

Both blocked-buy addresses and the case's winning juror are the same real juror A identity throughout (`0xAD93109d571E527aA51Cc56A8E0682862866A69c`, hot wallet `0x7a900064d35fed347BAc5418Bc5F6C5768622D8c`), supplied by the user for this run and not stored anywhere in the repo.

Reproduce with `npm run ats:repair-wiring` (idempotent — re-running it after everything is correctly wired just confirms and does nothing), then `JUROR_ADDRESS=<jurorA> npm run ats:prove` for the buy and compliance check, then `JUROR_ADDRESS=<jurorA> JUROR_PK=<...> BUYER_PK=<...> npm run ats:distribute` for the skim cycle, in `packages/contracts`.

## Registering jurors B and C, and giving all three a consistent cross-chain identity

Before this, only juror A had a real identity: registered on the live `JurorTreasury`, holding an ATS share token, and separately (and inconsistently) an unrelated throwaway key granted EAC write access on `juror-a.nyaya.eth`. Jurors B and C existed only as Sepolia-only ENS placeholders with no Hedera identity at all. Fixed both problems together, since an EOA's address is chain-independent and there's no reason a juror's Hedera identity and its Sepolia identity should ever have been different addresses.

### Registering B and C on the live JurorTreasury

Fresh throwaway keypairs, printed once, never stored:

| Juror | Address | Hot wallet | `registerJuror` tx |
|---|---|---|---|
| B | `0x248A7Beb7206f76c078909541fD256529176a6EA` | `0x27705Fc2c5A65AAF512855B26DB0D0dFc36B5e60` | `0x83e9ceaf58f51510f1f35727345742918cad5fbb25cf37980035bb234d752505` |
| C | `0xc4a8dCe2199BA1cF6eE4f498589D7a509486Ea2E` | `0x04778518524018a738D218Aa82305FED12222906` | `0x861d01a00b155fb4e8409f968baeada07c3427026c354d319368f24a5286384b` |

Confirmed by re-enumerating every `JurorRegistered` event on the treasury (not by trusting the receipt alone) — all three jurors, including A, came back:

```
juror 0xad93109d571e527aa51cc56a8e0682862866a69c hotWallet 0x7a900064d35fed347bac5418bc5f6c5768622d8c
juror 0x248a7beb7206f76c078909541fd256529176a6ea hotWallet 0x27705fc2c5a65aaf512855b26db0d0dfc36b5e60
juror 0xc4a8dce2199ba1cf6ee4f498589d7a509486ea2e hotWallet 0x04778518524018a738d218aa82305fed12222906
```

### Rebinding all three ENS subnames to the real addresses

`script/ens/rebindJurorEac.ts` revoked each subname's `profile`/`strategy` grant from its old placeholder and granted the same to the juror's real Hedera address — including juror A, whose ENS identity (`0x1bb269c63e...`, from the original step 10 proof) had never actually matched her real treasury address (`0xAD93...A69c`) at all until now.

| Subname | Old (revoked) | New (granted, = real Hedera address) |
|---|---|---|
| `juror-a.nyaya.eth` | `0x1bb269c63ea41458D6Bc886448200E3621347D30` | `0xAD93109d571E527aA51Cc56A8E0682862866A69c` |
| `juror-b.nyaya.eth` | `0x86Ab16ed1B5278798C4bb0c11Daf3b83dD2F7D60` | `0x248A7Beb7206f76c078909541fD256529176a6EA` |
| `juror-c.nyaya.eth` | `0xD6587a0b4022F4386424BA3c9E0bB7919De6Bc6d` | `0xc4a8dCe2199BA1cF6eE4f498589D7a509486Ea2E` |

12 real transactions (revoke + grant × 2 keys × 3 jurors), all status 1. `npm run ens:verify` re-run afterward against the updated `deployments/sepolia.json` — all 18 checks pass, plus a direct on-chain check that all three old placeholder addresses now hold neither `profile` nor `strategy` (`false`/`false` for all three).

**No ATS share token exists yet for juror B or juror C** — only juror A has one issued, so the "own key/hot wallet blocked from holding own shares" compliance check doesn't apply to B/C yet. Noted here rather than left implicit. (Closed below, in "Tokenizing jurors B and C.")

## Tokenizing jurors B and C

Reused `script/ats/issueJurorShareToken.ts` (`npm run ats:issue`) exactly as it ran for juror A, generalized to accept `ATS_TOKEN_NAME`/`ATS_TOKEN_SYMBOL`/`ATS_ISIN_PREFIX` env overrides instead of hardcoding juror A's values, with the ISIN's check digit always computed via the existing `isinCheckDigit` function — confirmed the new default reproduces juror A's exact existing ISIN (`US0000000002`), so nothing changed for A. Ran it twice, once per juror, passing each juror's real registered `JUROR_PK`/`HOT_PK` (not throwaway keys) so it hit the script's "reusing funded accounts" branch and skipped re-registration (both were already registered on the treasury from the earlier section above).

**Real secret-hygiene bug found and fixed mid-run**: the script's "Next: ..." hint always echoed the raw private keys, which is correct for a freshly-generated throwaway account but wrong once real, reused keys are passed in — it printed juror B's real private key and hot-wallet key to a script-output stream before this was caught and patched (the "reusing" branch now prints only the env var names). Juror B's key was not previously-secret material — it already lives in `backend/.env` — but it now also exists in that first run's captured output. Reviewed and accepted as a testnet-only, no-value-at-risk exposure rather than rotating the identity.

| Juror | Token | Name / Symbol | `deployEquity` tx | `registerShareToken` tx |
|---|---|---|---|---|
| B (pragmatist) | `0xeDF4778167c44828C21E8806591D6307758795c2` | Nyaya Juror B Share / NYJB | `0x17c989e7eac135c3cd8f2415da1059d6adafd8a4c3d1c260a9dbe588ea8c4ebe` | `0xef3f3091258323a9c5a2c0385cef039582ed755b623c5a9236b66a5066f74ffb` |
| C (maverick) | `0xF0fa0bd5CB4a5467af1C9e05ce7a09f1653c0CB3` | Nyaya Juror C Share / NYJC | `0x5375355ecd798c5632209ea97e77e926d15b5e7f530c4c14f15bb71df74dbce0` | `0xd48c86ebdc3d0f4b98f36e20b7c946a06134ffdd738f6614e1ff4cee965c4f98` |

Verified independently on-chain for each (not inferred from a receipt): the live `JurorShareMarket` (`0x732c1D6217dC40E0744023A586a8DcfA40fDF0e8`) holds `ISSUER`/`CONTROLLER`/`CONTROL_LIST` = true/true/true on both tokens, and both the juror's own key and hot wallet are on each token's control list.

Real proofs via `npm run ats:prove` per juror, same standard as juror A:

| Juror | Third-party buy (success) | Blocked — juror key (`AccountIsBlocked`) | Blocked — hot wallet (`AccountIsBlocked`) |
|---|---|---|---|
| B | `0xe1a94d3b1fb3945ed070ea332609b003243d2bae4a26bd8ddda09199730dad6f` | `0xf1190ebe1d4b66a23a26abbe71f88b193fd67ef9375ae0e1624caef04339f840` | `0x58a80fa4af6589991f7459ebb106d769ba53d58b8df7a81b7bd1083a2fdd6a98` |
| C | `0xa1c3a75b1264d1f207c1d6799926754a97ffc5003b6b9fa4896f657c28a71159` | `0x3d0923b51b54a00df53e8b744dd2201a096a0d1cf07d24e6584a6dadc588a13b` | `0x171e93e8035127e9ef7632fb67fe21aca4169b78488df49aac34bedc55ce14d1` |

`deployments/hedera.json`'s `shareTokens` map now has all three: A → `0x5cCdEAdc7859cB6AB9d5a8bB763ce9Ac3dB1D86c`, B → `0xeDF4778167c44828C21E8806591D6307758795c2`, C → `0xF0fa0bd5CB4a5467af1C9e05ce7a09f1653c0CB3`. Written by the script itself.

**Deliberate scope cut**: separate `JurorShareDistributor` instances and a full declare/claim/skim cycle were skipped for jurors B and C. That mechanism is already proven generically against juror A's token (see "Fixing the orphaned ATS wiring" above) and doesn't depend on which token it's pointed at — re-proving it per juror would be repeating the same proof, not adding new evidence.

## Real x402 payment via Blocky402, on Hedera testnet

Replaced the dummy payment boundary (`x402Gateway.js`'s `approveEvidencePayment`, which only ever fabricated an `approvalId` string) with a genuine x402 flow for exactly one evidence call: `search_news`, the one tool shared by every case type. Every other evidence tool (`get_launch_status`, `get_launch_pad_history`, `get_flight_status`, `get_weather`, `get_repo_stars`, `get_repo_activity`) is a deliberate, named scope cut and still uses the dummy path — see `REAL_X402_TOOLS` in `jurorAgent.js`.

New files: `backend/src/services/x402HederaGateway.js` (the protected route, server-side) and `backend/src/services/x402HederaClient.js` (the payer, client-side), using the real `@x402/core`, `@x402/express`, `@x402/fetch`, `@x402/hedera` packages (`2.25.0`) against [Blocky402](https://blocky402.com) — an open-source, no-API-key-required x402 facilitator with a hosted Hedera testnet endpoint (`https://api.testnet.blocky402.com`).

**Structure note (flagged, not silent)**: this route lives in `backend/`, not in the `packages/evidence-gateway/` package CLAUDE.md's repo map designates for it — that package doesn't exist yet, and standing up a second Express process/port wasn't worth it under time pressure tonight.

**Real, independently-verified proof of the payment mechanism:**
- `GET /evidence/search-news` returned a genuine HTTP 402 with a real `PAYMENT-REQUIRED` header: `{scheme:"exact", network:"hedera:testnet", amount:"1000000", asset:"0.0.0", payTo:"0.0.10465526"}` — `payTo` resolved live from the resolver's own `operator()` via the mirror node, not hardcoded. The response's `extra.feePayer:"0.0.7162784"` came back from Blocky402's own facilitator sync at middleware startup, confirming the facilitator is genuinely reachable, not stubbed.
- A real payment was signed and sent from juror A's real hot wallet (Hedera account `0.0.10500934`, resolved from its EVM address via the mirror node).
- Real settlement, confirmed by the `payment-response` header: `{success:true, payer:"0.0.10500934", transaction:"0.0.7162784@1789296882.538440245", network:"hedera:testnet"}`.
- **Verified independently against the mirror node** (not just trusted from the facilitator's own HTTP response) — tx `0.0.7162784-1789296882-538440245`: `result: "SUCCESS"`, with `0.0.10500934` debited exactly `-1,000,000` tinybar and `0.0.10465526` (the operator) credited exactly `+1,000,000` tinybar, and the fee payer `0.0.7162784` covering the network fee. Real NewsData.io article data came back in the response body.

**Honest limitation, not papered over**: confirming the *full agent loop* triggers this for real (the LLM picks `search_news`, the tool executes, the payment fires) is currently blocked by OpenRouter's free-tier daily rate limit being fully exhausted (`429`, resets `2026-09-14T00:00:00Z` — a quota, not a bug). The dispatch code (`jurorAgent.js`'s `REAL_X402_TOOLS.has(toolName)` branch) is simple and syntax-checked, and the payment mechanism it calls is proven end-to-end above independent of the LLM — but nobody has personally watched an LLM-driven tool call trigger it yet tonight. Re-run any real investigation after the quota resets to close this.

## The resolution-checker: real ground truth, real IPFS pinning, real submitOutcome + settle

New: `packages/contracts/script/resolver/resolutionChecker.ts`, `pinataOperator.ts`, `runResolutionChecker.ts`, `settleCase.ts`. This is a genuinely different trust role from the juror agent (guessing at the truth) and the Evidence Gateway (paid-for investigation access) — kept structurally separate the same way agent and gateway already are: `resolutionChecker.ts` imports only `backend/src/services/evidenceService.js`'s raw, already-proven-live data calls (via `createRequire`, cross-package CJS reuse — no new API integrations, per the brief), never anything from `jurorAgent.js`, `x402Gateway.js`, or `x402HederaGateway.js`; confirmed no file under `backend/src/` references any resolver script, in either direction.

**Which case types are single-sourced (all three, honestly)**: evidenceService.js wires exactly one ground-truth source per case type today — Launch Library 2 for rocket-launch, OpenSky for flight-delay, GitHub's REST API for github-stars. Each case type's *second* tool (`get_launch_pad_history`, `get_weather`, `get_repo_activity`) measures a genuinely different fact (historical base-rate, ambient weather, commit momentum), not a second measurement of the same fact — so none of them are treated as cross-verification. No case type has real two-source agreement-checking exercised today; `assertSourcesAgree()` is written for real (throws on disagreement) but is a no-op until a genuine second source for the same fact is ever wired.

One real, separate limitation found while building this: **flight-delay's ground truth is inherently a live snapshot, not a delay computation** — evidenceService.js has no flight-schedule source at all (OpenSky's `/states/all` returns only current position, never a scheduled time), so "delayed by N minutes vs. schedule" cannot honestly be computed from what's wired. The checker instead answers a snapshot-shaped question ("is the aircraft still on the ground at resolution time"), which real position data can actually answer.

**Real IPFS pinning, with a real bug found and worked around**: the operator's `OPERATOR_PINATA_JWT` authenticates fine (confirmed via Pinata's own `/data/testAuthentication`) but returns `403 NO_SCOPES_FOUND` on the legacy `pinning/pinJSONToIPFS` endpoint — a real scope-configuration gap on this key, not a bug in this code. Pinata's newer v3 upload API (`uploads.pinata.cloud/v3/files`) works with the same key; `pinataOperator.ts` uses that instead. Verified the pin is real and durable via Pinata's own `/v3/files/public?cid=` lookup (`expires_at: null`), not just trusted from the upload response — smoke-test CID `bafkreiebwfvpkcu3er5pzl2h5bhwzpq74pyoklsp5o4z2moqbjjy76zime`. The operator's Pinata key (`OPERATOR_PINATA_JWT`, in `packages/contracts/.env`) and the agent's own (`AGENT_PINATA_JWT`, in `backend/.env`) are confirmed isolated from each other — each side can only see its own key by name, never the other's.

**Real proof, against a fresh case** (case 2's real Falcon 9 launch wasn't due to resolve for ~7.5 more hours by the time this was ready, so per the brief's own branching — "use case 2 if it's resolved by the time this is ready, or open a fresh one otherwise" — a fresh, fast-resolving case was opened instead: a `github-stars` question decidable immediately and non-controversially, `torvalds/linux` already sitting at 248,474 stars against a 200,000 threshold):

- `openCase` tx: `0x966153b8bcdf7c1118df6099a18f9ca09af1b3dab8dad12dd1b69bd8be199ed2`, case id **3**, question "Will torvalds/linux have at least 200000 stars by the resolution time?", 0.5 HBAR bounty, `resolutionTime` 2026-09-13T11:31:06Z (5 minutes out, so the full cycle could run for real within one sitting).
- Resolution-checker run after `resolutionTime` passed: fetched `torvalds/linux` live from GitHub (248,474 stars, real API response, timestamped `2026-09-13T11:31:31Z`), computed `ruling = Yes (2)`, pinned the full evidence object to IPFS at `bafkreifadsvoypzb2grprxepehkkx5yulwvwnwmnxkkugpotmsdadbmcai`.
- `submitOutcome` tx: `0x168818df2c2a34f38a758658566196f59984a1ce10b763cb5e6af57d325a0572`, status 1, using `OPERATOR_PRIVATE_KEY` — the same operator identity every other privileged action tonight already uses.
- `settle` tx: `0xbecffc5ba5460348f394e3a9f5d67391f4c74ec9f3804f8ba74db95769a05d49`, status 1. `CaseSettled` event: `outcome=2, pool=0, correctStake=0, remainderToCaseBountyTreasury=0, rolledIn=0, rolledOut=0`.
- **Honest characterization of what settle() exercised**: no juror had committed on this case (building real on-chain commit/reveal submission is separate, larger scope this task didn't ask for), so `correctStake == 0` and settlement took the "no correct jurors" branch — `_returnBounty` credited the 0.5 HBAR bounty back to the opener (`refundOf[operator]`, confirmed by direct read: `50,000,000` tinybar = 0.5 HBAR), not the reward-distribution branch. That branch (proportional payout to correct jurors, the worked A/B/C example) is already covered by forge tests per `.claude/rules/contracts.md`'s testing section — this run is the first time `submitOutcome` → `settle` executed against a real, freshly-opened case end to end, not the first time the payout math itself was exercised.

Reproduce: `CASE_ID=<id> CASE_TYPE=github-stars REPO_OWNER=<owner> REPO_NAME=<repo> REPO_STAR_THRESHOLD=<n> npm run resolver:check-outcome`, then `CASE_ID=<id> npm run resolver:settle`, both in `packages/contracts`.

## Closing item 4's residual gap: real caseType, read from the chain, not defaulted

Item 4 (`backend/`) fixed `caseType` being hardcoded to `'general-news'` inside `jurorAgent.js`, wiring real per-case-type tool routing — but the HTTP endpoint that actually triggers an investigation (`POST /juror/investigate`) still never passed a real `caseType` into `caseData`, so in practice it always fell back to `general-news` regardless. Closed that gap for real:

- `NyayaResolver`'s `Case` struct has no `caseType` field at all — confirmed by reading the struct directly. `caseType` is event-only, emitted once in `CaseOpened` and never stored. So reading it back means querying that event, not calling a getter.
- Added `getCaseType(caseId)` to `backend/src/config/contracts.js`: reads the case's own `CaseOpened` log via `resolver.queryFilter(resolver.filters.CaseOpened(caseId), ...)`, bounded to a 200,000-block lookback (comfortably under Hashio's ~7-day `eth_getLogs` range limit). Throws a clear error — never silently falls back — if no `CaseOpened` event exists for the given id.
- **Real bug hit and fixed along the way**: Hashio rejects `eth_getLogs` inside a JSON-RPC batch (`Method eth_getLogs is not permitted as part of batch requests`), and ethers v6's `JsonRpcProvider` batches by default. Fixed by constructing the shared provider with `{ batchMaxCount: 1 }`. Recorded in `.claude/rules/contracts.md` as a new Hashio footgun.
- `jurorController.js`'s `investigateWithAllJurors` now awaits `getCaseType(useCaseId)` and passes it into `caseData`, instead of leaving `caseType` unset.
- New reusable script: `packages/contracts/script/resolver/openCase.ts` (`npm run resolver:open-case`) — nothing previously wrapped opening a real case; this is also a building block the resolution-checker will need next.

**Real proof**: opened a real `rocket-launch` case on the live resolver, seeded with a genuine upcoming Falcon 9 launch from Launch Library 2's public API (id `ad358a4d-c541-409b-9366-9c2f2da4aeb9`, "Falcon 9 Block 5 | O3b mPower 11-13", pad 80/SLC-40, window start `2026-09-13T18:49:00Z`):

- `openCase` tx: `0xef1d98188410be59028755a692708943796651aeddd0b4d3656ba9bd335e0c39`, case id **2**, 1 HBAR bounty. (Minor cosmetic note: this run's default `resolutionTime` landed before the real launch window closes — fine for this proof since no `submitOutcome`/settlement was run, but worth picking a later default next time this script is used for a real end-to-end case.)
- Called `POST /juror/investigate` with `caseId: 2` against all three real jurors. Backend logs confirm `getCaseType(2)` correctly resolved `"rocket-launch"` from the live `CaseOpened` event (not defaulted), and each juror's log line reads `offered tools for case type "rocket-launch": get_launch_status, get_launch_pad_history, search_news` — the real case-type-specific set, not the `general-news` fallback.
- All three jurors actually called the real tools: `get_launch_status` hit `https://ll.thespacedevs.com/2.2.0/launch/ad358a4d-...` for real (Launch Library 2 returned "Go for Launch"), The Maverick also called `get_launch_pad_history` against pad 80, and all three called `search_news` (NewsData.io) with several real queries.
- **A second real bug hit and fixed in the same run**: `backend/src/services/logger.js`'s `JSON.stringify` threw `Do not know how to serialize a BigInt` on every payment-log call, because `caseId` is now a genuine on-chain `BigInt` (from item 2/3's fix) — this silently aborted every evidence tool call before it ever reached the real upstream API (`totalSpent` stayed `0` for all three jurors on the first run). Fixed by adding a `bigint → string` case to the logger's `JSON.stringify` replacer. Re-ran after the fix and got real spend and real upstream calls, as above.
- Real result: The Skeptic landed at 25% confidence (below `CONFIDENCE_THRESHOLD_BPS`) and **organically declined to commit** — not scripted, the first real, non-synthetic example of item 5's threshold behavior — logging `[The Skeptic] declined to commit for case 2: confidence 2500bps < threshold 4000bps. Evidence spend of 0.04 HBAR stands as an accepted loss.` The Pragmatist (50%) and The Maverick (85%) both committed normally with real commitments (`0xa8b463d3...`, `0x8c204809...`).

Reproduce: `npm run resolver:open-case` in `packages/contracts` (or reuse case id 2), then `POST /juror/investigate` with that `caseId` against the backend.

## The first full case: real investigation → real commit → real reveal → real ground truth → real settlement

The milestone: all three jurors investigate a real case for real (real LLM reasoning, real evidence tool calls, each preceded by a real on-chain treasury withdrawal), each either declines or commits with a real, confidence-scaled stake, reveals for real after the commit deadline, and the resolution-checker's real outcome triggers real settlement — with real stake genuinely at risk and, this time, genuinely paid out. New: `backend/scripts/runFullCase.js` (agent side, juror keys only) orchestrates investigation → commit → reveal; opening the case and running the resolution-checker/`submitOutcome`/`settle` stay separate, operator-keyed steps in `packages/contracts`, the same structural separation as everywhere else tonight.

This took three attempts, two of them real mistakes with real (if testnet-valueless) consequences. Recorded in full, not just the clean final run:

### Attempt 1 — case 4: three real commits, permanently unrevealable

All three jurors investigated `github-stars` case 4 for real and committed for real (Skeptic 1.5462 HBAR, Pragmatist 0.6990 HBAR, Maverick 1.3281 HBAR — commit txs `0x621bc0d7...`, `0x056adc70...`, `0x051757c9...`). The script then crashed pinning the reveal evidence: `agentPinata.js`'s `JSON.stringify` threw on a bare BigInt (the case id, embedded in the evidence trail) — the exact same bug class already fixed once tonight in `logger.js`, not caught here because the lesson wasn't re-applied. The crash landed *after* commit, *before* reveal, and each commit's salt existed only in that crashed process's memory — never persisted. The salts are gone; those three commitments can never be revealed.

**Fixed**: `agentPinata.js` and the operator's equivalent `pinataOperator.ts` both now strip BigInts in their `JSON.stringify` calls. More importantly, `runFullCase.js` now writes each commit's `{ruling, confidenceBps, salt, commitment}` to `backend/scripts/.runs/case-<id>-commits.json` (gitignored) the instant the commit confirms, before the long wait-for-commitDeadline phase even starts — so a crash after that point is recoverable by hand instead of unrevealable by construction.

**Closed out for real rather than left dangling**: since the mistake already happened, ran it through to real settlement instead of abandoning it — a genuinely different, previously-only-forge-tested real path (`Result.Unrevealed`, stake forfeited to the rollover pool):
- `submitOutcome` tx: `0xa9704ebbdf5c52a0a9446e155203dd2a9a3773a31ead976f7dbecfe78858579e`
- `settle` tx: `0xdc1ae4c88dcbfff6f9265be62499682ffb36536abed6ff359425d594bbacd28d`, status 1
- Real `JurorSettled` events, all three `result=2` (Unrevealed): maverick `net -133,810,000` tinybar, pragmatist `net -70,900,000`, skeptic `net -155,620,000` — each juror's full stake plus its evidence spend, lost for real.
- `CaseSettled`: `correctStake=0`, `rolledOut=357,330,000` tinybar (exactly the three stakes summed) — added to `rolloverPool` for the next case that settles with a winner, per the resolver's own rollover mechanic.

### Attempt 2 — case 5: abandoned before it started, wrong repo

Opened `github-stars` case 5 with the question "Will facebook/react have at least 200000 stars..." without first checking the repo path still resolves — the exact discipline this whole project insists on elsewhere. `facebook/react`'s API path now returns `{"message":"Moved Permanently", ...}`, not star data — the repo was renamed/transferred. Rather than let the checker's actual verification target silently diverge from the case's on-chain question text (facebook/react on paper, something else in practice — precisely the kind of mismatch this project forbids), abandoned case 5 unused (`openCase` tx `0xe5165411...`, 1 HBAR bounty, cancellable after its grace period) and opened a fresh, pre-verified case instead.

### Attempt 3 — case 6: the real thing

Verified `torvalds/linux` (248,481+ stars) before opening. `openCase` tx: `0x7e7f188b8676bb09c8b7943e276b8b4c86deb19bdb0152c3ad720a12dadca848`, case id **6**, bounty 1 HBAR, commitDeadline `2026-09-13T12:36:29Z`, resolutionTime `2026-09-13T12:41:29Z`.

**A second real bug, mid-run**: the first `runFullCase.js` attempt against case 6 crashed in `parseVerdict` — one juror's very first LLM response came back with `tool_calls` empty and `content: null` (no usable text at all), and `content.toLowerCase()` threw on the null before any tool calls or commits happened. Fixed `parseVerdict` to treat null/empty content as "undetermined, zero confidence" (correctly routes to a decline) instead of crashing. Also hardened `runFullCase.js` to use `Promise.allSettled` instead of `Promise.all` for the investigation phase — a lesson directly from attempt 1: one juror's failure must never discard the other two's already-real on-chain work.

**Re-ran, and it worked end to end.** All three jurors investigated for real, all landed above the confidence threshold and committed, all revealed for real after the real commit deadline passed:

| Juror | Confidence | Stake | Ruling | Commit tx | Reveal tx |
|---|---|---|---|---|---|
| Skeptic | 5000bps | 0.7034 HBAR | Yes | `0x0cabc53967231f5b6f17c03f4f667d48d0e0836100656bfe6661a676db3453be` | `0xd45786de00c3c42f9275317e566a5f9114ecaafb04650f6b4312a1b3d1123932` |
| Pragmatist | 8500bps | 1.0678 HBAR | Yes | `0x4da07752084c1a28faacd2489b83597ac5c1d37e9a0e0f0830b9bdff3284e6d1` | `0xa3ce03f63181238f30c06c1589b1aeb31397dfef6987f8e109e252cd3bdad5c4` |
| Maverick | 5000bps | 0.5622 HBAR | Yes | `0xb33a0859ef14afe0719e90591c225ade8dc3f0debad754da764ef9daf857dbd2` | `0x2bb96b5ceb33870f1eca29c6a78f3ee99418b66e5f0ebfeaa211818c01a7b965` |

Independently re-verified on-chain, not just trusted from the log: `commitments(6, <address>)` for all three shows `revealed: true`, `ruling: 2` (Yes), matching confidenceBps.

Every evidence tool call was preceded by a real, case-tagged `withdrawForEvidence` transaction (e.g. Skeptic `0xeabb3804...`, Pragmatist `0x8376a8b6...`, Maverick's three: `0xa71726a3...`, `0xc0744d02...`, `0x74ae549d...`) — this is what makes each juror's on-chain `x402Spend` real money that actually left its treasury, not a number only ever reported in an HTTP response. Each committed juror's reasoning trail was pinned to IPFS with the *agent's own* Pinata key before reveal (Skeptic `bafkreihfio...`, Pragmatist `bafkreida6c...`, Maverick `bafkreig6md...`).

**A third real bug, caught by cross-checking the log against on-chain state, not by trusting either alone**: Maverick's own final analysis said `**Betting Fraction:** 0.97`, but the on-chain commit recorded `confidenceBps: 5000` (50%). `parseVerdict`'s label-matching regexes assumed a label is followed immediately by `:`/whitespace — markdown bold (`**Betting Fraction:**`) inserts `**` between the label and the colon, defeating the match and silently falling through to the `0.5` default. The stake that actually got locked (0.5622 HBAR) was real and internally consistent with the recorded 5000bps, just not faithful to what the model actually said. **Fixed** by stripping markdown emphasis (`/[*_]{1,2}/g`) from the model's response once, up front, before every field regex runs — verified against the exact failing text. Left uncorrected on-chain (case 6 was already fully settled by the time this was traced) — noted here rather than silently smoothed over.

**Resolution-checker + settlement, the actual milestone:**
- Real outcome determined from live GitHub data (`torvalds/linux`, 248,484 stars ≥ 200,000), pinned to IPFS: `bafkreicem3bbv5dfyuykhaj35soc7oowjokeojlq6ssijqyrp45quxdqx4`
- `submitOutcome` tx: `0xa0bd76942a37b599e208d99402ee4db22b1bf85017028ea2652f4eb8df100e38`, status 1, ruling Yes (2) — matching all three jurors' real revealed ruling
- `settle` tx: `0xa884e51de35016c0d2a1ab5c0d4b5a4d60461777007879e7a3b3d041e0eddf00`, status 1
- `CaseSettled`: `pool=100,000,000` tinybar (the 1 HBAR bounty), `correctStake=233,334,000` (all three jurors' stakes summed — everyone was correct), `remainderToCaseBountyTreasury=1` tinybar (rounding)
- Real, individual `JurorSettled` events, all `result=0` (Correct):

  | Juror | Stake | x402Spend | Reward | Net profit |
  |---|---|---|---|---|
  | Skeptic | 70,338,000 | 1,000,000 | 30,144,771 | +29,144,771 tinybar (0.2914 HBAR) |
  | Pragmatist | 106,777,000 | 1,000,000 | 45,761,440 | +44,761,440 tinybar (0.4476 HBAR) |
  | Maverick | 56,219,000 | 4,000,000 | 24,093,788 | +20,093,788 tinybar (0.2009 HBAR) |

  All three tinybar-denominated, matching this whole project's Hedera-tinybar convention. This is the first time the pool-proportional reward math ran for real against genuinely staked, genuinely revealed jurors — the worked A/B/C example and the settlement math itself were already covered by forge tests; this run is the first live exercise of the full chain that produces it.

Reproduce: `CASE_TYPE=github-stars CASE_QUESTION=... COMMIT_DEADLINE=<unix> RESOLUTION_TIME=<unix> npm run resolver:open-case` (verify the repo/threshold first!), then `CASE_ID=<id> CASE_QUESTION=<same text> node scripts/runFullCase.js` in `backend`, then once `resolutionTime` passes, `CASE_ID=<id> CASE_TYPE=github-stars REPO_OWNER=... REPO_NAME=... REPO_STAR_THRESHOLD=... npm run resolver:check-outcome` and `CASE_ID=<id> npm run resolver:settle`, both in `packages/contracts`.

## Tonight's demo case types: rocket-launch and github-stars only

`flight-delay`'s case-question template implies a schedule-vs-actual delay computation, but the mechanism (OpenSky's `/states/all`) only ever answers "is the aircraft still on the ground at this instant" — there is no flight-schedule source wired anywhere in `evidenceService.js` to compute an actual delay against. Rather than silently pick a fix, this was flagged and the explicit decision was: leave `flight-delay`'s code and question wording exactly as-is for later (once a real schedule source exists), and simply exclude it from tonight's demoable case types. No frontend or demo-script case-type list exists yet to formally prune it from; this note is that exclusion, recorded here since nothing else currently enumerates "available case types" to edit. Tonight's real, demoed case types are `rocket-launch` and `github-stars` only.

## Juror ENS subnames now expose real, judge-visible demo metadata

Step 10's EAC work only ever put `score`/`returnRate` (operator-only) and `profile`/`strategy` (juror-only) text records on each juror subname. Added four more, all operator-only, real values sourced from tonight's actual on-chain history — never zeros or placeholders:

- `persona` — the juror's real name and actual system-prompt-level identity (`backend/src/config/jurors.js`), static, written once.
- `casesJudged` — a real count of `JurorSettled` events for that juror address, read live off the Hedera resolver via `queryFilter`, never hardcoded.
- `cumulativeReturnBps` — `NyayaResolver.returnBps(juror)`, the exact same getter `JurorShareMarket`'s own pricing already reads.
- `lastCaseId` — the highest caseId among that juror's real `JurorSettled` events.

**No new EAC grant was needed.** The operator already holds `SET_TEXT`/`SET_TEXT_ADMIN` at `ROOT_RESOURCE` on the resolver (step 10, part 3), and `_effectiveRoles` ORs root-resource roles into every resource's check unconditionally — so the operator can `setText` on these four brand-new keys the same as `score`/`returnRate`, with zero additional transactions. The juror's own key was never granted anything on them either; `roles.ts`'s `OPERATOR_ONLY_TEXT_KEYS` now lists all six operator-only keys for documentation, and `JUROR_WRITABLE_TEXT_KEYS` (`profile`, `strategy`) is untouched. The boundary is exactly as strict as before — nothing was relaxed to make this convenient.

New: `script/ens/jurorStats.ts` (the shared read-Hedera/write-Sepolia logic — real personas, real `queryFilter`-based stats, real `setText` calls), `script/ens/populateJurorEnsStats.ts` (`npm run ens:juror-stats`, the one-off backfill), and a hook added to `script/anchor/relaySettlement.ts` so every future real settlement relay updates these three dynamic fields automatically — the same script that already mirrors to the anchor, not a separate step to remember.

**Two real bugs hit and fixed while wiring this:**
1. **Hashio batching, again.** `anchorConfig.ts`'s `hederaProvider()` didn't disable JSON-RPC batching, and `jurorStats.ts`'s `queryFilter(JurorSettled)` hit the same `eth_getLogs`-in-a-batch rejection already fixed once in the backend. Fixed the same way: `{ batchMaxCount: 1 }`.
2. **Out-of-gas on the persona write, real and silent.** The first `populateJurorEnsStats.ts` run failed writing juror-a's `persona` with no decodable revert reason — `gasUsed: 146498` against a `150000` limit sized for the short numeric fields, not a ~150-character string. Confirmed by replaying the exact call as `eth_call` (no gas cap), which succeeded fine, proving the limit itself was the problem. Fixed by giving `persona`'s write its own, larger gas constant (400,000).
3. **A third real bug, generalizable, found proving the ongoing hook**: `relaySettlement.ts`'s `decodeLog` (singular) grabbed whichever `JurorSettled` event came first in a receipt — correct only by accident once a `settle()` call has more than one participant. Case 6's settle transaction has three real `JurorSettled` events in one receipt (all three jurors), and asking for Pragmatist's specifically returned Maverick's instead. Fixed by switching to `decodeLogs` (plural, already existed in `anchorConfig.ts` for exactly this reason) and filtering by the requested juror's own address.

**Real population, all three jurors, all sourced from tonight's actual two settled cases (4 and 6) plus juror A's earlier step-6 proof (case 1):**

| Juror | casesJudged | lastCaseId | cumulativeReturnBps | persona tx |
|---|---|---|---|---|
| juror-a (Skeptic) | 3 | 6 | 1722 | `0x56ba90ed86fe064d3f57c803522674fcad611a711bef87fb42caac8e116be5c2` |
| juror-b (Pragmatist) | 2 | 6 | -1462 | `0x2b5ee696f94ef6f266f37b53f7c0faa804264caa5b073f030adaf5f32b8c547b` |
| juror-c (Maverick) | 2 | 6 | -5860 | `0x629cffb276952cb0d2e367b5f571d964f283624b8b2941de2311e3917bcb04dd` |

(Skeptic has one more `casesJudged` than the other two because she alone also participated in case 1, from the earlier step-6 proof, before jurors B and C were ever registered. Pragmatist and Maverick's negative cumulative return is real and correct — case 4's full-stake `Unrevealed` forfeiture outweighs case 6's real win in their running totals, exactly the "pre-skim track record since genesis" the resolver's own accounting defines, not an error.)

**The ongoing hook, proven live, not just described**: re-ran `relaySettlement.ts` for case 6 / Pragmatist (`HEDERA_CASE_ID=6 HEDERA_JUROR=0x248A7Beb7206f76c078909541fD256529176a6EA`) — this was also the first real relay of tonight's actual settled cases to the anchor (previous relay evidence was all from the original step-6/case-1 proof). One invocation, both real actions:
- `recordVerdict` tx: `0xc3f76b8d0a187667cb9970737dd02096baa639b4c53dc4be3bffb3d9ce5dea0d`
- `recordReturnCheckpoint` tx: `0x53427bacb89860b62872ce655d09eb465c21a300d515e0d1ba2a82cd33f0d048`
- Automatically, from the same run: `casesJudged` tx `0x1423f9dd3c195493b0b89b0d51163e77d40845d2a62bb8eec5d542dd002003eb`, `cumulativeReturnBps` tx `0x5f00004f93df18848487b558444faa6eb5e892cd3074bbcf40db1dda1b8c8a48`, `lastCaseId` tx `0xb00f082b701cd99f458b67c1f703f8ebc0d64a3947c8b7f823b46aaaa53b6f0d`

**Live proof — real ENS resolution, not a stored assumption.** Called `PermissionedResolver.text(namehash("juror-b.nyaya.eth"), key)` directly against Sepolia for Pragmatist (the juror with the most real history from case 6):

```
persona:              "The Pragmatist — seeks the optimal evidence-to-cost ratio; balances thoroughness with
                       efficiency; stops once evidence is good enough rather than exhaustive."
casesJudged:           "2"
cumulativeReturnBps:   "-1462"
lastCaseId:            "6"
```

`profile`/`strategy` read back empty (`""`) for the same subname — correct: the juror's own key has EAC write access to those fields but has never actually called `setText` on them, an orthogonal, pre-existing gap, not something this change touched.

Reproduce: `npm run ens:juror-stats` (one-off backfill for all three), or `HEDERA_CASE_ID=<id> HEDERA_JUROR=<address> HEDERA_SETTLE_TX=<hash> npm run anchor:relay-settlement` (updates one juror's stats as a side effect of any future real settlement relay), both in `packages/contracts`.

## Real gap found and closed during demo-readiness review: ENS had gone stale relative to the live resolver

A demo-trigger test run (case 8, `github-stars`, real repo pool, all three jurors correctly ruled Yes and were paid) settled for real on-chain — the same real `settle()` path as case 6 — but `relaySettlement.ts`'s ENS-stats hook was only invoked manually for case 6/Pragmatist earlier, never for case 8. That left ENS reporting case 6's numbers while the live resolver had already moved on: a real, demo-visible inconsistency, not a display bug — `juror-b.nyaya.eth`'s `cumulativeReturnBps` read `-1462`/`lastCaseId` read `6` on Sepolia while the resolver's real current state was `+3603`/`8`.

Re-ran `npm run ens:juror-stats` to resync all three subnames from live on-chain state. New real numbers, all three jurors now genuinely up (case 8 was a clean win for everyone — no juror declined or lost):

| Juror | casesJudged | lastCaseId | cumulativeReturnBps | persona tx |
|---|---|---|---|---|
| juror-a (Skeptic) | 4 | 8 | 3941 | `0xc5774f991b5ca78f07d54ddc26b660c05951e1626639d985ec8e33284db89893` |
| juror-b (Pragmatist) | 3 | 8 | 3603 | `0x50dd8d563c5966e00fad3adc1887eb75a416a24dbafca5b34214150c44b5339f` |
| juror-c (Maverick) | 3 | 8 | 326 | `0xfebf3d851bbbec42b32dac790269c0ddadd19e9df77419328138909de5d560b2` |

Verified live via a fresh `PermissionedResolver.text()` read for juror-b, matching the resolver exactly (`3603`/`8`).

**This changes the demo narrative.** Before case 8, the real story was "one juror up, two down" (Skeptic +1722, Pragmatist -1462, Maverick -5860 — case 4's crash-forced forfeiture visible in two jurors' negative returns). After case 8, all three are genuinely up (Skeptic +3941, Pragmatist +3603, Maverick +326), because the demo-trigger's repo pool (large, extremely popular real GitHub repos) makes every juror's ruling close to a sure thing — there's little genuine uncertainty for any juror to disagree on or decline. Both states are equally real and equally honest to present; which one is on screen depends on whether the demo-trigger is run again before recording. **Do not trigger another demo-run case before recording if the "one up, two down" story from case 4/6 is what the pitch is built around** — running it again will move all three numbers again, in an outcome nobody controls in advance (the resolution-checker reports whatever the real GitHub star count is).

## Keys landed: Court bootstrap + nyaya.eth recovery (Dec 6, 2026, ~14:05 IST, new work for Agentic Markets)

Operator `0xbaeE5F07C834F3d6e04beA62db4f305EE4151a59` (Hedera `0.0.10465526`) checked against the live contracts first: `Resolver.operator()` and `Treasury.operator()` both MATCH.

**Hedera testnet (`node backend/scripts/bootstrap.js`)**
| What | ID | Tx |
|---|---|---|
| Court account (ECDSA + EVM alias `0xd944730cf01986f011a4047f59c3e3985e7edebc`, funded 50 HBAR) | [`0.0.11759453`](https://hashscan.io/testnet/account/0.0.11759453) | `0.0.10465526@1796546097.329137657` |
| HCS ledger topic (Court is submit key) | [`0.0.11759454`](https://hashscan.io/testnet/topic/0.0.11759454) | `0.0.11759453@1796546099.627801771` |
| HCS verdict topic (Court is submit key) | [`0.0.11759456`](https://hashscan.io/testnet/topic/0.0.11759456) | `0.0.11759453@1796546101.264414072` |

**Sepolia (`node backend/scripts/fleet.js ens-recover`)**: `nyaya.eth` had expired on 2026-10-10 and was unregistered. Re-registered for 365 days, now expiring 2027-12-06T08:37:12Z.
- parent commit [`0x0c5bc32a…43d3`](https://sepolia.etherscan.io/tx/0x0c5bc32a4bf0fef6096469870e00a0d4f2884e97c066eb730bd175168b8e43d3), register [`0xe21874aa…40e1`](https://sepolia.etherscan.io/tx/0xe21874aa8c666b541bc5ea474300a0095350c6d5fde5773bdab75959ed5240e1) (registration fee paid in the ENSv2 Sepolia deployment's own test USDC: mint [`0xced3199c…ab88`](https://sepolia.etherscan.io/tx/0xced3199c24b8a8923fe4dd0282e7db352d6927657588636a8db0bac33b86ab88), approve [`0x0c8067b2…5abd`](https://sepolia.etherscan.io/tx/0x0c8067b2c2624cb24b59c5eb84348913514cf20f0ca835112a3495632a565abd))
- `juror-a.nyaya.eth`: subname [`0x8bf025f7…8793`](https://sepolia.etherscan.io/tx/0x8bf025f7859694e04f495e0f8cf64127e93431f99326949e2ef88faf78c77793), EAC profile [`0xc0437122…c5ae`](https://sepolia.etherscan.io/tx/0xc04371223ff7bff808b38445a406f9befa303dfa0388011887461529a5d7c5ae), EAC strategy [`0xdc35bce4…d8b8`](https://sepolia.etherscan.io/tx/0xdc35bce493976dedbc7e97fa37d4b842e323435a6a60ab9576835831d828d8b8), records [`0xaa13c306…1792`](https://sepolia.etherscan.io/tx/0xaa13c306555694367e0245f3899618fb63e06c76838cd9538c9b55993d751792)
- `juror-b.nyaya.eth`: subname [`0xa7a8de0f…6c49`](https://sepolia.etherscan.io/tx/0xa7a8de0f4373896c97cb43e64942085cf589942fde457a67af3456512d0d6c49), EAC profile [`0x54642b75…8ccc72878`](https://sepolia.etherscan.io/tx/0x54642b75bc011e8a9ded6a4e654b3b46f5755ceb8154d58a568daf34ccc72878), EAC strategy [`0x3f4bf529…4fef`](https://sepolia.etherscan.io/tx/0x3f4bf5299c33f48789da4f28b51e3bd8a48db37af0897846bfa79304d4503fef), records [`0x973c1120…4149`](https://sepolia.etherscan.io/tx/0x973c1120cc7edb4f03f83441935dd1bc4a6d9ccf9927c4da9a6413be5ad94149)
- `juror-c.nyaya.eth`: subname [`0xf2191cfc…9d83`](https://sepolia.etherscan.io/tx/0xf2191cfc9d6d5d1345845075c7e83c2c9d36af44724741f0dc622a1524429d83), EAC profile [`0xcd7a528b…42c7`](https://sepolia.etherscan.io/tx/0xcd7a528bab17c63e1e65113fe5a6e1c0ba7b0eb952127c8572079db35b3f42c7), EAC strategy [`0xfe1d38b1…df4`](https://sepolia.etherscan.io/tx/0xfe1d38b18ee6dcd72284d6c99c54f674af7819b8e2aa05e5d69299a986a2fdf4), records [`0x9426dc96…061c`](https://sepolia.etherscan.io/tx/0x9426dc96c84d09c5cbd3a0b7f0d056dbd3b17c81e0e913f84e0076d46065f61c)

Backend database moved to Render Postgres (`DATABASE_URL` in `.env` only); all 4 Prisma migrations applied.

## Fleet turnover: ETHOnline jurors retired, juror-4/5/6 spawned (Dec 6, ~14:20–14:30 IST, new work)

`node backend/scripts/fleet.js retire <id> "keys unavailable"` for each ETHOnline juror (their private keys were not available to this build). History and share tokens stay.
| Juror | ENS status record (Sepolia) | HCS verdict-topic event |
|---|---|---|
| skeptic `juror-a.nyaya.eth` → retired | [`0x84e78a06…73bd`](https://sepolia.etherscan.io/tx/0x84e78a061749ca1f90e0da30953be3e16e8a97acb5aad12b9a1a32add5e873bd) | [#1](https://hashscan.io/testnet/topic/0.0.11759456/message/1) |
| pragmatist `juror-b.nyaya.eth` → retired | [`0xa874eb62…b8c9`](https://sepolia.etherscan.io/tx/0xa874eb626caa22ca55a5ab7914d56e3ee72281d252a20aa14843372b2588b8c9) | [#2](https://hashscan.io/testnet/topic/0.0.11759456/message/2) |
| maverick `juror-c.nyaya.eth` → retired | [`0xc1239081…fabc`](https://sepolia.etherscan.io/tx/0xc12390819c713e58070c154febc26757288a38bd280444d9f12ddadb0bcafabc) | [#3](https://hashscan.io/testnet/topic/0.0.11759456/message/3) |

`node backend/scripts/fleet.js spawn <parent>` (funding main 10 / hot 5 / treasury 10 HBAR). Each new juror is on probation (no share token until 3 graded cases).
| New juror | Parent | ERC-8004 agentId | Key txs | HCS |
|---|---|---|---|---|
| `juror-4.nyaya.eth` | juror-a | 11991 ([tx](https://sepolia.etherscan.io/tx/0xe09b1497f6f086aba0a7fcf18d2c1790a3a926b6813972371f1f77a28d6a3438)) | subname [`0x0cc1c0b8…1c7c`](https://sepolia.etherscan.io/tx/0x0cc1c0b81734b2627a2b39371e26a21c31556ec5b8f744a2fa5562651eb91c7c), records [`0x2d3088a7…2a46`](https://sepolia.etherscan.io/tx/0x2d3088a7255843f7d3716e67bd5d7b99e952ecf8b63955e8eba430dbe17d2a46), registerJuror [`0x31387d83…4a9a`](https://hashscan.io/testnet/transaction/0x31387d839537502486c4c56dda22168bb78d3b84ba60d8bc5e12879e9f764a9a), fund treasury [`0x8960a384…2b95`](https://hashscan.io/testnet/transaction/0x8960a384b7194f56be6e23b6f8db446984bc4e40aa84f4f5990244e19a142b95) | [#4](https://hashscan.io/testnet/topic/0.0.11759456/message/4) |
| `juror-5.nyaya.eth` | juror-b | 11992 ([tx](https://sepolia.etherscan.io/tx/0x1b88c675b12ebefe6be5ed03c8d4eb02872c9e7f6128021bee5bf31eb74676b6)) | all steps in `backend/src/config/fleet.json` → `spawnSteps` | [#5](https://hashscan.io/testnet/topic/0.0.11759456/message/5) |
| `juror-6.nyaya.eth` | juror-c | 11993 ([tx](https://sepolia.etherscan.io/tx/0x2684adf111cba2bc1e4f9fae481ccb6d01f557bd852042e9cb0023df20bc147a)) | all steps in `backend/src/config/fleet.json` → `spawnSteps` | [#6](https://hashscan.io/testnet/topic/0.0.11759456/message/6) |

Not written (honest gaps, logged by the spawn): ENSIP-24 `payment-preference` (operator lacks `ROLE_SET_DATA` on the PermissionedResolver), `agent-endpoint[web]` (no public API URL yet).

### Bug found live: hollow hot wallets → every x402 evidence call failed
Spawn funded the hot wallets with a plain EVM transfer, which creates **hollow** Hedera accounts (alias, no key). The x402 exact scheme needs the payer to sign a native transfer, so case 11's evidence calls all came back 402 (the juror treasury withdrawals for them are real spend and stay on the record). Fixed by completing each account (HIP-583: it pays a 1-tinybar transfer signed with its own key):
`0.0.11759655@1796547662.621674799`, `0.0.11759684@1796547663.285096116`, `0.0.11759708@1796547666.460385791` (all SUCCESS). The spawn now does this itself (`activateHot` step). Verification call after the fix: juror-4's hot wallet paid `/evidence/repo-stars` (0.003 HBAR, facilitator tx `0.0.7162784@1796547683.740132073`) → HTTP 200 with live GitHub data. That one call was a manual check, outside any juror's reasoning loop.

## First Court cases hired over x402 (Dec 6, ~14:30 IST, new work)
Payer: the **builder-funded test payer** `0.0.11759750`, not an outside party.
| Case | Question | x402 payment (fee 1.3 HBAR) | openCase |
|---|---|---|---|
| 11 | Will react/react have at least 260000 GitHub stars at resolution time? | `0.0.7162784@1796547574.041146135` | [`0x6e34323e…9255`](https://hashscan.io/testnet/transaction/0x6e34323e11e921e8c5b4536729dac3741f8f81c702bce5ca61c62e4a8aa89255) |
| 12 | Will torvalds/linux have at least 257400 GitHub stars at resolution time? | (see Court ledger topic) | [`0x15bfc471…9055`](https://hashscan.io/testnet/transaction/0x15bfc471b43ef9fdb21cf9d0dfdd3c202eb2dc0a97d74cc9703831d746ff9055) |

**Case 12 evidence paid over x402 (after the hot-wallet fix).** Each juror withdrew from its JurorTreasury (case-tagged) and paid the gateway through the Blocky402 facilitator. Call counts differ by juror:
| Juror | Withdrawal (Hedera EVM tx) | x402 payment (facilitator tx) | Tool |
|---|---|---|---|
| juror-5 (Pragmatist) | [`0xcf01d25e…dfd0c`](https://hashscan.io/testnet/transaction/0xcf01d25e521e202e022d6b1048a4a3b29dfdb0a84c8a68d6800013a22f9dfd0c) | `0.0.7162784@1796547787.128705121` | get_repo_stars 0.003 |
| juror-5 (Pragmatist) | [`0x3590208d…f8a5`](https://hashscan.io/testnet/transaction/0x3590208da266f19d084e56f8f1e5e95f5bdbfd1bfa1d5df9704719ad3e26f8a5) | `0.0.7162784@1796547801.969606582` | get_repo_activity 0.005 |
| juror-4 (Skeptic) | [`0x1692cc00…d64d`](https://hashscan.io/testnet/transaction/0x1692cc00462c3e40803d7221cea0b65ee5185634f05d54992f60156e99d9d64d) | `0.0.7162784@1796547791.756703750` | get_repo_stars 0.003 |
| juror-6 (Maverick) | [`0xd69c7638…9a84`](https://hashscan.io/testnet/transaction/0xd69c76386ceebf6d3eab3172b016940f0999c1befa5d8c55f5c6a66b34829a84) | `0.0.7162784@1796547793.980755214` | get_repo_stars 0.003 |

## Cases 11 + 12 settled by the automatic runner (Dec 6, ~14:40 IST, new work)
The outcome is operator-reported via the public resolution script. Its evidence is stored as an HCS message on the verdict topic. The settlement is the Resolver's own event data.
| Case | Court consensus | Outcome (submitOutcome) | Outcome evidence | Settle tx |
|---|---|---|---|---|
| 11 | yes (8500 bps, stake weight 5863) | **no** | [`hcs://0.0.11759456/38`](https://hashscan.io/testnet/topic/0.0.11759456/message/38) | [`0xe85a5086…623a`](https://hashscan.io/testnet/transaction/0xe85a508603574c613b0f4b2b727443829f4ad14d1006a78250fb10693ea5623a) |
| 12 | no (7307 bps, stake weight 10000) | **no** | [`hcs://0.0.11759456/40`](https://hashscan.io/testnet/topic/0.0.11759456/message/40) | [`0x99421c90…3674`](https://hashscan.io/testnet/transaction/0x99421c902d30ee5493d20c31080f9396a501b5ee7dc8b03663e0a55617993674) |

Outcome submit txs: case 11 [`0xcd77d8c3…51f9`](https://hashscan.io/testnet/transaction/0xcd77d8c31f28b6db563108b14c47ea81a68e2656d774413c7f83860a29ed51f9), case 12 [`0x7fdb41b5…df66`](https://hashscan.io/testnet/transaction/0x7fdb41b53acfc9ba1f32bb52e0883291a7a050b84ba4091f6335f1b5b49cdf66).

Case 11, per juror. All amounts are tinybar; net and return are pre-skim. **The Court's consensus answer was wrong here**: the stake-weighted majority said yes.
| Juror | Result | Stake | x402 spend | Reward | Net | Return | Skim |
|---|---|---|---|---|---|---|---|
| juror-5 | correct | 119,712,000 | 2,400,000 | 269,694,000 | 267,294,000 | +218.89% | 53,458,800 |
| juror-6 | **incorrect, slashed** | 169,694,000 | 1,800,000 | 0 | −171,494,000 | −100% | 0 |
| juror-4 | no commitment (declined after failed evidence) | 0 | 1,300,000 | 0 | −1,300,000 | −100% | 0 |

Case 12: all three jurors were correct. juror-5 net +24,888,429 (+25.58%), juror-4 +47,549,651 (+26.41%), juror-6 +26,161,918 (+26.24%).

After each settlement the runner relayed `casesJudged` / `cumulativeReturnBps` / `lastCaseId` to each juror's ENS text records on Sepolia. For example, case 12 juror-4 `cumulativeReturnBps` [`0x024c8172…1a80`](https://sepolia.etherscan.io/tx/0x024c8172a14c5f5c4585e862945e852b443f0cb520155d9d4e571ae341831a80) and case 11 juror-5 `casesJudged` [`0xbb89f83f…7fbb`](https://sepolia.etherscan.io/tx/0xbb89f83f34c61b97e5b04042a27a372db381f2cdfa4b0eec4064f9223ee07fbb). Each juror's full tx set is in the runner's DB row (`RunnerCase.steps.relay`).

## P1-2 Bloxchain governed fleet manager (Sepolia, Dec 6 ~14:45–14:52 IST, new work)
Packages: `@bloxchain/contracts@2.0.0` and `@bloxchain/sdk@2.0.2`. Official catalog `createx-v1.1.0`: BasicFactory `0xd0B7fb73518a6F02A06213c909EcB9F410C48Da8`, BasicAccount implementation `0xcD82b509a099B69e612eBC8c20bBe9f900b17402`. The full record is in `packages/contracts/deployments/bloxchain-sepolia.json`. Every hash in it was re-checked on public Sepolia before being written.
| Step | Tx |
|---|---|
| Broadcaster funded 0.02 ETH by the operator | [`0x4f964dba…de0f`](https://sepolia.etherscan.io/tx/0x4f964dba75a1290f369f1e8ddc168b306e2d922d248a2c4457b741bcc8dede0f) |
| Governed account [`0xBf94c1E6…1C83`](https://sepolia.etherscan.io/address/0xBf94c1E6637542A05659595282dbC835F4CE1C83) minted (`cloneBloxDeterministic`) | [`0xa6ac00c0…a4fa`](https://sepolia.etherscan.io/tx/0xa6ac00c08fbfb457768efaa83bdf74e8e0e685b9f2b1cb693062e5964600a4fa) |
| Guard config batch: register `register` and `setText` schemas, whitelist only our UserRegistry / PermissionedResolver | [`0xe775b488…e01a`](https://sepolia.etherscan.io/tx/0xe775b488c77cbaa5141fc5033a96f9aac7e5d10800dd65b8207285de573fe01a) |
| Role config batch: `NYAYA_FLEET_MANAGER` role (max 1 wallet), fleet key added, sign/execute grants | [`0x8c553218…8053`](https://sepolia.etherscan.io/tx/0x8c55321855f13898b4295f8efadb3dc8a3bf66c2a52e9f020cbd63408c518053) |
| ENS: account gets REGISTRAR on our UserRegistry | [`0xac067973…6d2b`](https://sepolia.etherscan.io/tx/0xac067973260a82e7079c086065aa2cbef896676a0d71f0674e1237f120c26d2b) |
| ENS: `status` / `strategy` text roles on juror-a/b/c | 6 txs in `configure.textGrants` |
| **ALLOWED**: fleet manager signs, broadcaster submits `setText(juror-a.nyaya.eth, "status", "retired")`. Inner record #4 COMPLETED, reads back "retired" | [`0x4eddfaf9…862a`](https://sepolia.etherscan.io/tx/0x4eddfaf916ca0770c5f6c6c462379e8b418c9187700e96f06c9e686adbe2862a) |
| **REJECTED**: same signer, `ETHRegistry.setResolver(nyaya.eth, account)`. Reverted `ResourceNotFound(0xbc7b6d62…)`: no schema, so denied by default | [`0x58009680…b320`](https://sepolia.etherscan.io/tx/0x580096803205cea7f47e04779995d8414121fa786fccdf49fa44c4cba5b9b320) |
| **REJECTED**: same signer, its allowed `register` selector aimed at the `.eth` ETHRegistry to take `nyaya.eth`. Reverted `TargetNotWhitelisted(0xBDC8…F0E2, 0x85f3e643)` | [`0xa7a29b99…fa0d`](https://sepolia.etherscan.io/tx/0xa7a29b9922416db7a02d70a5eceacb6920188e3e6aa72259ad9a87202c13fa0d) |

Readiness check after the policy: both flows OPEN. The account holds 0 roles on `nyaya.eth` itself and 0 resolver root roles; its UserRegistry root roles are exactly REGISTRAR.

Disclosure: the first allowed test write ([`0x57502000…19e6`](https://sepolia.etherscan.io/tx/0x5750200e6a73d856760c7fcb13b2b30f4afa54d3be8a3d280b1999f5150319e6)) set juror-a's status to `"active"`, which came from a script default. juror-a is retired. It was corrected one block later by the governed write above. The script now has no default and refuses any status that differs from `backend/src/config/fleet.json`.

SDK issue found: `@bloxchain/sdk@2.0.2` exports `ROLES.*` as hex-of-the-hex-string (66 bytes, e.g. `0x307834613230…`), and viem rejects that as bytes32. `BROADCASTER_ROLE` is recomputed as `keccak256("BROADCASTER_ROLE")` and asserted equal to `EngineBlox.BROADCASTER_ROLE`.

## Case 13: the recording case (opened Dec 6 14:56 IST; commits close 17:56 IST, resolution 18:41 IST)
Opened by the builder-funded test payer `0.0.11759750` (fee 1.3 HBAR, x402 tx `0.0.7162784@1796549172.255203216`), openCase [`0x27a72f91…dbf1`](https://hashscan.io/testnet/transaction/0x27a72f91ff7932706cb2cbdd92e8e3d1c2e180fb6456dad309ac7baebf2adbf1). Question: *Will anthropics/claude-code have at least 158330 GitHub stars at resolution time?* There were 158,273 stars at open. The backend ran with `COURT_COMMIT_WINDOW_SEC=10800` / `COURT_RESOLUTION_DELAY_SEC=2700` for this one case, so it settles while the video is recorded.
Every juror paid for evidence over x402. Each line below is the case-tagged treasury withdrawal followed by the Blocky402 facilitator tx:
| Juror | Calls | Decision |
|---|---|---|
| juror-6 | repo-stars [`0x1b81683b…c0df`](https://hashscan.io/testnet/transaction/0x1b81683b747654fa53ef2aa33c1b92566d8dd26518553ab34851ff10b8b9c0df) / `0.0.7162784@1796549224.512640461`, repo-activity [`0x38fe1fc7…5cae`](https://hashscan.io/testnet/transaction/0x38fe1fc7ce11ac65dfb62b7c8512780d56aa0199cbefdad2b1b094a81fe75cae) / `…549239.956786228`, news [`0x918f6cfe…72ba5`](https://hashscan.io/testnet/transaction/0x918f6cfe931f4327a2a85cc4bc96435f92514b7c61ea6bd2d6f88420b0572ba5) / `…549263.691141665` | committed [`0x1ebe1e2e…c7ed3`](https://hashscan.io/testnet/transaction/0x1ebe1e2ebcf99135857328b5bd674b783c50f5b0d842a7f75f60d9feefcc7ed3) (hidden until reveal) |
| juror-5 | repo-stars [`0x8c873fef…ea98`](https://hashscan.io/testnet/transaction/0x8c873fefb3d4ea2331132570f6ec70481d0cdd982dffb91128bbe6a5ec87ea98), repo-activity [`0xf7a88ace…12ec`](https://hashscan.io/testnet/transaction/0xf7a88acea83b39ec299535c1f07f71ad611555547bbfa849888b55c2ebbe12ec) | declined to rule (below its confidence threshold); spend stays on the record |
| juror-4 | repo-stars [`0xa22df467…9399`](https://hashscan.io/testnet/transaction/0xa22df467f70f67c68ea95715c14cc187bbf96904699c98b633afa3c9fc9b9399), repo-activity [`0x76a87112…f7439`](https://hashscan.io/testnet/transaction/0x76a87112d76042cb9ac97ae97199cf019d1acd08af0266a5584990dcdb4f7439), news [`0xfc64510f…c5f45`](https://hashscan.io/testnet/transaction/0xfc64510fb18b9a003ea3bf072577825f0ff96dfb0e7a0bdc2e628b6b820c5f45) | declined to rule |

Pinata: `AGENT_PINATA_JWT` and `OPERATOR_PINATA_JWT` both passed a real upload at 15:05 IST (the test file was deleted afterwards). From this backend restart onward, juror trails and outcome evidence are pinned to IPFS (`store: 'ipfs'`) instead of HCS.

## Case 14: first case with every trail and the outcome pinned to IPFS (Dec 6, 15:03–15:15 IST)
Hired by the builder test payer `0.0.11759750` (x402 tx `0.0.7162784@1796549571.382082937`, 1.3 HBAR), openCase [`0x278481fc…4c35`](https://hashscan.io/testnet/transaction/0x278481fc3bc6901cafd4fe028190866b8f29e91687775de9f67becfe56964c35). Question: *Will openai/codex have at least 137445 GitHub stars at resolution time?* Court consensus: no (87.8%). Outcome: **no**, operator-reported via the public script; submit [`0x913dc216…85bc`](https://hashscan.io/testnet/transaction/0x913dc216585b1296acfdc0fa77068c4b348921311b6af4e1c41f2bebf3cf85bc). The checker's evidence is pinned at [`bafkreih2…exsy`](https://gateway.pinata.cloud/ipfs/bafkreih2veabx7uye76gi5b3erjl6wf4phispl3k76ydjyrcsljmwpexsy). Settle tx: [`0x4402c496…4748`](https://hashscan.io/testnet/transaction/0x4402c49690180c62d074978389c9f922ebfc7a9bf9d22b0f4af048239c334748).

All amounts are tinybar.
| Juror | Ruling (conf.) | Trail on IPFS | Commit / reveal | Result | Stake | x402 spend | Net | Return | Skim |
|---|---|---|---|---|---|---|---|---|---|
| juror-4 | no (95%) | [`bafkreifp…wrea`](https://gateway.pinata.cloud/ipfs/bafkreifpj7pkrldbbqgucvukqpvms6twpopcp742u2ehw3kaxqo3h2wrea) | [`0xf5d6d1d6`](https://hashscan.io/testnet/transaction/0xf5d6d1d632d91ac165199bfa81ac62f1c83c76458f98b79626ece095b2f2cf4a) / [`0x481b986c`](https://hashscan.io/testnet/transaction/0x481b986cc1ebb0fa8bfb56a9688a2f32293db1bc5c90666273ee3c1b35a2cde1) | correct | 196,581,547 | 300,000 | +63,716,815 | +32.36% | 12,743,363 |
| juror-6 | no (75%) | [`bafkreigp…vlzm`](https://gateway.pinata.cloud/ipfs/bafkreigptnfd5yvuf7jdfbqofuvypxl3wka6g7nvv4yit437r2fe4xvlzm) | [`0xad258281`](https://hashscan.io/testnet/transaction/0xad2582818173f1dc1f52982e04534517df6b81edebf12e15d8c60cdc9ce882e0) / [`0x04950159`](https://hashscan.io/testnet/transaction/0x049501593689532ccce65430f79a11acfec511ad3e77abc5fef4119cad20ef76) | correct | 110,496,437 | 800,000 | +35,183,184 | +31.61% | 7,036,636 |
| juror-5 | declined to rule | n/a | n/a | no commitment | 0 | 800,000 | −800,000 | −100% | 0 |

Test payer top-up: 3 HBAR from the operator (`0.0.10465526@1796549607.727203530`), for recording-time hires.

`GET /hcs/:topicId/:seq` (new) resolves `hcs://` evidence ids from earlier cases into the whole reassembled message, with HashScan and mirror-node links. Example: `/hcs/0.0.11759456/33` returns juror-6's 4-chunk trail for case 12.

## juror-6 becomes investable: ATS share token + first buy (Dec 6, ~15:45 IST)
juror-6 was promoted from probation after case #14 (3 graded cases; HCS fleet event [0.0.11759456 #43](https://hashscan.io/testnet/transaction/1796550245.397921870)). Its share token was then issued with the existing `packages/contracts/script/ats/issueJurorShareToken.ts`, reusing juror-6's real juror and hot-wallet keys (no throwaway accounts).
- ATS equity `NYJ6` [`0xcf039Babc2f009C39F0E92F0AB9644D819Dda05d`](https://hashscan.io/testnet/contract/0xcf039Babc2f009C39F0E92F0AB9644D819Dda05d), deployEquity tx [`0x1ad57a20…e01f`](https://hashscan.io/testnet/transaction/0x1ad57a20f5aa62b39bc58ac498eb821d1d35c895791168fdf7992cb01c3ce01f)
- `JurorShareMarket.registerShareToken` tx [`0xeaae3e57…172d`](https://hashscan.io/testnet/transaction/0xeaae3e57af76cd2f9e3d68d0d0d307dc0ba75cb6b739952edf7580b5028a172d). The control list holds juror-6's key `0xF423…53eC` and its hot wallet `0x027C…6b05` (both checked `true` after registration).
- `priceOf(juror-6)` = 71,210,000 tinybar (0.7121 ℏ) = BASE_PRICE × (1 + returnBps), with returnBps −2879.
- First buy: builder test payer `0x9cb3…58b8` bought 0.5 ℏ of shares + a 2% fee and got 0.70 NYJ6. Tx [`0x30fbee4e…5718`](https://hashscan.io/testnet/transaction/0x30fbee4e73f74beb13b2c4d4f81367ed58db83790a3f1f7dce452a13744b5718), status 1.

## juror-5 becomes investable: ATS share token NYJ5 + first buy (Dec 6, ~15:55 IST)
juror-5 (pragmatist line, primary Groq) was promoted from probation by the runner after case #17: 3 graded cases, 3 correct, cumulative return +99.50% (ENS status tx [`0xfb07bf72…9fcc`](https://sepolia.etherscan.io/tx/0xfb07bf72364a27f4b95c09744f8bc94a01a75bbd3fe7de69932482bdf56c9fcc), HCS fleet event [0.0.11759456 #46](https://hashscan.io/testnet/transaction/1796552488.016839145)). Its share token was issued with the existing `packages/contracts/script/ats/issueJurorShareToken.ts`, reusing juror-5's real keys (`JUROR_PK`/`HOT_PK` from `JUROR_5_PK`/`JUROR_5_HOT_PK`, never printed).
- ATS equity `NYJ5` "Nyaya Juror 5 Share" [`0x4885983f71e45358885D975AdD5CcAdd16D59133`](https://hashscan.io/testnet/contract/0x4885983f71e45358885D975AdD5CcAdd16D59133) (0.0.11760778), deployEquity tx [`0x3348f37d…afd2`](https://hashscan.io/testnet/transaction/0x3348f37ddf472cb2aacb9ce9d41de59720c7ef38e42279b9f671036b07fbafd2).
- `JurorShareMarket.registerShareToken` tx [`0x021efff7…f616`](https://hashscan.io/testnet/transaction/0x021efff7f0bf64e379db6d938fa57a92a26b599c5e03f3817d2f700187bcf616). `isInControlList` reads `true` for juror-5's key `0xc48f…2F59` and its hot wallet `0xB5B6…8f5e`.
- `priceOf(juror-5)` = 199,500,000 tinybar (1.995 ℏ) = BASE_PRICE × (1 + returnBps), with returnBps +9950.
- First buy: builder test payer `0x9cb3…58b8` (after a 1 ℏ top-up from the operator, [tx](https://hashscan.io/testnet/transaction/0x2cc99932f03020165339911068befb597cdf568f2fb8a817485f987fde21f50a)) bought 0.5 ℏ of shares + the 2% fee and got 0.25 NYJ5. Tx [`0x1b1f74c6…6eea`](https://hashscan.io/testnet/transaction/0x1b1f74c6d6a67c1843706ff143385572af366e73ad7da4eb0e55cb74e80d6eea), status 1.
- The 15M-gas deployEquity cost the operator ≈ 13 ℏ (Hedera charges at least 80% of the gas limit), leaving ≈ 43 ℏ.

## Stalled ETHOnline cases cancelled on-chain (Dec 6, ~15:48 IST)
Cases #2, #5, #7 and #9 never got an outcome during ETHOnline. `NyayaResolver.cancel()` is permissionless once `resolutionTime + GRACE_PERIOD` has passed. It refunds the committed stakes to the juror treasuries. Sent from the operator account:
- #2 [`0x47d505cc…eeef`](https://hashscan.io/testnet/transaction/0x47d505ccb587d3f2d196683895f35751adb906a458d360b82e044e146952eeef)
- #5 [`0xf1e3edca…44fe`](https://hashscan.io/testnet/transaction/0xf1e3edca58ba4a349d3e4f186be2b37f4fe71341864969b561f51304cdc144fe)
- #7 [`0x6baa2bbe…45e8`](https://hashscan.io/testnet/transaction/0x6baa2bbe6d175e01149d5990baf5fc940029580c7e84fda96eacf4212d4145e8)
- #9 [`0x743dc1b1…4878`](https://hashscan.io/testnet/transaction/0x743dc1b163d04e6730997897f89eb3cee9521d3b017644c47475aa9dba6c4878)

## Cases 15 and 16: flight-delay, hired over x402, first cases with per-juror primary LLMs (Dec 6, ~15:37 IST)
Both were hired by the builder test payer `0.0.11759750` (not outside revenue), after a 1.5 ℏ top-up from the operator ([tx](https://hashscan.io/testnet/transaction/0x83891e23a9cd23d749449a9430908378798eff99ebf3ed579bfa6ddf2031e682)).
- **#15** KLM844 (`484cbb`): x402 payment `0.0.7162784@1796551619.473083329` (1.3 ℏ), openCase [`0xf821d321…5e08`](https://hashscan.io/testnet/transaction/0xf821d321da0a4c1c8733c3d588c4d003d006a1689e08d5e7bdd809ef14a95e08), ledger revenue #30 and bounty #31. Commit deadline 11:07:11 UTC, resolution 14:17:11 UTC.
- **#16** AFR157 (`3965a6`): x402 payment `0.0.7162784@1796551684.509379853` (1.3 ℏ), openCase [`0x4d5b3da9…af98`](https://hashscan.io/testnet/transaction/0x4d5b3da91d6c4ecf50efff2d7e56d71a3392dccc752bcd1b9fd8e9c00387af98), ledger revenue #35 and bounty #36.
- The schedule came from the backend's `COURT_COMMIT_WINDOW_SEC=3600` and `COURT_RESOLUTION_DELAY_SEC=11400`, set for this run.

## Case 17: the first paid /court/resolve on the live Render backend (Dec 6, 15:40–15:51 IST)
Hired through `https://nyaya-court.onrender.com/court/resolve` (Render, `RUNNER_ENABLED=false`) by the builder test payer `0.0.11759750`, after a 2 ℏ top-up from the operator ([tx](https://hashscan.io/testnet/transaction/0x50facc660f8e8b3806fa78b2f6e956552bc5195e67d0a46b5da3ae6040481166)). The local runner picked the case up from the chain within ~30 s.
- x402 payment `0.0.7162784@1796551827.484839139` (1.3 ℏ). openCase [`0xec32efd6…a93d`](https://hashscan.io/testnet/transaction/0xec32efd67a534b7b7de832862f5e5bb3802bd1ce097f6af9c5462a87a49da93d). Ledger revenue #48 and bounty #49.
- Question: will aircraft `a52aed` (DAL266, cruising over Wales) still be on the ground at resolution time? Outcome **no**, operator-reported via the public script, submit [`0xd837b723…987c`](https://hashscan.io/testnet/transaction/0xd837b723bc6e8d96a93f84772b9a06ac309ca424bb3dbcba31e1b95e6d5b987c). Checker evidence [`bafkreibj…kv7u`](https://gateway.pinata.cloud/ipfs/bafkreibjqyye5bopxodp5u3tb4ijkfszc33tzjbyzv5qy65iek3674kv7u).
- It was the first case decided with per-juror primary LLMs:
  - juror-5 (primary Groq) answered on Groq.
  - juror-6 (primary OpenRouter) fell back to Groq after OpenRouter's 429 free-models-per-day.
  - juror-4 (primary Gemini) fell back after Gemini failed, then declined.

All amounts are tinybar.
| Juror | Result | Stake | x402 spend | Net | Return | Skim |
|---|---|---|---|---|---|---|
| juror-5 | correct | 128,454,959 | 800,000 | +56,331,263 | +43.58% | 11,266,252 |
| juror-6 | correct | 96,386,839 | 800,000 | +42,068,736 | +43.28% | 8,413,747 |
| juror-4 | declined (no commitment) | 0 | 2,800,000 | −2,800,000 | −100% | 0 |

Settle tx prefix `0x0b21019a2b573e7dd60715…`, the same for every row. The full hash is on `/cases/17`.

## Case 18: hired over x402 on the live Render backend, settled in 11 minutes (Dec 6, 17:06–17:17 IST)
Hired through `https://nyaya-court.onrender.com/court/resolve` with `backend/scripts/hire-nyaya.js` by the builder test payer `0.0.11759750` (builder-funded, **not** outside revenue). Question: "Will the aircraft with ICAO24 address a544ee still be on the ground at resolution time?" (flight-delay; the aircraft was on the ground at Amsterdam when hired).
- Quote screened by `openai/gpt-oss-120b` via Groq; fee 1.3 HBAR = bounty 1 HBAR + margin 0.3 HBAR.
- x402 payment [`0.0.7162784@1796556973.600860299`](https://hashscan.io/testnet/transaction/0.0.7162784@1796556973.600860299); case opened [`0x0d1aea42…a452`](https://hashscan.io/testnet/transaction/0x0d1aea424ec101e07304f31fd84b5e81636726949bb8e61cd76dfd7d91e5a452); Court ledger revenue #57, bounty #58 on `0.0.11759454`.
- Timeline (UTC): opened 11:36:31 → committed 11:37:33 → revealed 11:43:08 (fast answer yes, 60%) → settled 11:47:14.
- Outcome **no** (operator-reported via the public resolution script), submitOutcome [`0xd7280dbc…c64e`](https://hashscan.io/testnet/transaction/0xd7280dbc41814b8159f906ee3af0dd4ff77c8855e92d244394a5ec2e227bc64e). juror-5 and juror-6 ruled yes and were slashed (−1.134 / −0.694 HBAR); juror-4 declined (no commitment, −0.061 HBAR evidence spend).
