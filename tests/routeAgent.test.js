import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createEventBus } from '../src/bus/eventBus.js';
import { EVENT_TYPES } from '../src/bus/events.js';
import { createRouteAgent } from '../src/agents/routeAgent.js';
import { createSeedData } from '../src/data/seedData.js';

describe('RouteAgent', () => {
  it('auto-reroutes active orders when HAZARD_CHANGED raises cost on current path', () => {
    const bus = createEventBus();
    const seed = createSeedData();
    const routeAgent = createRouteAgent({ bus, zones: seed.zones, roads: seed.roads });

    const reroutes = [];
    bus.subscribe(EVENT_TYPES.ROUTE_UPDATED, (e) => reroutes.push(e.payload));

    bus.publish(EVENT_TYPES.ORDER_DISPATCHED, {
      orderId: 'ORD-1',
      requestId: 'REQ-1',
      vehicleId: 'V1',
      supplierId: 'SUP_1',
      item: 'water',
      quantity: 30,
      supplierZone: 'ZONE_A',
      destinationZone: 'ZONE_E',
      vehicleLocation: 'ZONE_A',
      path: ['ZONE_A', 'ZONE_B', 'ZONE_E'],
      totalCost: 31
    });

    bus.publish(EVENT_TYPES.HAZARD_CHANGED, {
      zoneId: 'ZONE_B',
      previousLevel: 'medium',
      newLevel: 'high',
      reason: 'Flood surge'
    });

    assert.equal(reroutes.length, 1);
    assert.deepEqual(reroutes[0].path, ['ZONE_A', 'ZONE_D', 'ZONE_E']);
    assert.ok(reroutes[0].avoidedZones.includes('ZONE_B'));
    routeAgent.destroy();
  });

  it('reroutes around a collapsed bridge and emits ORDER_FAILED if destination is isolated', () => {
    const bus = createEventBus();
    const seed = createSeedData();
    const routeAgent = createRouteAgent({ bus, zones: seed.zones, roads: seed.roads });

    const reroutes = [];
    const failures = [];
    bus.subscribe(EVENT_TYPES.ROUTE_UPDATED, (e) => reroutes.push(e.payload));
    bus.subscribe(EVENT_TYPES.ORDER_FAILED, (e) => failures.push(e.payload));

    bus.publish(EVENT_TYPES.ORDER_DISPATCHED, {
      orderId: 'ORD-2',
      requestId: 'REQ-2',
      vehicleId: 'V3',
      supplierId: 'SUP_1',
      item: 'food',
      quantity: 20,
      supplierZone: 'ZONE_B',
      destinationZone: 'ZONE_E',
      vehicleLocation: 'ZONE_B',
      path: ['ZONE_B', 'ZONE_E'],
      totalCost: 15
    });

    routeAgent.blockRoad('R_B_E', 'Bridge collapse');
    assert.equal(reroutes.length, 1);
    assert.equal(reroutes[0].path.includes('ZONE_A'), true);

    bus.publish(EVENT_TYPES.HAZARD_CHANGED, {
      zoneId: 'ZONE_E',
      previousLevel: 'medium',
      newLevel: 'blocked',
      reason: 'Zone E cut off'
    });
    assert.equal(failures.length, 1);
    assert.match(failures[0].reason, /No safe route/);

    routeAgent.restoreRoad('R_B_E', 'Temporary Bailey bridge');
    assert.equal(routeAgent.getRoads().find((r) => r.id === 'R_B_E').blocked, false);
    routeAgent.destroy();
  });
});
