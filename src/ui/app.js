import { EVENT_TYPES } from '../bus/events.js';
import { createReliefSwarm } from '../agents/swarm.js';
import { renderActivityLog } from './activityLog.js';
import { bindControls, populateZoneSelect } from './controls.js';
import { renderMap } from './mapView.js';
import { renderOrders, renderRequests, renderSuppliers } from './queuesView.js';
import { renderSummary } from './summaryView.js';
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

/**
 * Initializes the ReliefSwarm UI dashboard, subscribing solely to bus events
 * and throttling DOM updates.
 */
function initApp() {
  const elements = {
    districtLabel: document.getElementById('district-label'),
    tickCounter: document.getElementById('tick-counter'),
    summaryPanel: document.getElementById('summary-panel'),
    mapSvg: document.getElementById('district-map'),
    mapTableView: document.getElementById('map-table-view'),
    activityLog: document.getElementById('activity-log'),
    logCount: document.getElementById('log-count'),
    logFilter: document.getElementById('log-agent-filter'),
    ordersList: document.getElementById('orders-list'),
    ordersCount: document.getElementById('orders-count'),
    requestsList: document.getElementById('requests-list'),
    requestsCount: document.getElementById('requests-count'),
    suppliersList: document.getElementById('suppliers-list'),
    zoneSelect: document.getElementById('req-location'),
    requestForm: document.getElementById('request-form'),
    formFeedback: document.getElementById('form-feedback'),
    scenarioToast: document.getElementById('scenario-toast'),
    btnToggleAuto: document.getElementById('btn-toggle-auto'),
    btnStep: document.getElementById('btn-step'),
    btnReset: document.getElementById('btn-reset'),
    btnThemeToggle: document.getElementById('btn-theme-toggle'),
    btnFlood: document.getElementById('btn-scenario-flood'),
    btnBridge: document.getElementById('btn-scenario-bridge'),
    btnWater: document.getElementById('btn-scenario-water')
  };

  let swarm = null;
  let unsubscribers = [];
  let renderQueued = false;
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

  function renderAll() {
    if (!swarm) {
      return;
    }
    const snapshot = swarm.getSnapshot();
    const selectedAgent = elements.logFilter?.value || 'all';
    elements.districtLabel.textContent = `${snapshot.districtName} — Flood Response Operations`;
    elements.tickCounter.textContent = `Tick: ${snapshot.tickCount}`;
    renderSummary(elements.summaryPanel, snapshot.metrics);
    renderMap(elements.mapSvg, snapshot, document, { pulsingZones });
    renderMapTable(elements.mapTableView, snapshot);
    renderActivityLog(elements.activityLog, elements.logCount, snapshot.activityLog, document, {
      agentFilter: selectedAgent
    });
    renderOrders(elements.ordersList, elements.ordersCount, snapshot.orders);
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
    if (swarm) {
      swarm.destroy();
    }
    swarm = createReliefSwarm({ loadSeedRequests: true });
    unsubscribers = [
      ...RENDER_EVENTS.map((evtType) => swarm.bus.subscribe(evtType, scheduleRender)),
      swarm.bus.subscribe(EVENT_TYPES.HAZARD_CHANGED, (event) => {
        markZonePulsing(event.payload.zoneId);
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
    onRender: scheduleRender
  });

  mountSwarm();

  globalThis.addEventListener('beforeunload', () => {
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
