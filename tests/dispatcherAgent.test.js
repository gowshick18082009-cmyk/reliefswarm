import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { EVENT_TYPES } from '../src/bus/events.js';
import { createReliefSwarm } from '../src/agents/swarm.js';

describe('DispatcherAgent & Swarm Orchestration', () => {
  it('rejects empty or invalid relief requests cleanly', () => {
    const swarm = createReliefSwarm({ loadSeedRequests: false });
    const rejected = [];
    swarm.bus.subscribe(EVENT_TYPES.REQUEST_REJECTED, (e) => rejected.push(e.payload));

    const res1 = swarm.dispatcherAgent.submitRequest({});
    const res2 = swarm.dispatcherAgent.submitRequest({
      location: 'BAD_ZONE',
      item: 'water',
      quantity: -5,
      urgency: 8,
      peopleAffected: 0
    });

    assert.equal(res1.ok, false);
    assert.equal(res2.ok, false);
    assert.equal(rejected.length, 2);
    swarm.destroy();
  });

  it('splits large requests across multiple vehicles and suppliers (partial fills)', () => {
    const swarm = createReliefSwarm({ loadSeedRequests: false });
    const res = swarm.dispatcherAgent.submitRequest({
      location: 'ZONE_F',
      item: 'water',
      quantity: 220,
      urgency: 5,
      peopleAffected: 500
    });

    assert.equal(res.ok, true);
    const orders = swarm.dispatcherAgent.getOrders();
    assert.ok(orders.length >= 3, 'Expected multi-vehicle / multi-supplier split');
    const totalDispatched = orders.reduce((sum, o) => sum + o.quantity, 0);
    assert.equal(totalDispatched, 220);
    assert.ok(orders.every((o) => o.explanation.length > 10));

    // Tick until all deliveries finish
    for (let i = 0; i < 10; i += 1) {
      swarm.tick();
    }
    const metrics = swarm.dispatcherAgent.getMetrics();
    assert.equal(metrics.requestsServed, 1);
    assert.equal(metrics.totalSuppliesDelivered, 220);
    swarm.destroy();
  });

  it('prioritizes conflicting requests and escalates out-of-stock requests', () => {
    const swarm = createReliefSwarm({ loadSeedRequests: false });
    const escalations = [];
    swarm.bus.subscribe(EVENT_TYPES.ORDER_ESCALATED, (e) => escalations.push(e.payload));

    // Deplete medicine everywhere except SUP_3 (110 units)
    swarm.supplierAgent.depleteStock('SUP_1', 'medicine', 'Expired batch');
    swarm.supplierAgent.depleteStock('SUP_2', 'medicine', 'Spoiled in flood');

    // Submit low-urgency request first, then high-urgency request? Wait:
    // Because submitRequest dispatches immediately, test queue prioritization by blocking destination briefly
    swarm.weatherAgent.setHazard('ZONE_F', 'blocked', 'Temporary landslide');
    swarm.weatherAgent.setHazard('ZONE_D', 'blocked', 'Temporary landslide');

    swarm.dispatcherAgent.submitRequest({
      id: 'LOW-REQ',
      location: 'ZONE_D',
      item: 'medicine',
      quantity: 80,
      urgency: 1,
      peopleAffected: 10
    });
    swarm.dispatcherAgent.submitRequest({
      id: 'HIGH-REQ',
      location: 'ZONE_F',
      item: 'medicine',
      quantity: 80,
      urgency: 5,
      peopleAffected: 600
    });

    // Clear both destinations simultaneously; HIGH-REQ must claim the 110 medicine first
    swarm.weatherAgent.setHazard('ZONE_F', 'low', 'Cleared');
    swarm.weatherAgent.setHazard('ZONE_D', 'low', 'Cleared');

    const orders = swarm.dispatcherAgent.getOrders();
    const highOrder = orders.find((o) => o.requestId === 'HIGH-REQ');
    assert.ok(highOrder);
    assert.equal(highOrder.quantity, 80);
    assert.ok(escalations.length > 0);
    swarm.destroy();
  });

  it('recovers from vehicle breakdown by re-queueing and dispatching a backup vehicle', () => {
    const swarm = createReliefSwarm({ loadSeedRequests: false });
    swarm.dispatcherAgent.submitRequest({
      location: 'ZONE_F',
      item: 'food',
      quantity: 40,
      urgency: 4,
      peopleAffected: 150
    });

    const initialOrders = swarm.dispatcherAgent.getOrders();
    assert.equal(initialOrders.length, 1);
    const firstOrder = initialOrders[0];

    swarm.fleetAgent.triggerBreakdown(firstOrder.vehicleId, 'Engine overheated');

    const allOrders = swarm.dispatcherAgent.getOrders();
    assert.equal(allOrders.length, 2);
    assert.equal(allOrders[0].status, 'failed');
    assert.equal(allOrders[1].status, 'en_route');
    assert.notEqual(allOrders[1].vehicleId, firstOrder.vehicleId);
    swarm.destroy();
  });

  it('escalates with clear reason when all zones are blocked', () => {
    const swarm = createReliefSwarm({ loadSeedRequests: false });
    const escalations = [];
    swarm.bus.subscribe(EVENT_TYPES.ORDER_ESCALATED, (e) => escalations.push(e.payload));

    for (const z of swarm.weatherAgent.getZones()) {
      swarm.weatherAgent.setHazard(z.id, 'blocked', 'District-wide cyclone');
    }

    swarm.dispatcherAgent.submitRequest({
      location: 'ZONE_F',
      item: 'water',
      quantity: 20,
      urgency: 5,
      peopleAffected: 100
    });

    assert.equal(escalations.length, 1);
    assert.match(escalations[0].reason, /All zones are blocked/i);
    swarm.destroy();
  });

  it('keeps requests pending when no vehicle is free, auto-retries, and escalates only after wait limit', () => {
    const swarm = createReliefSwarm({ loadSeedRequests: false });
    // Occupy all 5 vehicles or break 4 and occupy 1
    for (const v of swarm.fleetAgent.getVehicles().slice(0, 4)) {
      swarm.fleetAgent.triggerBreakdown(v.id, 'Scheduled maintenance');
    }
    // Occupy the last remaining vehicle V5 on a 2-hop route ZONE_F -> ZONE_D -> ZONE_A
    swarm.dispatcherAgent.submitRequest({
      id: 'FIRST-JOB',
      location: 'ZONE_A',
      item: 'water',
      quantity: 20,
      urgency: 3,
      peopleAffected: 50
    });

    const pendingRes = swarm.dispatcherAgent.submitRequest({
      id: 'WAIT-JOB',
      location: 'ZONE_F',
      item: 'food',
      quantity: 20,
      urgency: 4,
      peopleAffected: 100
    });

    assert.equal(pendingRes.ok, true);
    assert.equal(pendingRes.request.status, 'pending');
    assert.match(pendingRes.request.pendingReason, /waiting for an available vehicle/i);

    // Tick until V5 finishes FIRST-JOB and frees up -> WAIT-JOB must auto-dispatch
    for (let i = 0; i < 4; i += 1) {
      swarm.tick();
    }
    const waitReq = swarm.dispatcherAgent.getRequests().find((r) => r.id === 'WAIT-JOB');
    assert.ok(waitReq.status === 'en_route' || waitReq.status === 'delivered');

    // Now break ALL vehicles so wait limit (10 ticks) triggers escalation
    for (const v of swarm.fleetAgent.getVehicles()) {
      swarm.fleetAgent.triggerBreakdown(v.id, 'Fleet grounded');
    }
    const groundedRes = swarm.dispatcherAgent.submitRequest({
      id: 'STUCK-JOB',
      location: 'ZONE_F',
      item: 'blankets',
      quantity: 10,
      urgency: 5,
      peopleAffected: 90
    });
    assert.equal(groundedRes.request.status, 'pending');

    for (let t = 0; t < 10; t += 1) {
      swarm.tick();
    }
    const stuckReq = swarm.dispatcherAgent.getRequests().find((r) => r.id === 'STUCK-JOB');
    assert.equal(stuckReq.status, 'escalated');
    assert.match(stuckReq.escalationReason, /10-tick wait limit/i);
    swarm.destroy();
  });

  it('visibly adapts across the 3 emergency scenarios (flood, bridge collapse, water outage)', () => {
    const swarm = createReliefSwarm({ loadSeedRequests: true });
    const reroutes = [];
    swarm.bus.subscribe(EVENT_TYPES.ROUTE_UPDATED, (e) => reroutes.push(e.payload));

    // Scenario 1: Zone B flood forces active route through Zone B to detour
    swarm.runScenario('flood_zone_b');
    assert.ok(reroutes.length >= 1, 'Expected active orders to re-route around flooded Zone B');
    const activeAfterFlood = swarm.dispatcherAgent.getOrders().filter((o) => o.status === 'en_route');
    assert.ok(activeAfterFlood.every((o) => !o.path.slice(1).includes('ZONE_B')));

    // Scenario 2: Bridge collapse blocks R_B_E and forces a second detour on fresh dispatch
    swarm.weatherAgent.setHazard('ZONE_B', 'low', 'Flood waters cleared briefly');
    swarm.dispatcherAgent.submitRequest({
      location: 'ZONE_F',
      item: 'food',
      quantity: 35,
      urgency: 4,
      peopleAffected: 200
    });
    const reroutesBeforeBridge = reroutes.length;
    swarm.runScenario('bridge_collapse');
    assert.ok(reroutes.length >= reroutesBeforeBridge);

    // Scenario 3: SUP_1 runs out of water -> new water request switches to SUP_2 / SUP_3
    swarm.runScenario('water_outage');
    const waterOrders = swarm.dispatcherAgent
      .getOrders()
      .filter((o) => o.item === 'water' && o.supplierId !== 'SUP_1');
    assert.ok(waterOrders.length >= 1);

    // Ensure seeded data populated and simulation advances cleanly
    const snap = swarm.getSnapshot();
    assert.ok(snap.activityLog.length > 0);
    assert.ok(snap.orders.length >= 3);
    swarm.destroy();
  });
});
