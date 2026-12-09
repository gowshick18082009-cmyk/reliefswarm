import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import netlifyAdviseHandler from '../netlify/functions/advise.js';
import {
  createRateLimiter,
  getAdvisorResponse,
  validateAdvisorPayload
} from '../src/advisor/advisorService.js';

const SAMPLE_PAYLOAD = {
  orders: [
    {
      id: 'ORD-1',
      item: 'water',
      quantity: 60,
      destinationZone: 'ZONE_F',
      vehicleId: 'V2',
      status: 'en_route',
      path: ['ZONE_D', 'ZONE_F']
    }
  ],
  hazards: [
    { id: 'ZONE_B', name: 'Zone B — Riverbend', hazard: 'high' },
    { id: 'ZONE_C', name: 'Zone C — Lowland Ward', hazard: 'blocked' }
  ],
  logs: [
    { agent: 'RouteAgent', action: 'ROUTE_UPDATED', reason: 'ORD-3 re-routed around Zone B' }
  ]
};

describe('Gemini Agent Advisor', () => {
  it('returns Gemini advice when API key is set and mocked fetch succeeds', async () => {
    let capturedHeaders = null;
    const mockFetch = async (_url, opts) => {
      capturedHeaders = opts.headers;
      return {
        ok: true,
        async json() {
          return {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        summary: 'Zone C is blocked and Zone B is high risk; 1 water order is en route.',
                        nextAction: 'Keep convoys on East Perimeter Hwy and monitor Zone B gauge.'
                      })
                    }
                  ]
                }
              }
            ]
          };
        }
      };
    };

    const res = await getAdvisorResponse(SAMPLE_PAYLOAD, {
      apiKey: 'fake-test-key-123',
      fetchFn: mockFetch
    });

    assert.equal(res.source, 'gemini');
    assert.match(res.summary, /Zone C is blocked/);
    assert.match(res.nextAction, /East Perimeter Hwy/);
    assert.equal(capturedHeaders['x-goog-api-key'], 'fake-test-key-123');
    assert.equal(JSON.stringify(res).includes('fake-test-key-123'), false);
  });

  it('falls back to rule-based advice when GEMINI_API_KEY is missing', async () => {
    let fetchCalled = false;
    const res = await getAdvisorResponse(SAMPLE_PAYLOAD, {
      apiKey: '',
      fetchFn: async () => {
        fetchCalled = true;
        return { ok: true };
      }
    });

    assert.equal(fetchCalled, false);
    assert.equal(res.source, 'rules');
    assert.match(res.summary, /Blocked zones: ZONE_C/);
    assert.match(res.nextAction, /ZONE_C/);
  });

  it('falls back to rule-based advice on request timeout', async () => {
    const slowFetch = (_url, opts) =>
      new Promise((_resolve, reject) => {
        opts.signal.addEventListener('abort', () => {
          reject(new Error('Aborted due to timeout'));
        });
      });

    const res = await getAdvisorResponse(SAMPLE_PAYLOAD, {
      apiKey: 'fake-test-key-123',
      fetchFn: slowFetch,
      timeoutMs: 25
    });

    assert.equal(res.source, 'rules');
    assert.ok(res.summary.length > 0);
    assert.ok(res.nextAction.length > 0);
  });

  it('validates payloads and enforces rate limiting', () => {
    assert.equal(validateAdvisorPayload(null).valid, false);
    assert.equal(validateAdvisorPayload([]).valid, false);
    assert.equal(validateAdvisorPayload({ orders: 'bad', hazards: [], logs: [] }).valid, false);
    assert.equal(validateAdvisorPayload(SAMPLE_PAYLOAD).valid, true);

    const allow = createRateLimiter({ maxRequests: 2, windowMs: 60000 });
    assert.equal(allow('127.0.0.1', 1000), true);
    assert.equal(allow('127.0.0.1', 1001), true);
    assert.equal(allow('127.0.0.1', 1002), false);
    assert.equal(allow('127.0.0.1', 62000), true);
  });

  it('handles Netlify Function POST, method check, invalid JSON, and oversized body', async () => {
    const getRes = await netlifyAdviseHandler(
      new Request('https://example.netlify.app/api/advise', { method: 'GET' }),
      { ip: '10.0.0.1' }
    );
    assert.equal(getRes.status, 405);

    const badJsonRes = await netlifyAdviseHandler(
      new Request('https://example.netlify.app/api/advise', {
        method: 'POST',
        body: '{not-json'
      }),
      { ip: '10.0.0.2' }
    );
    assert.equal(badJsonRes.status, 400);

    const bigRes = await netlifyAdviseHandler(
      new Request('https://example.netlify.app/api/advise', {
        method: 'POST',
        body: 'x'.repeat(20000)
      }),
      { ip: '10.0.0.3' }
    );
    assert.equal(bigRes.status, 413);

    const okRes = await netlifyAdviseHandler(
      new Request('https://example.netlify.app/api/advise', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(SAMPLE_PAYLOAD)
      }),
      { ip: '10.0.0.4' }
    );
    assert.equal(okRes.status, 200);
    const data = await okRes.json();
    assert.equal(data.source, 'rules');
    assert.match(data.summary, /Blocked zones: ZONE_C/);
  });
});
