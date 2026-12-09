import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createEventBus } from '../src/bus/eventBus.js';
import { EVENT_TYPES } from '../src/bus/events.js';
import { createRouteAgent } from '../src/agents/routeAgent.js';
import { createSupplierAgent } from '../src/agents/supplierAgent.js';
import { createSeedData } from '../src/data/seedData.js';

describe('SupplierAgent', () => {
  it('ranks suppliers by stock match, reliability, and safe route distance', () => {
    const bus = createEventBus();
    const seed = createSeedData();
    const routeAgent = createRouteAgent({ bus, zones: seed.zones, roads: seed.roads });
    const supplierAgent = createSupplierAgent({ bus, suppliers: seed.suppliers });

    const ranked = supplierAgent.rankSuppliers('water', 100, 'ZONE_F');
    assert.equal(ranked.length, 3);
    assert.ok(ranked[0].score >= ranked[1].score);

    supplierAgent.depleteStock('SUP_1', 'water', 'Depot pipeline burst');
    const afterDeplete = supplierAgent.rankSuppliers('water', 100, 'ZONE_F');
    assert.equal(afterDeplete.some((c) => c.supplier.id === 'SUP_1'), false);
    assert.equal(afterDeplete.length, 2);

    routeAgent.destroy();
    supplierAgent.destroy();
  });

  it('reserves and releases stock via bus events', () => {
    const bus = createEventBus();
    const seed = createSeedData();
    const supplierAgent = createSupplierAgent({ bus, suppliers: seed.suppliers });

    const initial = supplierAgent.getSuppliers().find((s) => s.id === 'SUP_1').inventory.water;
    bus.publish(EVENT_TYPES.STOCK_RESERVED, {
      supplierId: 'SUP_1',
      item: 'water',
      quantity: 50,
      orderId: 'ORD-10'
    });
    assert.equal(
      supplierAgent.getSuppliers().find((s) => s.id === 'SUP_1').inventory.water,
      initial - 50
    );

    bus.publish(EVENT_TYPES.STOCK_RELEASED, {
      supplierId: 'SUP_1',
      item: 'water',
      quantity: 50,
      orderId: 'ORD-10'
    });
    assert.equal(
      supplierAgent.getSuppliers().find((s) => s.id === 'SUP_1').inventory.water,
      initial
    );

    supplierAgent.destroy();
  });
});
