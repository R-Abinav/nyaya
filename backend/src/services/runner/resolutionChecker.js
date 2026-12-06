/**
 * The public resolution checker, ported 1:1 to CommonJS from
 * packages/contracts/script/resolver/resolutionChecker.ts (which stays the reference and keeps working).
 * Same case types, same single upstream per fact, same ruling rules. It determines the truth only; it never
 * touches a chain or a wallet.
 *
 * Trust boundary (.claude/rules/agent.md): this is the operator's checker, not a juror. It reads public sources
 * through evidenceService.js's raw data calls (no x402, no juror code) and nothing in the juror agent or the
 * evidence gateway imports this module.
 *
 * The case's parameters come from chain data alone: the on-chain question ends with " [params:<json>]"
 * (docs/API-COURT.md), so anyone can re-run this against the CaseOpened event.
 */
const { executeEvidenceTool } = require('../evidenceService');

/** Mirrors NyayaResolver.Ruling exactly (None=0, No=1, Yes=2). The checker's own copy. Never reorder. */
const Ruling = Object.freeze({ None: 0, No: 1, Yes: 2 });

const SUPPORTED_CASE_TYPES = ['rocket-launch', 'flight-delay', 'github-stars'];

/** Splits an on-chain question into its text and the checker params, or params=null if there is no suffix. */
function parseQuestionParams(question) {
  const m = String(question).match(/ \[params:(\{.*\})\]$/);
  if (!m) return { text: question, params: null };
  try {
    return { text: question.slice(0, m.index), params: JSON.parse(m[1]) };
  } catch {
    return { text: question, params: null };
  }
}

/** Checks the params carry exactly what determineOutcome needs for this case type (same names as the TS CLI). */
function validateParams(caseType, params) {
  if (!params || typeof params !== 'object') throw new Error('no [params:<json>] suffix on the on-chain question; the outcome cannot be re-checked from chain data alone');
  switch (caseType) {
    case 'rocket-launch':
      if (!params.launchId) throw new Error('rocket-launch params need launchId');
      return { launchId: String(params.launchId) };
    case 'flight-delay':
      if (!params.icao24) throw new Error('flight-delay params need icao24');
      return { icao24: String(params.icao24) };
    case 'github-stars': {
      const threshold = Number(params.threshold);
      if (!params.owner || !params.repo || !Number.isFinite(threshold)) throw new Error('github-stars params need owner, repo and a numeric threshold');
      return { owner: String(params.owner), repo: String(params.repo), threshold };
    }
    default:
      throw new Error(`Unknown case type: ${caseType}. The checker supports ${SUPPORTED_CASE_TYPES.join(', ')}.`);
  }
}

function assertSourcesAgree(sources, extractComparable) {
  if (sources.length < 2) return;
  const [first, ...rest] = sources;
  const firstValue = extractComparable(first.data);
  for (const source of rest) {
    const value = extractComparable(source.data);
    if (JSON.stringify(value) !== JSON.stringify(firstValue)) {
      throw new Error(
        `Sources disagree on the same fact: ${first.name} says ${JSON.stringify(firstValue)}, ` +
          `${source.name} says ${JSON.stringify(value)}. Refusing to silently pick one.`,
      );
    }
  }
}

/**
 * Launch Library 2 launch statuses, checked live on 2026-12-06 against both
 * https://ll.thespacedevs.com/2.2.0/config/launchstatus/ and https://ll.thespacedevs.com/2.3.0/config/launch_statuses/
 * (a launch's `status` is `{ id, name, abbrev }`; evidenceService.getLaunchStatus returns name as `status` and
 * abbrev as `statusAbbrev`):
 *   left the pad:     3 Success "Launch Successful", 4 Failure "Launch Failure", 6 In Flight "Launch in Flight",
 *                     7 Partial Failure "Launch was a Partial Failure", 9 Deployed "Payload Deployed" (2.3.0)
 *   has not left it:  1 Go "Go for Launch", 2 TBD "To Be Determined", 5 Hold "On Hold", 8 TBC "To Be Confirmed"
 * Compared on abbrev (the stable short code) with the full name as a fallback. A missing or unknown status throws,
 * so the case is cancelled rather than given an invented outcome.
 */
const LAUNCHED_ABBREVS = new Set(['Success', 'Failure', 'In Flight', 'Partial Failure', 'Deployed']);
const NOT_LAUNCHED_ABBREVS = new Set(['Go', 'TBD', 'Hold', 'TBC']);
const LAUNCHED_NAMES = new Set(['Launch Successful', 'Launch Failure', 'Launch in Flight', 'Launch was a Partial Failure', 'Payload Deployed']);
const NOT_LAUNCHED_NAMES = new Set(['Go for Launch', 'To Be Determined', 'On Hold', 'To Be Confirmed']);

