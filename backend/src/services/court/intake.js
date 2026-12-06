/**
 * Court intake: screen a free-text question and normalise it into a case the public resolution checker
 * (packages/contracts/script/resolver/resolutionChecker.ts, determineOutcome) can re-check from public data.
 *
 * Supported case types are exactly the checker's:
 *   rocket-launch  { launchId }               Launch Library 2 status
 *   flight-delay   { icao24 }                 OpenSky live state at resolution time
 *   github-stars   { owner, repo, threshold } GitHub REST stargazers_count at resolution time
 *
 * Order: cheap deterministic rejections first (coin flips, price moves, opinions), then the fastest free LLM
 * (complete({ preferFast, jsonMode })) to classify and extract params, then strict validation of what the LLM
 * returned, including a live existence check against the upstream the checker will use.
 * The on-chain question ends with " [params:<json>]" so anyone can re-run the checker from chain data alone.
 */
const env = require('../../config/env');
const { complete } = require('../llmService');

const CASE_TYPES = ['rocket-launch', 'flight-delay', 'github-stars'];
const LOOKUP_TTL_MS = 10 * 60 * 1000;
const GITHUB_LOOKUP_TTL_MS = 2 * 60 * 1000; // star counts move; keep the "already met?" check fresh
const INTAKE_LLM_DEADLINE_MS = 20_000; // intake sits in the request path: give up on the LLM chain after 20 s
const RESOLUTION_BUFFER_AFTER_WINDOW_SEC = 15 * 60;

class IntakeRejection extends Error {
  constructor(reason, llm = null) {
    super(reason);
    this.name = 'IntakeRejection';
    this.reason = reason;
    this.llm = llm;
  }
}

class UpstreamUnavailableError extends Error {
  constructor(source, message) {
    super(`${source} is unavailable: ${message}`);
    this.name = 'UpstreamUnavailableError';
    this.code = 'upstream_unavailable';
    this.source = source;
  }
}

// --- deterministic pre-checks ------------------------------------------------------------------------------
const PRE_CHECKS = [
  {
    pattern: /\b(coin ?flips?|flip(ping)? a coin|heads or tails|roll(ing)? (a |the )?(die|dice)|random number|lottery|raffle)\b/i,
    reason: 'Coin flips and other random draws cannot be researched, so jurors cannot add anything. Nyaya only takes questions whose outcome a public script can check.',
  },
  {
    pattern: /(\$\s?\d|\bprices?\b|\bgo(es|ing)? (up|down)\b|\bpump(s|ing)?\b|\bdump(s|ing)?\b|\bto the moon\b|\bmarket ?cap\b|\ball[- ]time high\b|\bATH\b|\bbullish\b|\bbearish\b|\bflip(pens|pening)?\b.*\b(btc|eth|bitcoin|ethereum)\b)/i,
    reason: 'Price-movement questions are outcome bets, which Nyaya does not take. You invest in the judges, not the outcomes.',
  },
  {
    pattern: /\b(best|worst|better than|worse than|should (i|we|you)|do you think|in your opinion|is it (good|bad|worth)|favou?rite|overrated|underrated|deserves?|most beautiful)\b/i,
    reason: 'Opinion questions have no reproducible answer. Ask about a launch, a flight, or a GitHub star count that public data settles.',
  },
];

function preScreen(question) {
  for (const check of PRE_CHECKS) {
    if (check.pattern.test(question)) return check.reason;
  }
  return null;
}

// --- upstream existence checks (cached) ----------------------------------------------------------------------
const lookupCache = new Map();
async function cachedLookup(key, fn, ttlMs = LOOKUP_TTL_MS) {
  const hit = lookupCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value;
  const value = await fn();
  lookupCache.set(key, { expiresAt: Date.now() + ttlMs, value });
  return value;
}

