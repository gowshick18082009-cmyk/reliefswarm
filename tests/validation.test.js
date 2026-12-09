import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeText, validateReliefRequest } from '../src/logic/validation.js';

const ZONES = ['ZONE_A', 'ZONE_B', 'ZONE_C'];

describe('Validation', () => {
  it('sanitizes unsafe characters and trims whitespace', () => {
    assert.equal(sanitizeText('  <script>alert(1)</script>\u0000  '), 'scriptalert(1)/script');
    assert.equal(sanitizeText(null), '');
  });

  it('accepts a valid relief request and normalizes item name', () => {
    const res = validateReliefRequest(
      {
        location: 'ZONE_B',
        item: 'WATER',
        quantity: 40,
        urgency: 5,
        peopleAffected: 120,
        note: '  Urgent <camp> need  '
      },
      ZONES
    );

    assert.equal(res.valid, true);
    assert.equal(res.value.item, 'water');
    assert.equal(res.value.waitingMinutes, 0);
    assert.equal(res.value.note, 'Urgent camp need');
  });

  it('rejects empty, non-object, unknown zone, invalid item, and out-of-range numbers', () => {
    assert.equal(validateReliefRequest(null, ZONES).valid, false);
    assert.equal(validateReliefRequest([], ZONES).valid, false);

    const bad = validateReliefRequest(
      {
        location: 'ZONE_UNKNOWN',
        item: 'gold',
        quantity: 0,
        urgency: 9,
        peopleAffected: -3,
        waitingMinutes: -1
      },
      ZONES
    );
    assert.equal(bad.valid, false);
    assert.equal(bad.errors.length, 6);
  });
});
