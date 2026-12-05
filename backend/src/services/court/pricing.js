/**
 * Adaptive pricing from the Court's live balance (mirror node). fee = bounty + margin.
 *
 *   balance <  bounty + gas headroom       -> 'closed'  (cannot fund the next case; stop quoting)
 *   balance <  COURT_LOW_BALANCE_TINYBAR   -> 'raised'  (fee = COURT_RAISED_FEE_TINYBAR, rebuild the float)
 *   otherwise                              -> 'normal'  (fee = COURT_FEE_TINYBAR)
 */
const env = require('../../config/env');
const { getBalance } = require('./courtSigner');

function big(name) {
  const raw = String(env[name] ?? '');
  if (!/^\d+$/.test(raw)) throw new Error(`${name} must be an integer tinybar amount`);
  return BigInt(raw);
}

function pricingFor(balanceTinybar) {
  const bounty = big('COURT_BOUNTY_TINYBAR');
  const normalFee = big('COURT_FEE_TINYBAR');
  const raisedFee = big('COURT_RAISED_FEE_TINYBAR');
  const lowBalance = big('COURT_LOW_BALANCE_TINYBAR');
  const headroom = big('COURT_GAS_HEADROOM_TINYBAR');
  if (normalFee <= bounty || raisedFee < normalFee) {
    throw new Error('Pricing config invalid: need COURT_BOUNTY_TINYBAR < COURT_FEE_TINYBAR <= COURT_RAISED_FEE_TINYBAR');
  }
  const balance = BigInt(balanceTinybar);
  let mode = 'normal';
  let fee = normalFee;
  if (balance < bounty + headroom) mode = 'closed';
  else if (balance < lowBalance) {
    mode = 'raised';
    fee = raisedFee;
  }
  return {
    mode,
    feeTinybar: fee.toString(),
    bountyTinybar: bounty.toString(),
    marginTinybar: (fee - bounty).toString(),
    balanceTinybar: balance.toString(),
    requiredTinybar: (bounty + headroom).toString(),
    lowBalanceTinybar: lowBalance.toString(),
  };
}

/** Current pricing, from the Court's real balance. Throws if the Court is not configured or the read fails. */
async function currentPricing() {
  const { balanceTinybar, accountId } = await getBalance();
  return { accountId, ...pricingFor(balanceTinybar) };
}

module.exports = { currentPricing, pricingFor };
