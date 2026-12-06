/**
 * One LLM entry point for the whole backend: complete(), backed by a fallback chain of FREE providers.
 *
 *   default:          openrouter (OPENROUTER_MODEL, Nemotron :free) -> groq (GROQ_MODEL) -> gemini (GEMINI_MODEL)
 *   preferFast: true: groq -> openrouter -> gemini        (Court intake sits in the request path)
 *   preferProvider:   that provider first, then the chain above in order without it (a juror's own primary LLM)
 *
 * All three speak the OpenAI chat-completions shape (Groq natively, Gemini via its OpenAI-compatible endpoint),
 * so tools / tool_calls / response_format pass straight through.
 *
 * Rules (CLAUDE.md "LLMs: free tiers only"):
 *  - A provider whose key is empty is skipped and the skip is recorded in `attempts`.
 *  - HTTP 429 / 5xx / timeout: retried with small exponential backoff, then the next provider.
 *  - HTTP 401 / 403: the provider is dropped for the life of the process (bad key), next provider.
 *  - Any other failure (400, empty or malformed answer): next provider, no retry.
 *  - Every provider failed: throw LlmUnavailableError with the full `attempts` trail. Never a made-up answer.
 *  - Optional `deadlineMs` (a time budget for the whole call, in ms): once it has passed no further attempt
 *    starts, each HTTP call's timeout is capped to the time left, and LlmUnavailableError lists what was tried.
 *  - The answer always says which provider and model produced it, so callers can show it honestly, plus
 *    `preferred` (the preferProvider asked for, or null) and `fallback` (true when a provider other than the
 *    first one in this call's order answered).
 *  - Identical successful requests are served from an in-memory cache. Errors are never cached.
 */
const crypto = require('crypto');
const env = require('../config/env');

const MAX_RETRIES_PER_PROVIDER = 2; // retries after the first try, only for 429 / 5xx / timeout
const BASE_BACKOFF_MS = 600;
const MAX_RETRY_AFTER_MS = 5000;
const CACHE_TTL_MS = 30 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;

// Minimum spacing between calls to one provider, so a burst of juror calls stays under free-tier RPM limits.
const MIN_INTERVAL_MS = { openrouter: 3000, groq: 2000, gemini: 4000 };

class LlmUnavailableError extends Error {
  constructor(attempts) {
    const summary = attempts.map(a => `${a.provider}${a.model ? `(${a.model})` : ''}: ${a.error}`).join('; ');
    super(`Every free LLM provider failed. ${summary}`);
    this.name = 'LlmUnavailableError';
    this.code = 'llm_unavailable';
    this.attempts = attempts;
  }
}

function providerConfig(name) {
  switch (name) {
    case 'openrouter':
      return {
        name,
        url: env.OPENROUTER_API_URL,
        apiKey: env.OPENROUTER_API_KEY,
        keyEnv: 'OPENROUTER_API_KEY',
        model: env.OPENROUTER_MODEL,
        extraHeaders: { 'HTTP-Referer': 'https://github.com/R-Abinav/nyaya', 'X-Title': 'Nyaya Court' },
      };
    case 'groq':
      return { name, url: env.GROQ_API_URL, apiKey: env.GROQ_API_KEY, keyEnv: 'GROQ_API_KEY', model: env.GROQ_MODEL, extraHeaders: {} };
    case 'gemini':
      return { name, url: env.GEMINI_API_URL, apiKey: env.GEMINI_API_KEY, keyEnv: 'GEMINI_API_KEY', model: env.GEMINI_MODEL, extraHeaders: {} };
    default:
      throw new Error(`Unknown LLM provider ${name}`);
  }
}

const PROVIDERS = ['openrouter', 'groq', 'gemini'];

function providerOrder(preferFast, preferProvider) {
  const chain = preferFast ? ['groq', 'openrouter', 'gemini'] : [...PROVIDERS];
  if (!preferProvider) return chain;
  return [preferProvider, ...chain.filter(name => name !== preferProvider)];
}

/** Providers that answered 401/403 once: their key is wrong, so they stay out until the process restarts. */
const droppedProviders = new Map(); // name -> reason

// --- per-provider pacing ---------------------------------------------------------------------------------
const nextSlotAt = new Map();
async function waitForSlot(provider) {
  const now = Date.now();
  const slot = Math.max(now, nextSlotAt.get(provider) || 0);
  nextSlotAt.set(provider, slot + (MIN_INTERVAL_MS[provider] || 0));
  if (slot > now) await sleep(slot - now);
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// --- cache -------------------------------------------------------------------------------------------------
const cache = new Map(); // key -> { expiresAt, value }

function cacheKey(request) {
  return crypto.createHash('sha256').update(JSON.stringify(request)).digest('hex');
}

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (hit.expiresAt < Date.now()) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function cacheSet(key, value) {
  if (cache.size >= CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value);
  cache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value });
}

