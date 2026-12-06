/**
 * P1-2 step 2: put the fleet manager's policy ON the governed account, then give the account (not the fleet
 * manager's key) exactly the ENSv2 roles that policy needs, scoped to juror subnames.
 *
 * Bloxchain side (two owner-signed meta-txs, submitted by the broadcaster):
 *   a. GuardController config batch
 *        REGISTER_FUNCTION  register(string,address,address,address,uint256,uint64)   op NYAYA_SPAWN_JUROR
 *        REGISTER_FUNCTION  setText(bytes32,string,string)                           op NYAYA_JUROR_RECORD
 *        ADD_TARGET_TO_WHITELIST  register -> our UserRegistry (nyaya.eth's subregistry) ONLY
 *        ADD_TARGET_TO_WHITELIST  setText  -> our PermissionedResolver ONLY
 *      Both schemas support only SIGN_/EXECUTE_META_REQUEST_AND_APPROVE: no time-delay request exists for them,
 *      so nobody can queue them for later either. Any other selector (setResolver, grantRoles, ...) has no schema on
 *      the account and is refused by the engine; `register` aimed at the .eth ETHRegistry (where nyaya.eth itself
 *      lives) is refused by the target whitelist.
 *   b. RuntimeRBAC config batch
 *        CREATE_ROLE NYAYA_FLEET_MANAGER (maxWallets 1) + ADD_WALLET fleet manager
 *        ADD_FUNCTION_TO_ROLE  fleet role: SIGN_META_REQUEST_AND_APPROVE on requestAndApproveExecution, register, setText
 *        ADD_FUNCTION_TO_ROLE  BROADCASTER_ROLE: EXECUTE_META_REQUEST_AND_APPROVE on register, setText
 *      The fleet manager can only SIGN; the broadcaster can only SUBMIT. Neither alone moves anything.
 *
 * Timelock semantics: config batches use the protocol's owner-signed request-and-approve meta-tx path (owner signs,
 * broadcaster executes, per GuardControllerDefinitions / RuntimeRBACDefinitions), which executes in one step by
 * design. The account's SecureOwnable timelock (BLOX_TIMELOCK_SEC, >= 1 day) still governs ownership, broadcaster and
 * recovery changes; nothing here touches or shortens it, and the fleet role gets no EXECUTE_TIME_DELAY_* action.
 *
 * ENSv2 side (operator sends directly; it holds the admin roles):
 *   c. UserRegistry.grantRootRoles(ROLE_REGISTRAR, account). The UserRegistry IS nyaya.eth's subregistry, so its
 *      root resource is "names under nyaya.eth". Only REGISTRAR, no admin bit, no SET_RESOLVER / SET_SUBREGISTRY.
 *      Spawned subnames are owned by the operator (registry authority stays with the operator).
 *   d. PermissionedResolver.authorizeTextRoles(<juror>.nyaya.eth, key, account, true) for key in {status, strategy},
 *      for each live juror subname (juror-a/b/c plus any spawned by allowedAction.ts). Per node, per key part. Never
 *      resource(node, 0), never resource(0, part) (that one would cover nyaya.eth too), never root.
 *   e. Verify: Bloxchain flowReadiness for both selectors, and negative checks that the account holds NOTHING on
 *      nyaya.eth itself (ETHRegistry resource, resolver node resource, resolver any-name part resource, roots).
 *
 * Idempotent: every action is read on chain first and skipped if already in place.
 *
 * Run (from packages/contracts):  npx tsx script/bloxchain/configurePolicy.ts
 */
