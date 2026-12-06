/**
 * Persistence for the fleet: backend/src/config/fleet.json (public identities) and backend/.env (the keys of
 * spawned jurors). fleet.json is written atomically (tmp file + rename) and the in-process juror registry
 * (config/jurors.js) is reloaded after every write so the running server sees the change immediately.
 *
 * Keys: written ONLY to backend/.env (gitignored), never printed or returned. An existing non-empty line is
 * never overwritten.
 */
const fs = require('fs');
const path = require('path');
const env = require('../../config/env');
const { FLEET_FILE, readFleetFile, reloadFleet } = require('../../config/jurors');

const ENV_FILE = path.resolve(__dirname, '../../../.env');

function readFleet() {
  return readFleetFile();
}

function writeFleet(fleet) {
  const tmp = `${FLEET_FILE}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(fleet, null, 2)}\n`);
  fs.renameSync(tmp, FLEET_FILE);
  reloadFleet();
  return fleet;
}

/** Applies `mutator(entry)` to one juror's fleet.json entry and saves. Returns the updated entry. */
function updateJuror(id, mutator) {
  const fleet = readFleet();
  const entry = fleet.jurors.find(j => j.id === id);
  if (!entry) throw new Error(`No juror "${id}" in fleet.json`);
  mutator(entry);
  writeFleet(fleet);
  return entry;
}

function addJuror(entry) {
  const fleet = readFleet();
  if (fleet.jurors.some(j => j.id === entry.id || j.ensName === entry.ensName)) {
    throw new Error(`fleet.json already has ${entry.id} / ${entry.ensName}`);
  }
  fleet.jurors.push(entry);
  writeFleet(fleet);
  return entry;
}

/** Records a tx hash on a juror's entry under txs[step]. */
function recordTx(id, step, hash) {
  return updateJuror(id, entry => {
    entry.txs = { ...(entry.txs || {}), [step]: hash };
  });
}

/**
 * Writes secret env vars into backend/.env: replaces an existing EMPTY `NAME=` line, appends otherwise, and
 * refuses (throws) if NAME already has a value. Also sets them in this process (process.env and the shared env
 * object) so the new juror can sign without a restart. Returns the names written (never the values).
 */
function writeSecretsToEnvFile(secrets) {
  if (!fs.existsSync(ENV_FILE)) throw new Error(`${ENV_FILE} does not exist; create it from .env.example first.`);
  const original = fs.readFileSync(ENV_FILE, 'utf8');
  const lines = original.split(/\r?\n/);
  for (const [name, secret] of Object.entries(secrets)) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(name)) throw new Error(`Refusing to write env var with invalid name "${name}"`);
    if (!secret) throw new Error(`Refusing to write an empty value for ${name}`);
    const index = lines.findIndex(line => line.startsWith(`${name}=`));
    if (index >= 0) {
      if (lines[index].slice(name.length + 1).trim() !== '') {
        throw new Error(`${name} already has a value in backend/.env; refusing to overwrite it.`);
      }
      lines[index] = `${name}=${secret}`;
    } else {
      if (lines.length && lines[lines.length - 1] === '') lines.pop();
      lines.push(`${name}=${secret}`, '');
    }
  }
  const tmp = `${ENV_FILE}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, lines.join('\n'), { mode: 0o600 });
  fs.renameSync(tmp, ENV_FILE);
  for (const [name, secret] of Object.entries(secrets)) {
    process.env[name] = secret;
    env[name] = secret;
  }
  return Object.keys(secrets);
}

module.exports = { ENV_FILE, readFleet, writeFleet, updateJuror, addJuror, recordTx, writeSecretsToEnvFile };
