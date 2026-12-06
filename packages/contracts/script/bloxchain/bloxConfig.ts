/**
 * Shared config for the Bloxchain governed account (plan task P1-2), Sepolia only.
 *
 * WHAT THIS IS
 *   One official Bloxchain `BasicAccount` clone (minted by the official `BasicFactory`) holds the fleet
 *   manager's authority over nyaya.eth subname management. The ENSv2 Enhanced Access Control roles go to
 *   the ACCOUNT, never to the fleet manager's key. The fleet manager can only act by signing a
 *   meta-transaction that the account checks against its own on-chain policy before forwarding it:
 *     - GuardController: (target, selector) whitelist
 *     - RuntimeRBAC: which wallet may sign / broadcast which selector
 *   ENSv2 EAC then applies a second, argument-aware check (which node, which text key) inside the target.
 *
 * ADDRESSES
 *   - Bloxchain: read at runtime from `@bloxchain/contracts/official-deployed-addresses.json` through the
 *     SDK's own `resolveOfficialNetwork` / `getOfficialBasicMint`. Nothing is hard-coded here, so an
 *     official catalog bump arrives with the package version, not an edit to this file.
 *   - ENSv2: the protocol `ETHRegistry` comes from script/ens/ensConfig.ts (verified there); our own
 *     `UserRegistry` (nyaya.eth's subregistry) and `PermissionedResolver` come from
 *     deployments/sepolia.json, which DeploySepolia.s.sol writes.
 *
 * SELECTORS AND ROLE IDS
 *   ENS selectors are derived from the compiled ABIs in script/ens/abi (`toFunctionSelector`). ENS role bits
 *   come from script/ens/roles.ts (transcribed from the pinned contracts-v2 source). Bloxchain selectors,
 *   role hashes and TxAction values come from the SDK exports. Nothing is typed in by hand.
 *
 * ENV (loaded from backend/.env if present; an already-exported shell variable wins)
 *   SEPOLIA_RPC_URL               required for anything that signs
 *   OPERATOR_PRIVATE_KEY          account OWNER, and the ENS operator that grants EAC roles to the account
 *   BLOX_BROADCASTER_PRIVATE_KEY  account BROADCASTER: submits signed meta-txs, pays their gas
 *   BLOX_FLEET_MANAGER_PRIVATE_KEY  the fleet-manager agent's signer (runtime role FLEET_MANAGER). Only
 *                                 signs EIP-712 messages off-chain; it never needs ETH.
 *   BLOX_RECOVERY_ADDRESS         account RECOVERY (address only; can move ownership if the owner key is lost)
 *   BLOX_TIMELOCK_SEC             optional, default 86400 (BasicAccount allows 1 day to 90 days)
 *   BLOX_ACCOUNT_INDEX            optional, default 0: the deterministic clone index (owner + index -> address)
 *
 * Private keys are only ever turned into viem accounts. Nothing here prints them.
 */
import official from "@bloxchain/contracts/official-deployed-addresses.json" with { type: "json" };
import {
  ALL_ERROR_ABI,
  BasicFactory,
  GUARD_CONTROLLER_FUNCTION_SELECTORS,
  GuardController,
  MetaTransactionSigner,
  EngineBlox,
  RuntimeRBAC,
  TxAction,
  TX_STATUS_NAMES,
  assertNetworkIsOfficial,
  basicFactorySendGasLimit,
  decodeRevert,
  extractRevertData,
  flowReadiness,
  formatFlowReadiness,
  getOfficialAddress,
  getOfficialBasicMint,
  readInnerOutcomes,
  resolveOfficialNetwork,
  type InnerTxOutcome,
  type MetaTransaction,
  type OfficialAddressesFile,
} from "@bloxchain/sdk";
import { basicAccountAbi } from "@bloxchain/sdk/abi";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  formatEther,
  getAbiItem,
  getAddress,
  http,
  isAddress,
  keccak256,
  toBytes,
  toFunctionSelector,
  toFunctionSignature,
  toHex,
  type Abi,
  type AbiFunction,
  type Address,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
  type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { labelhash, namehash, packetToBytes } from "viem/ens";
import { sepolia } from "viem/chains";
import { ENS_ADDRESSES } from "../ens/ensConfig.js";

const HERE = dirname(fileURLToPath(import.meta.url));
export const CONTRACTS_ROOT = resolve(HERE, "../..");
const REPO_ROOT = resolve(CONTRACTS_ROOT, "../..");
const BACKEND_ENV = resolve(REPO_ROOT, "backend/.env");
const ENS_DEPLOYMENTS_FILE = resolve(CONTRACTS_ROOT, "deployments/sepolia.json");
export const EVIDENCE_FILE = resolve(CONTRACTS_ROOT, "deployments/bloxchain-sepolia.json");
const ENS_ABI_DIR = resolve(CONTRACTS_ROOT, "script/ens/abi");

