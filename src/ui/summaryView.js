import { SUPPLY_ITEMS } from '../bus/events.js';
import { createHtmlElement } from './domUtils.js';

/**
 * Renders the legacy 5-card metrics strip (kept for backwards compatibility with UI tests).
 * @param {HTMLElement} container - Summary strip container element.
 * @param {object} metrics - Metrics snapshot from DispatcherAgent.
 * @param {Document} [doc=globalThis.document] - Document instance.
 */
export function renderSummary(container, metrics, doc = globalThis.document) {
  if (!container || !metrics) {
    return;
  }
  container.replaceChildren();

  const items = [
    { label: 'Requests Served', value: String(metrics.requestsServed ?? 0), tone: 'good' },
    { label: 'Pending', value: String(metrics.requestsPending ?? 0), tone: 'warn' },
    { label: 'Escalated', value: String(metrics.requestsEscalated ?? 0), tone: metrics.requestsEscalated > 0 ? 'danger' : 'neutral' },
    {
      label: 'Avg Delivery Time',
      value: metrics.ordersDelivered > 0 ? `${metrics.avgDeliveryTicks} ticks` : '—',
      tone: 'neutral'
    },
    { label: 'Supplies Delivered', value: `${metrics.totalSuppliesDelivered ?? 0} units`, tone: 'good' }
  ];

  for (const item of items) {
    const card = createHtmlElement(doc, 'div', { class: `summary-card summary-${item.tone}` });
    card.appendChild(createHtmlElement(doc, 'span', { class: 'summary-label' }, item.label));
    card.appendChild(createHtmlElement(doc, 'strong', { class: 'summary-value' }, item.value));
    container.appendChild(card);
  }
}

/**
 * Renders the 4 Command Center KPI cards from the live swarm snapshot.
 * @param {HTMLElement} container - Target KPI strip container.
 * @param {object} snapshot - Current ReliefSwarm snapshot.
 * @param {Document} [doc=globalThis.document] - Document instance.
 */
export function renderCommandKpis(container, snapshot, doc = globalThis.document) {
  if (!container || !snapshot) {
    return;
  }
  container.replaceChildren();

  const metrics = snapshot.metrics || {};
  const activeOrders = snapshot.orders.filter((o) => o.status === 'en_route').length;
  const pendingReqs = metrics.requestsPending ?? 0;

  const totalFleet = snapshot.vehicles.length;
  const deployedFleet = snapshot.vehicles.filter((v) => v.status === 'en_route').length;
  const brokenFleet = snapshot.vehicles.filter((v) => v.status === 'broken').length;

  const totalSuppliers = snapshot.suppliers.length;
  const stockedSuppliers = snapshot.suppliers.filter((s) =>
    SUPPLY_ITEMS.some((item) => (s.inventory[item] || 0) > 0)
  ).length;

  const blockedRoads = snapshot.roads.filter((r) => r.blocked).length;
  const hazardZones = snapshot.zones.filter((z) => z.hazard === 'high' || z.hazard === 'blocked').length;

  const cards = [
    {
      label: 'Relief orders',
      value: `${activeOrders} active`,
      sub: `${metrics.requestsServed ?? 0} served · ${pendingReqs} pending`,
      tone: pendingReqs > 0 ? 'warn' : 'good'
    },
    {
      label: 'Fleet deployed',
      value: `${deployedFleet} / ${totalFleet}`,
      sub: `${totalFleet - deployedFleet - brokenFleet} idle · ${brokenFleet} offline`,
      tone: deployedFleet > 0 ? 'good' : 'neutral'
    },
    {
      label: 'Regional suppliers',
      value: `${stockedSuppliers} / ${totalSuppliers}`,
      sub: `${metrics.totalSuppliesDelivered ?? 0} units delivered`,
      tone: stockedSuppliers === totalSuppliers ? 'good' : 'warn'
    },
    {
      label: 'Route disruptions',
      value: `${blockedRoads} blocked`,
      sub: `${hazardZones} high/blocked zones`,
      tone: blockedRoads > 0 ? 'danger' : hazardZones > 0 ? 'warn' : 'good'
    }
  ];

  for (const item of cards) {
    const card = createHtmlElement(doc, 'article', { class: `summary-card summary-${item.tone}` });
    card.appendChild(createHtmlElement(doc, 'span', { class: 'summary-label' }, item.label));
    card.appendChild(createHtmlElement(doc, 'strong', { class: 'summary-value' }, item.value));
    card.appendChild(createHtmlElement(doc, 'span', { class: 'summary-sub' }, item.sub));
    container.appendChild(card);
  }
}
