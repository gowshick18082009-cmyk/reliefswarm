import { createHtmlElement } from './domUtils.js';

const AGENT_ICONS = Object.freeze({
  WeatherAgent: '🌦',
  RouteAgent: '🗺',
  SupplierAgent: '📦',
  FleetAgent: '🚛',
  DispatcherAgent: '🧭'
});

const AGENT_ROLES = Object.freeze({
  WeatherAgent: 'Weather watch',
  RouteAgent: 'Route planning',
  SupplierAgent: 'Supply matching',
  FleetAgent: 'Fleet dispatch',
  DispatcherAgent: 'Dispatch coordination'
});

const renderedStateByList = new WeakMap();

/**
 * Formats an ISO timestamp into relative elapsed text (e.g. "just now", "18s ago").
 * @param {string} isoTimestamp - ISO-8601 timestamp string.
 * @param {number} [nowMs=Date.now()] - Reference timestamp in ms.
 * @returns {string} Relative time label.
 */
export function formatRelativeTime(isoTimestamp, nowMs = Date.now()) {
  const ts = Date.parse(isoTimestamp);
  if (Number.isNaN(ts)) {
    return 'just now';
  }
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 5) {
    return 'just now';
  }
  if (diffSec < 60) {
    return `${diffSec}s ago`;
  }
  const diffMin = Math.floor(diffSec / 60);
  return `${diffMin}m ago`;
}

/**
 * Renders the concise rule-based Agent Coordination summary panel beside the map.
 * @param {HTMLElement} container - Target list container.
 * @param {Array<object>} entries - Activity log entries (newest first).
 * @param {Document} [doc=globalThis.document] - Document instance.
 */
export function renderAgentCoordination(container, entries, doc = globalThis.document) {
  if (!container) {
    return;
  }
  container.replaceChildren();
  const recent = entries.slice(0, 5);
  if (recent.length === 0) {
    container.appendChild(
      createHtmlElement(doc, 'div', { class: 'empty-state' }, 'No rule-based agent actions recorded yet.')
    );
    return;
  }

  for (const entry of recent) {
    const icon = AGENT_ICONS[entry.agent] || '⚙';
    const role = AGENT_ROLES[entry.agent] || 'Rule evaluation';
    const card = createHtmlElement(doc, 'div', {
      class: `coord-item agent-${entry.agent || 'System'}`
    });

    const top = createHtmlElement(doc, 'div', { class: 'coord-top' });
    top.appendChild(
      createHtmlElement(doc, 'span', { class: 'coord-role' }, `${icon} ${role} · ${entry.agent}`)
    );
    top.appendChild(
      createHtmlElement(doc, 'span', { class: 'coord-time' }, formatRelativeTime(entry.timestamp))
    );

    const msg = createHtmlElement(doc, 'p', { class: 'coord-msg' }, entry.reason);
    card.appendChild(top);
    card.appendChild(msg);
    container.appendChild(card);
  }
}

/**
 * Formats an ISO timestamp into HH:MM:SS for concise operator reading.
 * @param {string} isoTimestamp - ISO-8601 timestamp string.
 * @returns {string} Formatted local time string.
 */
export function formatLogTime(isoTimestamp) {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return '--:--:--';
  }
  return date.toTimeString().slice(0, 8);
}

function entryKey(entry) {
  return `${entry.timestamp}|${entry.agent}|${entry.action}|${entry.reason}`;
}

function buildLogItem(entry, doc, isNew = false) {
  const agentClass = AGENT_ICONS[entry.agent] ? `agent-${entry.agent}` : '';
  const newClass = isNew ? 'log-new' : '';
  const item = createHtmlElement(doc, 'li', {
    class: ['log-entry', agentClass, newClass].filter(Boolean).join(' ')
  });

  const icon = AGENT_ICONS[entry.agent] || '🤖';
  const meta = createHtmlElement(doc, 'div', { class: 'log-meta' });
  meta.appendChild(createHtmlElement(doc, 'span', { class: 'log-time' }, formatLogTime(entry.timestamp)));
  meta.appendChild(createHtmlElement(doc, 'span', { class: 'log-agent' }, `${icon} ${entry.agent}`));
  meta.appendChild(createHtmlElement(doc, 'span', { class: 'log-action' }, entry.action));

  const reason = createHtmlElement(doc, 'div', { class: 'log-reason' }, entry.reason);
  item.appendChild(meta);
  item.appendChild(reason);
  return item;
}

/**
 * Renders the live Agent Activity Log into an aria-live ordered list using textContent only.
 * Supports filtering by agent and incrementally prepends new entries with a highlight class.
 * @param {HTMLElement} listEl - Target <ol> element.
 * @param {HTMLElement | null} countEl - Optional counter badge element.
 * @param {Array<object>} entries - Log entries (newest first).
 * @param {Document} [doc=globalThis.document] - Document instance.
 * @param {object} [options={}] - Optional filter settings ({ agentFilter }).
 */
export function renderActivityLog(listEl, countEl, entries, doc = globalThis.document, options = {}) {
  if (!listEl) {
    return;
  }
  const agentFilter = options.agentFilter || 'all';
  const filtered =
    agentFilter === 'all' ? entries : entries.filter((entry) => entry.agent === agentFilter);

  if (countEl) {
    countEl.textContent = String(filtered.length);
  }

  const visible = filtered.slice(0, 40);
  if (visible.length === 0) {
    renderedStateByList.set(listEl, { filter: agentFilter, keys: [] });
    listEl.replaceChildren(
      createHtmlElement(doc, 'li', { class: 'empty-state' }, 'No matching agent activity yet.')
    );
    return;
  }

  const newKeys = visible.map(entryKey);
  const prevState = renderedStateByList.get(listEl) || { filter: null, keys: [] };
  const sameFilter = prevState.filter === agentFilter;
  const topPrev = sameFilter ? prevState.keys[0] : null;
  const matchIndex = topPrev ? newKeys.indexOf(topPrev) : -1;

  if (sameFilter && prevState.keys.length > 0 && matchIndex === 0 && newKeys.length === prevState.keys.length) {
    return;
  }

  if (sameFilter && prevState.keys.length > 0 && matchIndex > 0) {
    const newItems = visible.slice(0, matchIndex);
    const firstChild = listEl.firstChild || null;
    for (const entry of newItems) {
      listEl.insertBefore(buildLogItem(entry, doc, true), firstChild);
    }
    while (listEl.children.length > 40 && listEl.lastChild) {
      listEl.removeChild(listEl.lastChild);
    }
    renderedStateByList.set(listEl, { filter: agentFilter, keys: newKeys });
    return;
  }

  listEl.replaceChildren();
  for (const entry of visible) {
    listEl.appendChild(buildLogItem(entry, doc, false));
  }
  renderedStateByList.set(listEl, { filter: agentFilter, keys: newKeys });
}