export const CHAIN = sepolia;
export const EXPLORER = "https://sepolia.etherscan.io";
/** Read-only fallback when SEPOLIA_RPC_URL is empty. Never used for anything that signs. */
export const PUBLIC_READ_RPC = "https://ethereum-sepolia-rpc.publicnode.com";

export const txUrl = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const addressUrl = (address: string) => `${EXPLORER}/address/${address}`;

// --------------------------------------------------------------------------------------------------------
// Env
// --------------------------------------------------------------------------------------------------------

if (existsSync(BACKEND_ENV)) {
  // Does not override variables already exported in the shell (same precedence as `node --env-file`).
  process.loadEnvFile(BACKEND_ENV);
}

function envValue(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

/** Throws one error naming EVERY missing variable, so a human fixes .env once, not once per run. */
export function requireEnv<const K extends string>(names: readonly K[], purpose: string): Record<K, string> {
  const missing = names.filter((n) => !envValue(n));
  if (missing.length > 0) {
    throw new Error(
      `${purpose}: missing ${missing.join(", ")}. Set ${missing.length > 1 ? "them" : "it"} in backend/.env ` +
        `(or export in the shell). Nothing was sent.`,
    );
  }
  return Object.fromEntries(names.map((n) => [n, envValue(n) as string])) as Record<K, string>;
}

function asPrivateKey(name: string, value: string): Hex {
  const v = value.startsWith("0x") ? value : `0x${value}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(v)) throw new Error(`${name} is not a 32-byte hex private key (value not shown).`);
  return v as Hex;
}

export function timelockSec(): bigint {
  const raw = envValue("BLOX_TIMELOCK_SEC");
  const v = raw ? BigInt(raw) : 86_400n;
  if (v < 86_400n || v > 90n * 86_400n) {
    throw new Error(`BLOX_TIMELOCK_SEC=${v} is outside BasicAccount's bounds (86400 to 7776000 seconds).`);
  }
  return v;
}

// --------------------------------------------------------------------------------------------------------
// Clients
// --------------------------------------------------------------------------------------------------------

export function readClient(): { client: PublicClient; rpcLabel: string } {
  const rpc = envValue("SEPOLIA_RPC_URL");
  return {
    client: createPublicClient({ chain: CHAIN, transport: http(rpc ?? PUBLIC_READ_RPC) }) as PublicClient,
    rpcLabel: rpc ? "SEPOLIA_RPC_URL (from env)" : `${PUBLIC_READ_RPC} (public, read-only fallback)`,
  };
}

export type Signer = { address: Address; wallet: WalletClient };

function signerFrom(rpc: string, name: string, value: string): Signer {
  const account = privateKeyToAccount(asPrivateKey(name, value));
  return {
    address: account.address,
    wallet: createWalletClient({ account, chain: CHAIN, transport: http(rpc) }),
  };
}

export type Writers = {
  client: PublicClient;
  owner: Signer;
  broadcaster: Signer;
  fleetManager: Signer;
  recovery: Address;
};

/** Everything a signing script needs. Throws before any RPC call if a key or the RPC URL is missing. */
export function writers(purpose: string): Writers {
  const e = requireEnv(
    [
      "SEPOLIA_RPC_URL",
      "OPERATOR_PRIVATE_KEY",
      "BLOX_BROADCASTER_PRIVATE_KEY",
      "BLOX_FLEET_MANAGER_PRIVATE_KEY",
      "BLOX_RECOVERY_ADDRESS",
    ] as const,
    purpose,
  );
  if (!isAddress(e.BLOX_RECOVERY_ADDRESS)) throw new Error("BLOX_RECOVERY_ADDRESS is not an address.");
  const rpcHost = new URL(e.SEPOLIA_RPC_URL).hostname;
  if (/^(localhost|127\.|0\.0\.0\.0|\[?::1\]?$)|\.local$/.test(rpcHost)) {
    throw new Error(`SEPOLIA_RPC_URL points at ${rpcHost}: a local node/fork can't produce Sepolia evidence. Use a real Sepolia RPC.`);
  }
  const client = createPublicClient({ chain: CHAIN, transport: http(e.SEPOLIA_RPC_URL) }) as PublicClient;
  const owner = signerFrom(e.SEPOLIA_RPC_URL, "OPERATOR_PRIVATE_KEY", e.OPERATOR_PRIVATE_KEY);
  const broadcaster = signerFrom(e.SEPOLIA_RPC_URL, "BLOX_BROADCASTER_PRIVATE_KEY", e.BLOX_BROADCASTER_PRIVATE_KEY);
  const fleetManager = signerFrom(e.SEPOLIA_RPC_URL, "BLOX_FLEET_MANAGER_PRIVATE_KEY", e.BLOX_FLEET_MANAGER_PRIVATE_KEY);
  const recovery = getAddress(e.BLOX_RECOVERY_ADDRESS);

  // Separation of duties is the point of the account: one key must not be two of these.
  const parties = { owner: owner.address, broadcaster: broadcaster.address, fleetManager: fleetManager.address, recovery };
  const seen = new Map<string, string>();
  for (const [role, addr] of Object.entries(parties)) {
    const prior = seen.get(addr.toLowerCase());
    if (prior) throw new Error(`${prior} and ${role} resolve to the same address ${addr}. Use distinct keys.`);
    seen.set(addr.toLowerCase(), role);
  }
  return { client, owner, broadcaster, fleetManager, recovery };
}