async function lookupGithubRepo(owner, repo) {
  return cachedLookup(`gh:${owner.toLowerCase()}/${repo.toLowerCase()}`, async () => {
    const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'nyaya-court' };
    if (env.GITHUB_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;
    let response;
    try {
      response = await fetch(`${env.GITHUB_API_URL}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, { headers });
    } catch (error) {
      throw new UpstreamUnavailableError('GitHub API', error.message);
    }
    if (response.status === 404) return { exists: false };
    if (!response.ok) throw new UpstreamUnavailableError('GitHub API', `HTTP ${response.status}`);
    const body = await response.json();
    return {
      exists: true,
      fullName: body.full_name,
      private: body.private,
      archived: body.archived,
      stars: Number.isInteger(body.stargazers_count) ? body.stargazers_count : null,
      fetchedAt: new Date().toISOString(),
    };
  }, GITHUB_LOOKUP_TTL_MS);
}

async function lookupLaunch(launchId) {
  return cachedLookup(`ll2:${launchId}`, async () => {
    let response;
    try {
      response = await fetch(`${env.LAUNCH_LIBRARY_API_URL}/launch/${encodeURIComponent(launchId)}/?mode=list`);
    } catch (error) {
      throw new UpstreamUnavailableError('Launch Library 2', error.message);
    }
    if (response.status === 404) return { exists: false };
    if (!response.ok) throw new UpstreamUnavailableError('Launch Library 2', `HTTP ${response.status}`);
    const body = await response.json();
    return {
      exists: true,
      name: body.name,
      net: body.net,
      windowEnd: body.window_end || body.net,
      status: body.status ? (body.status.name || body.status.abbrev || null) : null,
      statusAbbrev: body.status && body.status.abbrev ? body.status.abbrev : null,
      statusId: body.status && Number.isInteger(body.status.id) ? body.status.id : null,
    };
  });
}

// --- LLM classification ----------------------------------------------------------------------------------------
const SYSTEM_PROMPT = [
  'You screen questions for Nyaya, a court of AI jurors. Accept ONLY questions that fit one of these case types,',
  'and extract the parameters a public script needs to check the outcome:',
  '- "rocket-launch": will a specific Launch Library 2 launch scrub? params {"launchId": "<LL2 launch UUID from the question>"}',
  '- "flight-delay": will a specific aircraft still be on the ground at resolution time? params {"icao24": "<6 hex chars>"}',
  '- "github-stars": will a GitHub repo have at least N stars? params {"owner": "...", "repo": "...", "threshold": <integer>}',
  'Reject opinions, price or market moves, coin flips, and anything else (including general news) with a short reason.',
  'Never invent identifiers: if the launch UUID, icao24 or repo is not in the question, reject and say what is missing.',
  'Reply with JSON only: {"accept": true|false, "reason": "...", "caseType": "..."|null, "params": {...}|null}',
].join('\n');

async function classify(question) {
  const result = await complete({
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: question },
    ],
    preferFast: true,
    deadlineMs: INTAKE_LLM_DEADLINE_MS,
    jsonMode: true,
    temperature: 0,
    maxTokens: 400,
  });
  const llm = { provider: result.provider, model: result.model };
  let parsed;
  try {
    parsed = JSON.parse(result.message.content);
  } catch {
    throw new IntakeRejection('The screening model returned malformed JSON; the question was not accepted.', llm);
  }
  return { parsed, llm, attempts: result.attempts };
}

// --- strict validation per type --------------------------------------------------------------------------------
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GH_NAME_RE = /^[A-Za-z0-9_.-]{1,100}$/;
const ICAO24_RE = /^[0-9a-f]{6}$/i;
// Launch Library 2 statuses that already decide "will it scrub (fail to lift off in its window)?": the launch
// has left the pad, so the answer is already No. Checked live on 2026-12-06 against
// https://ll.thespacedevs.com/2.2.0/config/launchstatus/ and .../2.3.0/config/launch_statuses/ ({ id, name, abbrev }):
// 3 Success "Launch Successful", 4 Failure "Launch Failure", 6 In Flight "Launch in Flight",
// 7 Partial Failure "Launch was a Partial Failure", 9 Deployed "Payload Deployed". Compared on the numeric id, then
// abbrev, then name (same sets as runner/resolutionChecker.js launchHasLeftPad).
const FINAL_LAUNCH_STATUS_IDS = new Set([3, 4, 6, 7, 9]);
const FINAL_LAUNCH_ABBREVS = new Set(['Success', 'Failure', 'In Flight', 'Partial Failure', 'Deployed']);
const FINAL_LAUNCH_NAMES = new Set(['Launch Successful', 'Launch Failure', 'Launch in Flight', 'Launch was a Partial Failure', 'Payload Deployed']);

function launchAlreadyDecided(launch) {
  if (launch.statusId != null) return FINAL_LAUNCH_STATUS_IDS.has(launch.statusId);
  if (launch.statusAbbrev) return FINAL_LAUNCH_ABBREVS.has(launch.statusAbbrev);
  return FINAL_LAUNCH_NAMES.has(launch.status);
}

async function validate(caseType, params, question, nowSec) {
  if (!CASE_TYPES.includes(caseType)) throw new IntakeRejection(`Unsupported case type "${caseType}". Supported: ${CASE_TYPES.join(', ')}.`);
  if (!params || typeof params !== 'object') throw new IntakeRejection(`No parameters extracted for ${caseType}.`);

  if (caseType === 'github-stars') {
    const owner = String(params.owner || '').trim();
    const repo = String(params.repo || '').trim();
    const threshold = Number(params.threshold);
    if (!GH_NAME_RE.test(owner) || !GH_NAME_RE.test(repo)) throw new IntakeRejection('github-stars needs a valid owner and repo name.');
    if (!Number.isInteger(threshold) || threshold <= 0 || threshold > 1e9) throw new IntakeRejection('github-stars needs a positive integer star threshold.');
    // The model must not have invented the repo: both parts have to appear in the question text.
    const q = question.toLowerCase();
    if (!q.includes(owner.toLowerCase()) || !q.includes(repo.toLowerCase())) {
      throw new IntakeRejection(`The repo ${owner}/${repo} does not appear in the question; name it as owner/repo.`);
    }
    const repoInfo = await lookupGithubRepo(owner, repo);
    if (!repoInfo.exists || repoInfo.private) throw new IntakeRejection(`GitHub has no public repository ${owner}/${repo}.`);
    if (repoInfo.stars === null) throw new UpstreamUnavailableError('GitHub API', `no stargazers_count for ${repoInfo.fullName}`);
    if (repoInfo.stars >= threshold) {
      throw new IntakeRejection(
        `${repoInfo.fullName} already has ${repoInfo.stars} stars (GitHub API, read ${repoInfo.fetchedAt}), at or above ${threshold}; the outcome is already decided. Ask about a higher threshold.`,
      );
    }
    const [canonOwner, canonRepo] = repoInfo.fullName.split('/');
    return {
      params: { owner: canonOwner, repo: canonRepo, threshold },
      text: `Will ${repoInfo.fullName} have at least ${threshold} GitHub stars at resolution time?`,
      resolutionSource: `GitHub REST API stargazers_count: https://api.github.com/repos/${repoInfo.fullName}`,
      minResolutionSec: null,
    };
  }

  if (caseType === 'flight-delay') {
    const icao24 = String(params.icao24 || '').trim().toLowerCase();
    if (!ICAO24_RE.test(icao24)) throw new IntakeRejection('flight-delay needs a 6-character hex ICAO24 aircraft address.');
    if (!question.toLowerCase().includes(icao24)) throw new IntakeRejection(`The ICAO24 address ${icao24} does not appear in the question.`);
    // No upstream existence check here, deliberately: OpenSky's aircraft metadata endpoint
    // (/api/metadata/aircraft/icao/<icao24>) answers 410 Gone, and the anonymous /api/states/all only lists
    // aircraft transmitting right now, so "not seen" proves nothing about whether the address exists.
    return {
      params: { icao24 },
      text: `Will the aircraft with ICAO24 address ${icao24} still be on the ground at resolution time?`,
      resolutionSource: `OpenSky Network live state: https://opensky-network.org/api/states/all?icao24=${icao24}`,
      minResolutionSec: null,
    };
  }

  // rocket-launch
  const launchId = String(params.launchId || '').trim().toLowerCase();
  if (!UUID_RE.test(launchId)) throw new IntakeRejection('rocket-launch needs a Launch Library 2 launch UUID.');
  if (!question.toLowerCase().includes(launchId)) throw new IntakeRejection(`The launch id ${launchId} does not appear in the question.`);
  const launch = await lookupLaunch(launchId);
  if (!launch.exists) throw new IntakeRejection(`Launch Library 2 has no launch ${launchId}.`);
  if (!launch.status && !launch.statusAbbrev && launch.statusId == null) {
    throw new IntakeRejection(`Launch Library 2 reports no status for launch ${launchId}; its outcome could not be re-checked.`);
  }
  if (launchAlreadyDecided(launch)) {
    throw new IntakeRejection(`Launch ${launchId} already has a final status (${launch.status}); there is nothing left to judge.`);
  }
  const windowEndSec = Math.floor(Date.parse(launch.windowEnd) / 1000);
  if (!Number.isFinite(windowEndSec)) throw new IntakeRejection(`Launch ${launchId} has no scheduled window in Launch Library 2.`);
  const minResolutionSec = windowEndSec + RESOLUTION_BUFFER_AFTER_WINDOW_SEC;
  if (minResolutionSec - nowSec > env.COURT_MAX_HORIZON_SEC) {
    throw new IntakeRejection(`Launch ${launchId}'s window closes too far out (${launch.windowEnd}); the Court takes launches within ${Math.round(env.COURT_MAX_HORIZON_SEC / 3600)} hours.`);
  }
  return {
    params: { launchId },
    text: `Will Launch Library 2 launch ${launchId} (${launch.name}) scrub, failing to lift off within its scheduled window ending ${launch.windowEnd}?`,
    resolutionSource: `Launch Library 2 launch status: https://ll.thespacedevs.com/2.2.0/launch/${launchId}/`,
    minResolutionSec,
  };
}

/** Schedule that satisfies NyayaResolver._open: commitDeadline > now and resolutionTime > commitDeadline. */
function buildSchedule(nowSec, minResolutionSec) {
  const commitDeadline = nowSec + env.COURT_COMMIT_WINDOW_SEC;
  const resolutionTime = Math.max(commitDeadline + env.COURT_RESOLUTION_DELAY_SEC, minResolutionSec || 0);
  return { commitDeadline, resolutionTime };
}

function onChainQuestion(text, params) {
  return `${text} [params:${JSON.stringify(params)}]`;
}

/**
 * @returns {Promise<{ caseType, question, onChainQuestion, params, resolutionSource, commitDeadline, resolutionTime,
 *   minResolutionSec, llm }>}
 * @throws IntakeRejection (-> 422), LlmUnavailableError (-> 503), UpstreamUnavailableError (-> 503)
 */
async function screenQuestion(rawQuestion) {
  const question = typeof rawQuestion === 'string' ? rawQuestion.trim().replace(/\s+/g, ' ') : '';
  if (question.length < 10) throw new IntakeRejection('Ask a full question (at least 10 characters).');
  if (question.length > 500) throw new IntakeRejection('Keep the question under 500 characters.');

  const preReason = preScreen(question);
  if (preReason) throw new IntakeRejection(preReason, null);

  const { parsed, llm } = await classify(question);
  if (!parsed || parsed.accept !== true) {
    const reason = parsed && typeof parsed.reason === 'string' && parsed.reason.trim()
      ? parsed.reason.trim().slice(0, 300)
      : 'The question does not fit a supported case type.';
    throw new IntakeRejection(reason, llm);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  let checked;
  try {
    checked = await validate(parsed.caseType, parsed.params, question, nowSec);
  } catch (error) {
    if (error instanceof IntakeRejection && !error.llm) error.llm = llm;
    throw error;
  }
  const schedule = buildSchedule(nowSec, checked.minResolutionSec);
  return {
    caseType: parsed.caseType,
    question: checked.text,
    onChainQuestion: onChainQuestion(checked.text, checked.params),
    params: checked.params,
    resolutionSource: checked.resolutionSource,
    commitDeadline: schedule.commitDeadline,
    resolutionTime: schedule.resolutionTime,
    minResolutionSec: checked.minResolutionSec,
    llm,
  };
}

module.exports = { screenQuestion, buildSchedule, preScreen, lookupGithubRepo, lookupLaunch, IntakeRejection, UpstreamUnavailableError, CASE_TYPES };
