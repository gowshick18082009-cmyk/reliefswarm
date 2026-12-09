/**
 * Optional Gemini "Agent Advisor" service with strict input validation,
 * rate limiting, 5s timeout, and deterministic rule-based fallback.
 */

export const MAX_ADVISOR_BODY_BYTES = 16 * 1024;
export const ADVISOR_TIMEOUT_MS = 5000;
const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';

function cleanText(raw, maxLen = 140) {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, maxLen);
}

/**
 * Validates and normalizes the /api/advise JSON payload.
 * @param {unknown} payload - Parsed request JSON.
 * @returns {{ valid: true, value: object } | { valid: false, error: string }} Validation result.
 */
export function validateAdvisorPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, error: 'Request body must be a JSON object.' };
  }
  if (!Array.isArray(payload.orders) || !Array.isArray(payload.hazards) || !Array.isArray(payload.logs)) {
    return { valid: false, error: 'Payload must include orders, hazards, and logs arrays.' };
  }

  const orders = payload.orders.slice(0, 15).map((o) => ({
    id: cleanText(o?.id, 30),
    item: cleanText(o?.item, 24),
    quantity: Number(o?.quantity) || 0,
    destinationZone: cleanText(o?.destinationZone, 24),
    vehicleId: cleanText(o?.vehicleId, 20),
    status: cleanText(o?.status, 20),
    path: Array.isArray(o?.path) ? o.path.slice(0, 8).map((z) => cleanText(z, 24)) : []
  }));

  const hazards = payload.hazards.slice(0, 10).map((h) => ({
    id: cleanText(h?.id, 24),
    name: cleanText(h?.name, 48),
    hazard: cleanText(h?.hazard, 16)
  }));

  const logs = payload.logs.slice(0, 15).map((l) => ({
    agent: cleanText(l?.agent, 28),
    action: cleanText(l?.action, 28),
    reason: cleanText(l?.reason, 160)
  }));

  return { valid: true, value: { orders, hazards, logs } };
}

/**
 * Generates a deterministic rule-based operational summary and next action.
 * Used automatically when GEMINI_API_KEY is absent or the external call fails/times out.
 * @param {{ orders: Array<object>, hazards: Array<object>, logs: Array<object> }} data - Validated state.
 * @returns {{ source: 'rules', summary: string, nextAction: string }} Rule-based advice.
 */
export function buildRuleBasedAdvice(data) {
  const enRoute = data.orders.filter((o) => o.status === 'en_route').length;
  const failed = data.orders.filter((o) => o.status === 'failed').length;
  const blockedZones = data.hazards.filter((h) => h.hazard === 'blocked').map((h) => h.id);
  const highZones = data.hazards.filter((h) => h.hazard === 'high').map((h) => h.id);

  const hazardNote =
    blockedZones.length > 0
      ? `Blocked zones: ${blockedZones.join(', ')}.`
      : highZones.length > 0
        ? `High-hazard zones: ${highZones.join(', ')}.`
        : 'All monitored zones are passable.';

  const summary = `${enRoute} active order(s) en route (${failed} failed). ${hazardNote}`;

  let nextAction = 'Monitor active corridors and advance simulation ticks to complete deliveries.';
  if (blockedZones.length > 0) {
    nextAction = `Keep heavy dispatch clear of ${blockedZones.join(', ')} and route via open highland corridors.`;
  } else if (failed > 0) {
    nextAction = 'Review failed orders in the Coordination Log and verify backup supplier stock.';
  } else if (highZones.length > 0) {
    nextAction = `Prioritize relief requests for ${highZones.join(', ')} while avoiding through-traffic penalties.`;
  }

  return { source: 'rules', summary, nextAction };
}

function buildGeminiPrompt(data) {
  return [
    'You are an emergency logistics advisor for a flood-hit district.',
    'Given this JSON snapshot of active orders, zone hazards, and recent agent logs,',
    'respond in JSON with exactly two short plain-text fields: "summary" (max 30 words) and "nextAction" (max 25 words).',
    JSON.stringify(data)
  ].join('\n');
}

function parseGeminiText(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return null;
  }
  const stripped = trimmed.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  try {
    const parsed = JSON.parse(stripped);
    const summary = cleanText(parsed.summary, 240);
    const nextAction = cleanText(parsed.nextAction, 200);
    if (summary && nextAction) {
      return { summary, nextAction };
    }
  } catch {
    const lines = trimmed.split(/\n+/).map((l) => cleanText(l, 220)).filter(Boolean);
    if (lines.length >= 1) {
      return {
        summary: lines[0],
        nextAction: lines[1] || 'Continue monitoring active deliveries and hazard alerts.'
      };
    }
  }
  return null;
}

/**
 * Calls the Gemini API with a strict timeout and falls back to rule-based advice on any failure.
 * @param {object} data - Validated advisor payload.
 * @param {object} [deps={}] - Optional dependencies ({ apiKey, fetchFn, timeoutMs }).
 * @returns {Promise<{ source: 'gemini' | 'rules', summary: string, nextAction: string }>} Advisor response.
 */
export async function getAdvisorResponse(data, deps = {}) {
  const apiKey = typeof deps.apiKey === 'string' ? deps.apiKey.trim() : (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return buildRuleBasedAdvice(data);
  }

  const fetchFn = deps.fetchFn || globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    return buildRuleBasedAdvice(data);
  }

  const timeoutMs = deps.timeoutMs ?? ADVISOR_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(GEMINI_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: buildGeminiPrompt(data) }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 160
        }
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      return buildRuleBasedAdvice(data);
    }

    const json = await response.json();
    const candidateText = json?.candidates?.[0]?.content?.parts?.[0]?.text;
    const parsed = parseGeminiText(candidateText);
    if (!parsed) {
      return buildRuleBasedAdvice(data);
    }

    return {
      source: 'gemini',
      summary: parsed.summary,
      nextAction: parsed.nextAction
    };
  } catch {
    return buildRuleBasedAdvice(data);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Creates a simple fixed-window in-memory rate limiter keyed by client IP.
 * @param {object} [options={}] - Limiter settings.
 * @param {number} [options.maxRequests=12] - Allowed requests per window.
 * @param {number} [options.windowMs=60000] - Window duration in milliseconds.
 * @returns {(key: string, now?: number) => boolean} True if request is allowed.
 */
export function createRateLimiter({ maxRequests = 12, windowMs = 60000 } = {}) {
  const buckets = new Map();
  return function allowRequest(key, now = Date.now()) {
    const id = key || 'local';
    const entry = buckets.get(id);
    if (!entry || now - entry.start >= windowMs) {
      buckets.set(id, { start: now, count: 1 });
      return true;
    }
    if (entry.count >= maxRequests) {
      return false;
    }
    entry.count += 1;
    return true;
  };
}