import {
  GUARD_CONTROLLER_OPERATION_TYPES,
  GuardConfigActionType,
  RUNTIME_RBAC_FUNCTION_SELECTORS,
  RUNTIME_RBAC_OPERATION_TYPES,
  RoleConfigActionType,
  createBitmapFromActions,
  encodeAddFunctionToRole,
  encodeAddTargetToWhitelist,
  encodeAddWallet,
  encodeCreateRole,
  encodeRegisterFunction,
  encodeRemoveTargetFromWhitelist,
  flowReadiness,
  formatFlowReadiness,
  getActionsFromBitmap,
  guardConfigBatchExecutionParams,
  roleConfigBatchExecutionParams,
  GUARD_CONTROLLER_FUNCTION_SELECTORS,
  type GuardConfigAction,
  type RoleConfigAction,
} from "@bloxchain/sdk";
import { encodeFunctionData, getAddress, type Address, type Hex } from "viem";
import { REGISTRY_ROLES, RESOLVER_ROLES } from "../ens/roles.js";
import {
  BASE_JUROR_LABELS,
  CHAIN,
  ETH_REGISTRY_ABI,
  FLEET_MANAGER_ROLE,
  FLEET_MANAGER_ROLE_NAME,
  FLEET_TEXT_KEYS,
  GuardController,
  NYAYA_NAME,
  REQUEST_AND_APPROVE,
  RESOLVER_ABI,
  ROLES,
  TxAction,
  USER_REGISTRY_ABI,
  assertCompleted,
  dnsName,
  ensTargets,
  node,
  nodeResource,
  ZERO_NODE,
  officialSepolia,
  policy,
  preflight,
  readEvidence,
  readParent,
  readSubname,
  requireAccount,
  runMain,
  send,
  signMetaTx,
  submitMetaTx,
  textResource,
  writeEvidence,
  type Writers,
} from "./bloxConfig.js";

const SIGN = createBitmapFromActions([TxAction.SIGN_META_REQUEST_AND_APPROVE]);
const EXECUTE = createBitmapFromActions([TxAction.EXECUTE_META_REQUEST_AND_APPROVE]);
const BROADCASTER_ROLE = ROLES.BROADCASTER_ROLE as Hex;
/** Inner budget for self-executed config batches (signed gasLimit 0 = forward all remaining gas). */
const CONFIG_BATCH_BUDGET = 3_000_000n;

const lc = (h: string) => h.toLowerCase();

type Permission = { functionSelector: Hex; grantedActionsBitmap: number };

async function permissionsOf(reader: GuardController, role: Hex): Promise<Map<string, number>> {
  const perms = (await reader.getActiveRolePermissions(role)) as Permission[];
  return new Map(perms.map((p) => [lc(p.functionSelector), Number(p.grantedActionsBitmap)]));
}

/** Owner signs a config batch addressed to the account itself; broadcaster submits it. */
async function runConfigBatch(
  w: Writers,
  account: Address,
  label: string,
  m: { handlerSelector: Hex; executionSelector: Hex; operationType: Hex; executionParams: Hex; entry: string },
): Promise<Hex> {
  const metaTx = await signMetaTx(w.client, account, w.owner, {
    handlerSelector: m.handlerSelector,
    target: account,
    executionSelector: m.executionSelector,
    executionParams: m.executionParams,
    operationType: m.operationType,
    innerGasLimit: 0n,
  });
  const receipt = await submitMetaTx(w, account, m.entry, metaTx, label, CONFIG_BATCH_BUDGET);
  const outcome = assertCompleted(label, receipt, account);
  console.log(`  ${label}: inner record #${outcome.txId} ${outcome.statusName}`);
  return receipt.transactionHash;
}

