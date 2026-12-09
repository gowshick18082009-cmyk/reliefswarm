import {
  MAX_ADVISOR_BODY_BYTES,
  createRateLimiter,
  getAdvisorResponse,
  validateAdvisorPayload
} from '../../src/advisor/advisorService.js';

const allowAdviseRequest = createRateLimiter({ maxRequests: 12, windowMs: 60000 });

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

/**
 * Netlify Function handler for POST /api/advise.
 * @param {Request} req - Incoming Web Fetch Request.
 * @param {object} [context={}] - Netlify invocation context.
 * @returns {Promise<Response>} JSON response.
 */
export default async function handler(req, context = {}) {
  if (req.method !== 'POST') {
    return jsonResponse(405, { error: 'Method Not Allowed' });
  }

  const clientIp = context.ip || req.headers.get('x-nf-client-connection-ip') || 'netlify';
  if (!allowAdviseRequest(clientIp)) {
    return jsonResponse(429, { error: 'Rate limit exceeded. Please wait a moment.' });
  }

  let rawText;
  try {
    rawText = await req.text();
  } catch {
    return jsonResponse(400, { error: 'Unable to read request body.' });
  }

  if (new TextEncoder().encode(rawText).length > MAX_ADVISOR_BODY_BYTES) {
    return jsonResponse(413, { error: 'Payload too large.' });
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return jsonResponse(400, { error: 'Invalid JSON.' });
  }

  const validation = validateAdvisorPayload(parsed);
  if (!validation.valid) {
    return jsonResponse(400, { error: validation.error });
  }

  const advice = await getAdvisorResponse(validation.value);
  return jsonResponse(200, advice);
}
