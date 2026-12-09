/**
 * Seeded simulation data for the fictional Kaveri Basin flood-hit district.
 * Provides initial zones, road graph, suppliers, fleet vehicles, weather feed,
 * and starter relief requests. Uses deep-clone helpers so tests and resets remain isolated.
 */

export const DISTRICT_NAME = 'Kaveri Basin District';

const BASE_ZONES = [
  { id: 'ZONE_A', name: 'Zone A — North Ridge', hazard: 'low', x: 120, y: 85, population: 4200 },
  { id: 'ZONE_B', name: 'Zone B — Riverbend', hazard: 'low', x: 340, y: 175, population: 6800 },
  { id: 'ZONE_C', name: 'Zone C — Lowland Ward', hazard: 'high', x: 155, y: 295, population: 5100 },
  { id: 'ZONE_D', name: 'Zone D — East Market', hazard: 'low', x: 560, y: 85, population: 7500 },
  { id: 'ZONE_E', name: 'Zone E — Delta Crossing', hazard: 'medium', x: 465, y: 295, population: 6200 },
  { id: 'ZONE_F', name: 'Zone F — South Camp', hazard: 'low', x: 330, y: 415, population: 9400 }
];

const BASE_ROADS = [
  { id: 'R_A_B', from: 'ZONE_A', to: 'ZONE_B', distance: 7, name: 'Ridgeway Causeway', blocked: false, isBridge: false },
  { id: 'R_A_D', from: 'ZONE_A', to: 'ZONE_D', distance: 14, name: 'North Highland Rd', blocked: false, isBridge: false },
  { id: 'R_A_C', from: 'ZONE_A', to: 'ZONE_C', distance: 12, name: 'West Basin Rd', blocked: false, isBridge: false },
  { id: 'R_B_C', from: 'ZONE_B', to: 'ZONE_C', distance: 9, name: 'Canal Embankment', blocked: false, isBridge: false },
  { id: 'R_B_E', from: 'ZONE_B', to: 'ZONE_E', distance: 6, name: 'Kaveri Main Bridge', blocked: false, isBridge: true },
  { id: 'R_D_E', from: 'ZONE_D', to: 'ZONE_E', distance: 9, name: 'Market Bypass', blocked: false, isBridge: false },
  { id: 'R_D_F', from: 'ZONE_D', to: 'ZONE_F', distance: 14, name: 'East Perimeter Hwy', blocked: false, isBridge: false, control: { x: 635, y: 310 } },
  { id: 'R_E_F', from: 'ZONE_E', to: 'ZONE_F', distance: 8, name: 'Delta South Rd', blocked: false, isBridge: false },
  { id: 'R_C_F', from: 'ZONE_C', to: 'ZONE_F', distance: 10, name: 'Lowland Spur', blocked: false, isBridge: false }
];

const BASE_SUPPLIERS = [
  {
    id: 'SUP_1',
    name: 'North Ridge Depot',
    location: 'ZONE_A',
    reliability: 0.95,
    inventory: { water: 160, food: 160, medicine: 90, blankets: 110, fuel: 150 }
  },
  {
    id: 'SUP_2',
    name: 'East Market Warehouse',
    location: 'ZONE_D',
    reliability: 0.88,
    inventory: { water: 130, food: 40, medicine: 60, blankets: 140, fuel: 120 }
  },
  {
    id: 'SUP_3',
    name: 'Delta Aid Store',
    location: 'ZONE_E',
    reliability: 0.82,
    inventory: { water: 95, food: 25, medicine: 110, blankets: 75, fuel: 90 }
  }
];

const BASE_VEHICLES = [
  { id: 'V1', type: 'Heavy Truck', capacity: 120, location: 'ZONE_A', fuel: 90, maxFuel: 100, status: 'idle' },
  { id: 'V2', type: 'Rescue Van', capacity: 60, location: 'ZONE_D', fuel: 85, maxFuel: 100, status: 'idle' },
  { id: 'V3', type: '4x4 Utility', capacity: 50, location: 'ZONE_B', fuel: 80, maxFuel: 100, status: 'idle' },
  { id: 'V4', type: 'Supply Truck', capacity: 100, location: 'ZONE_E', fuel: 75, maxFuel: 100, status: 'idle' },
  { id: 'V5', type: 'Med-Evac Van', capacity: 45, location: 'ZONE_F', fuel: 95, maxFuel: 100, status: 'idle' }
];

const BASE_WEATHER_FEED = [
  { tick: 2, zoneId: 'ZONE_B', level: 'high', reason: 'Upstream dam release raising Riverbend water gauge' },
  { tick: 4, zoneId: 'ZONE_C', level: 'blocked', reason: 'Flash surge submerged Lowland Ward access roads' },
  { tick: 6, zoneId: 'ZONE_E', level: 'low', reason: 'Drainage pumps cleared Delta Crossing approaches' },
  { tick: 8, zoneId: 'ZONE_B', level: 'medium', reason: 'Flood crest receding in Riverbend' },
  { tick: 10, zoneId: 'ZONE_C', level: 'high', reason: 'Emergency embankment pumped Zone C down to passable high-risk' }
];

const BASE_REQUESTS = [
  {
    id: 'REQ-101',
    location: 'ZONE_F',
    item: 'water',
    quantity: 100,
    urgency: 5,
    peopleAffected: 420,
    waitingMinutes: 15
  },
  {
    id: 'REQ-102',
    location: 'ZONE_E',
    item: 'food',
    quantity: 65,
    urgency: 4,
    peopleAffected: 180,
    waitingMinutes: 10
  },
  {
    id: 'REQ-103',
    location: 'ZONE_C',
    item: 'blankets',
    quantity: 45,
    urgency: 3,
    peopleAffected: 240,
    waitingMinutes: 8
  }
];

/**
 * Returns a fresh deep copy of all seeded simulation data.
 * @returns {{
 *   districtName: string,
 *   zones: Array<object>,
 *   roads: Array<object>,
 *   suppliers: Array<object>,
 *   vehicles: Array<object>,
 *   weatherFeed: Array<object>,
 *   requests: Array<object>
 * }} Cloned seed dataset.
 */
export function createSeedData() {
  return structuredClone({
    districtName: DISTRICT_NAME,
    zones: BASE_ZONES,
    roads: BASE_ROADS,
    suppliers: BASE_SUPPLIERS,
    vehicles: BASE_VEHICLES,
    weatherFeed: BASE_WEATHER_FEED,
    requests: BASE_REQUESTS
  });
}
