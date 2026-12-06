/**
 * Small shared helpers for the case runner: BigInt-safe JSON for Prisma Json columns, a per-key async mutex,
 * and a typed "blocked" error for a step that cannot run until a human supplies something (a key, an RPC URL).
 */

/** Deep copy with every BigInt turned into its decimal string, so the value can go into a Prisma Json column. */
function jsonSafe(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? v.toString() : v)));
}

/**
 * Serialises async work per key in this process (one key per case for DB read-modify-write, one per signing
 * address for nonce safety). The runner assumes a single backend process, as deployed.
 */
class KeyedMutex {
  constructor() {
    this.tails = new Map();
  }

  run(key, fn) {
    const previous = this.tails.get(key) || Promise.resolve();
    const result = previous.then(() => fn());
    const tail = result.catch(() => {});
    this.tails.set(key, tail);
    tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    return result;
  }
}

/**
 * A step that cannot run until something outside the runner changes: configuration a human must supply
 * (`code` e.g. 'relay_blocked', `missing` = the env names), or, with `message` given, a state the chain itself
 * refuses (e.g. code 'blocked' for a Sepolia tx that reverts in preflight).
 */
class BlockedError extends Error {
  constructor(code, missing = [], message = null) {
    super(message || `${code}: missing ${missing.join(', ')}`);
    this.name = 'BlockedError';
    this.code = code;
    this.missing = missing;
  }
}

function errorMessage(error) {
  if (!error) return 'unknown error';
  return error.shortMessage || error.message || String(error);
}

module.exports = { jsonSafe, KeyedMutex, BlockedError, errorMessage };