export async function assertSepolia(client: PublicClient): Promise<void> {
  const id = await client.getChainId();
  if (id !== CHAIN.id) throw new Error(`RPC is on chainId ${id}, expected Sepolia (${CHAIN.id}). Refusing.`);
}

// --------------------------------------------------------------------------------------------------------
// Official Bloxchain addresses (from the package, via the SDK)
// --------------------------------------------------------------------------------------------------------

export const PACKAGE_VERSIONS = (() => {
  const read = (p: string) =>
    (JSON.parse(readFileSync(resolve(CONTRACTS_ROOT, "node_modules", p, "package.json"), "utf8")) as { version: string })
      .version;
  return { "@bloxchain/sdk": read("@bloxchain/sdk"), "@bloxchain/contracts": read("@bloxchain/contracts") };
})();

export function officialSepolia() {
  const file = official as unknown as OfficialAddressesFile;
  const network = resolveOfficialNetwork(file, CHAIN.id);
  assertNetworkIsOfficial(network);
  const mint = getOfficialBasicMint(network);
  return {
    catalog: network.catalog ?? file.catalog?.id ?? "unknown",
    updated: file.updated ?? "unknown",
    factory: getAddress(mint.factory),
    implementation: getAddress(mint.implementation),
    sendGasLimit: basicFactorySendGasLimit(network),
    libraries: {
      EngineBlox: getAddress(getOfficialAddress(network, "EngineBlox")),
      SecureOwnableDefinitions: getAddress(getOfficialAddress(network, "SecureOwnableDefinitions")),
      RuntimeRBACDefinitions: getAddress(getOfficialAddress(network, "RuntimeRBACDefinitions")),
      GuardControllerDefinitions: getAddress(getOfficialAddress(network, "GuardControllerDefinitions")),
    },
  };
}

export function factoryClient(client: PublicClient, wallet: WalletClient | undefined): BasicFactory {
  const o = officialSepolia();
  return new BasicFactory(client, wallet, o.factory, CHAIN, o.sendGasLimit);
}

export { GuardController, RuntimeRBAC, TxAction, basicAccountAbi };

// --------------------------------------------------------------------------------------------------------
// ENSv2 targets, ABIs, selectors
// --------------------------------------------------------------------------------------------------------

function ensAbi(name: "ETHRegistry" | "UserRegistryImpl" | "PermissionedResolverImpl"): Abi {
  return JSON.parse(readFileSync(resolve(ENS_ABI_DIR, `${name}.json`), "utf8")) as Abi;
}
export const ETH_REGISTRY_ABI = ensAbi("ETHRegistry");
export const USER_REGISTRY_ABI = ensAbi("UserRegistryImpl");
export const RESOLVER_ABI = ensAbi("PermissionedResolverImpl");

export const NYAYA_LABEL = "nyaya";
export const NYAYA_NAME = "nyaya.eth";
export const BASE_JUROR_LABELS = ["juror-a", "juror-b", "juror-c"] as const;
/** The two juror text records the fleet manager may write (plan P1-2 "Allowed"). */
export const FLEET_TEXT_KEYS = ["status", "strategy"] as const;
export const SPAWN_LABEL_PREFIX = "juror-blox-";

export type EnsTargets = { ethRegistry: Address; userRegistry: Address; resolver: Address };

export function ensTargets(): EnsTargets {
  if (!existsSync(ENS_DEPLOYMENTS_FILE)) throw new Error(`${ENS_DEPLOYMENTS_FILE} not found.`);
  const d = JSON.parse(readFileSync(ENS_DEPLOYMENTS_FILE, "utf8")) as { contracts?: Record<string, string> };
  const userRegistry = d.contracts?.UserRegistry;
  const resolver = d.contracts?.PermissionedResolver;
  if (!userRegistry || !resolver) {
    throw new Error("deployments/sepolia.json has no contracts.UserRegistry / contracts.PermissionedResolver.");
  }
  return {
    ethRegistry: getAddress(ENS_ADDRESSES.ETHRegistry),
    userRegistry: getAddress(userRegistry),
    resolver: getAddress(resolver),
  };
}

export type FnRef = { signature: string; selector: Hex };

function fnRef(abi: Abi, name: string): FnRef {
  const items = (abi as AbiFunction[]).filter((e) => e.type === "function" && e.name === name);
  if (items.length !== 1) throw new Error(`Expected exactly one "${name}" in the ABI, found ${items.length}.`);
  const item = getAbiItem({ abi, name }) as AbiFunction;
  return { signature: toFunctionSignature(item), selector: toFunctionSelector(item) };
}

