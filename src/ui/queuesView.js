import { SUPPLY_ITEMS } from '../bus/events.js';
import { createHtmlElement } from './domUtils.js';

const STATUS_BADGES = Object.freeze({
  pending: '⏳ Pending',
  partial: '◐ Partial',
  en_route: '🚚 En Route',
  delivered: '✔ Delivered',
  failed: '✖ Failed',
  escalated: '⚠ Escalated'
});

const STOCK_BAR_MAX = 160;
const PRIORITY_BAR_MAX = 175;

function statusBadgeText(status) {
  return STATUS_BADGES[status] || status;
}

/**
 * Renders delivery orders with icon+text status pills, route paths, and decision explanations.
 * @param {HTMLElement} container - Target container element.
 * @param {HTMLElement | null} countEl - Order count badge.
 * @param {Array<object>} orders - Order list.
 * @param {Document} [doc=globalThis.document] - Document instance.
 */
export function renderOrders(container, countEl, orders, doc = globalThis.document) {
  if (!container) {
    return;
  }
  if (countEl) {
    countEl.textContent = String(orders.length);
  }
  container.replaceChildren();

  if (orders.length === 0) {
    container.appendChild(
      createHtmlElement(doc, 'div', { class: 'empty-state' }, '📭 No delivery orders dispatched yet.')
    );
    return;
  }

  const ordered = [...orders].reverse();
  for (const order of ordered) {
    const card = createHtmlElement(doc, 'article', { class: 'item-card' });
    const top = createHtmlElement(doc, 'div', { class: 'item-card-top' });
    top.appendChild(
      createHtmlElement(
        doc,
        'span',
        { class: 'item-title' },
        `${order.id} (${order.requestId}): ${order.quantity} ${order.item} → ${order.destinationZone}`
      )
    );
    top.appendChild(
      createHtmlElement(doc, 'span', { class: `status-pill status-${order.status}` }, statusBadgeText(order.status))
    );

    const routeLine = createHtmlElement(
      doc,
      'p',
      { class: 'item-sub' },
      `Vehicle: ${order.vehicleId} | Supplier: ${order.supplierName} | Path: ${order.path.join(' → ')} (cost ${order.totalCost})`
    );
    const reasonText = order.failureReason ? `Failed: ${order.failureReason}` : order.explanation;
    const reasonLine = createHtmlElement(doc, 'p', { class: 'item-reason' }, reasonText);

    card.appendChild(top);
    card.appendChild(routeLine);
    card.appendChild(reasonLine);
    container.appendChild(card);
  }
}

/**
 * Renders active and recent relief orders as a sortable command-center table.
 * @param {HTMLElement} container - Table wrapper container.
 * @param {HTMLElement | null} countEl - Order count badge.
 * @param {Array<object>} orders - Order list.
 * @param {Array<object>} requests - Request list (for priority sorting).
 * @param {boolean} [sortByPriority=false] - Whether to sort by request priority descending.
 * @param {Document} [doc=globalThis.document] - Document instance.
 */
