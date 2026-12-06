/**
 * P1-2 step 4: the fleet manager tries to touch the PARENT nyaya.eth through the account, and the chain refuses.
 *
 * Same path as allowedAction.ts (fleet manager signs, broadcaster submits, account checks its policy), so the only
 * difference between the two recorded transactions is what was asked for. The rejection is a real Sepolia
 * transaction, not a local simulation: it is simulated first (to make sure it fails for the RIGHT reason, and to never
 * send something that would succeed), then sent with an explicit gas limit so it lands on chain, and its revert data
 * is recovered by replaying it at its block.
 *
 * Attempts (--attempt, default parent-resolver):
 *   parent-resolver  ETHRegistry.setResolver(<nyaya.eth tokenId>, <account>)  repoint nyaya.eth's resolver.
 *                    Refused by the Bloxchain engine: setResolver has no function schema on the account
 *                    (deny by default). Expected revert: ResourceNotFound(<selector>).
 *   parent-register  ETHRegistry.register("nyaya", <fleet manager>, ...)    take over nyaya.eth itself.
 *                    Same selector the fleet manager IS allowed to use, but on the .eth registry instead of our
 *                    UserRegistry, so the GuardController target whitelist refuses it after the signature checks
 *                    pass. Expected revert: TargetNotWhitelisted(<ETHRegistry>, <selector>).
 *   parent-text      PermissionedResolver.setText(namehash(nyaya.eth), "status", ...)
 *                    Passes the account's (target, selector) policy, then ENSv2 EAC inside the resolver refuses
 *                    because the account only holds SET_TEXT on juror nodes. The outer tx succeeds and the account
 *                    records the inner call as FAILED on chain (EACUnauthorizedAccountRoles).
 *
 * Requires a recorded allowed action first (positive control): a rejection only means something next to a success
 * from the same signer through the same account.
 *
 * Run (from packages/contracts):  npx tsx script/bloxchain/rejectedAction.ts [--attempt=parent-resolver]
 */
import { type Abi, type Address, type Hex, zeroAddress } from "viem";
import {
  ETH_REGISTRY_ABI,
  NYAYA_LABEL,
  NYAYA_NAME,
  OP_JUROR_RECORD,
  OP_SPAWN_JUROR,
  REGISTER,
  REQUEST_AND_APPROVE,
  RESOLVER_ABI,
  SET_RESOLVER,
  SET_TEXT,
  accountCall,
  argsOnly,
  ensTargets,
  innerOutcomes,
  node,
  nowIso,
  opType,
  parseArgs,
  preflight,
  readEvidence,
  recordAction,
  requireAccount,
  runMain,
  send,
  signMetaTx,
  simulate,
  stringifyArgs,
  submitMetaTx,
  txUrl,
  type FnRef,
  type GovernedAction,
} from "./bloxConfig.js";

/** Explicit limit for a tx expected to revert early in the account's checks (estimateGas cannot size a revert). */
const REJECT_GAS = 1_500_000n;
const INNER_GAS = 200_000n;

type Attempt = {
  label: string;
  target: Address;
  targetName: string;
  fn: FnRef;
  abi: Abi;
  functionName: string;
  args: readonly unknown[];
  shown: Record<string, unknown>;
  operationName: string;
  expect: { mode: "outer-revert"; error: string; enforcedBy: GovernedAction["enforcedBy"] } | { mode: "inner-failed"; error: string; enforcedBy: GovernedAction["enforcedBy"] };
};