/** `register(string,address,address,address,uint256,uint64)` — identical on UserRegistry and ETHRegistry
 *  (both are ENSv2 PermissionedRegistry), which is exactly why the guard's TARGET whitelist matters. */
export const REGISTER = fnRef(USER_REGISTRY_ABI, "register");
/** `setText(bytes32,string,string)` on the PermissionedResolver. */
export const SET_TEXT = fnRef(RESOLVER_ABI, "setText");
/** `setResolver(uint256,address)` on ETHRegistry: repoints a .eth name. Never registered on the account. */
export const SET_RESOLVER = fnRef(ETH_REGISTRY_ABI, "setResolver");
if (fnRef(ETH_REGISTRY_ABI, "register").selector !== REGISTER.selector) {
  throw new Error("ETHRegistry.register and UserRegistry.register selectors differ; re-check the ABIs.");
}

/** Operation names given to REGISTER_FUNCTION. The engine derives the operation type from the name. */
export const OP_SPAWN_JUROR = "NYAYA_SPAWN_JUROR";
export const OP_JUROR_RECORD = "NYAYA_JUROR_RECORD";
export const opType = (name: string): Hex => keccak256(toBytes(name));

/** The runtime role the fleet manager's key is placed in. Role hash = keccak256(name), as EngineBlox.createRole. */
export const FLEET_MANAGER_ROLE_NAME = "NYAYA_FLEET_MANAGER";
export const FLEET_MANAGER_ROLE = keccak256(toBytes(FLEET_MANAGER_ROLE_NAME));

/**
 * EngineBlox BROADCASTER_ROLE = keccak256("BROADCASTER_ROLE"). Not taken from the SDK's `ROLES` export:
 * in @bloxchain/sdk 2.0.2 `ROLES.*` are hex-of-the-hex-string (66 bytes, e.g. 0x3078346132…), which viem
 * rejects as bytes32. `EngineBlox.BROADCASTER_ROLE` is correct; we recompute and assert they agree.
 */
export const BROADCASTER_ROLE: Hex = keccak256(toBytes("BROADCASTER_ROLE"));
if ((EngineBlox.BROADCASTER_ROLE as string).toLowerCase() !== BROADCASTER_ROLE) {
  throw new Error(`EngineBlox.BROADCASTER_ROLE ${EngineBlox.BROADCASTER_ROLE} != keccak256("BROADCASTER_ROLE") ${BROADCASTER_ROLE}`);
}

export const REQUEST_AND_APPROVE = GUARD_CONTROLLER_FUNCTION_SELECTORS.REQUEST_AND_APPROVE_EXECUTION_SELECTOR as Hex;

/** The exact policy. configure.ts applies it; verify.ts and prove.ts check it. */
export function policy(t: EnsTargets) {
  return {
    functions: [
      { ...REGISTER, operationName: OP_SPAWN_JUROR, target: t.userRegistry, what: "create a juror subname under nyaya.eth" },
      { ...SET_TEXT, operationName: OP_JUROR_RECORD, target: t.resolver, what: "set a juror text record (status / strategy)" },
    ],
  } as const;
}

export const dnsName = (name: string): Hex => toHex(packetToBytes(name));
export const node = (name: string): Hex => namehash(name);
export const labelId = (label: string): bigint => BigInt(labelhash(label));
/** PermissionedResolverLib.resource(node, 0): "any record of this name". */
export function nodeResource(nodeHash: Hex): bigint {
  return BigInt(keccak256(`0x${nodeHash.slice(2)}${"0".repeat(64)}` as Hex));
}
export const ZERO_NODE = `0x${"0".repeat(64)}` as Hex;
/** PermissionedResolverLib.resource(node, keccak256(key)) = keccak256(abi.encode(node, part)). */
export function textResource(nodeHash: Hex, key: string): bigint {
  const part = keccak256(toBytes(key));
  return BigInt(keccak256(`0x${nodeHash.slice(2)}${part.slice(2)}` as Hex));
}

// --------------------------------------------------------------------------------------------------------
// Evidence file (written only by real runs)
// --------------------------------------------------------------------------------------------------------

export type GovernedAction = {
  tx: Hex;
  explorer: string;
  label: string;
  target: Address;
  targetName: string;
  selector: Hex;
  functionSignature: string;
  args: Record<string, string>;
  signer: Address;
  broadcaster: Address;
  blockNumber: string;
  outerStatus: "success" | "reverted";
  /** Present when the account executed the call: the inner record's terminal status. */
  innerStatus?: string;
  bloxTxId?: string;
  /** Present for rejections: the decoded custom error and its raw bytes. */
  reason?: string;
  reasonArgs?: Record<string, string>;
  revertData?: Hex;
  /** Where `reason` was decoded: a replay at the inclusion block, or (if the replay didn't revert) the pre-send simulation. */
  reasonSource?: "replay@block" | "pre-send-simulation";
  enforcedBy: "Bloxchain GuardController" | "Bloxchain RuntimeRBAC" | "Bloxchain engine (no schema)" | "ENSv2 EAC (inside target)" | "none";
  at: string;
};

