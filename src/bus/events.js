/**
 * Typed event constants and domain enums for ReliefSwarm agent communication.
 */

export const EVENT_TYPES = Object.freeze({
  WEATHER_TICK: 'WEATHER_TICK',
  SIMULATION_TICK: 'SIMULATION_TICK',
  HAZARD_CHANGED: 'HAZARD_CHANGED',
  ROAD_BLOCKED: 'ROAD_BLOCKED',
  ROAD_RESTORED: 'ROAD_RESTORED',
  REQUEST_SUBMITTED: 'REQUEST_SUBMITTED',
  REQUEST_REJECTED: 'REQUEST_REJECTED',
  STOCK_CHANGED: 'STOCK_CHANGED',
  STOCK_RESERVED: 'STOCK_RESERVED',
  STOCK_RELEASED: 'STOCK_RELEASED',
  VEHICLE_STATUS_CHANGED: 'VEHICLE_STATUS_CHANGED',
  VEHICLE_MOVED: 'VEHICLE_MOVED',
  VEHICLE_BREAKDOWN: 'VEHICLE_BREAKDOWN',
  ROUTE_UPDATED: 'ROUTE_UPDATED',
  ORDER_CREATED: 'ORDER_CREATED',
  ORDER_DISPATCHED: 'ORDER_DISPATCHED',
  ORDER_DELIVERED: 'ORDER_DELIVERED',
  ORDER_FAILED: 'ORDER_FAILED',
  ORDER_ESCALATED: 'ORDER_ESCALATED',
  HAZARDS_QUERY: 'HAZARDS_QUERY',
  ROUTE_QUERY: 'ROUTE_QUERY',
  SUPPLIERS_QUERY: 'SUPPLIERS_QUERY',
  VEHICLES_QUERY: 'VEHICLES_QUERY',
  AGENT_LOG: 'AGENT_LOG'
});

export const HAZARD_LEVELS = Object.freeze(['low', 'medium', 'high', 'blocked']);

export const SUPPLY_ITEMS = Object.freeze(['water', 'food', 'medicine', 'blankets', 'fuel']);

export const ORDER_STATUSES = Object.freeze([
  'pending',
  'en_route',
  'delivered',
  'failed',
  'escalated'
]);

const VALID_EVENT_SET = new Set(Object.values(EVENT_TYPES));

/**
 * Checks whether an event type is a registered ReliefSwarm event type.
 * @param {string} type - Event type identifier.
 * @returns {boolean} True when registered.
 */
export function isValidEventType(type) {
  return typeof type === 'string' && VALID_EVENT_SET.has(type);
}
