import { EVENT_TYPES } from '../bus/events.js';
import { computeRequestPriority } from '../logic/scoring.js';
import { validateReliefRequest } from '../logic/validation.js';
import { emitAgentLog, queryBus } from './agentUtils.js';

const AGENT_NAME = 'DispatcherAgent';
export const MAX_PENDING_TICKS = 10;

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
 * Creates the autonomous Dispatcher orchestrator that prioritizes relief requests,
 * coordinates supplier, fleet, and route agents over the event bus, supports partial
 * fills and multi-supplier/vehicle splitting, and emits human-readable explanations.
 * @param {object} params - Agent configuration.
 * @param {object} params.bus - Shared EventBus instance.
 * @param {Array<string>} params.validZoneIds - List of recognized zone IDs.
 * @returns {{
 *   submitRequest: (rawRequest: object) => { ok: boolean, request?: object, errors?: Array<string> },
 *   processQueue: () => void,
 *   getRequests: () => Array<object>,
 *   getOrders: () => Array<object>,
 *   getMetrics: () => object,
 *   destroy: () => void
 * }} DispatcherAgent API.
 */
export function createDispatcherAgent({ bus, validZoneIds }) {
  const zoneSet = new Set(validZoneIds);
  /** @type {Map<string, object>} */
  const requests = new Map();
  /** @type {Map<string, object>} */
  const orders = new Map();

  let requestSeq = 1;
  let orderSeq = 1;
  let tickCount = 0;
  let isDispatching = false;
  let redispatchPending = false;

  function formatOrderExplanation({ vehicle, supplier, assignQty, item, avoidedZones, score, isSplit }) {
    const proximity = vehicle.location === supplier.location ? 'at depot' : 'nearest';
    const splitNote = isSplit ? ' [split shipment]' : '';
    const avoidNote = avoidedZones.length > 0 ? `; route avoids ${avoidedZones.join(', ')} (flooded/high risk)` : '';
    return `${vehicle.id} chosen (score ${score}): ${proximity} with capacity ${vehicle.capacity}; sourced ${assignQty} ${item} from ${supplier.name}${avoidNote}${splitNote}`;
  }

  function escalateRequest(req, reason) {
    if (req.status === 'escalated' && req.escalationReason === reason) {
      return;
    }
    req.status = 'escalated';
    req.pendingReason = null;
    req.escalationReason = reason;
    bus.publish(
      EVENT_TYPES.ORDER_ESCALATED,
      { requestId: req.id, location: req.location, item: req.item, remainingQuantity: req.remainingQuantity, reason },
      { source: AGENT_NAME }
    );
    emitAgentLog(bus, AGENT_NAME, 'ESCALATED', `${req.id} (${req.location}): ${reason}`, {
      requestId: req.id
    });
  }

  function markPending(req, reason) {
    const changed = req.status !== 'pending' || req.pendingReason !== reason;
    req.status = 'pending';
    req.escalationReason = null;
    req.pendingReason = reason;
    if (changed) {
      emitAgentLog(bus, AGENT_NAME, 'PENDING_RETRY', `${req.id} (${req.location}): Pending — ${reason}`, {
        requestId: req.id
      });
    }
  }

  function dispatchSingleRequest(req, hazardsMap) {
    const destHazard = hazardsMap.get(req.location) || 'blocked';
    if (destHazard === 'blocked') {
      escalateRequest(req, `Destination ${req.location} is blocked; awaiting route clearance`);
      return;
    }

    let supplierDiagnostics = { hasAnyStock: true };
    const candidates =
      queryBus(
        bus,
        EVENT_TYPES.SUPPLIERS_QUERY,
        {
          item: req.item,
          needed: req.remainingQuantity,
          destinationZone: req.location,
          onDiagnostics(diag) {
            supplierDiagnostics = diag;
          }
        },
        AGENT_NAME
      ) || [];

    if (candidates.length === 0) {
      if (!supplierDiagnostics.hasAnyStock) {
        escalateRequest(req, `Out of stock across all regional suppliers for ${req.item}`);
      } else {
        escalateRequest(req, `No safe route from stocked suppliers to ${req.location}`);
      }
      return;
    }

    let dispatchedThisPass = 0;
    const isMultiPart =
      req.inFlightQuantity > 0 ||
      req.fulfilledQuantity > 0 ||
      candidates[0].available < req.remainingQuantity;

    for (const cand of candidates) {
      let available = cand.available;
      while (req.remainingQuantity > 0 && available > 0) {
        const neededNow = Math.min(req.remainingQuantity, available);
        const vehicles =
          queryBus(
            bus,
            EVENT_TYPES.VEHICLES_QUERY,
            { supplierZone: cand.supplier.location, neededLoad: neededNow },
            AGENT_NAME
          ) || [];

        if (vehicles.length === 0) {
          break;
        }

        const chosen = vehicles[0];
        const assignQty = Math.min(neededNow, chosen.vehicle.capacity);
        const orderId = `ORD-${orderSeq++}`;
        const combinedPath = mergePaths(chosen.routeToSupplier.path, cand.route.path);
        const avoidedZones = [...new Set([...chosen.routeToSupplier.avoidedZones, ...cand.route.avoidedZones])];
        const totalCost = Number((chosen.routeToSupplier.totalCost + cand.route.totalCost).toFixed(2));
        const splitFlag = isMultiPart || assignQty < req.remainingQuantity;
        const explanation = formatOrderExplanation({
          vehicle: chosen.vehicle,
          supplier: cand.supplier,
          assignQty,
          item: req.item,
          avoidedZones,
          score: chosen.score,
          isSplit: splitFlag
        });

        const order = {
          id: orderId,
          requestId: req.id,
          supplierId: cand.supplier.id,
          supplierName: cand.supplier.name,
          supplierZone: cand.supplier.location,
          vehicleId: chosen.vehicle.id,
          destinationZone: req.location,
          item: req.item,
          quantity: assignQty,
          status: 'en_route',
          path: combinedPath,
          totalCost,
          avoidedZones,
          explanation,
          createdAtTick: tickCount,
          deliveredAtTick: null,
          failureReason: null
        };
        orders.set(orderId, order);

        req.remainingQuantity -= assignQty;
        req.inFlightQuantity += assignQty;
        req.escalationReason = null;
        req.status = req.remainingQuantity === 0 ? 'en_route' : 'partial';
        available -= assignQty;
        dispatchedThisPass += assignQty;

        bus.publish(
          EVENT_TYPES.STOCK_RESERVED,
          { supplierId: cand.supplier.id, item: req.item, quantity: assignQty, orderId },
          { source: AGENT_NAME }
        );
        bus.publish(EVENT_TYPES.ORDER_CREATED, { ...order }, { source: AGENT_NAME });
        bus.publish(
          EVENT_TYPES.ORDER_DISPATCHED,
          {
            orderId,
            requestId: req.id,
            supplierId: cand.supplier.id,
            vehicleId: chosen.vehicle.id,
            item: req.item,
            quantity: assignQty,
            supplierZone: cand.supplier.location,
            destinationZone: req.location,
            vehicleLocation: chosen.vehicle.location,
            path: combinedPath,
            totalCost,
            explanation
          },
          { source: AGENT_NAME }
        );
        emitAgentLog(bus, AGENT_NAME, 'ORDER_DISPATCHED', `${orderId} -> ${req.location}: ${explanation}`, {
          orderId,
          requestId: req.id
        });
      }
      if (req.remainingQuantity === 0) {
        break;
      }
    }

    if (req.remainingQuantity > 0 && dispatchedThisPass === 0 && req.inFlightQuantity === 0) {
      const ticksWaiting = tickCount - req.createdAtTick;
      if (ticksWaiting >= MAX_PENDING_TICKS) {
        escalateRequest(
          req,
          `Exceeded ${MAX_PENDING_TICKS}-tick wait limit for an available vehicle (${req.remainingQuantity} ${req.item} to ${req.location})`
        );
      } else {
        markPending(req, `waiting for an available vehicle (wait ${ticksWaiting}/${MAX_PENDING_TICKS} ticks)`);
      }
    } else if (req.remainingQuantity > 0 && dispatchedThisPass > 0) {
      req.status = 'partial';
      req.pendingReason = `waiting for vehicle for remaining ${req.remainingQuantity} ${req.item}`;
      emitAgentLog(
        bus,
        AGENT_NAME,
        'PARTIAL_FILL',
        `${req.id}: dispatched ${dispatchedThisPass} ${req.item}; ${req.remainingQuantity} still pending`,
        { requestId: req.id }
      );
    }
  }

  function processQueue() {
    if (isDispatching) {
      redispatchPending = true;
      return;
    }
    isDispatching = true;
    try {
      const hazardSnapshot = queryBus(bus, EVENT_TYPES.HAZARDS_QUERY, {}, AGENT_NAME);
      if (!hazardSnapshot) {
        return;
      }
      const { hazardsMap, allBlocked } = hazardSnapshot;

      const activeRequests = [...requests.values()].filter(
        (r) => r.remainingQuantity > 0 && r.status !== 'delivered'
      );

      for (const req of activeRequests) {
        req.priority = computeRequestPriority(req, hazardsMap.get(req.location) || 'blocked');
      }

      if (allBlocked) {
        for (const req of activeRequests) {
          escalateRequest(
            req,
            'All zones are blocked; manual air-drop or emergency command intervention required'
          );
        }
        return;
      }

      activeRequests.sort((a, b) => b.priority - a.priority || a.seq - b.seq);
      for (const req of activeRequests) {
        dispatchSingleRequest(req, hazardsMap);
      }
    } finally {
      isDispatching = false;
      if (redispatchPending) {
        redispatchPending = false;
        processQueue();
      }
    }
  }

  function submitRequest(rawRequest) {
    const validation = validateReliefRequest(rawRequest, zoneSet);
    if (!validation.valid) {
      const reason = validation.errors.join('; ');
      bus.publish(
        EVENT_TYPES.REQUEST_REJECTED,
        { rawRequest, errors: validation.errors, reason },
        { source: AGENT_NAME }
      );
      emitAgentLog(bus, AGENT_NAME, 'REQUEST_REJECTED', `Invalid relief request rejected: ${reason}`);
      return { ok: false, errors: validation.errors };
    }

    const v = validation.value;
    const id = v.id && !requests.has(v.id) ? v.id : `REQ-${100 + requestSeq}`;
    const hazardSnapshot = queryBus(bus, EVENT_TYPES.HAZARDS_QUERY, {}, AGENT_NAME);
    const destHazard = hazardSnapshot?.hazardsMap?.get(v.location) || 'low';

    const request = {
      ...v,
      id,
      seq: requestSeq++,
      remainingQuantity: v.quantity,
      fulfilledQuantity: 0,
      inFlightQuantity: 0,
      status: 'pending',
      pendingReason: null,
      escalationReason: null,
      priority: computeRequestPriority(v, destHazard),
      createdAtTick: tickCount
    };
    requests.set(id, request);
    emitAgentLog(
      bus,
      AGENT_NAME,
      'REQUEST_ACCEPTED',
      `${id} queued for ${request.location}: ${request.quantity} ${request.item} (priority ${request.priority})`,
      { requestId: id }
    );
    processQueue();
    return { ok: true, request: { ...requests.get(id) } };
  }

  const unsubSubmit = bus.subscribe(EVENT_TYPES.REQUEST_SUBMITTED, (event) => {
    submitRequest(event.payload.request ?? event.payload);
  });

  const unsubDelivered = bus.subscribe(EVENT_TYPES.ORDER_DELIVERED, (event) => {
    const { orderId } = event.payload;
    const order = orders.get(orderId);
    if (!order) {
      return;
    }
    order.status = 'delivered';
    order.deliveredAtTick = tickCount;
    const req = requests.get(order.requestId);
    if (req) {
      req.inFlightQuantity = Math.max(0, req.inFlightQuantity - order.quantity);
      req.fulfilledQuantity += order.quantity;
      if (req.fulfilledQuantity >= req.quantity) {
        req.status = 'delivered';
        req.remainingQuantity = 0;
      }
    }
  });

  const unsubFailed = bus.subscribe(EVENT_TYPES.ORDER_FAILED, (event) => {
    const { orderId, reason, pickedUp } = event.payload;
    const order = orders.get(orderId);
    if (!order || order.status === 'failed') {
      return;
    }
    order.status = 'failed';
    order.failureReason = reason;

    if (!pickedUp) {
      bus.publish(
        EVENT_TYPES.STOCK_RELEASED,
        {
          supplierId: order.supplierId,
          item: order.item,
          quantity: order.quantity,
          orderId,
          reason: `Released uncollected stock after ${orderId} failed`
        },
        { source: AGENT_NAME }
      );
    }

    const req = requests.get(order.requestId);
    if (req) {
      req.inFlightQuantity = Math.max(0, req.inFlightQuantity - order.quantity);
      req.remainingQuantity += order.quantity;
      req.status = 'pending';
      req.escalationReason = null;
    }
    emitAgentLog(bus, AGENT_NAME, 'REQUEUED', `${orderId} failed (${reason}); re-dispatching ${order.quantity} ${order.item}`, {
      orderId
    });
    processQueue();
  });

  const unsubRouteUpdated = bus.subscribe(EVENT_TYPES.ROUTE_UPDATED, (event) => {
    const { orderId, path, totalCost, avoidedZones, reason } = event.payload;
    const order = orders.get(orderId);
    if (order) {
      order.path = [...path];
      order.totalCost = totalCost;
      order.avoidedZones = [...avoidedZones];
      order.explanation = `${order.explanation} | Re-routed: ${reason}`;
    }
  });

  const unsubHazard = bus.subscribe(EVENT_TYPES.HAZARD_CHANGED, () => processQueue());
  const unsubRoadRestored = bus.subscribe(EVENT_TYPES.ROAD_RESTORED, () => processQueue());
  const unsubStock = bus.subscribe(EVENT_TYPES.STOCK_CHANGED, () => processQueue());
  const unsubVehicle = bus.subscribe(EVENT_TYPES.VEHICLE_STATUS_CHANGED, (event) => {
    if (event.payload.status === 'idle') {
      processQueue();
    }
  });

  const unsubTick = bus.subscribe(EVENT_TYPES.SIMULATION_TICK, () => {
    tickCount += 1;
    for (const req of requests.values()) {
      if (req.remainingQuantity > 0 && req.status !== 'delivered') {
        req.waitingMinutes += 2;
      }
    }
    processQueue();
  });

  function getMetrics() {
    const allOrders = [...orders.values()];
    const deliveredOrders = allOrders.filter((o) => o.status === 'delivered');
    const allRequests = [...requests.values()];
    const servedRequests = allRequests.filter((r) => r.status === 'delivered').length;
    const totalSuppliesDelivered = deliveredOrders.reduce((sum, o) => sum + o.quantity, 0);
    const avgTicks =
      deliveredOrders.length > 0
        ? Number(
            (
              deliveredOrders.reduce(
                (sum, o) => sum + Math.max(1, (o.deliveredAtTick ?? 0) - o.createdAtTick),
                0
              ) / deliveredOrders.length
            ).toFixed(1)
          )
        : 0;

    return {
      requestsTotal: allRequests.length,
      requestsServed: servedRequests,
      requestsPending: allRequests.filter((r) => r.status === 'pending' || r.status === 'partial').length,
      requestsEnRoute: allRequests.filter((r) => r.status === 'en_route').length,
      requestsEscalated: allRequests.filter((r) => r.status === 'escalated').length,
      ordersTotal: allOrders.length,
      ordersDelivered: deliveredOrders.length,
      ordersEnRoute: allOrders.filter((o) => o.status === 'en_route').length,
      ordersFailed: allOrders.filter((o) => o.status === 'failed').length,
      totalSuppliesDelivered,
      avgDeliveryTicks: avgTicks
    };
  }

  function destroy() {
    unsubSubmit();
    unsubDelivered();
    unsubFailed();
    unsubRouteUpdated();
    unsubHazard();
    unsubRoadRestored();
    unsubStock();
    unsubVehicle();
    unsubTick();
  }

  return {
    submitRequest,
    processQueue,
    getRequests: () => [...requests.values()].map((r) => ({ ...r })),
    getOrders: () => [...orders.values()].map((o) => ({ ...o, path: [...o.path] })),
    getMetrics,
    destroy
  };
}
