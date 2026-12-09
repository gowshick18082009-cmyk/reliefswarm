import { EVENT_TYPES } from '../bus/events.js';
import { createReliefSwarm } from '../agents/swarm.js';
import { renderActivityLog, renderAgentCoordination } from './activityLog.js';
import { bindControls, populateZoneSelect } from './controls.js';
import { renderMap } from './mapView.js';
import { renderOrdersTable, renderRequests, renderSuppliers } from './queuesView.js';
import { renderCommandKpis } from './summaryView.js';
import { renderMapTable } from './tableView.js';

const RENDER_EVENTS = [
  EVENT_TYPES.HAZARD_CHANGED,
  EVENT_TYPES.ROAD_BLOCKED,
  EVENT_TYPES.ROAD_RESTORED,
  EVENT_TYPES.STOCK_CHANGED,
  EVENT_TYPES.VEHICLE_STATUS_CHANGED,
  EVENT_TYPES.VEHICLE_MOVED,
  EVENT_TYPES.ROUTE_UPDATED,
  EVENT_TYPES.ORDER_CREATED,
  EVENT_TYPES.ORDER_DISPATCHED,
  EVENT_TYPES.ORDER_DELIVERED,
  EVENT_TYPES.ORDER_FAILED,
  EVENT_TYPES.ORDER_ESCALATED,
  EVENT_TYPES.REQUEST_REJECTED,
  EVENT_TYPES.AGENT_LOG
];

