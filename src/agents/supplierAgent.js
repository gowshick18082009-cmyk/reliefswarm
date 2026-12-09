import { EVENT_TYPES } from '../bus/events.js';
import { scoreSupplier } from '../logic/scoring.js';
import { sanitizeText } from '../logic/validation.js';
import { emitAgentLog, queryBus } from './agentUtils.js';

const AGENT_NAME = 'SupplierAgent';

/**
 * Creates an autonomous Supplier Agent managing regional inventory depots,
 * stock reservations, depletion scenarios, and multi-factor supplier ranking.
 * @param {object} params - Agent configuration.
 * @param {object} params.bus - Shared EventBus instance.
 * @param {Array<object>} params.suppliers - Initial supplier definitions.
 * @returns {{
 *   rankSuppliers: (item: string, needed: number, destinationZone: string) => Array<object>,
 *   depleteStock: (supplierId: string, item: string, reason?: string) => boolean,
 *   restock: (supplierId: string, item: string, amount: number, reason?: string) => void,
 *   getSuppliers: () => Array<object>,
 *   destroy: () => void
 * }} SupplierAgent API.
 */
export function createSupplierAgent({ bus, suppliers }) {
  const supplierMap = new Map(
    suppliers.map((s) => [s.id, { ...s, inventory: { ...s.inventory } }])
  );

  function rankSuppliers(item, needed, destinationZone) {
    const candidates = [];
    for (const supplier of supplierMap.values()) {
      const available = supplier.inventory[item] || 0;
      if (available <= 0) {
        continue;
      }
      const route = queryBus(
        bus,
        EVENT_TYPES.ROUTE_QUERY,
        { from: supplier.location, to: destinationZone },
        AGENT_NAME
      );
      if (!route) {
        continue;
      }
      const score = scoreSupplier({
        available,
        needed,
        reliability: supplier.reliability,
        routeCostToDest: route.totalCost
      });
      candidates.push({
        supplier: { ...supplier, inventory: { ...supplier.inventory } },
        available,
        route,
        score
      });
    }

    candidates.sort((a, b) => b.score - a.score || a.route.totalCost - b.route.totalCost);
    return candidates;
  }

  function depleteStock(supplierId, item, reason = 'Stock depleted') {
    const supplier = supplierMap.get(supplierId);
    if (!supplier) {
      throw new Error(`Unknown supplier: ${supplierId}`);
    }
    const current = supplier.inventory[item] || 0;
    if (current === 0) {
      return false;
    }
    const cleanReason = sanitizeText(reason, 180) || 'Stock depleted';
    supplier.inventory[item] = 0;

    bus.publish(
      EVENT_TYPES.STOCK_CHANGED,
      { supplierId, supplierName: supplier.name, item, previous: current, quantity: 0, reason: cleanReason },
      { source: AGENT_NAME }
    );
    emitAgentLog(
      bus,
      AGENT_NAME,
      'STOCK_DEPLETED',
      `${supplier.name} ran out of ${item}: ${cleanReason}`,
      { supplierId, item }
    );
    return true;
  }

  function restock(supplierId, item, amount, reason = 'Manual restock') {
    const supplier = supplierMap.get(supplierId);
    if (!supplier || !Number.isFinite(amount) || amount <= 0) {
      return;
    }
    const previous = supplier.inventory[item] || 0;
    supplier.inventory[item] = previous + amount;
    bus.publish(
      EVENT_TYPES.STOCK_CHANGED,
      { supplierId, supplierName: supplier.name, item, previous, quantity: supplier.inventory[item], reason },
      { source: AGENT_NAME }
    );
  }

  const unsubQuery = bus.subscribe(EVENT_TYPES.SUPPLIERS_QUERY, (event) => {
    const { item, needed, destinationZone, reply, onDiagnostics } = event.payload;
    if (typeof onDiagnostics === 'function') {
      const hasAnyStock = [...supplierMap.values()].some((s) => (s.inventory[item] || 0) > 0);
      onDiagnostics({ hasAnyStock });
    }
    if (typeof reply === 'function') {
      reply(rankSuppliers(item, needed, destinationZone));
    }
  });

  const unsubReserve = bus.subscribe(EVENT_TYPES.STOCK_RESERVED, (event) => {
    const { supplierId, item, quantity, orderId } = event.payload;
    const supplier = supplierMap.get(supplierId);
    if (!supplier || quantity <= 0) {
      return;
    }
    const previous = supplier.inventory[item] || 0;
    const reserved = Math.min(previous, quantity);
    supplier.inventory[item] = previous - reserved;

    bus.publish(
      EVENT_TYPES.STOCK_CHANGED,
      {
        supplierId,
        supplierName: supplier.name,
        item,
        previous,
        quantity: supplier.inventory[item],
        reason: `Reserved ${reserved} for ${orderId}`
      },
      { source: AGENT_NAME }
    );
  });

  const unsubRelease = bus.subscribe(EVENT_TYPES.STOCK_RELEASED, (event) => {
    const { supplierId, item, quantity, orderId, reason } = event.payload;
    const supplier = supplierMap.get(supplierId);
    if (!supplier || quantity <= 0) {
      return;
    }
    const previous = supplier.inventory[item] || 0;
    supplier.inventory[item] = previous + quantity;

    bus.publish(
      EVENT_TYPES.STOCK_CHANGED,
      {
        supplierId,
        supplierName: supplier.name,
        item,
        previous,
        quantity: supplier.inventory[item],
        reason: reason || `Released ${quantity} from ${orderId}`
      },
      { source: AGENT_NAME }
    );
  });

  function destroy() {
    unsubQuery();
    unsubReserve();
    unsubRelease();
  }

  return {
    rankSuppliers,
    depleteStock,
    restock,
    getSuppliers: () => [...supplierMap.values()].map((s) => ({ ...s, inventory: { ...s.inventory } })),
    destroy
  };
}
