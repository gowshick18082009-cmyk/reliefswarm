import { HAZARD_META, createSvgElement } from './domUtils.js';

const VEHICLE_OFFSETS = [
  { dx: -48, dy: -40 },
  { dx: 48, dy: -40 },
  { dx: -50, dy: 38 },
  { dx: 50, dy: 38 },
  { dx: 0, dy: -56 }
];

function prefersReducedMotion() {
  return (
    typeof globalThis.matchMedia === 'function' &&
    globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Renders the district road network, zone hazards (color + icon + text + pulse),
 * regional suppliers, fleet vehicles, and animated active routes into an SVG element.
 * @param {SVGElement} svgRoot - Target SVG container.
 * @param {object} snapshot - Current swarm state snapshot.
 * @param {Document} [doc=globalThis.document] - Document instance.
 * @param {object} [options={}] - Optional UI state (e.g. pulsingZones Set).
 */
export function renderMap(svgRoot, snapshot, doc = globalThis.document, options = {}) {
  if (!svgRoot) {
    return;
  }
  svgRoot.replaceChildren();

  const pulsingZones = options.pulsingZones || new Set();
  const reducedMotion = prefersReducedMotion();
  const zoneById = new Map(snapshot.zones.map((z) => [z.id, z]));

  const roadGroup = createSvgElement(doc, 'g', { class: 'layer-roads' });
  const routeGroup = createSvgElement(doc, 'g', { class: 'layer-routes' });
  const roadLabelGroup = createSvgElement(doc, 'g', { class: 'layer-road-labels' });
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
      'stroke-width': road.blocked ? 4.5 : 3.5,
      'stroke-dasharray': road.blocked ? '9 6' : undefined,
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
    const boxWidth = road.blocked ? 114 : road.isBridge ? 84 : 46;

    const labelBg = createSvgElement(doc, 'rect', {
      x: mx - boxWidth / 2,
      y: my - 10,
      width: boxWidth,
      height: 20,
      rx: 6,
      fill: road.blocked ? '#fef2f2' : '#ffffff',
      'fill-opacity': 0.96,
      stroke: road.blocked ? '#dc2626' : '#94a3b8',
      'stroke-width': 1.3
    });
    const labelText = createSvgElement(
      doc,
      'text',
      {
        x: mx,
        y: my + 3.5,
        'text-anchor': 'middle',
        'font-size': 10,
        'font-weight': road.blocked ? '700' : '600',
        fill: road.blocked ? '#991b1b' : '#1e293b'
      },
      tag
    );
    roadLabelGroup.appendChild(labelBg);
    roadLabelGroup.appendChild(labelText);

    if (road.blocked) {
      const iconCircle = createSvgElement(doc, 'circle', {
        cx: mx - boxWidth / 2 - 11,
        cy: my,
        r: 9,
        fill: '#dc2626',
        stroke: '#ffffff',
        'stroke-width': 1.5
      });
      const iconX = createSvgElement(
        doc,
        'text',
        {
          x: mx - boxWidth / 2 - 11,
          y: my + 3.5,
          'text-anchor': 'middle',
          'font-size': 10,
          'font-weight': '700',
          fill: '#ffffff'
        },
        '✖'
      );
      roadLabelGroup.appendChild(iconCircle);
      roadLabelGroup.appendChild(iconX);
    }
  }

  const activeOrders = snapshot.orders.filter((o) => o.status === 'en_route' && o.path.length > 1);
  activeOrders.forEach((order, idx) => {
    const offset = (idx % 3 - 1) * 4;
    const coords = order.path
      .map((zId) => zoneById.get(zId))
      .filter(Boolean)
      .map((z) => ({ x: z.x + offset, y: z.y + offset }));

    if (coords.length > 1) {
      const points = coords.map((p) => `${p.x},${p.y}`).join(' ');
      const pathD = coords.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');

      routeGroup.appendChild(
        createSvgElement(doc, 'polyline', {
          points,
          fill: 'none',
          stroke: '#93c5fd',
          'stroke-width': 9,
          'stroke-opacity': 0.5,
          'stroke-linejoin': 'round',
          'stroke-linecap': 'round'
        })
      );
      routeGroup.appendChild(
        createSvgElement(doc, 'polyline', {
          points,
          class: 'active-route-line',
          fill: 'none',
          stroke: '#2563eb',
          'stroke-width': 4.5,
          'stroke-linejoin': 'round',
          'stroke-linecap': 'round'
        })
      );

      if (!reducedMotion) {
        const mover = createSvgElement(doc, 'circle', {
          r: 5.5,
          fill: '#1d4ed8',
          stroke: '#ffffff',
          'stroke-width': 2
        });
        const motion = createSvgElement(doc, 'animateMotion', {
          dur: '3.2s',
          repeatCount: 'indefinite',
          path: pathD
        });
        mover.appendChild(motion);
        routeGroup.appendChild(mover);
      }
    }
  });

  for (const zone of snapshot.zones) {
    const meta = HAZARD_META[zone.hazard] || HAZARD_META.blocked;
    if (pulsingZones.has(zone.id)) {
      zoneGroup.appendChild(
        createSvgElement(doc, 'circle', {
          cx: zone.x,
          cy: zone.y,
          r: 40,
          fill: 'none',
          stroke: meta.stroke,
          'stroke-width': 3.5,
          class: 'zone-pulse-ring'
        })
      );
    }

    zoneGroup.appendChild(
      createSvgElement(doc, 'circle', {
        cx: zone.x,
        cy: zone.y,
        r: 36,
        fill: meta.fill,
        stroke: meta.stroke,
        'stroke-width': 4
      })
    );

    const shortId = zone.id.replace('ZONE_', 'Zone ');
    zoneGroup.appendChild(
      createSvgElement(
        doc,
        'text',
        {
          x: zone.x,
          y: zone.y - 6,
          'text-anchor': 'middle',
          'font-size': 12.5,
          'font-weight': '700',
          fill: '#0f172a'
        },
        shortId
      )
    );

    zoneGroup.appendChild(
      createSvgElement(doc, 'rect', {
        x: zone.x - 28,
        y: zone.y + 2,
        width: 56,
        height: 17,
        rx: 8,
        fill: '#ffffff',
        'fill-opacity': 0.92,
        stroke: meta.stroke,
        'stroke-width': 1
      })
    );
    zoneGroup.appendChild(
      createSvgElement(
        doc,
        'text',
        {
          x: zone.x,
          y: zone.y + 14,
          'text-anchor': 'middle',
          'font-size': 9.5,
          'font-weight': '700',
          fill: meta.text
        },
        `${meta.symbol} ${meta.label}`
      )
    );
  }

  for (const supplier of snapshot.suppliers) {
    const zone = zoneById.get(supplier.location);
    if (!zone) {
      continue;
    }
    const waterOut = (supplier.inventory.water || 0) === 0;
    const sx = zone.x - 45;
    const sy = zone.y + 29;
    supplierGroup.appendChild(
      createSvgElement(doc, 'rect', {
        x: sx,
        y: sy,
        width: 90,
        height: 19,
        rx: 5,
        fill: waterOut ? '#fef2f2' : '#0f4c81',
        stroke: waterOut ? '#dc2626' : '#0a365c',
        'stroke-width': 1.5
      })
    );
    supplierGroup.appendChild(
      createSvgElement(
        doc,
        'text',
        {
          x: sx + 45,
          y: sy + 13,
          'text-anchor': 'middle',
          'font-size': 10,
          'font-weight': '700',
          fill: waterOut ? '#991b1b' : '#ffffff'
        },
        waterOut ? `${supplier.id}: NO H2O` : `${supplier.id} (H2O:${supplier.inventory.water})`
      )
    );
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

      vehicleGroup.appendChild(
        createSvgElement(doc, 'rect', {
          x: vx - 21,
          y: vy - 10,
          width: 42,
          height: 20,
          rx: 10,
          fill,
          stroke,
          'stroke-width': 1.6
        })
      );
      vehicleGroup.appendChild(
        createSvgElement(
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
        )
      );
    });
  }

  svgRoot.appendChild(roadGroup);
  svgRoot.appendChild(routeGroup);
  svgRoot.appendChild(roadLabelGroup);
  svgRoot.appendChild(zoneGroup);
  svgRoot.appendChild(supplierGroup);
  svgRoot.appendChild(vehicleGroup);
}