export type Evidence = {
  network: "sepolia";
  chainId: number;
  packages?: Record<string, string>;
  official?: { catalog: string; updated: string; BasicFactory: Address; BasicAccount: Address };
  account?: Address;
  deployTx?: Hex;
  deployBlock?: string;
  owner?: Address;
  broadcaster?: Address;
  recovery?: Address;
  fleetManager?: Address;
  timeLockPeriodSec?: string;
  configure?: {
    guardBatchTx?: Hex;
    roleBatchTx?: Hex;
    registrarGrantTx?: Hex;
    textGrants?: Record<string, Hex>;
  };
  spawnedLabels?: string[];
  /** The headline pair the Fleet page shows. */
  allowed?: GovernedAction;
  rejected?: GovernedAction;
  /** Every governed action, in order. */
  actions?: GovernedAction[];
};

export function readEvidence(): Evidence {
  if (!existsSync(EVIDENCE_FILE)) return { network: "sepolia", chainId: CHAIN.id };
  return JSON.parse(readFileSync(EVIDENCE_FILE, "utf8")) as Evidence;
}

/** Tx hashes inside an evidence patch (keys ending in "tx"/"Tx", plus every textGrants value). */
function patchTxHashes(v: unknown, key = "", out: Hex[] = []): Hex[] {
  if (typeof v === "string") {
    if (/^0x[0-9a-fA-F]{64}$/.test(v) && (/tx$/i.test(key) || key.startsWith("textGrants:"))) out.push(v as Hex);
  } else if (Array.isArray(v)) {
    v.forEach((x) => patchTxHashes(x, key, out));
  } else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) patchTxHashes(x, key === "textGrants" ? `textGrants:${k}` : k, out);
  }
  return out;
}

/**
 * Writes evidence only after an independent public Sepolia RPC (not SEPOLIA_RPC_URL) confirms every tx hash
 * in the patch has a receipt and the account has code. A local fork passes chainId/receipt checks on its own
 * RPC, so its hashes must never reach the evidence file.
 */
export async function writeEvidence(patch: Partial<Evidence>): Promise<Evidence> {
  const independent = createPublicClient({ chain: CHAIN, transport: http(PUBLIC_READ_RPC) }) as PublicClient;
  for (const hash of [...new Set(patchTxHashes(patch))]) {
    // A public node can trail the signing RPC by a block or two: retry briefly before calling it a fork.
    let receipt: unknown = null;
    let lastErr = "none";
    for (let attempt = 0; attempt < 8 && !receipt; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 4000));
      receipt = await independent.getTransactionReceipt({ hash }).catch((e: { shortMessage?: string; message?: string }) => {
        lastErr = e?.shortMessage ?? e?.message ?? String(e);
        return null;
      });
    }
    if (!receipt) {
      throw new Error(
        `Refusing to write evidence: ${hash} has no receipt on public Sepolia (${PUBLIC_READ_RPC}) after 8 tries ` +
          `(last error: ${lastErr}). Either the public node is down, or SEPOLIA_RPC_URL is a fork.`,
      );
    }
  }
  if (patch.account) {
    const code = await independent.getCode({ address: patch.account });
    if (!code || code === "0x") throw new Error(`Refusing to write evidence: ${patch.account} has no code on public Sepolia.`);
  }
  const cur = readEvidence();
  const next: Evidence = {
    ...cur,
    ...patch,
    configure: { ...cur.configure, ...patch.configure, textGrants: { ...cur.configure?.textGrants, ...patch.configure?.textGrants } },
  };
  writeFileSync(EVIDENCE_FILE, `${JSON.stringify(next, null, 2)}\n`);
  return next;
}

export function requireAccount(): Address {
  const a = readEvidence().account;
  if (!a) throw new Error(`No governed account recorded in ${EVIDENCE_FILE}. Run: npx tsx script/bloxchain/deployAccount.ts`);
  return a;
}

// --------------------------------------------------------------------------------------------------------
// Meta-transactions through the account
// --------------------------------------------------------------------------------------------------------

/** Signer builds and signs (EIP-712) a request-and-approve meta-tx; nobody has submitted anything yet. */
export async function signMetaTx(
  client: PublicClient,
  account: Address,
  signer: Signer,
  m: { handlerSelector: Hex; target: Address; executionSelector: Hex; executionParams: Hex; operationType: Hex; innerGasLimit: bigint },
): Promise<MetaTransaction> {
  const reader = new GuardController(client, signer.wallet, account, CHAIN);
  const params = await reader.createMetaTxParams(
    account,
    m.handlerSelector,
    TxAction.SIGN_META_REQUEST_AND_APPROVE,
    3600n, // duration; the contract adds block.timestamp
    0n,
    signer.address,
  );
  const unsigned = await reader.generateUnsignedMetaTransactionForNew(
    signer.address,
    m.target,
    0n,
    m.innerGasLimit,
    m.operationType,
    m.executionSelector,
    m.executionParams,
    params,
  );
  return new MetaTransactionSigner(client, signer.wallet, account, CHAIN).signMetaTransactionWithWallet(unsigned);
}

