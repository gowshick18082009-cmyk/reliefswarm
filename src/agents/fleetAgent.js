import { EVENT_TYPES } from '../bus/events.js';
import { scoreVehicle } from '../logic/scoring.js';
import { sanitizeText } from '../logic/validation.js';
import { emitAgentLog, queryBus } from './agentUtils.js';

const AGENT_NAME = 'FleetAgent';
const FUEL_PER_HOP = 4;

/**
 * Creates an autonomous Fleet Agent managing vehicle status, fuel, scoring,
 * movement ticks, and breakdown recovery.
 * @param {object} params - Agent configuration.
 * @param {object} params.bus - Shared EventBus instance.
 * @param {Array<object>} params.vehicles - Initial vehicle definitions.
 * @returns {{
 *   rankVehicles: (supplierZone: string, neededLoad: number) => Array<object>,
 *   triggerBreakdown: (vehicleId: string, reason?: string) => boolean,
 *   repairVehicle: (vehicleId: string, reason?: string) => boolean,
 *   refuelVehicle: (vehicleId: string, amount?: number) => void,
 *   getVehicles: () => Array<object>,
 *   destroy: () => void
 * }} FleetAgent API.
 */
export function createFleetAgent({ bus, vehicles }) {
  const vehicleMap = new Map(vehicles.map((v) => [v.id, { ...v }]));
  /** @type {Map<string, object>} */
  const assignments = new Map();

  function rankVehicles(supplierZone, neededLoad) {
    const candidates = [];
    for (const vehicle of vehicleMap.values()) {
      if (vehicle.status !== 'idle' || vehicle.fuel <= 0 || vehicle.capacity <= 0) {
        continue;
      }
      const routeToSupplier = queryBus(
        bus,
        EVENT_TYPES.ROUTE_QUERY,
        { from: vehicle.location, to: supplierZone },
        AGENT_NAME
      );
      if (!routeToSupplier) {
        continue;
      }
      const minRequiredFuel = Math.max(FUEL_PER_HOP, routeToSupplier.path.length * FUEL_PER_HOP);
      if (vehicle.fuel < minRequiredFuel) {
        continue;
      }
      const score = scoreVehicle({
        capacity: vehicle.capacity,
        neededLoad,
        routeCostToSupplier: routeToSupplier.totalCost,
        fuel: vehicle.fuel,
        maxFuel: vehicle.maxFuel
      });
      candidates.push({
        vehicle: { ...vehicle },
        routeToSupplier,
        score
      });
    }

    candidates.sort((a, b) => b.score - a.score || a.routeToSupplier.totalCost - b.routeToSupplier.totalCost);
    return candidates;
  }

  function triggerBreakdown(vehicleId, reason = 'Mechanical failure') {
    const vehicle = vehicleMap.get(vehicleId);
    if (!vehicle) {
      throw new Error(`Unknown vehicle: ${vehicleId}`);
    }
    if (vehicle.status === 'broken') {
      return false;
    }
    const cleanReason = sanitizeText(reason, 180) || 'Mechanical failure';
    const previousStatus = vehicle.status;
    vehicle.status = 'broken';

    bus.publish(
      EVENT_TYPES.VEHICLE_STATUS_CHANGED,
      {
        vehicleId,
        previousStatus,
        status: 'broken',
        location: vehicle.location,
        reason: cleanReason
      },
      { source: AGENT_NAME }
    );
    emitAgentLog(
      bus,
      AGENT_NAME,
      'VEHICLE_BREAKDOWN',
      `${vehicle.id} (${vehicle.type}) broke down at ${vehicle.location}: ${cleanReason}`,
      { vehicleId, location: vehicle.location }
    );

    const active = assignments.get(vehicleId);
    if (active) {
      assignments.delete(vehicleId);
      bus.publish(
        EVENT_TYPES.ORDER_FAILED,
        {
          orderId: active.orderId,
          requestId: active.requestId,
          vehicleId,
          supplierId: active.supplierId,
          item: active.item,
          quantity: active.quantity,
          pickedUp: active.pickedUp,
          reason: `Vehicle ${vehicleId} broke down at ${vehicle.location}: ${cleanReason}`
        },
        { source: AGENT_NAME }
      );
    }
    return true;
  }

  function repairVehicle(vehicleId, reason = 'Field repair completed') {
    const vehicle = vehicleMap.get(vehicleId);
    if (!vehicle || vehicle.status !== 'broken') {
      return false;
    }
    vehicle.status = 'idle';
    bus.publish(
      EVENT_TYPES.VEHICLE_STATUS_CHANGED,
      {
        vehicleId,
        previousStatus: 'broken',
        status: 'idle',
        location: vehicle.location,
        reason
      },
      { source: AGENT_NAME }
    );
    emitAgentLog(bus, AGENT_NAME, 'VEHICLE_REPAIRED', `${vehicleId} repaired and idle at ${vehicle.location}`, {
      vehicleId
    });
    return true;
  }

  function refuelVehicle(vehicleId, amount = 40) {
    const vehicle = vehicleMap.get(vehicleId);
    if (!vehicle || !Number.isFinite(amount) || amount <= 0) {
      return;
    }
    vehicle.fuel = Math.min(vehicle.maxFuel, vehicle.fuel + amount);
  }

  function advanceVehicles() {
    for (const [vehicleId, assignment] of [...assignments.entries()]) {
      const vehicle = vehicleMap.get(vehicleId);
      if (!vehicle || vehicle.status !== 'en_route') {
        continue;
      }

      if (assignment.remainingPath.length > 1) {
        assignment.remainingPath.shift();
        const nextZone = assignment.remainingPath[0];
        vehicle.location = nextZone;
        vehicle.fuel = Math.max(0, vehicle.fuel - FUEL_PER_HOP);
        if (nextZone === assignment.supplierZone) {
          assignment.pickedUp = true;
        }
        bus.publish(
          EVENT_TYPES.VEHICLE_MOVED,
          {
            vehicleId,
            orderId: assignment.orderId,
            location: nextZone,
            pickedUp: assignment.pickedUp,
            remainingPath: [...assignment.remainingPath]
          },
          { source: AGENT_NAME }
        );
      }

      if (
        assignment.remainingPath.length <= 1 &&
        vehicle.location === assignment.destinationZone
      ) {
        assignments.delete(vehicleId);
        vehicle.status = 'idle';
        bus.publish(
          EVENT_TYPES.ORDER_DELIVERED,
          {
            orderId: assignment.orderId,
            requestId: assignment.requestId,
            vehicleId,
            supplierId: assignment.supplierId,
            item: assignment.item,
            quantity: assignment.quantity,
            destination: assignment.destinationZone
          },
          { source: AGENT_NAME }
        );
        bus.publish(
          EVENT_TYPES.VEHICLE_STATUS_CHANGED,
          {
            vehicleId,
            previousStatus: 'en_route',
            status: 'idle',
            location: vehicle.location,
            reason: `Delivered ${assignment.orderId}`
          },
          { source: AGENT_NAME }
        );
        emitAgentLog(
          bus,
          AGENT_NAME,
          'ORDER_DELIVERED',
          `${vehicleId} delivered ${assignment.quantity} ${assignment.item} to ${assignment.destinationZone} (${assignment.orderId})`,
          { vehicleId, orderId: assignment.orderId }
        );
      }
    }
  }

  const unsubQuery = bus.subscribe(EVENT_TYPES.VEHICLES_QUERY, (event) => {
    const { supplierZone, neededLoad, reply } = event.payload;
    if (typeof reply === 'function') {
      reply(rankVehicles(supplierZone, neededLoad));
    }
  });

  const unsubDispatched = bus.subscribe(EVENT_TYPES.ORDER_DISPATCHED, (event) => {
    const p = event.payload;
    const vehicle = vehicleMap.get(p.vehicleId);
    if (!vehicle) {
      return;
    }
    const previousStatus = vehicle.status;
    vehicle.status = 'en_route';
    assignments.set(p.vehicleId, {
      orderId: p.orderId,
      requestId: p.requestId,
      supplierId: p.supplierId,
      supplierZone: p.supplierZone,
      destinationZone: p.destinationZone,
      item: p.item,
      quantity: p.quantity,
      pickedUp: vehicle.location === p.supplierZone,
      remainingPath: [...(p.path || [vehicle.location])]
    });

    bus.publish(
      EVENT_TYPES.VEHICLE_STATUS_CHANGED,
      {
        vehicleId: p.vehicleId,
        previousStatus,
        status: 'en_route',
        location: vehicle.location,
        reason: `Assigned to ${p.orderId}`
      },
      { source: AGENT_NAME }
    );
  });

  const unsubRouteUpdated = bus.subscribe(EVENT_TYPES.ROUTE_UPDATED, (event) => {
    const { orderId, path } = event.payload;
    for (const assignment of assignments.values()) {
      if (assignment.orderId === orderId && Array.isArray(path) && path.length > 0) {
        assignment.remainingPath = [...path];
      }
    }
  });

  const unsubFailed = bus.subscribe(EVENT_TYPES.ORDER_FAILED, (event) => {
    const { orderId, vehicleId } = event.payload;
    const active = assignments.get(vehicleId);
    if (active && active.orderId === orderId) {
      assignments.delete(vehicleId);
      const vehicle = vehicleMap.get(vehicleId);
      if (vehicle && vehicle.status === 'en_route') {
        vehicle.status = 'idle';
        bus.publish(
          EVENT_TYPES.VEHICLE_STATUS_CHANGED,
          {
            vehicleId,
            previousStatus: 'en_route',
            status: 'idle',
            location: vehicle.location,
            reason: `Released from failed order ${orderId}`
          },
          { source: AGENT_NAME }
        );
      }
    }
  });

  const unsubBreakdown = bus.subscribe(EVENT_TYPES.VEHICLE_BREAKDOWN, (event) => {
    triggerBreakdown(event.payload.vehicleId, event.payload.reason);
  });

  const unsubTick = bus.subscribe(EVENT_TYPES.SIMULATION_TICK, () => {
    advanceVehicles();
  });

  function destroy() {
    unsubQuery();
    unsubDispatched();
    unsubRouteUpdated();
    unsubFailed();
    unsubBreakdown();
    unsubTick();
  }

  return {
    rankVehicles,
    triggerBreakdown,
    repairVehicle,
    refuelVehicle,
    getVehicles: () =>
      [...vehicleMap.values()].map((v) => ({
        ...v,
        activeOrderId: assignments.get(v.id)?.orderId || null
      })),
    destroy
  };
}
