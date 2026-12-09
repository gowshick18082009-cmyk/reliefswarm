import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { findSafestRoute } from '../src/logic/dijkstra.js';
import { createSeedData } from '../src/data/seedData.js';

describe('Risk-weighted Dijkstra routing', () => {
  it('avoids high-hazard zones when a safer low/medium alternative is cheaper', () => {
    const seed = createSeedData();
    const hazards = new Map(seed.zones.map((z) => [z.id, z.hazard]));
    // Raise ZONE_B to high so ZONE_A -> ZONE_D -> ZONE_E -> ZONE_F (11+8+9+8+8 = 44?)
    // Wait: let's verify path from ZONE_A to ZONE_E
    hazards.set('ZONE_B', 'high');

    const route = findSafestRoute({
      from: 'ZONE_A',
      to: 'ZONE_E',
      roads: seed.roads,
      zoneHazards: hazards
    });

    assert.ok(route);
    assert.equal(route.path.includes('ZONE_B'), false);
    assert.deepEqual(route.path, ['ZONE_A', 'ZONE_D', 'ZONE_E']);
    assert.ok(route.avoidedZones.includes('ZONE_B'));
  });

  it('excludes blocked roads and finds detour path', () => {
    const seed = createSeedData();
    const hazards = new Map(seed.zones.map((z) => [z.id, z.hazard]));
    const bridge = seed.roads.find((r) => r.id === 'R_B_E');
    bridge.blocked = true;

    const route = findSafestRoute({
      from: 'ZONE_B',
      to: 'ZONE_E',
      roads: seed.roads,
      zoneHazards: hazards
    });

    assert.ok(route);
    assert.equal(route.roadIds.includes('R_B_E'), false);
    assert.deepEqual(route.path, ['ZONE_B', 'ZONE_A', 'ZONE_D', 'ZONE_E']);
  });

  it('returns null when destination zone is blocked or unreachable', () => {
    const seed = createSeedData();
    const hazards = new Map(seed.zones.map((z) => [z.id, z.hazard]));
    hazards.set('ZONE_F', 'blocked');

    const route = findSafestRoute({
      from: 'ZONE_A',
      to: 'ZONE_F',
      roads: seed.roads,
      zoneHazards: hazards
    });

    assert.equal(route, null);
  });
});
