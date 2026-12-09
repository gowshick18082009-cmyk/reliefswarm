import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createEventBus } from '../src/bus/eventBus.js';
import { EVENT_TYPES } from '../src/bus/events.js';
import { createRouteAgent } from '../src/agents/routeAgent.js';
import { createFleetAgent } from '../src/agents/fleetAgent.js';
import { createSeedData } from '../src/data/seedData.js';

describe('FleetAgent', () => {
  it('ranks idle vehicles and completes delivery across SIMULATION_TICKs', () => {
    const bus = createEventBus();
    const seed = createSeedData();
    const routeAgent = createRouteAgent({ bus, zones: seed.zones, roads: seed.roads });
    const fleetAgent = createFleetAgent({ bus, vehicles: seed.vehicles });

    const delivered = [];
    bus.subscribe(EVENT_TYPES.ORDER_DELIVERED, (e) => delivered.push(e.payload));

    const ranked = fleetAgent.rankVehicles('ZONE_A', 80);
    assert.ok(ranked.length > 0);
    assert.equal(ranked[0].vehicle.id, 'V1');

    bus.publish(EVENT_TYPES.ORDER_DISPATCHED, {
      orderId: 'ORD-3',
      requestId: 'REQ-3',
      vehicleId: 'V1',
      supplierId: 'SUP_1',
      item: 'water',
      quantity: 80,
      supplierZone: 'ZONE_A',
      destinationZone: 'ZONE_D',
      vehicleLocation: 'ZONE_A',
      path: ['ZONE_A', 'ZONE_D'],
      totalCost: 11
    });

    bus.publish(EVENT_TYPES.SIMULATION_TICK, {});
    assert.equal(delivered.length, 1);
    assert.equal(delivered[0].orderId, 'ORD-3');
    assert.equal(fleetAgent.getVehicles().find((v) => v.id === 'V1').status, 'idle');

    routeAgent.destroy();
    fleetAgent.destroy();
  });

  it('handles vehicle breakdown by emitting ORDER_FAILED and supports repair', () => {
    const bus = createEventBus();
    const seed = createSeedData();
    const routeAgent = createRouteAgent({ bus, zones: seed.zones, roads: seed.roads });
    const fleetAgent = createFleetAgent({ bus, vehicles: seed.vehicles });

    const failures = [];
    bus.subscribe(EVENT_TYPES.ORDER_FAILED, (e) => failures.push(e.payload));

    bus.publish(EVENT_TYPES.ORDER_DISPATCHED, {
      orderId: 'ORD-4',
      requestId: 'REQ-4',
      vehicleId: 'V3',
      supplierId: 'SUP_1',
      item: 'blankets',
      quantity: 30,
      supplierZone: 'ZONE_A',
      destinationZone: 'ZONE_F',
      vehicleLocation: 'ZONE_B',
      path: ['ZONE_B', 'ZONE_A', 'ZONE_D', 'ZONE_F'],
      totalCost: 30
    });

    fleetAgent.triggerBreakdown('V3', 'Axle damage in floodwater');
    assert.equal(failures.length, 1);
    assert.equal(failures[0].vehicleId, 'V3');
    assert.equal(fleetAgent.getVehicles().find((v) => v.id === 'V3').status, 'broken');

    fleetAgent.repairVehicle('V3');
    assert.equal(fleetAgent.getVehicles().find((v) => v.id === 'V3').status, 'idle');

    routeAgent.destroy();
    fleetAgent.destroy();
  });
});
