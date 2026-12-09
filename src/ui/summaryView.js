import { createHtmlElement } from './domUtils.js';

/**
 * Renders the operations KPI summary panel (served, pending, escalated,
 * average delivery time, and total supplies delivered).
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
