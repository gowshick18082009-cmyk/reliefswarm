import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createReliefSwarm } from '../src/agents/swarm.js';
import { renderActivityLog } from '../src/ui/activityLog.js';
import { handleRequestSubmit, populateZoneSelect } from '../src/ui/controls.js';
import { renderMap } from '../src/ui/mapView.js';
import { renderOrders, renderSuppliers } from '../src/ui/queuesView.js';

function createMockElement(tagName) {
  const attrs = new Map();
  const el = {
    tagName: tagName.toUpperCase(),
    children: [],
    parentNode: null,
    _textContent: '',
    value: '',
    setAttribute(name, val) {
      attrs.set(name, String(val));
    },
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    set className(val) {
      attrs.set('class', String(val));
    },
    get className() {
      return attrs.get('class') || '';
    },
    set textContent(val) {
      this._textContent = String(val);
    },
    get textContent() {
      if (this.children.length === 0) {
        return this._textContent;
      }
      return this.children.map((c) => c.textContent).join('');
    },
    get firstChild() {
      return this.children[0] || null;
    },
    get lastChild() {
      return this.children[this.children.length - 1] || null;
    },
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    insertBefore(child, refNode) {
      child.parentNode = this;
      if (!refNode) {
        this.children.push(child);
        return child;
      }
      const idx = this.children.indexOf(refNode);
      if (idx === -1) {
        this.children.push(child);
      } else {
        this.children.splice(idx, 0, child);
      }
      return child;
    },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx !== -1) {
        this.children.splice(idx, 1);
      }
      return child;
    },
    replaceChildren(...nodes) {
      this.children = [];
      for (const n of nodes) {
        this.appendChild(n);
      }
    },
    querySelector() {
      return null;
    }
  };
  return el;
}

function createMockDocument() {
  return {
    createElement(tag) {
      return createMockElement(tag);
    },
    createElementNS(_ns, tag) {
      return createMockElement(tag);
    }
  };
}

describe('UI modules', () => {
  it('renders activity log entries safely with textContent and incremental prepends', () => {
    const doc = createMockDocument();
    const listEl = doc.createElement('ol');
    const countEl = doc.createElement('span');

    const entries = [
      {
        timestamp: '2026-12-09T06:00:00.000Z',
        agent: 'DispatcherAgent',
        action: 'ORDER_DISPATCHED',
        reason: 'V1 chosen <script>alert(1)</script>'
      }
    ];

    renderActivityLog(listEl, countEl, entries, doc);
    assert.equal(countEl.textContent, '1');
    assert.equal(listEl.children.length, 1);
    assert.match(listEl.children[0].textContent, /DispatcherAgent/);
    assert.match(listEl.children[0].textContent, /<script>alert\(1\)<\/script>/);

    // Prepend a new entry and ensure incremental update keeps 2 items
    const updated = [
      {
        timestamp: '2026-12-09T06:00:05.000Z',
        agent: 'RouteAgent',
        action: 'ROUTE_UPDATED',
        reason: 'Re-routed around Zone B'
      },
      ...entries
    ];
    renderActivityLog(listEl, countEl, updated, doc);
    assert.equal(countEl.textContent, '2');
    assert.equal(listEl.children.length, 2);
    assert.match(listEl.children[0].textContent, /RouteAgent/);
  });

  it('validates relief request form input and updates feedback via textContent', () => {
    const doc = createMockDocument();
    const swarm = createReliefSwarm({ loadSeedRequests: false });
    const feedbackEl = doc.createElement('div');
    const selectEl = doc.createElement('select');
    populateZoneSelect(selectEl, swarm.weatherAgent.getZones(), doc);
    assert.equal(selectEl.children.length, 6);

    const OriginalFormData = globalThis.FormData;
    let payloadMap = {};
    globalThis.FormData = class MockFormData {
      get(key) {
        return payloadMap[key] ?? '';
      }
    };

    try {
      payloadMap = {
        location: 'ZONE_F',
        item: 'water',
        quantity: '0',
        urgency: '5',
        peopleAffected: '100',
        note: ''
      };
      const bad = handleRequestSubmit({ formEl: doc.createElement('form'), feedbackEl, swarm });
      assert.equal(bad.ok, false);
      assert.match(feedbackEl.textContent, /Quantity/);

      payloadMap = {
        location: 'ZONE_F',
        item: 'water',
        quantity: '50',
        urgency: '5',
        peopleAffected: '120',
        note: 'Main shelter'
      };
      const good = handleRequestSubmit({ formEl: doc.createElement('form'), feedbackEl, swarm });
      assert.equal(good.ok, true);
      assert.match(feedbackEl.textContent, /^Dispatched REQ-/);

      // Break all vehicles so next valid request stays Pending (never Escalated immediately)
      for (const v of swarm.fleetAgent.getVehicles()) {
        swarm.fleetAgent.triggerBreakdown(v.id, 'Test outage');
      }
      const pending = handleRequestSubmit({ formEl: doc.createElement('form'), feedbackEl, swarm });
      assert.equal(pending.ok, true);
      assert.equal(pending.request.status, 'pending');
      assert.match(feedbackEl.textContent, /^Pending \(REQ-.*waiting for an available vehicle/i);

      // Block destination so next valid request Escalates immediately and feedback shows Escalated
      swarm.weatherAgent.setHazard('ZONE_F', 'blocked', 'Bridge washout');
      const escalated = handleRequestSubmit({ formEl: doc.createElement('form'), feedbackEl, swarm });
      assert.equal(escalated.ok, true);
      assert.equal(escalated.request.status, 'escalated');
      assert.match(feedbackEl.textContent, /^Escalated \(REQ-/);
    } finally {
      globalThis.FormData = OriginalFormData;
      swarm.destroy();
    }
  });

  it('renders SVG map with text+icon hazard labels, blocked roads, and active routes', () => {
    const doc = createMockDocument();
    const swarm = createReliefSwarm({ loadSeedRequests: true });
    swarm.runScenario('flood_zone_b');
    swarm.runScenario('bridge_collapse');
    swarm.runScenario('water_outage');

    const svgEl = doc.createElement('svg');
    const snap = swarm.getSnapshot();
    renderMap(svgEl, snap, doc);

    assert.equal(svgEl.children.length, 5);
    const fullText = svgEl.textContent;
    assert.match(fullText, /◆ HIGH/);
    assert.match(fullText, /✖ BLOCKED/);
    assert.match(fullText, /SUP_1: NO H2O/);

    const ordersEl = doc.createElement('div');
    const countEl = doc.createElement('span');
    renderOrders(ordersEl, countEl, snap.orders, doc);
    assert.equal(countEl.textContent, String(snap.orders.length));

    const supEl = doc.createElement('div');
    renderSuppliers(supEl, snap.suppliers, doc);
    assert.equal(supEl.children.length, 3);
    swarm.destroy();
  });
});