/** Calldata args only (the engine prepends the selector itself). */
export function argsOnly(abi: Abi, functionName: string, args: readonly unknown[]): Hex {
  const full = encodeFunctionData({ abi, functionName, args } as never);
  return `0x${full.slice(10)}` as Hex;
}

export function innerOutcomes(receipt: TransactionReceipt, account: Address, targetAbi?: Abi): InnerTxOutcome[] {
  const abi = targetAbi ? [...targetAbi, ...(ALL_ERROR_ABI as Abi)] : (ALL_ERROR_ABI as Abi);
  return readInnerOutcomes(receipt, { address: account, abi });
}

/** A mined receipt is not a result: require at least one COMPLETED inner record and no FAILED one. */
export function assertCompleted(label: string, receipt: TransactionReceipt, account: Address, targetAbi?: Abi): InnerTxOutcome {
  if (receipt.status !== "success") throw new Error(`${label}: outer tx reverted (${receipt.transactionHash}).`);
  const outcomes = innerOutcomes(receipt, account, targetAbi);
  const failed = outcomes.find((o) => o.statusName !== "COMPLETED");
  if (failed || outcomes.length === 0) {
    const why = failed?.failure ? `${failed.failure.errorName}: ${failed.failure.message}` : "no terminal record";
    throw new Error(`${label}: inner record ${failed?.statusName ?? "missing"} (${why}). Tx ${receipt.transactionHash}`);
  }
  return outcomes[outcomes.length - 1];
}

export function statusName(n: number): string {
  return (TX_STATUS_NAMES as Record<number, string>)[n] ?? String(n);
}

/** Decodes revert bytes against the Bloxchain error table plus the ENS ABIs. */
export function decode(data: Hex | undefined): { name: string; args: Record<string, string> } {
  if (!data || data === "0x") return { name: "reverted with no data", args: {} };
  const abi = [...(ALL_ERROR_ABI as Abi), ...ETH_REGISTRY_ABI, ...USER_REGISTRY_ABI, ...RESOLVER_ABI];
  const d = decodeRevert(data, abi);
  if (!d) return { name: `unknown selector ${data.slice(0, 10)}`, args: {} };
  const args = Object.fromEntries(Object.entries(d.args).map(([k, v]) => [k, String(v)]));
  return { name: d.errorName, args };
}

export function revertDataOf(error: unknown): Hex | undefined {
  return extractRevertData(error) as Hex | undefined;
}

export const stringifyArgs = (o: Record<string, unknown>): Record<string, string> =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : String(v)]));

// --------------------------------------------------------------------------------------------------------
// Preflight: nyaya.eth must be live on Sepolia, and every key must be present, before anything is sent
// --------------------------------------------------------------------------------------------------------

const WRITER_ENV = [
  "SEPOLIA_RPC_URL",
  "OPERATOR_PRIVATE_KEY",
  "BLOX_BROADCASTER_PRIVATE_KEY",
  "BLOX_FLEET_MANAGER_PRIVATE_KEY",
  "BLOX_RECOVERY_ADDRESS",
] as const;

const REGISTRY_STATUS = ["AVAILABLE", "RESERVED", "REGISTERED"] as const;
type RegistryState = { status: number; expiry: bigint; latestOwner: Address; tokenId: bigint; resource: bigint };

export type NameState = {
  name: string;
  status: string;
  live: boolean;
  expiry: bigint;
  expiresAt: string;
  latestOwner: Address;
  tokenId: bigint;
  resource: bigint;
};

const iso = (s: bigint) => (s > 0n ? new Date(Number(s) * 1000).toISOString() : "never registered");

function nameState(name: string, state: RegistryState, now: bigint): NameState {
  const status = REGISTRY_STATUS[Number(state.status)] ?? `UNKNOWN(${state.status})`;
  return {
    name,
    status,
    live: Number(state.status) === 2 && state.expiry > now,
    expiry: state.expiry,
    expiresAt: iso(state.expiry),
    latestOwner: getAddress(state.latestOwner),
    tokenId: state.tokenId,
    resource: state.resource,
  };
}

export type ParentState = NameState & { subregistry: Address; resolver: Address };

