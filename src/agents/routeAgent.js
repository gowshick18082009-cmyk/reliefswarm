import { EVENT_TYPES } from '../bus/events.js';
import { findSafestRoute } from '../logic/dijkstra.js';
import { sanitizeText } from '../logic/validation.js';
import { emitAgentLog } from './agentUtils.js';

const AGENT_NAME = 'RouteAgent';

/**
 * Merges two contiguous route legs without duplicating the shared junction zone.
 * @param {Array<string>} legA - First path.
 * @param {Array<string>} legB - Second path.
 * @returns {Array<string>} Combined zone sequence.
 */
function mergePaths(legA, legB) {
  if (!legA.length) {
    return [...legB];
  }
  if (!legB.length) {
    return [...legA];
  }
  return [...legA, ...legB.slice(1)];
}

/**
 * Creates an autonomous Route Agent managing the road graph, risk-weighted Dijkstra,
 * and automatic re-routing of active orders when hazards or road blocks change.
 * @param {object} params - Agent configuration.
 * @param {object} params.bus - Shared EventBus instance.
 * @param {Array<object>} params.zones - Initial zones.
 * @param {Array<object>} params.roads - Initial road edges.
 * @returns {{
 *   computeRoute: (from: string, to: string) => object | null,
 *   blockRoad: (roadId: string, reason?: string) => boolean,
 *   restoreRoad: (roadId: string, reason?: string) => boolean,
 *   getRoads: () => Array<object>,
 *   getActiveRoutes: () => Array<object>,
 *   destroy: () => void
 * }} RouteAgent API.
 */
