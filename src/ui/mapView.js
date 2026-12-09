import { HAZARD_META, createSvgElement } from './domUtils.js';

const VEHICLE_OFFSETS = [
  { dx: -48, dy: -40 },
  { dx: 48, dy: -40 },
  { dx: -50, dy: 38 },
  { dx: 50, dy: 38 },
  { dx: 0, dy: -56 }
];

const SHELTER_ZONES = new Set(['ZONE_B', 'ZONE_C', 'ZONE_F']);

function prefersReducedMotion() {
  return (
    typeof globalThis.matchMedia === 'function' &&
    globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function buildFloodHullPath(affectedZones) {
  if (affectedZones.length === 0) {
    return '';
  }
  if (affectedZones.length === 1) {
    const z = affectedZones[0];
    return `M ${z.x - 62} ${z.y} A 62 52 0 1 0 ${z.x + 62} ${z.y} A 62 52 0 1 0 ${z.x - 62} ${z.y} Z`;
  }
  const minX = Math.min(...affectedZones.map((z) => z.x)) - 58;
  const maxX = Math.max(...affectedZones.map((z) => z.x)) + 58;
  const minY = Math.min(...affectedZones.map((z) => z.y)) - 48;
  const maxY = Math.max(...affectedZones.map((z) => z.y)) + 48;
  return `M ${minX + 24} ${minY} L ${maxX - 24} ${minY} Q ${maxX} ${minY} ${maxX} ${minY + 24} L ${maxX} ${maxY - 24} Q ${maxX} ${maxY} ${maxX - 24} ${maxY} L ${minX + 24} ${maxY} Q ${minX} ${maxY} ${minX} ${maxY - 24} L ${minX} ${minY + 24} Q ${minX} ${minY} ${minX + 24} ${minY} Z`;
}

/**
 * Renders the stylized terrain response map with river, flood impact polygon,
 * road network, depot/shelter icons, active/alternate routes, animated vehicles,
 * and toggleable layers.
 * @param {SVGElement} svgRoot - Target SVG container.
 * @param {object} snapshot - Current swarm state snapshot.
 * @param {Document} [doc=globalThis.document] - Document instance.
 * @param {object} [options={}] - Optional UI state (pulsingZones, layers).
 */
export function renderMap(svgRoot, snapshot, doc = globalThis.document, options = {}) {
  if (!svgRoot) {
    return;
  }
  svgRoot.replaceChildren();

  const pulsingZones = options.pulsingZones || new Set();
  const layers = {
    routes: options.layers?.routes !== false,
    hazards: options.layers?.hazards !== false,
    vehicles: options.layers?.vehicles !== false
  };
  const reducedMotion = prefersReducedMotion();
  const zoneById = new Map(snapshot.zones.map((z) => [z.id, z]));

  // Keep 6 top-level layer groups for predictable SVG stacking & test compatibility
  const roadGroup = createSvgElement(doc, 'g', { class: 'layer-roads' });
  const routeGroup = createSvgElement(doc, 'g', { class: 'layer-routes' });
  const roadLabelGroup = createSvgElement(doc, 'g', { class: 'layer-road-labels' });
  const zoneGroup = createSvgElement(doc, 'g', { class: 'layer-zones' });
  const supplierGroup = createSvgElement(doc, 'g', { class: 'layer-suppliers' });
  const vehicleGroup = createSvgElement(doc, 'g', { class: 'layer-vehicles' });

  // Terrain backdrop, hatch pattern, contours, and Kaveri River
  const defs = createSvgElement(doc, 'defs');
  const pattern = createSvgElement(doc, 'pattern', {
    id: 'flood-hatch',
    width: 10,
    height: 10,
    patternUnits: 'userSpaceOnUse',
    patternTransform: 'rotate(45)'
  });
  pattern.appendChild(
    createSvgElement(doc, 'line', {
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 10,
      stroke: '#ea580c',
      'stroke-width': 2.5,
      'stroke-opacity': 0.35
    })
  );
  defs.appendChild(pattern);
  roadGroup.appendChild(defs);

  roadGroup.appendChild(
    createSvgElement(doc, 'rect', {
      x: 0,
      y: 0,
      width: 680,
      height: 490,
      class: 'terrain-bg'
    })
  );
  roadGroup.appendChild(
    createSvgElement(doc, 'path', {
      d: 'M 25 140 Q 170 40 340 95 T 650 130',
      fill: 'none',
      class: 'terrain-contour'
    })
  );
  roadGroup.appendChild(
    createSvgElement(doc, 'path', {
      d: 'M 30 370 Q 210 325 360 390 T 655 380',
      fill: 'none',
      class: 'terrain-contour'
    })
  );
  roadGroup.appendChild(
    createSvgElement(doc, 'path', {
      d: 'M 15 245 C 145 215, 240 160, 340 175 C 440 190, 505 265, 665 320',
      fill: 'none',
      class: 'river-bank'
    })
  );
  roadGroup.appendChild(
    createSvgElement(doc, 'path', {
      d: 'M 15 245 C 145 215, 240 160, 340 175 C 440 190, 505 265, 665 320',
      fill: 'none',
      class: 'river-stream'
    })
  );
  roadGroup.appendChild(
    createSvgElement(
      doc,
      'text',
      {
        x: 68,
        y: 222,
        'font-size': 10,
        'font-weight': '700',
        class: 'river-label'
      },
      '~ Kaveri River ~'
    )
  );

  // Hatched/dashed flood impact zone polygon
  if (layers.hazards) {
    const floodedZones = snapshot.zones.filter((z) => z.hazard === 'high' || z.hazard === 'blocked');
    const hullPath = buildFloodHullPath(floodedZones);
    if (hullPath) {
      zoneGroup.appendChild(
        createSvgElement(doc, 'path', {
          d: hullPath,
          fill: 'url(#flood-hatch)',
          stroke: '#ea580c',
          'stroke-width': 2,
          'stroke-dasharray': '7 5'
        })
      );
      const labelZ = floodedZones[0];
      zoneGroup.appendChild(
        createSvgElement(
          doc,
          'text',
          {
            x: labelZ.x,
            y: labelZ.y - 44,
            'text-anchor': 'middle',
            'font-size': 9.5,
            'font-weight': '700',
            fill: '#9a3412'
          },
          'FLOOD IMPACT ZONE'
        )
      );
    }
  }

  // Roads
  for (const road of snapshot.roads) {
    const from = zoneById.get(road.from);
    const to = zoneById.get(road.to);
    if (!from || !to) {
      continue;
    }

    const isAltCorridor = road.id === 'R_A_D' || road.id === 'R_D_F';
    const commonAttrs = {
      fill: 'none',
      stroke: road.blocked ? '#dc2626' : isAltCorridor ? '#64748b' : '#94a3b8',
      'stroke-width': road.blocked ? 4.5 : 3.2,
      'stroke-dasharray': road.blocked ? '9 6' : isAltCorridor ? '6 5' : undefined,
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

    roadLabelGroup.appendChild(
      createSvgElement(doc, 'rect', {
        x: mx - boxWidth / 2,
        y: my - 10,
        width: boxWidth,
        height: 20,
        rx: 6,
        fill: road.blocked ? '#fef2f2' : '#ffffff',
        'fill-opacity': 0.96,
        stroke: road.blocked ? '#dc2626' : '#94a3b8',
        'stroke-width': 1.2
      })
    );
    roadLabelGroup.appendChild(
      createSvgElement(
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
      )
    );

    if (road.blocked) {
      roadLabelGroup.appendChild(
        createSvgElement(doc, 'circle', {
          cx: mx - boxWidth / 2 - 11,
          cy: my,
          r: 9,
          fill: '#dc2626',
          stroke: '#ffffff',
          'stroke-width': 1.5
        })
      );
      roadLabelGroup.appendChild(
        createSvgElement(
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
        )
      );
    }
  }

  // Active routes (solid green) + animated moving vehicle dots
  if (layers.routes) {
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
            stroke: '#bbf7d0',
            'stroke-width': 10,
            'stroke-opacity': 0.7,
            'stroke-linejoin': 'round',
            'stroke-linecap': 'round'
          })
        );
        routeGroup.appendChild(
          createSvgElement(doc, 'polyline', {
            points,
            fill: 'none',
            stroke: '#0d6e4c',
            'stroke-width': 4.8,
            'stroke-linejoin': 'round',
            'stroke-linecap': 'round'
          })
        );

        if (!reducedMotion && layers.vehicles) {
          const mover = createSvgElement(doc, 'circle', {
            r: 5.5,
            fill: '#0d6e4c',
            stroke: '#ffffff',
            'stroke-width': 2
          });
          mover.appendChild(
            createSvgElement(doc, 'animateMotion', {
              dur: '3.2s',
              repeatCount: 'indefinite',
              path: pathD
            })
          );
          routeGroup.appendChild(mover);
        }
      }
    });
  }

  // Zones, shelter icons, pulsing rings, and hazard pills
  for (const zone of snapshot.zones) {
    const meta = layers.hazards ? HAZARD_META[zone.hazard] || HAZARD_META.blocked : HAZARD_META.low;
    if (layers.hazards && pulsingZones.has(zone.id)) {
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
        r: 34,
        fill: meta.fill,
        stroke: meta.stroke,
        'stroke-width': 3.5
      })
    );

    const shortId = zone.id.replace('ZONE_', 'Zone ');
    const prefixIcon = SHELTER_ZONES.has(zone.id) ? '⛺ ' : '';
    zoneGroup.appendChild(
      createSvgElement(doc, 'rect', {
        x: zone.x - 36,
        y: zone.y - 22,
        width: 72,
        height: 18,
        rx: 9,
        fill: '#ffffff',
        'fill-opacity': 0.94,
        stroke: '#cbd5e1',
        'stroke-width': 1
      })
    );
    zoneGroup.appendChild(
      createSvgElement(
        doc,
        'text',
        {
          x: zone.x,
          y: zone.y - 9,
          'text-anchor': 'middle',
          'font-size': 11,
          'font-weight': '700',
          fill: '#0f172a'
        },
        `${prefixIcon}${shortId}`
      )
    );

    if (layers.hazards) {
      zoneGroup.appendChild(
        createSvgElement(doc, 'rect', {
          x: zone.x - 28,
          y: zone.y + 3,
          width: 56,
          height: 17,
          rx: 8,
          fill: '#ffffff',
          'fill-opacity': 0.94,
          stroke: meta.stroke,
          'stroke-width': 1.2
        })
      );
      zoneGroup.appendChild(
        createSvgElement(
          doc,
          'text',
          {
            x: zone.x,
            y: zone.y + 15,
            'text-anchor': 'middle',
            'font-size': 9.5,
            'font-weight': '700',
            fill: meta.text
          },
          `${meta.symbol} ${meta.label}`
        )
      );
    }
  }

  // Depot markers
  for (const supplier of snapshot.suppliers) {
    const zone = zoneById.get(supplier.location);
    if (!zone) {
      continue;
    }
    const waterOut = (supplier.inventory.water || 0) === 0;
    const sx = zone.x - 49;
    const sy = zone.y + 29;
    supplierGroup.appendChild(
      createSvgElement(doc, 'rect', {
        x: sx,
        y: sy,
        width: 98,
        height: 19,
        rx: 5,
        fill: waterOut ? '#fef2f2' : '#063b2a',
        stroke: waterOut ? '#dc2626' : '#0d6e4c',
        'stroke-width': 1.5
      })
    );
    supplierGroup.appendChild(
      createSvgElement(
        doc,
        'text',
        {
          x: sx + 49,
          y: sy + 13,
          'text-anchor': 'middle',
          'font-size': 9.5,
          'font-weight': '700',
          fill: waterOut ? '#991b1b' : '#ffffff'
        },
        waterOut ? `🏭 ${supplier.id}: NO H2O` : `🏭 ${supplier.id} (${supplier.inventory.water})`
      )
    );
  }

  // Vehicle markers
  if (layers.vehicles) {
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
        const fill = v.status === 'broken' ? '#fef2f2' : v.status === 'en_route' ? '#ecfdf5' : '#f1f5f9';
        const stroke = v.status === 'broken' ? '#dc2626' : v.status === 'en_route' ? '#0d6e4c' : '#475569';
        const textFill = v.status === 'broken' ? '#991b1b' : '#0f172a';
        const tag = v.status === 'en_route' ? `🚛 ${v.id}` : v.status === 'broken' ? `✖ ${v.id}` : v.id;

        vehicleGroup.appendChild(
          createSvgElement(doc, 'rect', {
            x: vx - 24,
            y: vy - 10,
            width: 48,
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
              'font-size': 9.5,
              'font-weight': '700',
              fill: textFill
            },
            tag
          )
        );
      });
    }
  }

  svgRoot.appendChild(roadGroup);
  svgRoot.appendChild(routeGroup);
  svgRoot.appendChild(roadLabelGroup);
  svgRoot.appendChild(zoneGroup);
  svgRoot.appendChild(supplierGroup);
  svgRoot.appendChild(vehicleGroup);
}
