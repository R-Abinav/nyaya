/**
 * P1-2 step 1: mint the fleet manager's governed account, one official Bloxchain `BasicAccount` clone, through the
 * official `BasicFactory` on Sepolia (addresses from @bloxchain/contracts' official-deployed-addresses.json, read via
 * the SDK; nothing typed in).
 *
 *   owner       = OPERATOR_PRIVATE_KEY's address (signs policy batches; the factory requires owner == sender)
 *   broadcaster = BLOX_BROADCASTER_PRIVATE_KEY's address (submits signed meta-txs, pays their gas)
 *   recovery    = BLOX_RECOVERY_ADDRESS
 *   timelock    = BLOX_TIMELOCK_SEC (default 1 day; BasicAccount enforces 1 to 90 days)
 *
 * Deterministic (`cloneBloxDeterministic`, index BLOX_ACCOUNT_INDEX, default 0), so the address is known before the
 * mint and a crashed run is recovered by looking at the predicted address instead of minting a second account.
 *
 * Idempotent: if deployments/bloxchain-sepolia.json already names an account that is live on chain, is a clone of
 * the official BasicAccount and has the expected owner / broadcaster / recovery, it prints that and exits.
 *
 * Run (from packages/contracts):  npx tsx script/bloxchain/deployAccount.ts
 */
import { getAddress, type Address, type PublicClient } from "viem";
import {
  CHAIN,
  EVIDENCE_FILE,
  GuardController,
  PACKAGE_VERSIONS,
  addressUrl,
  assertFunded,
  factoryClient,
  officialSepolia,
  preflight,
  readEvidence,
  runMain,
  timelockSec,
  txUrl,
  writeEvidence,
  type Writers,
} from "./bloxConfig.js";

function accountIndex(): bigint {
  const raw = process.env.BLOX_ACCOUNT_INDEX?.trim();
  const v = raw ? BigInt(raw) : 0n;
  if (v < 0n) throw new Error("BLOX_ACCOUNT_INDEX must be >= 0.");
  return v;
}

async function hasCode(client: PublicClient, address: Address): Promise<boolean> {
  const code = await client.getCode({ address });
  return !!code && code !== "0x";
}

/** Reads the account's live wiring and refuses if it is not exactly what this run would have minted. */
async function checkAccount(w: Writers, account: Address): Promise<{ timeLock: bigint }> {
  const factory = factoryClient(w.client, undefined);
  if (!(await hasCode(w.client, account))) throw new Error(`${account} has no code on Sepolia.`);
  if (!(await factory.isClone(account))) {
    throw new Error(`${account} is not a clone minted by the official BasicFactory ${factory.address}.`);
  }
  const reader = new GuardController(w.client, undefined, account, CHAIN);
  const [owner, broadcasters, recovery, timeLock] = await Promise.all([
    reader.owner(),
    reader.getBroadcasters(),
    reader.getRecovery(),
    reader.getTimeLockPeriodSec(),
  ]);
  const problems: string[] = [];
  if (getAddress(owner) !== w.owner.address) problems.push(`owner is ${owner}, expected ${w.owner.address}`);
  if (!broadcasters.map((b) => getAddress(b)).includes(w.broadcaster.address)) {
    problems.push(`broadcasters are [${broadcasters.join(", ")}], expected ${w.broadcaster.address}`);
  }
  if (getAddress(recovery) !== w.recovery) problems.push(`recovery is ${recovery}, expected ${w.recovery}`);
  if (problems.length) {
    throw new Error(
      `Account ${account} exists but does not match this .env: ${problems.join("; ")}. ` +
        `Fix .env, or set BLOX_ACCOUNT_INDEX to mint a fresh account. Nothing was sent.`,
    );
  }
  return { timeLock };
}