export function createRouteAgent({ bus, zones, roads }) {
  const zoneHazards = new Map(zones.map((z) => [z.id, z.hazard]));
  const roadMap = new Map(roads.map((r) => [r.id, { ...r }]));
  /** @type {Map<string, object>} */
  const activeOrders = new Map();

  function computeRoute(from, to) {
    return findSafestRoute({
      from,
      to,
      roads: [...roadMap.values()],
      zoneHazards
    });
  }

  function reEvaluateActiveOrders(triggerReason) {
    for (const [orderId, order] of [...activeOrders.entries()]) {
      const legToSupplier = order.pickedUp
        ? { path: [order.currentZone], roadIds: [], totalCost: 0, totalDistance: 0, avoidedZones: [] }
        : computeRoute(order.currentZone, order.supplierZone);

      const legStart = order.pickedUp ? order.currentZone : order.supplierZone;
      const legToDest = computeRoute(legStart, order.destinationZone);

      if (!legToSupplier || !legToDest) {
        activeOrders.delete(orderId);
        const failReason = `No safe route remains for ${orderId} (${triggerReason})`;
        emitAgentLog(bus, AGENT_NAME, 'ROUTE_BLOCKED', failReason, { orderId });
        bus.publish(
          EVENT_TYPES.ORDER_FAILED,
          {
            orderId,
            requestId: order.requestId,
            vehicleId: order.vehicleId,
            supplierId: order.supplierId,
            item: order.item,
            quantity: order.quantity,
            pickedUp: order.pickedUp,
            reason: failReason
          },
          { source: AGENT_NAME }
        );
        continue;
      }

      const newPath = order.pickedUp
        ? legToDest.path
        : mergePaths(legToSupplier.path, legToDest.path);
      const newCost = Number((legToSupplier.totalCost + legToDest.totalCost).toFixed(2));
      const avoidedSet = new Set([...legToSupplier.avoidedZones, ...legToDest.avoidedZones]);
      const pathChanged = JSON.stringify(newPath) !== JSON.stringify(order.path);
      const costChanged = newCost !== order.totalCost;

      if (pathChanged || costChanged) {
        order.path = newPath;
        order.totalCost = newCost;
        const avoided = [...avoidedSet];
        const avoidNote = avoided.length ? `; avoids ${avoided.join(', ')}` : '';
        const logReason = `${orderId} re-routed (${triggerReason}): ${newPath.join(' -> ')}${avoidNote}`;

        bus.publish(
          EVENT_TYPES.ROUTE_UPDATED,
          {
            orderId,
            path: newPath,
            roadIds: [...legToSupplier.roadIds, ...legToDest.roadIds],
            totalCost: newCost,
            avoidedZones: avoided,
            reason: logReason
          },
          { source: AGENT_NAME }
        );
        emitAgentLog(bus, AGENT_NAME, 'ROUTE_UPDATED', logReason, { orderId, path: newPath });
      }
    }
  }

  function blockRoad(roadId, reason = 'Road blocked') {
    const road = roadMap.get(roadId);
    if (!road) {
      throw new Error(`Unknown road: ${roadId}`);
    }
    if (road.blocked) {
      return false;
    }
    const cleanReason = sanitizeText(reason, 180) || 'Road blocked';
    road.blocked = true;
    bus.publish(
      EVENT_TYPES.ROAD_BLOCKED,
      { roadId, name: road.name, from: road.from, to: road.to, reason: cleanReason },
      { source: AGENT_NAME }
    );
    emitAgentLog(
      bus,
      AGENT_NAME,
      'ROAD_BLOCKED',
      `${road.name} (${road.from} <-> ${road.to}) blocked: ${cleanReason}`,
      { roadId }
    );
    reEvaluateActiveOrders(`${road.name} blocked`);
    return true;
  }

  function restoreRoad(roadId, reason = 'Road cleared') {
    const road = roadMap.get(roadId);
    if (!road) {
      throw new Error(`Unknown road: ${roadId}`);
    }
    if (!road.blocked) {
      return false;
    }
    const cleanReason = sanitizeText(reason, 180) || 'Road cleared';
    road.blocked = false;
    bus.publish(
      EVENT_TYPES.ROAD_RESTORED,
      { roadId, name: road.name, from: road.from, to: road.to, reason: cleanReason },
      { source: AGENT_NAME }
    );
    emitAgentLog(
      bus,
      AGENT_NAME,
      'ROAD_RESTORED',
      `${road.name} (${road.from} <-> ${road.to}) restored: ${cleanReason}`,
      { roadId }
    );
    reEvaluateActiveOrders(`${road.name} restored`);
    return true;
  }

  const unsubHazard = bus.subscribe(EVENT_TYPES.HAZARD_CHANGED, (event) => {
    const { zoneId, newLevel, reason } = event.payload;
    zoneHazards.set(zoneId, newLevel);
    reEvaluateActiveOrders(`${zoneId} hazard -> ${newLevel}: ${reason}`);
  });

  const unsubQuery = bus.subscribe(EVENT_TYPES.ROUTE_QUERY, (event) => {
    if (typeof event.payload.reply === 'function') {
      event.payload.reply(computeRoute(event.payload.from, event.payload.to));
    }
  });

  const unsubDispatched = bus.subscribe(EVENT_TYPES.ORDER_DISPATCHED, (event) => {
    const p = event.payload;
    activeOrders.set(p.orderId, {
      orderId: p.orderId,
      requestId: p.requestId,
      vehicleId: p.vehicleId,
      supplierId: p.supplierId,
      item: p.item,
      quantity: p.quantity,
      supplierZone: p.supplierZone,
      destinationZone: p.destinationZone,
      currentZone: p.vehicleLocation,
      pickedUp: p.vehicleLocation === p.supplierZone,
      path: [...(p.path || [])],
      totalCost: p.totalCost || 0
    });
  });

  const unsubMoved = bus.subscribe(EVENT_TYPES.VEHICLE_MOVED, (event) => {
    const p = event.payload;
    const order = activeOrders.get(p.orderId);
    if (order) {
      order.currentZone = p.location;
      order.pickedUp = Boolean(p.pickedUp);
      if (Array.isArray(p.remainingPath)) {
        order.path = [...p.remainingPath];
      }
    }
  });

  const unsubDelivered = bus.subscribe(EVENT_TYPES.ORDER_DELIVERED, (event) => {
    activeOrders.delete(event.payload.orderId);
  });

  const unsubFailed = bus.subscribe(EVENT_TYPES.ORDER_FAILED, (event) => {
    activeOrders.delete(event.payload.orderId);
  });

  function destroy() {
    unsubHazard();
    unsubQuery();
    unsubDispatched();
    unsubMoved();
    unsubDelivered();
    unsubFailed();
  }

  return {
    computeRoute,
    blockRoad,
    restoreRoad,
    getRoads: () => [...roadMap.values()].map((r) => ({ ...r })),
    getActiveRoutes: () => [...activeOrders.values()].map((o) => ({ ...o, path: [...o.path] })),
    destroy
  };
}