/** true = left the pad, false = has not. Throws on a missing or unrecognised status. */
function launchHasLeftPad(status) {
  const abbrev = status && status.statusAbbrev != null ? String(status.statusAbbrev).trim() : '';
  const name = status && status.status != null ? String(status.status).trim() : '';
  if (!abbrev && !name) throw new Error('Launch Library 2 returned no status for this launch; refusing to infer an outcome');
  if (LAUNCHED_ABBREVS.has(abbrev)) return true;
  if (NOT_LAUNCHED_ABBREVS.has(abbrev)) return false;
  if (LAUNCHED_NAMES.has(name)) return true;
  if (NOT_LAUNCHED_NAMES.has(name)) return false;
  throw new Error(`Launch Library 2 status "${name}" (abbrev "${abbrev}") is not a known launch status; refusing to infer an outcome`);
}

/** "Will launch <launchId> scrub?" Yes unless Launch Library 2 reports it actually left the pad. */
async function resolveRocketLaunch(params) {
  const status = await executeEvidenceTool('get_launch_status', { launchId: params.launchId });
  const launched = launchHasLeftPad(status);
  const scrubbed = !launched;
  return {
    ruling: scrubbed ? Ruling.Yes : Ruling.No,
    rawEvidence: { launchId: params.launchId, status },
    sources: [{ name: 'Launch Library 2', url: `https://ll.thespacedevs.com/2.2.0/launch/${params.launchId}`, data: status }],
    singleSourced: true,
    singleSourceNote:
      'Launch Library 2 is the only launch-status source wired in evidenceService.js. get_launch_pad_history ' +
      'measures a different fact (historical pad base-rate), not this launch\'s own outcome, so it is not a ' +
      'second source for this fact.',
  };
}

/** "Will flight <icao24> still be on the ground at resolution time?" A ground/airborne snapshot from OpenSky. */
async function resolveFlightDelay(params) {
  const state = await executeEvidenceTool('get_flight_status', { icao24: params.icao24 });
  // Not in OpenSky's live snapshot proves nothing (anonymous /states/all lists only aircraft transmitting now),
  // and a missing on_ground flag is no reading at all. Either one throws, so the case is cancelled instead of
  // being given an invented Yes (same stance as court/intake.js's flight-delay validation).
  if (state.found !== true) throw new Error(`OpenSky has no live state for ${params.icao24}; the ground/airborne fact cannot be observed, refusing to infer an outcome`);
  if (typeof state.onGround !== 'boolean') throw new Error(`OpenSky returned no on_ground flag for ${params.icao24}; refusing to infer an outcome`);
  const stillOnGround = state.onGround === true;
  return {
    ruling: stillOnGround ? Ruling.Yes : Ruling.No,
    rawEvidence: { icao24: params.icao24, state },
    sources: [{ name: 'OpenSky Network', url: `https://opensky-network.org/api/states/all?icao24=${params.icao24}`, data: state }],
    singleSourced: true,
    singleSourceNote:
      'OpenSky\'s live ADS-B snapshot is the only flight-position source wired in evidenceService.js. ' +
      'get_weather (Open-Meteo) measures ambient conditions, a different fact, not a second measurement of ' +
      'flight status, so it is not a second source for this fact. No flight-schedule source is wired at all, ' +
      'so a schedule-vs-actual delay computation is not possible today — only a ground/airborne snapshot is.',
  };
}

/** "Will <owner>/<repo> have at least <threshold> stars?" GitHub's own REST API star count. */
async function resolveGithubStars(params) {
  const repoData = await executeEvidenceTool('get_repo_stars', { owner: params.owner, repo: params.repo });
  const stars = Number(repoData.stars);
  const met = stars >= params.threshold;
  return {
    ruling: met ? Ruling.Yes : Ruling.No,
    rawEvidence: { owner: params.owner, repo: params.repo, threshold: params.threshold, repoData },
    sources: [{ name: 'GitHub REST API', url: `https://api.github.com/repos/${params.owner}/${params.repo}`, data: repoData }],
    singleSourced: true,
    singleSourceNote:
      'GitHub\'s REST API is the sole authoritative source for its own star count. get_repo_activity measures ' +
      'commit participation, a different fact, not a second measurement of stars, so it is not a second ' +
      'source for this fact.',
  };
}

async function determineOutcome(caseType, params) {
  let result;
  switch (caseType) {
    case 'rocket-launch':
      result = await resolveRocketLaunch(params);
      break;
    case 'flight-delay':
      result = await resolveFlightDelay(params);
      break;
    case 'github-stars':
      result = await resolveGithubStars(params);
      break;
    default:
      throw new Error(`Unknown case type: ${String(caseType)}`);
  }
  assertSourcesAgree(result.sources, data => data);
  return result;
}

/** Re-checks a case from its CaseOpened data alone: caseType + the question's [params:] suffix. */
async function determineOutcomeFromChain({ caseType, question }) {
  const { params: raw } = parseQuestionParams(question);
  const params = validateParams(caseType, raw);
  const outcome = await determineOutcome(caseType, params);
  return { params, ...outcome };
}

module.exports = { Ruling, SUPPORTED_CASE_TYPES, launchHasLeftPad, parseQuestionParams, validateParams, determineOutcome, determineOutcomeFromChain };
