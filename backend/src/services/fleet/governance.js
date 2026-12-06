/**
 * Bloxchain governance view for the Fleet page (plan P1-2). Read-only.
 *
 * Source: packages/contracts/deployments/bloxchain-sepolia.json, written by script/bloxchain/* only after an
 * independent public Sepolia RPC confirmed every receipt. This view re-checks live on Sepolia anyway: the account
 * must have code, and every allowed/rejected tx must have a receipt whose status matches what the file claims.
 * A mismatch is reported as an error, never papered over.
 */
const fs = require('fs');
const path = require('path');
const { ethers } = require('ethers');
const { CONTRACTS_ROOT } = require('../../config/contracts');

const EVIDENCE_FILE = path.join(CONTRACTS_ROOT, 'deployments/bloxchain-sepolia.json');
const PUBLIC_SEPOLIA_RPC = 'https://ethereum-sepolia-rpc.publicnode.com';
const ETHERSCAN = 'https://sepolia.etherscan.io';

function provider() {
  return new ethers.JsonRpcProvider(process.env.SEPOLIA_RPC_URL || PUBLIC_SEPOLIA_RPC, 11155111, { staticNetwork: true });
}

async function checkAction(p, action) {
  if (!action || !action.tx) return null;
  const receipt = await p.getTransactionReceipt(action.tx);
  const chainStatus = receipt ? (receipt.status === 1 ? 'success' : 'reverted') : null;
  return {
    label: action.label,
    tx: action.tx,
    explorer: `${ETHERSCAN}/tx/${action.tx}`,
    functionSignature: action.functionSignature,
    targetName: action.targetName,
    outerStatus: action.outerStatus,
    innerStatus: action.innerStatus || null,
    reason: action.reason || null,
    reasonSource: action.reasonSource || null,
    enforcedBy: action.enforcedBy,
    blockNumber: action.blockNumber,
    at: action.at,
    verified: Boolean(receipt) && chainStatus === action.outerStatus,
    chainStatus,
    error: !receipt
      ? 'no receipt on Sepolia for this tx'
      : chainStatus !== action.outerStatus
        ? `file says ${action.outerStatus}, chain says ${chainStatus}`
        : null,
  };
}

async function governanceView() {
  if (!fs.existsSync(EVIDENCE_FILE)) {
    return {
      deployed: false,
      reason: 'No Bloxchain governed account deployed yet (packages/contracts/deployments/bloxchain-sepolia.json not written).',
    };
  }
  const evidence = JSON.parse(fs.readFileSync(EVIDENCE_FILE, 'utf8'));
  if (!evidence.account) return { deployed: false, reason: 'Evidence file has no account address.' };
  const p = provider();
  const code = await p.getCode(evidence.account);
  const [allowed, rejected] = await Promise.all([checkAction(p, evidence.allowed), checkAction(p, evidence.rejected)]);
  return {
    deployed: code !== '0x',
    error: code === '0x' ? `${evidence.account} has no code on Sepolia` : null,
    network: 'sepolia',
    account: evidence.account,
    accountExplorer: `${ETHERSCAN}/address/${evidence.account}`,
    deployTx: evidence.deployTx || null,
    deployTxExplorer: evidence.deployTx ? `${ETHERSCAN}/tx/${evidence.deployTx}` : null,
    packages: evidence.packages || null,
    official: evidence.official || null,
    roles: { owner: evidence.owner, broadcaster: evidence.broadcaster, recovery: evidence.recovery, fleetManager: evidence.fleetManager },
    timeLockPeriodSec: evidence.timeLockPeriodSec || null,
    allowed,
    rejected,
    actionCount: Array.isArray(evidence.actions) ? evidence.actions.length : 0,
  };
}

module.exports = { governanceView, EVIDENCE_FILE };
