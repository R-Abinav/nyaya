/**
 * The Court opens a case on NyayaResolver with its own key and its own HBAR (the bounty it subcontracts to
 * the jurors). openCase is permissionless; msg.value is the bounty.
 *
 * Units: over the Hashio JSON-RPC relay, msg.value is sent in WEIBAR (18 decimals): 1 tinybar = 1e10 weibar.
 * Inside the EVM the contract sees tinybar, so the CaseOpened event's `bounty` comes back in tinybar. This is the
 * same conversion packages/contracts/script/resolver/openCase.ts uses (tinybarToWeibar).
 */
const { getResolverAsSigner, assertFunctionsExist, readAbi } = require('../../config/contracts');
const { getCourtWallet } = require('./courtSigner');
const env = require('../../config/env');

const WEIBAR_PER_TINYBAR = 10_000_000_000n;

function tinybarToWeibar(tinybar) {
  return BigInt(tinybar) * WEIBAR_PER_TINYBAR;
}

/**
 * @returns {Promise<{ caseId: string, openTx: string, blockNumber: number, bountyTinybar: string }>}
 */
async function openCaseAsCourt({ caseType, onChainQuestion, commitDeadline, resolutionTime, bountyTinybar }) {
  if (!(resolutionTime > commitDeadline)) throw new Error('resolutionTime must be after commitDeadline (NyayaResolver BadSchedule)');
  if (!(commitDeadline > Math.floor(Date.now() / 1000))) throw new Error('commitDeadline must be in the future (NyayaResolver BadSchedule)');

  assertFunctionsExist(readAbi('NyayaResolver'), ['openCase'], 'NyayaResolver');
  const wallet = getCourtWallet();
  const resolver = getResolverAsSigner(wallet);

  const value = tinybarToWeibar(bountyTinybar);
  const headroom = tinybarToWeibar(env.COURT_GAS_HEADROOM_TINYBAR);
  const balance = await wallet.provider.getBalance(wallet.address);
  if (balance < value + headroom) {
    throw new Error(
      `Court ${wallet.address} holds ${(balance / WEIBAR_PER_TINYBAR).toString()} tinybar, needs ${(BigInt(bountyTinybar) + BigInt(env.COURT_GAS_HEADROOM_TINYBAR)).toString()} (bounty + gas headroom).`,
    );
  }

  const tx = await resolver.openCase(caseType, onChainQuestion, BigInt(commitDeadline), BigInt(resolutionTime), { value });
  const receipt = await tx.wait();
  if (!receipt || receipt.status !== 1) throw new Error(`openCase reverted on-chain in ${tx.hash}`);

  const opened = receipt.logs
    .map(log => {
      try {
        return resolver.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .find(parsed => parsed && parsed.name === 'CaseOpened');
  if (!opened) throw new Error(`openCase ${tx.hash} succeeded but emitted no CaseOpened event`);

  return {
    caseId: opened.args.caseId.toString(),
    openTx: tx.hash,
    blockNumber: receipt.blockNumber,
    bountyTinybar: opened.args.bounty.toString(),
  };
}

module.exports = { openCaseAsCourt, tinybarToWeibar, WEIBAR_PER_TINYBAR };