export function renderOrdersTable(
  container,
  countEl,
  orders,
  requests = [],
  sortByPriority = false,
  doc = globalThis.document
) {
  if (!container) {
    return;
  }
  if (countEl) {
    countEl.textContent = String(orders.length);
  }
  container.replaceChildren();

  if (orders.length === 0) {
    container.appendChild(
      createHtmlElement(doc, 'div', { class: 'empty-state' }, '📭 No relief orders dispatched yet.')
    );
    return;
  }

  const priorityByReq = new Map(requests.map((r) => [r.id, r.priority ?? 0]));
  const sorted = sortByPriority
    ? [...orders].sort((a, b) => (priorityByReq.get(b.requestId) ?? 0) - (priorityByReq.get(a.requestId) ?? 0))
    : [...orders].reverse();

  const table = createHtmlElement(doc, 'table', { class: 'data-table' });
  const thead = createHtmlElement(doc, 'thead');
  const headRow = createHtmlElement(doc, 'tr');
  for (const col of ['Order', 'Supplies', 'Destination', 'Assigned fleet', 'Status', 'ETA']) {
    headRow.appendChild(createHtmlElement(doc, 'th', { scope: 'col' }, col));
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = createHtmlElement(doc, 'tbody');
  for (const order of sorted) {
    const tr = createHtmlElement(doc, 'tr');
    const pri = priorityByReq.get(order.requestId);
    const orderCell = createHtmlElement(doc, 'th', { scope: 'row' });
    orderCell.appendChild(createHtmlElement(doc, 'div', {}, `${order.id} (${order.requestId})`));
    if (pri !== undefined) {
      const priPct = Math.min(100, Math.round((pri / PRIORITY_BAR_MAX) * 100));
      const priRow = createHtmlElement(doc, 'div', { class: 'priority-row' });
      priRow.appendChild(createHtmlElement(doc, 'span', { class: 'priority-chip' }, `Pri ${pri}`));
      const priTrack = createHtmlElement(doc, 'div', { class: 'mini-bar-track' });
      priTrack.appendChild(createHtmlElement(doc, 'div', { class: 'mini-bar-fill', style: `width: ${priPct}%` }));
      priRow.appendChild(priTrack);
      orderCell.appendChild(priRow);
    }

    const supplyCell = createHtmlElement(doc, 'td');
    supplyCell.appendChild(createHtmlElement(doc, 'div', {}, `${order.quantity} ${order.item}`));
    supplyCell.appendChild(
      createHtmlElement(doc, 'div', { class: 'order-explain-sub' }, order.failureReason || order.supplierName)
    );

    const destCell = createHtmlElement(doc, 'td');
    destCell.appendChild(createHtmlElement(doc, 'div', {}, order.destinationZone));
    destCell.appendChild(createHtmlElement(doc, 'div', { class: 'order-explain-sub' }, order.path.join(' → ')));

    const fleetCell = createHtmlElement(doc, 'td', {}, order.vehicleId);
    const statusCell = createHtmlElement(doc, 'td');
    statusCell.appendChild(
      createHtmlElement(doc, 'span', { class: `status-pill status-${order.status}` }, statusBadgeText(order.status))
    );

    const etaText =
      order.status === 'en_route'
        ? `${Math.max(1, order.path.length - 1)} ticks`
        : order.status === 'delivered'
          ? 'Delivered'
          : order.status === 'failed'
            ? 'Stopped'
            : 'Queued';
    const etaCell = createHtmlElement(doc, 'td', {}, etaText);

    tr.appendChild(orderCell);
    tr.appendChild(supplyCell);
    tr.appendChild(destCell);
    tr.appendChild(fleetCell);
    tr.appendChild(statusCell);
    tr.appendChild(etaCell);
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  container.appendChild(table);
}

/**
 * Renders the prioritized relief request queue with priority bars and status badges.
 * @param {HTMLElement} container - Target container element.
 * @param {HTMLElement | null} countEl - Request count badge.
 * @param {Array<object>} requests - Request list.
 * @param {Document} [doc=globalThis.document] - Document instance.
 */
export function renderRequests(container, countEl, requests, doc = globalThis.document) {
  if (!container) {
    return;
  }
  if (countEl) {
    countEl.textContent = String(requests.length);
  }
  container.replaceChildren();

  if (requests.length === 0) {
    container.appendChild(
      createHtmlElement(doc, 'div', { class: 'empty-state' }, '✅ No pending requests — queue is clear.')
    );
    return;
  }

  const sorted = [...requests].sort((a, b) => b.priority - a.priority);
  for (const req of sorted) {
    const card = createHtmlElement(doc, 'article', { class: 'item-card' });
    const top = createHtmlElement(doc, 'div', { class: 'item-card-top' });
    top.appendChild(
      createHtmlElement(
        doc,
        'span',
        { class: 'item-title' },
        `${req.id}: ${req.quantity} ${req.item} → ${req.location}`
      )
    );
    top.appendChild(
      createHtmlElement(doc, 'span', { class: `status-pill status-${req.status}` }, statusBadgeText(req.status))
    );

    const priorityRow = createHtmlElement(doc, 'div', { class: 'priority-row' });
    priorityRow.appendChild(
      createHtmlElement(doc, 'span', { class: 'priority-chip' }, `Priority ${req.priority}`)
    );
    const track = createHtmlElement(doc, 'div', {
      class: 'mini-bar-track',
      role: 'progressbar',
      'aria-label': `Request ${req.id} priority`,
      'aria-valuemin': '0',
      'aria-valuemax': String(PRIORITY_BAR_MAX),
      'aria-valuenow': String(Math.round(req.priority))
    });
    const pct = Math.min(100, Math.round((req.priority / PRIORITY_BAR_MAX) * 100));
    track.appendChild(
      createHtmlElement(doc, 'div', { class: 'mini-bar-fill', style: `width: ${pct}%` })
    );
    priorityRow.appendChild(track);

    const meta = createHtmlElement(
      doc,
      'p',
      { class: 'item-sub' },
      `Urgency ${req.urgency}/5 | People: ${req.peopleAffected} | Delivered: ${req.fulfilledQuantity}/${req.quantity}`
    );
    card.appendChild(top);
    card.appendChild(priorityRow);
    card.appendChild(meta);

    if (req.escalationReason) {
      card.appendChild(createHtmlElement(doc, 'p', { class: 'item-reason' }, `Escalation: ${req.escalationReason}`));
    } else if (req.pendingReason && (req.status === 'pending' || req.status === 'partial')) {
      card.appendChild(createHtmlElement(doc, 'p', { class: 'item-reason' }, `Pending: ${req.pendingReason}`));
    } else if (req.note) {
      card.appendChild(createHtmlElement(doc, 'p', { class: 'item-sub' }, `Note: ${req.note}`));
    }
    container.appendChild(card);
  }
}

/**
 * Renders regional supplier inventories with stock level progress bars and numbers.
 * @param {HTMLElement} container - Target container element.
 * @param {Array<object>} suppliers - Supplier list.
 * @param {Document} [doc=globalThis.document] - Document instance.
 */
export function renderSuppliers(container, suppliers, doc = globalThis.document) {
  if (!container) {
    return;
  }
  container.replaceChildren();

  if (suppliers.length === 0) {
    container.appendChild(
      createHtmlElement(doc, 'div', { class: 'empty-state' }, 'No regional suppliers registered.')
    );
    return;
  }

  for (const sup of suppliers) {
    const card = createHtmlElement(doc, 'article', { class: 'item-card' });
    const top = createHtmlElement(doc, 'div', { class: 'item-card-top' });
    top.appendChild(createHtmlElement(doc, 'span', { class: 'item-title' }, `${sup.name} (${sup.id})`));
    top.appendChild(
      createHtmlElement(
        doc,
        'span',
        { class: 'item-sub' },
        `${sup.location} | Rel: ${Math.round(sup.reliability * 100)}%`
      )
    );

    const bars = createHtmlElement(doc, 'div', { class: 'stock-bars' });
    for (const item of SUPPLY_ITEMS) {
      const qty = sup.inventory[item] ?? 0;
      const pct = qty === 0 ? 100 : Math.min(100, Math.round((qty / STOCK_BAR_MAX) * 100));
      const tone = qty === 0 ? 'fill-empty' : qty < 40 ? 'fill-low' : 'fill-ok';

      const row = createHtmlElement(doc, 'div', { class: 'stock-bar-row' });
      row.appendChild(createHtmlElement(doc, 'span', { class: 'stock-bar-label' }, item));
      const track = createHtmlElement(doc, 'div', {
        class: 'mini-bar-track',
        role: 'progressbar',
        'aria-label': `${sup.name} ${item} stock`,
        'aria-valuemin': '0',
        'aria-valuemax': String(STOCK_BAR_MAX),
        'aria-valuenow': String(qty)
      });
      track.appendChild(
        createHtmlElement(doc, 'div', { class: `mini-bar-fill ${tone}`, style: `width: ${pct}%` })
      );
      row.appendChild(track);
      row.appendChild(
        createHtmlElement(doc, 'span', { class: qty === 0 ? 'stock-bar-val empty' : 'stock-bar-val' }, String(qty))
      );
      bars.appendChild(row);
    }

    card.appendChild(top);
    card.appendChild(bars);
    container.appendChild(card);
  }
}