function formatDateTime(date = new Date()) {
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function updateAlertAndStatus(elements, snapshot, latestAlert) {
  const blockedRoads = snapshot.roads.filter((r) => r.blocked);
  const criticalZones = snapshot.zones.filter((z) => z.hazard === 'blocked' || z.hazard === 'high');

  if (elements.incidentStatusChip) {
    if (blockedRoads.length > 0 || criticalZones.some((z) => z.hazard === 'blocked')) {
      elements.incidentStatusChip.className = 'status-chip status-alert';
      elements.incidentStatusChip.textContent = '⚠ Disruption active';
    } else {
      elements.incidentStatusChip.className = 'status-chip status-active';
      elements.incidentStatusChip.textContent = '● Active response';
    }
  }

  if (!elements.alertBanner) {
    return;
  }
  if (latestAlert) {
    elements.alertBanner.className = latestAlert.critical ? 'alert-banner banner-critical' : 'alert-banner';
    elements.alertBanner.textContent = latestAlert.text;
    return;
  }
  if (blockedRoads.length > 0) {
    elements.alertBanner.className = 'alert-banner banner-critical';
    elements.alertBanner.textContent = `Road closed: ${blockedRoads[0].name} (${blockedRoads[0].from} ↔ ${blockedRoads[0].to}) — active routes detoured.`;
    return;
  }
  if (criticalZones.length > 0) {
    elements.alertBanner.className = 'alert-banner';
    elements.alertBanner.textContent = `Flood advisory: ${criticalZones.map((z) => z.name).join(', ')} at ${criticalZones[0].hazard.toUpperCase()} hazard.`;
    return;
  }
  elements.alertBanner.className = 'alert-banner';
  elements.alertBanner.textContent = 'All primary corridors open — autonomous dispatch active.';
}

/**
 * Initializes the ReliefSwarm Command Center UI, subscribing solely to bus events
 * and throttling DOM updates.
 */
function initApp() {
  const elements = {
    sidebar: document.querySelector('.sidebar'),
    btnNavToggle: document.getElementById('btn-nav-toggle'),
    navLinks: [...document.querySelectorAll('.nav-link')],
    tickCounter: document.getElementById('tick-counter'),
    currentDatetime: document.getElementById('current-datetime'),
    incidentStatusChip: document.getElementById('incident-status-chip'),
    alertBanner: document.getElementById('alert-banner'),
    summaryPanel: document.getElementById('summary-panel'),
    mapSvg: document.getElementById('district-map'),
    layerRoutes: document.getElementById('layer-routes'),
    layerHazards: document.getElementById('layer-hazards'),
    layerVehicles: document.getElementById('layer-vehicles'),
    coordList: document.getElementById('agent-coordination-list'),
    btnAskAdvisor: document.getElementById('btn-ask-advisor'),
    advisorOutput: document.getElementById('advisor-output'),
    mapTableView: document.getElementById('map-table-view'),
    activityLog: document.getElementById('activity-log'),
    logCount: document.getElementById('log-count'),
    logFilter: document.getElementById('log-agent-filter'),
    ordersList: document.getElementById('orders-list'),
    ordersCount: document.getElementById('orders-count'),
    btnSortOrders: document.getElementById('btn-sort-orders'),
    requestsList: document.getElementById('requests-list'),
    requestsCount: document.getElementById('requests-count'),
    suppliersList: document.getElementById('suppliers-list'),
    formSection: document.getElementById('form-section'),
    zoneSelect: document.getElementById('req-location'),
    requestForm: document.getElementById('request-form'),
    formFeedback: document.getElementById('form-feedback'),
    scenarioToast: document.getElementById('scenario-toast'),
    btnToggleAuto: document.getElementById('btn-toggle-auto'),
    btnStep: document.getElementById('btn-step'),
    btnReset: document.getElementById('btn-reset'),
    btnThemeToggle: document.getElementById('btn-theme-toggle'),
    btnNewOrder: document.getElementById('btn-new-order'),
    btnFlood: document.getElementById('btn-scenario-flood'),
    btnBridge: document.getElementById('btn-scenario-bridge'),
    btnWater: document.getElementById('btn-scenario-water')
  };

  let swarm = null;
  let unsubscribers = [];
  let renderQueued = false;
  let sortByPriority = false;
  let latestAlert = null;
  const pulsingZones = new Set();
  const pulseTimers = new Map();

  function clearPulseTimers() {
    for (const timer of pulseTimers.values()) {
      clearTimeout(timer);
    }
    pulseTimers.clear();
    pulsingZones.clear();
  }

  function markZonePulsing(zoneId) {
    pulsingZones.add(zoneId);
    if (pulseTimers.has(zoneId)) {
      clearTimeout(pulseTimers.get(zoneId));
    }
    const timer = setTimeout(() => {
      pulsingZones.delete(zoneId);
      pulseTimers.delete(zoneId);
      scheduleRender();
    }, 3500);
    pulseTimers.set(zoneId, timer);
  }

  function updateClock() {
    if (elements.currentDatetime) {
      elements.currentDatetime.textContent = formatDateTime();
    }
  }

  function renderAll() {
    if (!swarm) {
      return;
    }
    const snapshot = swarm.getSnapshot();
    const selectedAgent = elements.logFilter?.value || 'all';
    elements.tickCounter.textContent = `Tick: ${snapshot.tickCount}`;
    updateClock();
    updateAlertAndStatus(elements, snapshot, latestAlert);
    renderCommandKpis(elements.summaryPanel, snapshot);
    const layers = {
      routes: elements.layerRoutes ? elements.layerRoutes.checked : true,
      hazards: elements.layerHazards ? elements.layerHazards.checked : true,
      vehicles: elements.layerVehicles ? elements.layerVehicles.checked : true
    };
    renderMap(elements.mapSvg, snapshot, document, { pulsingZones, layers });
    renderAgentCoordination(elements.coordList, snapshot.activityLog);
    renderMapTable(elements.mapTableView, snapshot);
    renderActivityLog(elements.activityLog, elements.logCount, snapshot.activityLog, document, {
      agentFilter: selectedAgent
    });
    renderOrdersTable(
      elements.ordersList,
      elements.ordersCount,
      snapshot.orders,
      snapshot.requests,
      sortByPriority
    );
    renderRequests(elements.requestsList, elements.requestsCount, snapshot.requests);
    renderSuppliers(elements.suppliersList, snapshot.suppliers);
  }

  function scheduleRender() {
    if (renderQueued) {
      return;
    }
    renderQueued = true;
    const raf = globalThis.requestAnimationFrame || ((fn) => setTimeout(fn, 16));
    raf(() => {
      renderQueued = false;
      renderAll();
    });
  }

  function mountSwarm() {
    for (const unsub of unsubscribers) {
      unsub();
    }
    unsubscribers = [];
    clearPulseTimers();
    latestAlert = null;
    if (swarm) {
      swarm.destroy();
    }
    swarm = createReliefSwarm({ loadSeedRequests: true });
    unsubscribers = [
      ...RENDER_EVENTS.map((evtType) => swarm.bus.subscribe(evtType, scheduleRender)),
      swarm.bus.subscribe(EVENT_TYPES.HAZARD_CHANGED, (event) => {
        const { zoneId, zoneName, newLevel, reason } = event.payload;
        markZonePulsing(zoneId);
        latestAlert = {
          critical: newLevel === 'blocked' || newLevel === 'high',
          text: `Hazard alert (${zoneName || zoneId} → ${newLevel.toUpperCase()}): ${reason}`
        };
      }),
      swarm.bus.subscribe(EVENT_TYPES.ROAD_BLOCKED, (event) => {
        const { name, from, to, reason } = event.payload;
        latestAlert = {
          critical: true,
          text: `Bridge/road closed: ${name} (${from} ↔ ${to}) — ${reason}. Active routes re-routed.`
        };
      }),
      swarm.bus.subscribe(EVENT_TYPES.ROAD_RESTORED, (event) => {
        const { name, reason } = event.payload;
        latestAlert = {
          critical: false,
          text: `Corridor restored: ${name} reopened (${reason}).`
        };
      })
    ];
    populateZoneSelect(elements.zoneSelect, swarm.weatherAgent.getZones());
    elements.formFeedback.textContent = '';
    renderAll();
  }

  const cleanupControls = bindControls({
    elements,
    getSwarm: () => swarm,
    onReset: mountSwarm,
    onRender: scheduleRender,
    onSortToggle(nextSort) {
      sortByPriority = nextSort;
    }
  });

  const clockInterval = setInterval(updateClock, 30000);
  mountSwarm();

  globalThis.addEventListener('beforeunload', () => {
    clearInterval(clockInterval);
    cleanupControls();
    clearPulseTimers();
    for (const unsub of unsubscribers) {
      unsub();
    }
    if (swarm) {
      swarm.destroy();
    }
  });
}

if (typeof document !== 'undefined') {
  initApp();
}
