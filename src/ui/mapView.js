import { HAZARD_META, createSvgElement } from './domUtils.js';

const VEHICLE_OFFSETS = [
  { dx: -44, dy: -34 },
  { dx: 44, dy: -34 },
  { dx: -46, dy: 34 },
  { dx: 46, dy: 34 },
  { dx: 0, dy: -52 }
];

/**
 * Renders the district road network, zone hazards (color + icon + text),
 * regional suppliers, fleet vehicles, and active delivery routes into an SVG element.
 * @param {SVGElement} svgRoot - Target SVG container.
 * @param {object} snapshot - Current swarm state snapshot.
 * @param {Document} [doc=globalThis.document] - Document instance.
 */
export function renderMap(svgRoot, snapshot, doc = globalThis.document) {
  if (!svgRoot) {
    return;
  }
  svgRoot.replaceChildren();

  const zoneById = new Map(snapshot.zones.map((z) => [z.id, z]));
  const roadGroup = createSvgElement(doc, 'g', { class: 'layer-roads' });
  const routeGroup = createSvgElement(doc, 'g', { class: 'layer-routes' });
  const zoneGroup = createSvgElement(doc, 'g', { class: 'layer-zones' });
  const supplierGroup = createSvgElement(doc, 'g', { class: 'layer-suppliers' });
  const vehicleGroup = createSvgElement(doc, 'g', { class: 'layer-vehicles' });

  for (const road of snapshot.roads) {
    const from = zoneById.get(road.from);
    const to = zoneById.get(road.to);
    if (!from || !to) {
      continue;
    }

    const commonAttrs = {
      fill: 'none',
      stroke: road.blocked ? '#dc2626' : '#64748b',
      'stroke-width': road.blocked ? 4 : 3,
      'stroke-dasharray': road.blocked ? '8 5' : undefined,
      'stroke-linecap': 'round'
    };

    let mx;
    let my;
    if (road.control) {
      const pathD = `M ${from.x} ${from.y} Q ${road.control.x} ${road.control.y} ${to.x} ${to.y}`;
      roadGroup.appendChild(createSvgElement(doc, 'path', { d: pathD, ...commonAttrs }));
      mx = 0.25 * from.x + 0.5 * road.control.x + 0.25 * to.x;
      my = 0.25 * from.y + 0.5 * road.control.y + 0.25 * to.y;
    } else {
      roadGroup.appendChild(
        createSvgElement(doc, 'line', {
          x1: from.x,
          y1: from.y,
          x2: to.x,
          y2: to.y,
          ...commonAttrs
        })
      );
      mx = (from.x + to.x) / 2;
      my = (from.y + to.y) / 2;
    }

    const tag = road.blocked
      ? `✖ BLOCKED (${road.isBridge ? 'Bridge' : 'Road'})`
      : `${road.distance}km${road.isBridge ? ' [Bridge]' : ''}`;
    const boxWidth = road.blocked ? 108 : road.isBridge ? 82 : 44;

    const labelBg = createSvgElement(doc, 'rect', {
      x: mx - boxWidth / 2,
      y: my - 10,
      width: boxWidth,
      height: 19,
      rx: 5,
      fill: road.blocked ? '#fef2f2' : '#ffffff',
      'fill-opacity': 0.96,
      stroke: road.blocked ? '#dc2626' : '#94a3b8',
      'stroke-width': 1.2
    });
    const labelText = createSvgElement(
      doc,
      'text',
      {
        x: mx,
        y: my + 3,
        'text-anchor': 'middle',
        'font-size': 10,
        'font-weight': road.blocked ? '700' : '600',
        fill: road.blocked ? '#991b1b' : '#1e293b'
      },
      tag
    );
    roadGroup.appendChild(labelBg);
    roadGroup.appendChild(labelText);
  }

  const activeOrders = snapshot.orders.filter((o) => o.status === 'en_route' && o.path.length > 1);
  activeOrders.forEach((order, idx) => {
    const offset = (idx % 3 - 1) * 4;
    const points = order.path
      .map((zId) => zoneById.get(zId))
      .filter(Boolean)
      .map((z) => `${z.x + offset},${z.y + offset}`)
      .join(' ');

    if (points) {
      const polyline = createSvgElement(doc, 'polyline', {
        points,
        fill: 'none',
        stroke: '#2563eb',
        'stroke-width': 4.5,
        'stroke-opacity': 0.85,
        'stroke-linejoin': 'round',
        'stroke-linecap': 'round'
      });
      routeGroup.appendChild(polyline);
    }
  });

  for (const zone of snapshot.zones) {
    const meta = HAZARD_META[zone.hazard] || HAZARD_META.blocked;
    const circle = createSvgElement(doc, 'circle', {
      cx: zone.x,
      cy: zone.y,
      r: 30,
      fill: meta.fill,
      stroke: meta.stroke,
      'stroke-width': 3.5
    });
    const shortId = zone.id.replace('ZONE_', 'Zone ');
    const titleText = createSvgElement(
      doc,
      'text',
      {
        x: zone.x,
        y: zone.y - 3,
        'text-anchor': 'middle',
        'font-size': 12,
        'font-weight': '700',
        fill: '#0f172a'
      },
      shortId
    );
    const hazardText = createSvgElement(
      doc,
      'text',
      {
        x: zone.x,
        y: zone.y + 13,
        'text-anchor': 'middle',
        'font-size': 10,
        'font-weight': '700',
        fill: meta.text
      },
      `${meta.symbol} ${meta.label}`
    );

    zoneGroup.appendChild(circle);
    zoneGroup.appendChild(titleText);
    zoneGroup.appendChild(hazardText);
  }

  for (const supplier of snapshot.suppliers) {
    const zone = zoneById.get(supplier.location);
    if (!zone) {
      continue;
    }
    const waterOut = (supplier.inventory.water || 0) === 0;
    const sx = zone.x - 42;
    const sy = zone.y + 24;
    const box = createSvgElement(doc, 'rect', {
      x: sx,
      y: sy,
      width: 84,
      height: 18,
      rx: 4,
      fill: waterOut ? '#fef2f2' : '#0f4c81',
      stroke: waterOut ? '#dc2626' : '#0a365c',
      'stroke-width': 1.5
    });
    const label = createSvgElement(
      doc,
      'text',
      {
        x: sx + 42,
        y: sy + 12,
        'text-anchor': 'middle',
        'font-size': 10,
        'font-weight': '700',
        fill: waterOut ? '#991b1b' : '#ffffff'
      },
      waterOut ? `${supplier.id}: NO H2O` : `${supplier.id} (H2O:${supplier.inventory.water})`
    );
    supplierGroup.appendChild(box);
    supplierGroup.appendChild(label);
  }

  const vehiclesByZone = new Map();
  for (const v of snapshot.vehicles) {
    if (!vehiclesByZone.has(v.location)) {
      vehiclesByZone.set(v.location, []);
    }
    vehiclesByZone.get(v.location).push(v);
  }

  for (const [zoneId, list] of vehiclesByZone.entries()) {
    const zone = zoneById.get(zoneId);
    if (!zone) {
      continue;
    }
    list.forEach((v, idx) => {
      const off = VEHICLE_OFFSETS[idx % VEHICLE_OFFSETS.length];
      const vx = zone.x + off.dx;
      const vy = zone.y + off.dy;
      const fill = v.status === 'broken' ? '#fef2f2' : v.status === 'en_route' ? '#dbeafe' : '#f1f5f9';
      const stroke = v.status === 'broken' ? '#dc2626' : v.status === 'en_route' ? '#1d4ed8' : '#475569';
      const textFill = v.status === 'broken' ? '#991b1b' : '#0f172a';
      const tag = v.status === 'en_route' ? `${v.id}▶` : v.status === 'broken' ? `${v.id}✖` : v.id;

      const pill = createSvgElement(doc, 'rect', {
        x: vx - 20,
        y: vy - 9,
        width: 40,
        height: 18,
        rx: 9,
        fill,
        stroke,
        'stroke-width': 1.5
      });
      const text = createSvgElement(
        doc,
        'text',
        {
          x: vx,
          y: vy + 4,
          'text-anchor': 'middle',
          'font-size': 10,
          'font-weight': '700',
          fill: textFill
        },
        tag
      );
      vehicleGroup.appendChild(pill);
      vehicleGroup.appendChild(text);
    });
  }

  svgRoot.appendChild(roadGroup);
  svgRoot.appendChild(routeGroup);
  svgRoot.appendChild(zoneGroup);
  svgRoot.appendChild(supplierGroup);
  svgRoot.appendChild(vehicleGroup);
}