/** Live state of nyaya.eth on the ENSv2 ETHRegistry (never from deployments/sepolia.json, which can be stale). */
export async function readParent(client: PublicClient): Promise<ParentState> {
  const t = ensTargets();
  const base = { address: t.ethRegistry, abi: ETH_REGISTRY_ABI } as const;
  const [state, subregistry, resolver, block] = await Promise.all([
    client.readContract({ ...base, functionName: "getState", args: [labelId(NYAYA_LABEL)] }) as Promise<RegistryState>,
    client.readContract({ ...base, functionName: "getSubregistry", args: [NYAYA_LABEL] }) as Promise<Address>,
    client.readContract({ ...base, functionName: "getResolver", args: [NYAYA_LABEL] }) as Promise<Address>,
    client.getBlock(),
  ]);
  return { ...nameState(NYAYA_NAME, state, block.timestamp), subregistry: getAddress(subregistry), resolver: getAddress(resolver) };
}

/** Live state of `<label>.nyaya.eth` in our UserRegistry. */
export async function readSubname(client: PublicClient, label: string): Promise<NameState> {
  const t = ensTargets();
  const [state, block] = await Promise.all([
    client.readContract({ address: t.userRegistry, abi: USER_REGISTRY_ABI, functionName: "getState", args: [labelId(label)] }) as Promise<RegistryState>,
    client.getBlock(),
  ]);
  return nameState(`${label}.${NYAYA_NAME}`, state, block.timestamp);
}

/** Refuses unless nyaya.eth is registered, unexpired and points at our UserRegistry. */
export async function assertParentActive(client: PublicClient): Promise<ParentState> {
  const p = await readParent(client);
  const recover = 'Recover it first (renew / re-register): node backend/scripts/fleet.js ens-recover. Nothing was sent.';
  if (!p.live) {
    throw new Error(`REFUSING: ${NYAYA_NAME} is not live on Sepolia (status ${p.status}, expiry ${p.expiresAt}). ${recover}`);
  }
  const ours = ensTargets().userRegistry;
  if (p.subregistry !== ours) {
    throw new Error(`REFUSING: ${NYAYA_NAME} points at subregistry ${p.subregistry}, not ours (${ours}). ${recover}`);
  }
  return p;
}

/**
 * Every script starts here. Order: note which keys are missing (no network), check nyaya.eth on chain (read-only,
 * public RPC fallback), then build the signers. A lapsed parent is reported even when keys are also missing.
 */
export async function preflight(purpose: string): Promise<{ w: Writers; parent: ParentState }> {
  const missing = WRITER_ENV.filter((n) => !envValue(n));
  const { client: reader, rpcLabel } = readClient();
  console.log(`[${purpose}] Sepolia RPC: ${rpcLabel}`);
  let parent: ParentState;
  try {
    await assertSepolia(reader);
    parent = await assertParentActive(reader);
  } catch (error) {
    const e = error instanceof Error ? error : new Error(String(error));
    if (missing.length) e.message += `\nAlso missing in backend/.env: ${missing.join(", ")}.`;
    throw e;
  }
  console.log(`[${purpose}] ${NYAYA_NAME}: ${parent.status}, expires ${parent.expiresAt}, subregistry ${parent.subregistry}`);
  const w = writers(purpose);
  await assertSepolia(w.client);
  return { w, parent };
}

// --------------------------------------------------------------------------------------------------------
// Sending (balance-checked, explicit gas, never a fabricated hash)
// --------------------------------------------------------------------------------------------------------

export type CallResult = { ok: true } | { ok: false; revertData?: Hex; reason: { name: string; args: Record<string, string> } };

/** eth_call as `from`. Never throws for a revert: returns the decoded reason instead. */
export async function simulate(client: PublicClient, from: Address, to: Address, data: Hex, blockNumber?: bigint): Promise<CallResult> {
  try {
    await client.call({ account: from, to, data, ...(blockNumber !== undefined ? { blockNumber } : {}) });
    return { ok: true };
  } catch (error) {
    const revertData = revertDataOf(error);
    if (!revertData) {
      const msg = (error as { shortMessage?: string; message?: string }).shortMessage ?? String(error);
      // Not a contract revert (RPC down, rate-limited, ...). Surface it; never treat it as a policy result.
      if (!/revert/i.test(msg)) throw error;
    }
    return { ok: false, revertData, reason: decode(revertData) };
  }
}

export async function assertFunded(client: PublicClient, who: Address, role: string, gas: bigint): Promise<{ maxFeePerGas: bigint; maxPriorityFeePerGas: bigint }> {
  const fees = await client.estimateFeesPerGas();
  const balance = await client.getBalance({ address: who });
  const need = gas * fees.maxFeePerGas;
  if (balance < need) {
    throw new Error(
      `${role} ${who} holds ${formatEther(balance)} Sepolia ETH but this tx can cost up to ${formatEther(need)} ` +
        `(gas ${gas} x maxFeePerGas ${fees.maxFeePerGas}). HUMAN: fund it from a Sepolia faucet. Nothing was sent.`,
    );
  }
  return { maxFeePerGas: fees.maxFeePerGas, maxPriorityFeePerGas: fees.maxPriorityFeePerGas };
}

/**
 * Sends `data` to `to` from `signer`. Without `gas`, estimates (+30%); an estimate that reverts is decoded and thrown
 * before anything is sent. With `allowRevert`, a mined-but-reverted receipt is returned instead of thrown (used only
 * by rejectedAction.ts, which needs the real failed tx on chain as evidence).
 */
