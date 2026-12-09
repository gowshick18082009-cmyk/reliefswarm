import { HAZARD_META, createHtmlElement } from './domUtils.js';

const HAZARD_DESCRIPTION = Object.freeze({
  low: 'Safe (penalty +0)',
  medium: 'Moderate caution (penalty +8)',
  high: 'High flood risk (penalty +25)',
  blocked: 'Blocked / impassable'
});

function buildTable(doc, captionText, headers, rows) {
  const wrap = createHtmlElement(doc, 'div', { class: 'table-scroll' });
  const table = createHtmlElement(doc, 'table', { class: 'data-table' });
  table.appendChild(createHtmlElement(doc, 'caption', {}, captionText));

  const thead = createHtmlElement(doc, 'thead');
  const headRow = createHtmlElement(doc, 'tr');
  for (const title of headers) {
    headRow.appendChild(createHtmlElement(doc, 'th', { scope: 'col' }, title));
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = createHtmlElement(doc, 'tbody');
  if (rows.length === 0) {
    const emptyRow = createHtmlElement(doc, 'tr');
    const td = createHtmlElement(doc, 'td', { colspan: String(headers.length) }, 'None');
    emptyRow.appendChild(td);
    tbody.appendChild(emptyRow);
  } else {
    for (const cells of rows) {
      const tr = createHtmlElement(doc, 'tr');
      cells.forEach((cell, idx) => {
        const tag = idx === 0 ? 'th' : 'td';
        const attrs = idx === 0 ? { scope: 'row' } : {};
        tr.appendChild(createHtmlElement(doc, tag, attrs, cell));
      });
      tbody.appendChild(tr);
    }
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}

/**
 * Renders an accessible table alternative for the district map covering zones,
 * vehicles, and active delivery routes.
 * @param {HTMLElement} container - Target container inside the table toggle/details region.
 * @param {object} snapshot - Current swarm snapshot.
 * @param {Document} [doc=globalThis.document] - Document instance.
 */
export function renderMapTable(container, snapshot, doc = globalThis.document) {
  if (!container || !snapshot) {
    return;
  }
  container.replaceChildren();

  const zoneRows = snapshot.zones.map((z) => {
    const meta = HAZARD_META[z.hazard] || HAZARD_META.blocked;
    const desc = HAZARD_DESCRIPTION[z.hazard] || 'Unknown';
    return [z.name, `${meta.symbol} ${meta.label} — ${desc}`, String(z.population)];
  });

  const vehicleRows = snapshot.vehicles.map((v) => [
    `${v.id} (${v.type})`,
    v.status.replace('_', ' '),
    v.location,
    `${v.fuel}/${v.maxFuel}`,
    String(v.capacity),
    v.activeOrderId || '—'
  ]);

  const activeOrders = snapshot.orders.filter((o) => o.status === 'en_route');
  const routeRows = activeOrders.map((o) => [
    o.id,
    o.vehicleId,
    `${o.supplierName} → ${o.destinationZone}`,
    o.path.join(' → '),
    String(o.totalCost)
  ]);

  container.appendChild(buildTable(doc, 'Zones & Hazard Levels', ['Zone', 'Hazard Level & Description', 'Population'], zoneRows));
  container.appendChild(
    buildTable(doc, 'Fleet Vehicles', ['Vehicle', 'Status', 'Location', 'Fuel', 'Capacity', 'Order'], vehicleRows)
  );
  container.appendChild(
    buildTable(doc, 'Active Delivery Routes', ['Order', 'Vehicle', 'Assignment', 'Route Path', 'Cost'], routeRows)
  );
}