// --- request shaping ---------------------------------------------------------------------------------------

/**
 * Only standard OpenAI message fields, so a transcript started on one provider can continue on another.
 * keepGoogleExtras: Gemini's thinking models attach extra_content.google.thought_signature to each tool call and
 * reject the next turn with HTTP 400 "Function call is missing a thought_signature" if it is dropped; it is sent
 * back only to Gemini (other providers may reject the unknown field).
 */
function sanitizeMessages(messages, { keepGoogleExtras = false } = {}) {
  return messages.map(m => {
    const out = { role: m.role, content: m.content ?? (m.tool_calls ? null : '') };
    if (m.tool_calls && m.tool_calls.length) {
      out.tool_calls = m.tool_calls.map(tc => ({
        id: tc.id,
        type: 'function',
        function: { name: tc.function.name, arguments: typeof tc.function.arguments === 'string' ? tc.function.arguments : JSON.stringify(tc.function.arguments ?? {}) },
        ...(keepGoogleExtras && tc.extra_content ? { extra_content: tc.extra_content } : {}),
      }));
    }
    if (m.role === 'tool') out.tool_call_id = m.tool_call_id;
    if (m.name && m.role !== 'tool') out.name = m.name;
    return out;
  });
}

function buildBody({ model, messages, tools, maxTokens, temperature, jsonMode }) {
  const body = { model, messages };
  if (tools && tools.length) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }
  if (maxTokens) body.max_tokens = maxTokens;
  if (typeof temperature === 'number') body.temperature = temperature;
  if (jsonMode) body.response_format = { type: 'json_object' };
  return body;
}

function stripJsonFences(text) {
  const trimmed = String(text).trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1] : trimmed;
}

/** Turns a raw provider response into { message } or throws a descriptive, non-retryable error. */
function extractMessage(data, jsonMode) {
  if (data && data.error) {
    const err = new Error(`provider error: ${data.error.message || JSON.stringify(data.error).slice(0, 200)}`);
    const code = Number(data.error.code);
    if (code === 429 || code >= 500) err.retryable = true;
    throw err;
  }
  const raw = data && Array.isArray(data.choices) && data.choices[0] && data.choices[0].message;
  if (!raw) throw new Error('response had no choices');

  const toolCalls = Array.isArray(raw.tool_calls) && raw.tool_calls.length
    ? raw.tool_calls.map((tc, i) => ({
      id: tc.id || `call_${i}`,
      type: 'function',
      function: {
        name: tc.function && tc.function.name,
        arguments: typeof tc.function?.arguments === 'string' ? tc.function.arguments : JSON.stringify(tc.function?.arguments ?? {}),
      },
      // Gemini's thought signature: must go back to Gemini on the next turn (see sanitizeMessages).
      ...(tc.extra_content ? { extra_content: tc.extra_content } : {}),
    }))
    : undefined;
  let content = typeof raw.content === 'string' ? raw.content : null;

  if (!toolCalls && (!content || !content.trim())) throw new Error('response had neither content nor tool_calls');
  if (toolCalls && toolCalls.some(tc => !tc.function.name)) throw new Error('response had a tool call without a function name');

  if (jsonMode && !toolCalls) {
    content = stripJsonFences(content);
    try {
      JSON.parse(content);
    } catch {
      throw new Error('jsonMode requested but the response was not valid JSON');
    }
  }
  return { role: 'assistant', content, tool_calls: toolCalls };
}

