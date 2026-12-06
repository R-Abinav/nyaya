/**
 * Fleet manager configuration: thresholds, funding amounts, and the env names it signs with.
 * Read from process.env each call (not cached), so keys written to backend/.env by a spawn, or set later by a
 * human, are picked up without a restart. Never logs a value, only names.
 */
require('../../config/env'); // loads backend/.env via dotenv

class FleetNotConfiguredError extends Error {
  constructor(missing, purpose) {
    super(`Fleet manager cannot ${purpose}: missing ${missing.join(', ')} in backend/.env.`);
    this.name = 'FleetNotConfiguredError';
    this.code = 'fleet_not_configured';
    this.missing = missing;
  }
}

function num(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number, got "${raw}"`);
  return value;
}

function settings() {
  return {
    retireReturnBps: num('FLEET_RETIRE_RETURN_BPS', -2000),
    minCases: num('FLEET_MIN_CASES', 3),
    minActive: num('FLEET_MIN_ACTIVE', 3),
    // §6b.4: each new juror main key 20 HBAR (gas for commit/reveal/withdraw), each hot wallet 10 (x402 payer).
    fundMainHbar: num('FLEET_FUND_MAIN_HBAR', 20),
    fundHotHbar: num('FLEET_FUND_HOT_HBAR', 10),
    // Deposited into JurorTreasury.fund(juror): what the juror stakes and withdraws x402 money from.
    fundTreasuryHbar: num('FLEET_FUND_TREASURY_HBAR', 10),
    // The operator never funds below this (§6b.4: keep at least 20 on the operator).
    operatorReserveHbar: num('FLEET_OPERATOR_RESERVE_HBAR', 20),
    probationCases: num('FLEET_PROBATION_CASES', 3),
    // nyaya.eth upkeep on Sepolia: (re-)register / renew for this long; renew when fewer days than this remain.
    ensRegisterDays: num('FLEET_ENS_REGISTER_DAYS', 365),
    ensRenewBelowDays: num('FLEET_ENS_RENEW_BELOW_DAYS', 14),
  };
}

function value(name) {
  const v = process.env[name];
  return v === undefined || v === '' ? null : v;
}

/** Throws FleetNotConfiguredError naming every missing env var. */
function requireEnv(names, purpose) {
  const missing = names.filter(name => !value(name));
  if (missing.length) throw new FleetNotConfiguredError(missing, purpose);
  return Object.fromEntries(names.map(name => [name, value(name)]));
}

module.exports = { FleetNotConfiguredError, settings, value, requireEnv };
