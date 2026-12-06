/**
 * P1-2 step 3 (the positive control): the fleet manager does something its policy ALLOWS, through the account.
 *
 * The fleet manager's key signs an EIP-712 request-and-approve meta-tx (it never sends a transaction and needs no
 * ETH); the broadcaster submits it to the account; the account checks the policy (schema, target whitelist, signer
 * and broadcaster grants) and forwards the call; ENSv2 EAC then checks the ACCOUNT's role inside the target.
 *
 * Actions (pick one with --action, default "status"):
 *   --action=status   [--label=juror-a]  --value=<status>  setText(<label>.nyaya.eth, "status", value); value must
 *                                                           match the juror's real fleet.json status (e.g. retired)
 *   --action=strategy  --label=juror-a   --value=<text>     setText(<label>.nyaya.eth, "strategy", value)
 *   --action=spawn    [--label=juror-blox-<time>]           UserRegistry.register(label, operator, 0x0, resolver,
 *                                                           SUBNAME_OWNER_BITMAP, <live nyaya.eth expiry>)
 * A spawned subname is owned by the operator (registry authority stays there); run configurePolicy.ts again
 * afterwards to grant the account status/strategy text on it.
 *
 * Success means: the outer tx mined, the account's inner record is COMPLETED, and the change reads back on chain.
 * The result is appended to deployments/bloxchain-sepolia.json (`allowed`, `actions`).
 *
 * Run (from packages/contracts):  npx tsx script/bloxchain/allowedAction.ts --action=status --label=juror-a --value=retired
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getAddress, zeroAddress, type Abi, type Address, type Hex } from "viem";
import { ETH_REGISTRAR_GRANTS_OWNER } from "../ens/roles.js";
import {
  CHAIN,
  FLEET_TEXT_KEYS,
  GuardController,
  NYAYA_NAME,
  OP_JUROR_RECORD,
  OP_SPAWN_JUROR,
  REGISTER,
  REQUEST_AND_APPROVE,
  RESOLVER_ABI,
  SET_TEXT,
  SPAWN_LABEL_PREFIX,
  TxAction,
  USER_REGISTRY_ABI,
  argsOnly,
  assertCompleted,
  ensTargets,
  flowOpen,
  node,
  nowIso,
  opType,
  parseArgs,
  preflight,
  readEvidence,
  readSubname,
  recordAction,
  requireAccount,
  runMain,
  signMetaTx,
  stringifyArgs,
  submitMetaTx,
  txUrl,
  type GovernedAction,
} from "./bloxConfig.js";

const INNER_GAS = { register: 400_000n, setText: 200_000n } as const;
const LABEL_RE = /^[a-z0-9-]{3,63}$/;

async function main() {
  const args = parseArgs();
  const action = args.action ?? "status";
  if (!["status", "strategy", "spawn"].includes(action)) throw new Error(`--action must be status, strategy or spawn (got "${action}").`);

  const { w, parent } = await preflight("allowedAction");
  const account = requireAccount();
  const t = ensTargets();
  const reader = new GuardController(w.client, w.fleetManager.wallet, account, CHAIN);

  let target: Address;
  let targetName: string;
  let fn: typeof REGISTER;
  let targetAbi: Abi;
  let functionName: string;
  let callArgs: readonly unknown[];
  let shownArgs: Record<string, unknown>;
  let operationName: string;
  let innerGas: bigint;
  let label: string;
  let verify: () => Promise<string>;

  if (action === "spawn") {
    label = args.label ?? `${SPAWN_LABEL_PREFIX}${Date.now().toString(36)}`;
    if (!LABEL_RE.test(label)) throw new Error(`Invalid label "${label}".`);
    const before = await readSubname(w.client, label);
    if (before.live) throw new Error(`${before.name} is already registered (expiry ${before.expiresAt}). Pick another --label.`);
    target = t.userRegistry;
    targetName = "UserRegistry (nyaya.eth subregistry)";
    fn = REGISTER;
    targetAbi = USER_REGISTRY_ABI;
    functionName = "register";
    // Never outlive the parent: expiry is nyaya.eth's live expiry, read on chain by preflight.
    callArgs = [label, w.owner.address, zeroAddress, t.resolver, ETH_REGISTRAR_GRANTS_OWNER, parent.expiry];
    shownArgs = { label, owner: w.owner.address, registry: zeroAddress, resolver: t.resolver, roleBitmap: ETH_REGISTRAR_GRANTS_OWNER, expiry: parent.expiry };
    operationName = OP_SPAWN_JUROR;
    innerGas = INNER_GAS.register;
    verify = async () => {
      const after = await readSubname(w.client, label);
      if (!after.live) throw new Error(`${after.name} is ${after.status} after the tx; expected REGISTERED.`);
      if (getAddress(after.latestOwner) !== w.owner.address) throw new Error(`${after.name} owner is ${after.latestOwner}, expected the operator.`);
      return `${after.name} REGISTERED, owner ${after.latestOwner}, expiry ${after.expiresAt}`;
    };
  } else {
    label = args.label ?? "juror-a";
    const key = action as (typeof FLEET_TEXT_KEYS)[number];
    // No default: a status write must state the juror's real fleet status (fleet.json), never an assumed "active".
    const value = args.value;
    if (value === undefined || value === "true") throw new Error(`--value=<text> is required for --action=${action}.`);
    if (key === "status") {
      // The fleet registry is the source of truth for a juror's status; refuse to publish anything else.
      const fleetFile = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../backend/src/config/fleet.json");
      const fleet = JSON.parse(readFileSync(fleetFile, "utf8")) as { jurors: Array<{ ensName?: string; status?: string }> };
      const j = fleet.jurors.find((x) => x.ensName === `${label}.${NYAYA_NAME}`);
      if (!j) throw new Error(`${label}.${NYAYA_NAME} is not in ${fleetFile}; refusing to set a status for an unknown juror.`);
      if (j.status !== value) throw new Error(`fleet.json says ${label}.${NYAYA_NAME} is "${j.status}", not "${value}". Refusing to write a false status.`);
    }
    const sub = await readSubname(w.client, label);
    if (!sub.live) throw new Error(`${sub.name} is ${sub.status} (expiry ${sub.expiresAt}). Recover juror subnames first.`);
    const n = node(sub.name);
    target = t.resolver;
    targetName = "PermissionedResolver";
    fn = SET_TEXT;
    targetAbi = RESOLVER_ABI;
    functionName = "setText";
    callArgs = [n, key, value];
    shownArgs = { name: sub.name, node: n, key, value };
    operationName = OP_JUROR_RECORD;
    innerGas = INNER_GAS.setText;
    verify = async () => {
      const got = (await w.client.readContract({ address: t.resolver, abi: RESOLVER_ABI, functionName: "text", args: [n, key] })) as string;
      if (got !== value) throw new Error(`text(${sub.name}, "${key}") reads "${got}" after the tx; expected "${value}".`);
      return `text(${sub.name}, "${key}") = "${got}"`;
    };
  }

  // Fail before signing if the policy is not open (saves a reverted meta-tx).
  await flowOpen(reader, account, fn.selector, target);

  console.log(`\nFleet manager ${w.fleetManager.address} signs: ${fn.signature} on ${targetName} ${target}`);
  console.log(`  args ${JSON.stringify(stringifyArgs(shownArgs))}`);
  const metaTx = await signMetaTx(w.client, account, w.fleetManager, {
    handlerSelector: REQUEST_AND_APPROVE,
    target,
    executionSelector: fn.selector,
    executionParams: argsOnly(targetAbi, functionName, callArgs) as Hex,
    operationType: opType(operationName),
    innerGasLimit: innerGas,
  });
  if (metaTx.params.action !== TxAction.SIGN_META_REQUEST_AND_APPROVE) throw new Error("Unexpected meta-tx action.");

  const receipt = await submitMetaTx(w, account, "requestAndApproveExecution", metaTx, `allowed ${action}`, innerGas);
  const outcome = assertCompleted(`allowed ${action}`, receipt, account, targetAbi);
  const readBack = await verify();

  const record: GovernedAction = {
    tx: receipt.transactionHash,
    explorer: txUrl(receipt.transactionHash),
    label: action === "spawn" ? `spawn juror subname ${label}.${NYAYA_NAME}` : `set "${action}" on ${label}.${NYAYA_NAME}`,
    target,
    targetName,
    selector: fn.selector,
    functionSignature: fn.signature,
    args: stringifyArgs(shownArgs),
    signer: w.fleetManager.address,
    broadcaster: w.broadcaster.address,
    blockNumber: receipt.blockNumber.toString(),
    outerStatus: receipt.status,
    innerStatus: outcome.statusName,
    bloxTxId: outcome.txId.toString(),
    enforcedBy: "none",
    at: nowIso(),
  };
  const spawned = readEvidence().spawnedLabels ?? [];
  await recordAction("allowed", record, action === "spawn" ? { spawnedLabels: [...new Set([...spawned, label])] } : {});

  console.log(`\nALLOWED, executed by the account:`);
  console.log(`  Sepolia tx      ${txUrl(receipt.transactionHash)}`);
  console.log(`  inner outcome   Bloxchain record #${outcome.txId} ${outcome.statusName}`);
  console.log(`  read back       ${readBack}`);
  if (action === "spawn") console.log(`  next            npx tsx script/bloxchain/configurePolicy.ts  (grants status/strategy text on ${label}.${NYAYA_NAME})`);
  console.log(`  next            npx tsx script/bloxchain/rejectedAction.ts`);
}

runMain(main);