async function callProviderOnce(provider, body, timeoutMs = env.LLM_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(provider.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
        'Content-Type': 'application/json',
        ...provider.extraHeaders,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      const text = (await response.text().catch(() => '')).slice(0, 300).replace(/\s+/g, ' ');
      const err = new Error(`HTTP ${response.status}${text ? `: ${text}` : ''}`);
      err.status = response.status;
      err.retryable = response.status === 429 || response.status >= 500;
      // Gemini answers a bad key with 400 INVALID_ARGUMENT "Please pass a valid API key", not 401.
      err.auth = response.status === 401 || response.status === 403 || (response.status === 400 && /api key/i.test(text));
      const retryAfter = Number(response.headers.get('retry-after'));
      if (Number.isFinite(retryAfter) && retryAfter > 0) err.retryAfterMs = retryAfter * 1000;
      throw err;
    }
    return await response.json();
  } catch (error) {
    if (error.name === 'AbortError') {
      const err = new Error(`timeout after ${timeoutMs} ms`);
      err.retryable = true;
      err.timeout = true;
      throw err;
    }
    if (error.status === undefined && error.retryable === undefined) error.retryable = true; // network failure
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {object} opts
 * @param {'openrouter'|'groq'|'gemini'} [opts.preferProvider] try this provider first, then the rest of the chain.
 * @returns {Promise<{ message: { content: string|null, tool_calls?: Array }, provider: 'openrouter'|'groq'|'gemini',
 *   model: string, preferred: string|null, fallback: boolean, attempts: Array<{ provider, model, error }>, cached?: boolean }>}
 * @throws {LlmUnavailableError}
 */
async function complete({ messages, tools, preferFast = false, preferProvider, maxTokens, temperature, jsonMode = false, deadlineMs } = {}) {
  if (!Array.isArray(messages) || messages.length === 0) throw new TypeError('complete() needs a non-empty messages array');
  if (preferProvider != null && !PROVIDERS.includes(preferProvider)) throw new TypeError(`complete() preferProvider must be one of ${PROVIDERS.join(', ')}, got ${preferProvider}`);
  const preferred = preferProvider || null;
  const order = providerOrder(preferFast, preferred);
  if (deadlineMs !== undefined && !(Number.isFinite(deadlineMs) && deadlineMs > 0)) throw new TypeError('complete() deadlineMs must be a positive number of milliseconds');
  const stopAt = deadlineMs !== undefined ? Date.now() + deadlineMs : null;
  const timeLeft = () => (stopAt === null ? Infinity : stopAt - Date.now());
  const deadlineError = () => `deadline of ${deadlineMs} ms passed; no further attempts`;

  const cleanMessages = sanitizeMessages(messages);
  // The provider order is part of the key, so a cached answer never misreports which provider was preferred.
  const key = cacheKey({ messages: cleanMessages, tools: tools || null, maxTokens: maxTokens || null, temperature: temperature ?? null, jsonMode, order });
  const cached = cacheGet(key);
  if (cached) return { ...cached, message: { ...cached.message }, cached: true };

  const attempts = [];
  let deadlineHit = false;
  for (const name of order) {
    if (deadlineHit) break;
    const provider = providerConfig(name);
    if (!provider.apiKey) {
      attempts.push({ provider: name, model: provider.model, error: `skipped: ${provider.keyEnv} is not set` });
      continue;
    }
    if (droppedProviders.has(name)) {
      attempts.push({ provider: name, model: provider.model, error: `skipped: ${droppedProviders.get(name)}` });
      continue;
    }

    const providerMessages = name === 'gemini' ? sanitizeMessages(messages, { keepGoogleExtras: true }) : cleanMessages;
    const body = buildBody({ model: provider.model, messages: providerMessages, tools, maxTokens, temperature, jsonMode });
    for (let attempt = 0; attempt <= MAX_RETRIES_PER_PROVIDER; attempt++) {
      if (timeLeft() <= 0) {
        attempts.push({ provider: name, model: provider.model, error: deadlineError() });
        deadlineHit = true;
        break;
      }
      try {
        await waitForSlot(name);
        if (timeLeft() <= 0) {
          attempts.push({ provider: name, model: provider.model, error: deadlineError() });
          deadlineHit = true;
          break;
        }
        const data = await callProviderOnce(provider, body, Math.min(env.LLM_TIMEOUT_MS, Math.max(1, Math.floor(timeLeft()))));
        const message = extractMessage(data, jsonMode);
        const result = { message, provider: name, model: data.model || provider.model, preferred, fallback: name !== order[0], attempts };
        cacheSet(key, { message, provider: result.provider, model: result.model, preferred, fallback: result.fallback, attempts: [...attempts] });
        return result;
      } catch (error) {
        attempts.push({ provider: name, model: provider.model, error: error.message });
        if (error.auth) {
          droppedProviders.set(name, `dropped after ${error.message.split(':')[0]} (check ${provider.keyEnv}); restart to retry`);
          break;
        }
        if (!error.retryable || attempt === MAX_RETRIES_PER_PROVIDER) break;
        // A timeout already cost a full LLM_TIMEOUT_MS; retrying the same overloaded provider would cost that again
        // (≈75 s for three tries). Move on to the next provider instead; 429/5xx still get their short backoff retries.
        if (error.timeout) break;
        // A daily/free quota 429 ("free-models-per-day", Gemini "exceeded your current quota") won't clear in seconds.
        if (error.status === 429 && /per-day|quota/i.test(error.message)) break;
        const backoff = Math.min(error.retryAfterMs || BASE_BACKOFF_MS * 2 ** attempt, MAX_RETRY_AFTER_MS);
        if (backoff >= timeLeft()) break; // the retry could not start before the deadline; try the next provider
        await sleep(backoff);
      }
    }
  }
  throw new LlmUnavailableError(attempts);
}

/** Which providers are configured, for /health and the UI. Never exposes key values. */
function providerStatus() {
  return PROVIDERS.map(name => {
    const p = providerConfig(name);
    return { provider: name, model: p.model, configured: Boolean(p.apiKey), dropped: droppedProviders.get(name) || null };
  });
}

module.exports = { complete, LlmUnavailableError, providerStatus, PROVIDERS };