async function main() {
  const { w } = await preflight("configurePolicy");
  const account = requireAccount();
  const t = ensTargets();
  const p = policy(t);
  const o = officialSepolia();
  const owner = new GuardController(w.client, w.owner.wallet, account, CHAIN);

  // Refuse to configure an account this .env does not own.
  if (getAddress(await owner.owner()) !== w.owner.address) throw new Error(`Account ${account} is not owned by the operator key.`);
  const timeLock = await owner.getTimeLockPeriodSec();
  console.log(`Account ${account}, timelock ${timeLock}s (unchanged by this script).`);

  // ---------------------------------------------------------------- a. guard config
  const supported = new Set((await owner.getSupportedFunctions()).map(lc));
  const guardActions: GuardConfigAction[] = [];
  for (const f of p.functions) {
    if (!supported.has(lc(f.selector))) {
      guardActions.push({
        actionType: GuardConfigActionType.REGISTER_FUNCTION,
        data: encodeRegisterFunction(w.client, o.libraries.GuardControllerDefinitions, f.signature, f.operationName, [
          TxAction.SIGN_META_REQUEST_AND_APPROVE,
          TxAction.EXECUTE_META_REQUEST_AND_APPROVE,
        ]),
      });
      guardActions.push({
        actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST,
        data: encodeAddTargetToWhitelist(w.client, o.libraries.GuardControllerDefinitions, f.selector, f.target),
      });
      continue;
    }
    const schema = await owner.getFunctionSchema(f.selector);
    if (schema.functionSignature !== f.signature) {
      throw new Error(`Selector ${f.selector} is registered as "${schema.functionSignature}", expected "${f.signature}".`);
    }
    const targets = (await owner.getFunctionWhitelistTargets(f.selector)).map((a) => getAddress(a));
    if (!targets.includes(f.target)) {
      guardActions.push({
        actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST,
        data: encodeAddTargetToWhitelist(w.client, o.libraries.GuardControllerDefinitions, f.selector, f.target),
      });
    }
    // The whitelist must be exactly our target: anything else (e.g. the .eth ETHRegistry) is removed.
    for (const extra of targets.filter((a) => a !== f.target)) {
      console.log(`  ${f.signature}: removing unexpected whitelisted target ${extra}`);
      guardActions.push({
        actionType: GuardConfigActionType.REMOVE_TARGET_FROM_WHITELIST,
        data: encodeRemoveTargetFromWhitelist(w.client, o.libraries.GuardControllerDefinitions, f.selector, extra),
      });
    }
  }
  if (guardActions.length) {
    const hash = await runConfigBatch(w, account, `guard config batch (${guardActions.length} actions)`, {
      handlerSelector: GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_META_SELECTOR,
      executionSelector: GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR,
      operationType: GUARD_CONTROLLER_OPERATION_TYPES.CONTROLLER_CONFIG_BATCH,
      executionParams: guardConfigBatchExecutionParams(w.client, o.libraries.GuardControllerDefinitions, guardActions),
      entry: "guardConfigBatchRequestAndApprove",
    });
    await writeEvidence({ configure: { guardBatchTx: hash } });
  } else {
    console.log("a. guard config: schemas and whitelist already in place.");
  }

  // ---------------------------------------------------------------- b. role config
  const roleActions: RoleConfigAction[] = [];
  const rbacDefs = o.libraries.RuntimeRBACDefinitions;
  const roles = new Set((await owner.getSupportedRoles()).map(lc));
  const roleExists = roles.has(lc(FLEET_MANAGER_ROLE));
  if (!roleExists) {
    roleActions.push({ actionType: RoleConfigActionType.CREATE_ROLE, data: encodeCreateRole(w.client, rbacDefs, FLEET_MANAGER_ROLE_NAME, 1n) });
  }
  const members = roleExists ? (await owner.getAuthorizedWallets(FLEET_MANAGER_ROLE)).map((a) => getAddress(a)) : [];
  const strangers = members.filter((a) => a !== w.fleetManager.address);
  if (strangers.length) {
    throw new Error(`${FLEET_MANAGER_ROLE_NAME} already holds other wallets (${strangers.join(", ")}). Revoke them first; refusing to widen it.`);
  }
  if (!members.includes(w.fleetManager.address)) {
    roleActions.push({ actionType: RoleConfigActionType.ADD_WALLET, data: encodeAddWallet(w.client, rbacDefs, FLEET_MANAGER_ROLE, w.fleetManager.address) });
  }
  const fleetPerms = roleExists ? await permissionsOf(owner, FLEET_MANAGER_ROLE) : new Map<string, number>();
  const brPerms = await permissionsOf(owner, BROADCASTER_ROLE);
  const want: Array<{ role: Hex; perms: Map<string, number>; selector: Hex; bitmap: number; who: string }> = [
    { role: FLEET_MANAGER_ROLE, perms: fleetPerms, selector: REQUEST_AND_APPROVE, bitmap: SIGN, who: "fleet role signs requestAndApproveExecution" },
    ...p.functions.map((f) => ({ role: FLEET_MANAGER_ROLE, perms: fleetPerms, selector: f.selector, bitmap: SIGN, who: `fleet role signs ${f.signature}` })),
    { role: BROADCASTER_ROLE, perms: brPerms, selector: REQUEST_AND_APPROVE, bitmap: EXECUTE, who: "broadcaster executes requestAndApproveExecution" },
    ...p.functions.map((f) => ({ role: BROADCASTER_ROLE, perms: brPerms, selector: f.selector, bitmap: EXECUTE, who: `broadcaster executes ${f.signature}` })),
  ];
  for (const g of want) {
    const have = g.perms.get(lc(g.selector));
    if (have === undefined) {
      roleActions.push({
        actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
        data: encodeAddFunctionToRole(w.client, rbacDefs, g.role, { functionSelector: g.selector, grantedActionsBitmap: g.bitmap, handlerForSelectors: [g.selector] }),
      });
    } else if ((have & g.bitmap) !== g.bitmap) {
      throw new Error(`${g.who}: a grant exists with actions [${getActionsFromBitmap(have as never).join(",")}], not the required one. Fix it by hand.`);
    }
  }
  if (roleActions.length) {
    const hash = await runConfigBatch(w, account, `role config batch (${roleActions.length} actions)`, {
      handlerSelector: RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_META_SELECTOR,
      executionSelector: RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR,
      operationType: RUNTIME_RBAC_OPERATION_TYPES.ROLE_CONFIG_BATCH,
      executionParams: roleConfigBatchExecutionParams(w.client, rbacDefs, roleActions),
      entry: "roleConfigBatchRequestAndApprove",
    });
    await writeEvidence({ configure: { roleBatchTx: hash } });
  } else {
    console.log("b. role config: fleet role, member and grants already in place.");
  }

  // ---------------------------------------------------------------- c. ENS: REGISTRAR on our UserRegistry
  const REGISTRAR = REGISTRY_ROLES.REGISTRAR;
  const hasRegistrar = (await w.client.readContract({ address: t.userRegistry, abi: USER_REGISTRY_ABI, functionName: "hasRootRoles", args: [REGISTRAR, account] })) as boolean;
  if (!hasRegistrar) {
    const r = await send(w.client, w.owner, "operator", "UserRegistry.grantRootRoles(REGISTRAR, account)", {
      to: t.userRegistry,
      data: encodeFunctionData({ abi: USER_REGISTRY_ABI, functionName: "grantRootRoles", args: [REGISTRAR, account] }),
    });
    await writeEvidence({ configure: { registrarGrantTx: r.transactionHash } });
  } else {
    console.log("c. ENS: account already holds REGISTRAR on our UserRegistry (names under nyaya.eth).");
  }

  // ---------------------------------------------------------------- d. ENS: status/strategy text, per juror node
  const SET_TEXT_BIT = RESOLVER_ROLES.SET_TEXT;
  const labels = [...new Set([...BASE_JUROR_LABELS, ...(readEvidence().spawnedLabels ?? [])])];
  for (const label of labels) {
    const sub = await readSubname(w.client, label);
    if (!sub.live) {
      console.log(`d. ${sub.name}: ${sub.status} (expiry ${sub.expiresAt}); skipped. Recover juror subnames first.`);
      continue;
    }
    const n = node(sub.name);
    for (const key of FLEET_TEXT_KEYS) {
      const bits = (await w.client.readContract({ address: t.resolver, abi: RESOLVER_ABI, functionName: "roles", args: [textResource(n, key), account] })) as bigint;
      if ((bits & SET_TEXT_BIT) !== 0n) {
        console.log(`d. ${sub.name} "${key}": already granted.`);
        continue;
      }
      const r = await send(w.client, w.owner, "operator", `authorizeTextRoles(${sub.name}, "${key}", account)`, {
        to: t.resolver,
        data: encodeFunctionData({ abi: RESOLVER_ABI, functionName: "authorizeTextRoles", args: [dnsName(sub.name), key, account, true] }),
      });
      await writeEvidence({ configure: { textGrants: { [`${sub.name}:${key}`]: r.transactionHash } } });
    }
  }

  // ---------------------------------------------------------------- e. verify
  console.log("\ne. Bloxchain flow readiness:");
  let open = true;
  for (const f of p.functions) {
    const r = await flowReadiness(owner, {
      selector: f.selector,
      targets: [f.target],
      roles: [
        { role: FLEET_MANAGER_ROLE, actions: [TxAction.SIGN_META_REQUEST_AND_APPROVE] },
        { role: BROADCASTER_ROLE, actions: [TxAction.EXECUTE_META_REQUEST_AND_APPROVE] },
      ],
      accountAddress: account,
    });
    console.log(`  ${f.signature} -> ${f.target}: ${r.open ? "OPEN" : "NOT OPEN"}`);
    if (!r.open) console.log(formatFlowReadiness(r));
    open &&= r.open;
  }

  console.log(`\n   Account holds nothing on ${NYAYA_NAME} itself:`);
  const parentNode = node(NYAYA_NAME);
  const parentState = await readParent(w.client);
  const negatives: Array<[string, Promise<unknown>]> = [
    ["ETHRegistry roles on nyaya.eth", w.client.readContract({ address: t.ethRegistry, abi: ETH_REGISTRY_ABI, functionName: "roles", args: [parentState.resource, account] })],
    ["ETHRegistry root roles", w.client.readContract({ address: t.ethRegistry, abi: ETH_REGISTRY_ABI, functionName: "roles", args: [0n, account] })],
    ["resolver roles on resource(nyaya.eth, *)", w.client.readContract({ address: t.resolver, abi: RESOLVER_ABI, functionName: "roles", args: [nodeResource(parentNode), account] })],
    ...FLEET_TEXT_KEYS.map((key) => [`resolver roles on nyaya.eth "${key}"`, w.client.readContract({ address: t.resolver, abi: RESOLVER_ABI, functionName: "roles", args: [textResource(parentNode, key), account] })] as [string, Promise<unknown>]),
    ...FLEET_TEXT_KEYS.map((key) => [`resolver roles on ANY name "${key}"`, w.client.readContract({ address: t.resolver, abi: RESOLVER_ABI, functionName: "roles", args: [textResource(ZERO_NODE, key), account] })] as [string, Promise<unknown>]),
    ["resolver root roles", w.client.readContract({ address: t.resolver, abi: RESOLVER_ABI, functionName: "roles", args: [0n, account] })],
  ];
  let clean = true;
  for (const [what, pending] of negatives) {
    const bits = (await pending) as bigint;
    console.log(`  ${bits === 0n ? "ok  " : "FAIL"} ${what}: ${bits}`);
    clean &&= bits === 0n;
  }
  const userRoot = (await w.client.readContract({ address: t.userRegistry, abi: USER_REGISTRY_ABI, functionName: "roles", args: [0n, account] })) as bigint;
  const onlyRegistrar = userRoot === REGISTRAR;
  console.log(`  ${onlyRegistrar ? "ok  " : "FAIL"} UserRegistry root roles are exactly REGISTRAR: ${userRoot}`);

  if (!open || !clean || !onlyRegistrar) throw new Error("Policy is not in the expected state (see above).");
  console.log("\nPolicy configured. Next: npx tsx script/bloxchain/allowedAction.ts");
}

runMain(main);