export async function send(
  client: PublicClient,
  signer: Signer,
  role: string,
  label: string,
  tx: { to: Address; data: Hex; gas?: bigint },
  opts: { allowRevert?: boolean } = {},
): Promise<TransactionReceipt> {
  let gas = tx.gas;
  if (gas === undefined) {
    const sim = await simulate(client, signer.address, tx.to, tx.data);
    if (!sim.ok) {
      throw new Error(`${label}: would revert (${sim.reason.name} ${JSON.stringify(sim.reason.args)}). Nothing was sent.`);
    }
    gas = ((await client.estimateGas({ account: signer.address, to: tx.to, data: tx.data })) * 13n) / 10n;
  }
  const fees = await assertFunded(client, signer.address, role, gas);
  const account = signer.wallet.account;
  if (!account) throw new Error(`${role} wallet has no account.`);
  const hash = await signer.wallet.sendTransaction({ account, chain: CHAIN, to: tx.to, data: tx.data, gas, ...fees });
  console.log(`  ${label}: sent ${txUrl(hash)}`);
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success" && !opts.allowRevert) {
    const replay = await simulate(client, signer.address, tx.to, tx.data, receipt.blockNumber);
    const why = replay.ok ? "replay did not revert" : `${replay.reason.name} ${JSON.stringify(replay.reason.args)}`;
    throw new Error(`${label}: reverted on chain (${why}). ${txUrl(hash)}`);
  }
  console.log(`  ${label}: mined in block ${receipt.blockNumber}, status ${receipt.status}`);
  return receipt;
}

/** Calldata for the account's own entry points (`requestAndApproveExecution`, `guardConfigBatchRequestAndApprove`, ...). */
export function accountCall(functionName: string, metaTx: MetaTransaction): Hex {
  return encodeFunctionData({ abi: basicAccountAbi as Abi, functionName, args: [metaTx] } as never);
}

/**
 * Broadcaster submits a signed meta-tx to the account. The outer gas is the estimate PLUS the full inner budget: an
 * inner call that runs out of gas marks the record FAILED without reverting the outer tx, so an estimate alone can be
 * too low. `innerBudget` is the signed inner gasLimit, or a fixed allowance when that is 0 (forward-all).
 */
export async function submitMetaTx(
  w: Writers,
  account: Address,
  entry: string,
  metaTx: MetaTransaction,
  label: string,
  innerBudget: bigint,
): Promise<TransactionReceipt> {
  const data = accountCall(entry, metaTx);
  const sim = await simulate(w.client, w.broadcaster.address, account, data);
  if (!sim.ok) {
    throw new Error(`${label}: the account would reject it (${sim.reason.name} ${JSON.stringify(sim.reason.args)}). Nothing was sent.`);
  }
  const estimate = await w.client.estimateGas({ account: w.broadcaster.address, to: account, data });
  return send(w.client, w.broadcaster, "broadcaster", label, { to: account, data, gas: estimate + innerBudget + 100_000n });
}

export const nowIso = () => new Date().toISOString();

/** Appends to `actions` and sets the headline field (`allowed` / `rejected`). */
export async function recordAction(kind: "allowed" | "rejected", action: GovernedAction, extra: Partial<Evidence> = {}): Promise<void> {
  const cur = readEvidence();
  await writeEvidence({ ...extra, [kind]: action, actions: [...(cur.actions ?? []), action] });
}

export function parseArgs(argv = process.argv.slice(2)): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of argv) {
    const m = /^--([a-z-]+)(?:=(.*))?$/.exec(a);
    if (!m) throw new Error(`Unrecognised argument "${a}". Use --name=value.`);
    out[m[1]] = m[2] ?? "true";
  }
  return out;
}

export function runMain(main: () => Promise<void>): void {
  main().catch((error: unknown) => {
    console.error(`\nFAILED: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}

/**
 * Throws unless the governed flow (schema + target whitelist + fleet SIGN grant + broadcaster EXECUTE grant) is fully
 * open on the account. `reader` must be built with a wallet that holds a role on the account (reads are role-gated).
 */
export async function flowOpen(reader: GuardController, account: Address, selector: Hex, target: Address): Promise<void> {
  const r = await flowReadiness(reader, {
    selector,
    targets: [target],
    roles: [
      { role: FLEET_MANAGER_ROLE, actions: [TxAction.SIGN_META_REQUEST_AND_APPROVE] },
      { role: BROADCASTER_ROLE, actions: [TxAction.EXECUTE_META_REQUEST_AND_APPROVE] },
    ],
    accountAddress: account,
  });
  if (!r.open) {
    throw new Error(`Policy for ${selector} -> ${target} is not open on ${account}:\n${formatFlowReadiness(r)}\nRun: npx tsx script/bloxchain/configurePolicy.ts. Nothing was sent.`);
  }
}
