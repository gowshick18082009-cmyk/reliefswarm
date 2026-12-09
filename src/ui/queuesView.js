import { SUPPLY_ITEMS } from '../bus/events.js';
import { createHtmlElement } from './domUtils.js';

/**
 * Renders delivery orders with status pills, route paths, and decision explanations.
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
    container.appendChild(createHtmlElement(doc, 'p', { class: 'item-sub' }, 'No delivery orders dispatched yet.'));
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
      createHtmlElement(doc, 'span', { class: `status-pill status-${order.status}` }, order.status.replace('_', ' '))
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
 * Renders the prioritized relief request queue.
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
    container.appendChild(createHtmlElement(doc, 'p', { class: 'item-sub' }, 'Queue is empty.'));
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
    top.appendChild(createHtmlElement(doc, 'span', { class: `status-pill status-${req.status}` }, req.status));

    const meta = createHtmlElement(
      doc,
      'p',
      { class: 'item-sub' },
      `Priority ${req.priority} | Urgency ${req.urgency}/5 | People: ${req.peopleAffected} | Delivered: ${req.fulfilledQuantity}/${req.quantity}`
    );
    card.appendChild(top);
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
 * Renders regional supplier inventories and reliability metrics.
 * @param {HTMLElement} container - Target container element.
 * @param {Array<object>} suppliers - Supplier list.
 * @param {Document} [doc=globalThis.document] - Document instance.
 */
export function renderSuppliers(container, suppliers, doc = globalThis.document) {
  if (!container) {
    return;
  }
  container.replaceChildren();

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

    const stockGrid = createHtmlElement(doc, 'div', { class: 'stock-grid' });
    for (const item of SUPPLY_ITEMS) {
      const qty = sup.inventory[item] ?? 0;
      const chip = createHtmlElement(
        doc,
        'span',
        { class: qty === 0 ? 'stock-chip empty' : 'stock-chip' },
        `${item}: ${qty}`
      );
      stockGrid.appendChild(chip);
    }

    card.appendChild(top);
    card.appendChild(stockGrid);
    container.appendChild(card);
  }
}