async function main() {
  const { attempt: which = "parent-resolver" } = parseArgs();
  const { w, parent } = await preflight("rejectedAction");
  const account = requireAccount();
  const t = ensTargets();

  // Positive control: an allowed action from this fleet manager, through this account, mined successfully.
  const ev = readEvidence();
  if (!ev.allowed) throw new Error("No allowed action recorded. Run allowedAction.ts first (positive control).");
  const control = await w.client.getTransactionReceipt({ hash: ev.allowed.tx });
  if (control.status !== "success" || ev.allowed.innerStatus !== "COMPLETED" || ev.allowed.signer !== w.fleetManager.address) {
    throw new Error(`Recorded allowed action ${ev.allowed.tx} is not a COMPLETED success by this fleet manager. Re-run allowedAction.ts.`);
  }
  console.log(`Positive control: ${ev.allowed.label}  ${txUrl(ev.allowed.tx)}`);

  const parentNode = node(NYAYA_NAME);
  const attempts: Record<string, Attempt> = {
    "parent-resolver": {
      label: `repoint ${NYAYA_NAME}'s resolver`,
      target: t.ethRegistry,
      targetName: "ENSv2 ETHRegistry (.eth, holds nyaya.eth)",
      fn: SET_RESOLVER,
      abi: ETH_REGISTRY_ABI,
      functionName: "setResolver",
      args: [parent.tokenId, account],
      shown: { name: NYAYA_NAME, tokenId: parent.tokenId, resolver: account },
      operationName: OP_JUROR_RECORD, // any declared op type; the engine refuses before it matters
      expect: { mode: "outer-revert", error: "ResourceNotFound", enforcedBy: "Bloxchain engine (no schema)" },
    },
    "parent-register": {
      label: `register ${NYAYA_NAME} on the .eth registry`,
      target: t.ethRegistry,
      targetName: "ENSv2 ETHRegistry (.eth, holds nyaya.eth)",
      fn: REGISTER,
      abi: ETH_REGISTRY_ABI,
      functionName: "register",
      args: [NYAYA_LABEL, w.fleetManager.address, zeroAddress, account, 0n, parent.expiry],
      shown: { label: NYAYA_LABEL, owner: w.fleetManager.address, registry: zeroAddress, resolver: account, roleBitmap: 0n, expiry: parent.expiry },
      operationName: OP_SPAWN_JUROR,
      expect: { mode: "outer-revert", error: "TargetNotWhitelisted", enforcedBy: "Bloxchain GuardController" },
    },
    "parent-text": {
      label: `set "status" on ${NYAYA_NAME} itself`,
      target: t.resolver,
      targetName: "PermissionedResolver",
      fn: SET_TEXT,
      abi: RESOLVER_ABI,
      functionName: "setText",
      args: [parentNode, "status", "set-by-fleet-manager"],
      shown: { name: NYAYA_NAME, node: parentNode, key: "status", value: "set-by-fleet-manager" },
      operationName: OP_JUROR_RECORD,
      expect: { mode: "inner-failed", error: "EACUnauthorizedAccountRoles", enforcedBy: "ENSv2 EAC (inside target)" },
    },
  };
  const a = attempts[which];
  if (!a) throw new Error(`--attempt must be one of ${Object.keys(attempts).join(", ")} (got "${which}").`);

  console.log(`\nFleet manager ${w.fleetManager.address} signs: ${a.fn.signature} on ${a.targetName} ${a.target}`);
  console.log(`  intent  ${a.label}`);
  console.log(`  args    ${JSON.stringify(stringifyArgs(a.shown))}`);
  const metaTx = await signMetaTx(w.client, account, w.fleetManager, {
    handlerSelector: REQUEST_AND_APPROVE,
    target: a.target,
    executionSelector: a.fn.selector,
    executionParams: argsOnly(a.abi, a.functionName, a.args) as Hex,
    operationType: opType(a.operationName),
    innerGasLimit: INNER_GAS,
  });
  const data = accountCall("requestAndApproveExecution", metaTx);

  const base = {
    label: a.label,
    target: a.target,
    targetName: a.targetName,
    selector: a.fn.selector,
    functionSignature: a.fn.signature,
    args: stringifyArgs(a.shown),
    signer: w.fleetManager.address,
    broadcaster: w.broadcaster.address,
    enforcedBy: a.expect.enforcedBy,
  };

  let record: GovernedAction;
  if (a.expect.mode === "outer-revert") {
    const pre = await simulate(w.client, w.broadcaster.address, account, data);
    if (pre.ok) throw new Error(`POLICY HOLE: the account would EXECUTE "${a.label}". Nothing was sent. Fix the policy now.`);
    if (pre.reason.name !== a.expect.error) {
      throw new Error(`Refused, but for the wrong reason: ${pre.reason.name} ${JSON.stringify(pre.reason.args)} (expected ${a.expect.error}). Nothing was sent; check configurePolicy.ts.`);
    }
    console.log(`  simulated: rejected with ${pre.reason.name} ${JSON.stringify(pre.reason.args)}. Sending it on chain as evidence...`);
    const receipt = await send(w.client, w.broadcaster, "broadcaster", `rejected ${which}`, { to: account, data, gas: REJECT_GAS }, { allowRevert: true });
    if (receipt.status !== "reverted") throw new Error(`POLICY HOLE: ${txUrl(receipt.transactionHash)} did NOT revert on chain.`);
    const replay = await simulate(w.client, w.broadcaster.address, account, data, receipt.blockNumber);
    const reason = replay.ok ? pre : replay; // replay at the inclusion block; fall back to the pre-send simulation
    if (reason.ok || reason.reason.name !== a.expect.error) throw new Error(`On-chain revert reason does not match the simulation (tx ${receipt.transactionHash}).`);
    record = {
      ...base,
      tx: receipt.transactionHash,
      explorer: txUrl(receipt.transactionHash),
      blockNumber: receipt.blockNumber.toString(),
      outerStatus: "reverted",
      reason: reason.reason.name,
      reasonArgs: reason.reason.args,
      revertData: reason.revertData,
      reasonSource: replay.ok ? "pre-send-simulation" : "replay@block",
      at: nowIso(),
    };
  } else {
    // The account itself must lack the ENS role, or this would be a real write to the parent: check first.
    const direct = await simulate(w.client, account, a.target, `${a.fn.selector}${argsOnly(a.abi, a.functionName, a.args).slice(2)}` as Hex);
    if (direct.ok) throw new Error(`POLICY HOLE: the account can write ${NYAYA_NAME}'s records directly. Nothing was sent.`);
    if (direct.reason.name !== a.expect.error) throw new Error(`Resolver refuses the account with ${direct.reason.name}, expected ${a.expect.error}. Nothing was sent.`);
    const before = (await w.client.readContract({ address: t.resolver, abi: RESOLVER_ABI, functionName: "text", args: [parentNode, "status"] })) as string;
    const receipt = await submitMetaTx(w, account, "requestAndApproveExecution", metaTx, `rejected ${which}`, INNER_GAS);
    const outcomes = innerOutcomes(receipt, account, a.abi);
    const last = outcomes[outcomes.length - 1];
    if (!last || last.statusName !== "FAILED") throw new Error(`POLICY HOLE: inner record is ${last?.statusName ?? "missing"} (${txUrl(receipt.transactionHash)}).`);
    const after = (await w.client.readContract({ address: t.resolver, abi: RESOLVER_ABI, functionName: "text", args: [parentNode, "status"] })) as string;
    if (after !== before) throw new Error(`${NYAYA_NAME} "status" changed from "${before}" to "${after}"!`);
    const failure = last.failure;
    record = {
      ...base,
      tx: receipt.transactionHash,
      explorer: txUrl(receipt.transactionHash),
      blockNumber: receipt.blockNumber.toString(),
      outerStatus: "success",
      innerStatus: last.statusName,
      bloxTxId: last.txId.toString(),
      reason: failure?.errorName ?? direct.reason.name,
      reasonArgs: failure?.args ? stringifyArgs(failure.args as Record<string, unknown>) : direct.reason.args,
      revertData: (last.result ?? direct.revertData) as Hex | undefined,
      at: nowIso(),
    };
  }

  await recordAction("rejected", record);
  console.log(`\nREJECTED on chain:`);
  console.log(`  Sepolia tx    ${record.explorer}`);
  console.log(`  outer status  ${record.outerStatus}${record.innerStatus ? `, inner record #${record.bloxTxId} ${record.innerStatus}` : ""}`);
  console.log(`  reason        ${record.reason} ${JSON.stringify(record.reasonArgs ?? {})}`);
  console.log(`  enforced by   ${record.enforcedBy}`);
  console.log(`  recorded in deployments/bloxchain-sepolia.json (rejected, actions)`);
}

runMain(main);
