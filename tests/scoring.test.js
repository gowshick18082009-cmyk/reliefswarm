import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRequestPriority,
  getHazardPenalty,
  getMaxHazard,
  scoreSupplier,
  scoreVehicle
} from '../src/logic/scoring.js';

describe('Scoring logic', () => {
  it('returns expected hazard penalties and max hazard precedence', () => {
    assert.equal(getHazardPenalty('low'), 0);
    assert.equal(getHazardPenalty('medium'), 8);
    assert.equal(getHazardPenalty('high'), 25);
    assert.equal(getHazardPenalty('blocked'), Infinity);
    assert.equal(getMaxHazard('low', 'high'), 'high');
    assert.equal(getMaxHazard('medium', 'blocked'), 'blocked');
  });

  it('computes request priority from urgency, people affected, wait time, and destination hazard', () => {
    const lowPri = computeRequestPriority(
      { urgency: 2, peopleAffected: 20, waitingMinutes: 0 },
      'low'
    );
    const highPri = computeRequestPriority(
      { urgency: 5, peopleAffected: 300, waitingMinutes: 10 },
      'high'
    );
    assert.ok(highPri > lowPri);
    assert.equal(lowPri, 43);
    assert.equal(highPri, 170);
  });

  it('ranks suppliers by stock match, reliability, and route cost', () => {
    const fullMatch = scoreSupplier({
      available: 100,
      needed: 50,
      reliability: 0.95,
      routeCostToDest: 12
    });
    const partialMatch = scoreSupplier({
      available: 20,
      needed: 50,
      reliability: 0.95,
      routeCostToDest: 12
    });
    assert.ok(fullMatch > partialMatch);
  });

  it('prefers right-sized nearby vehicles with healthy fuel', () => {
    const rightSized = scoreVehicle({
      capacity: 50,
      neededLoad: 40,
      routeCostToSupplier: 5,
      fuel: 90,
      maxFuel: 100
    });
    const oversizedFar = scoreVehicle({
      capacity: 120,
      neededLoad: 40,
      routeCostToSupplier: 25,
      fuel: 40,
      maxFuel: 100
    });
    assert.ok(rightSized > oversizedFar);
  });
});
