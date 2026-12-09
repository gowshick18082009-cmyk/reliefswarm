import { createEventBus } from '../bus/eventBus.js';
import { EVENT_TYPES } from '../bus/events.js';
import { createSeedData } from '../data/seedData.js';
import { createDispatcherAgent } from './dispatcherAgent.js';
import { createFleetAgent } from './fleetAgent.js';
import { createRouteAgent } from './routeAgent.js';
import { createSupplierAgent } from './supplierAgent.js';
import { createWeatherAgent } from './weatherAgent.js';

/**
 * Assembles the full ReliefSwarm multi-agent simulation connected strictly
 * through a shared typed EventBus.
 * @param {object} [options={}] - Optional seed overrides.
 * @param {boolean} [options.loadSeedRequests=true] - Whether to queue initial sample requests.
 * @returns {object} Swarm controller API.
 */
export function createReliefSwarm({ loadSeedRequests = true } = {}) {
  const seed = createSeedData();
  const bus = createEventBus();
  /** @type {Array<object>} */
  const activityLog = [];

  const unsubLog = bus.subscribe(EVENT_TYPES.AGENT_LOG, (event) => {
    activityLog.unshift(event.payload);
    if (activityLog.length > 200) {
      activityLog.pop();
    }
  });

  const weatherAgent = createWeatherAgent({
    bus,
    zones: seed.zones,
    weatherFeed: seed.weatherFeed
  });
  const routeAgent = createRouteAgent({
    bus,
    zones: seed.zones,
    roads: seed.roads
  });
  const supplierAgent = createSupplierAgent({
    bus,
    suppliers: seed.suppliers
  });
  const fleetAgent = createFleetAgent({
    bus,
    vehicles: seed.vehicles
  });
  const dispatcherAgent = createDispatcherAgent({
    bus,
    validZoneIds: seed.zones.map((z) => z.id)
  });

  if (loadSeedRequests) {
    for (const req of seed.requests) {
      dispatcherAgent.submitRequest(req);
    }
  }

  /**
   * Advances both weather feed and fleet movement by one simulation step.
   */
  function tick() {
    bus.publish(EVENT_TYPES.WEATHER_TICK, {}, { source: 'SimulationClock' });
    bus.publish(EVENT_TYPES.SIMULATION_TICK, {}, { source: 'SimulationClock' });
  }

  /**
   * Runs one of the three built-in emergency demonstration scenarios.
   * @param {'flood_zone_b' | 'bridge_collapse' | 'water_outage'} scenarioId - Scenario key.
   */
  function runScenario(scenarioId) {
    if (scenarioId === 'flood_zone_b') {
      weatherAgent.setHazard('ZONE_B', 'high', 'Flash flood surging across Zone B riverfront');
      return;
    }
    if (scenarioId === 'bridge_collapse') {
      routeAgent.blockRoad('R_B_E', 'Kaveri Main Bridge structural collapse');
      return;
    }
    if (scenarioId === 'water_outage') {
      supplierAgent.depleteStock('SUP_1', 'water', 'North Ridge Depot water storage valve failure');
      dispatcherAgent.submitRequest({
        location: 'ZONE_F',
        item: 'water',
        quantity: 60,
        urgency: 5,
        peopleAffected: 320
      });
    }
  }

  function getSnapshot() {
    return {
      districtName: seed.districtName,
      tickCount: weatherAgent.getTickCount(),
      zones: weatherAgent.getZones(),
      roads: routeAgent.getRoads(),
      suppliers: supplierAgent.getSuppliers(),
      vehicles: fleetAgent.getVehicles(),
      requests: dispatcherAgent.getRequests(),
      orders: dispatcherAgent.getOrders(),
      activeRoutes: routeAgent.getActiveRoutes(),
      metrics: dispatcherAgent.getMetrics(),
      activityLog: [...activityLog]
    };
  }

  function destroy() {
    unsubLog();
    dispatcherAgent.destroy();
    fleetAgent.destroy();
    supplierAgent.destroy();
    routeAgent.destroy();
    weatherAgent.destroy();
    bus.clear();
  }

  return {
    bus,
    weatherAgent,
    routeAgent,
    supplierAgent,
    fleetAgent,
    dispatcherAgent,
    tick,
    runScenario,
    getSnapshot,
    destroy
  };
}