async function main() {
  const { w } = await preflight("deployAccount");
  const o = officialSepolia();
  console.log(`Official catalog ${o.catalog} (updated ${o.updated}); @bloxchain/sdk ${PACKAGE_VERSIONS["@bloxchain/sdk"]}, @bloxchain/contracts ${PACKAGE_VERSIONS["@bloxchain/contracts"]}`);
  console.log(`  BasicFactory  ${o.factory}`);
  console.log(`  BasicAccount  ${o.implementation} (implementation)`);

  for (const [name, address] of Object.entries({ BasicFactory: o.factory, BasicAccount: o.implementation, ...o.libraries })) {
    if (!(await hasCode(w.client, address))) throw new Error(`Official ${name} ${address} has no code on Sepolia. Refusing.`);
  }
  const factory = factoryClient(w.client, w.owner.wallet);
  const pinned = getAddress(await factory.implementation());
  if (pinned !== o.implementation) {
    throw new Error(`BasicFactory.implementation() is ${pinned}, the official catalog says ${o.implementation}. Refusing.`);
  }

  const parties = { owner: w.owner.address, broadcaster: w.broadcaster.address, recovery: w.recovery, fleetManager: w.fleetManager.address };
  const timeLockPeriodSec = timelockSec();
  const index = accountIndex();

  // 1. Already recorded and live?
  const recorded = readEvidence().account;
  if (recorded) {
    const { timeLock } = await checkAccount(w, recorded);
    console.log(`\nGoverned account already deployed and live: ${recorded}  ${addressUrl(recorded)} (timelock ${timeLock}s). Skipping.`);
    return;
  }

  // 2. Minted by an earlier run that died before writing the file?
  const predicted = getAddress(await factory.predictClone({ deployer: w.owner.address, initialOwner: w.owner.address, index }));
  console.log(`\nPredicted account (owner ${w.owner.address}, index ${index}): ${predicted}`);
  if (await hasCode(w.client, predicted)) {
    const { timeLock } = await checkAccount(w, predicted);
    await writeEvidence({
      packages: PACKAGE_VERSIONS,
      official: { catalog: o.catalog, updated: o.updated, BasicFactory: o.factory, BasicAccount: o.implementation },
      account: predicted,
      ...parties,
      timeLockPeriodSec: timeLock.toString(),
    });
    console.log(`Found it already minted on chain. Recorded in ${EVIDENCE_FILE} (mint tx unknown to this run). Skipping.`);
    return;
  }

  // 3. Mint. The official overlay's send gas limit is used for both simulation and send (SDK requirement).
  await assertFunded(w.client, w.owner.address, "owner (OPERATOR_PRIVATE_KEY)", o.sendGasLimit);
  console.log(`Minting via BasicFactory.cloneBloxDeterministic (gas limit ${o.sendGasLimit}, timelock ${timeLockPeriodSec}s)...`);
  const result = await factory.cloneBloxDeterministic(
    { initialOwner: w.owner.address, broadcaster: w.broadcaster.address, recovery: w.recovery, timeLockPeriodSec, index },
    { from: w.owner.address },
  );
  console.log(`  sent ${txUrl(result.hash)}`);
  const receipt = await result.wait();
  if (receipt.status !== "success") throw new Error(`cloneBloxDeterministic reverted on chain: ${txUrl(result.hash)}`);
  const minted = factory.cloneAddressFromReceipt(receipt);
  if (!minted) throw new Error(`No BloxCloned event from ${factory.address} in ${result.hash}.`);
  if (getAddress(minted) !== predicted) throw new Error(`Minted ${minted} but predicted ${predicted}.`);
  const { timeLock } = await checkAccount(w, predicted);

  await writeEvidence({
    packages: PACKAGE_VERSIONS,
    official: { catalog: o.catalog, updated: o.updated, BasicFactory: o.factory, BasicAccount: o.implementation },
    account: predicted,
    deployTx: result.hash,
    deployBlock: receipt.blockNumber.toString(),
    ...parties,
    timeLockPeriodSec: timeLock.toString(),
  });
  console.log(`\nGoverned account ${predicted}  ${addressUrl(predicted)}`);
  console.log(`  mint tx ${txUrl(result.hash)} (block ${receipt.blockNumber}, gas used ${receipt.gasUsed})`);
  console.log(`  recorded in ${EVIDENCE_FILE}. Next: npx tsx script/bloxchain/configurePolicy.ts`);
}

runMain(main);
