import { createHtmlElement } from './domUtils.js';

const DANGER_ACTIONS = new Set(['ORDER_FAILED', 'REQUEST_REJECTED', 'VEHICLE_BREAKDOWN', 'ROAD_BLOCKED']);
const WARN_ACTIONS = new Set(['ESCALATED', 'STOCK_DEPLETED', 'HAZARD_CHANGED', 'ROUTE_UPDATED', 'REQUEUED']);

const renderedKeysByList = new WeakMap();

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

function buildLogItem(entry, doc) {
  const severityClass = DANGER_ACTIONS.has(entry.action)
    ? 'log-entry log-danger'
    : WARN_ACTIONS.has(entry.action)
      ? 'log-entry log-warn'
      : 'log-entry';

  const item = createHtmlElement(doc, 'li', { class: severityClass });
  const meta = createHtmlElement(doc, 'div', { class: 'log-meta' });
  meta.appendChild(createHtmlElement(doc, 'span', { class: 'log-time' }, formatLogTime(entry.timestamp)));
  meta.appendChild(createHtmlElement(doc, 'span', { class: 'log-agent' }, entry.agent));
  meta.appendChild(createHtmlElement(doc, 'span', { class: 'log-action' }, entry.action));

  const reason = createHtmlElement(doc, 'div', { class: 'log-reason' }, entry.reason);
  item.appendChild(meta);
  item.appendChild(reason);
  return item;
}

/**
 * Renders the live Agent Activity Log into an aria-live ordered list using textContent only.
 * Incrementally prepends new entries when possible so screen readers announce only new actions.
 * @param {HTMLElement} listEl - Target <ol> element.
 * @param {HTMLElement | null} countEl - Optional counter badge element.
 * @param {Array<object>} entries - Log entries (newest first).
 * @param {Document} [doc=globalThis.document] - Document instance.
 */
export function renderActivityLog(listEl, countEl, entries, doc = globalThis.document) {
  if (!listEl) {
    return;
  }
  if (countEl) {
    countEl.textContent = String(entries.length);
  }

  const visible = entries.slice(0, 40);
  if (visible.length === 0) {
    renderedKeysByList.set(listEl, []);
    listEl.replaceChildren(createHtmlElement(doc, 'li', { class: 'log-entry' }, 'No agent activity yet.'));
    return;
  }

  const newKeys = visible.map(entryKey);
  const prevKeys = renderedKeysByList.get(listEl) || [];
  const topPrev = prevKeys[0];
  const matchIndex = topPrev ? newKeys.indexOf(topPrev) : -1;

  if (prevKeys.length > 0 && matchIndex === 0 && newKeys.length === prevKeys.length) {
    return;
  }

  if (prevKeys.length > 0 && matchIndex > 0) {
    const newItems = visible.slice(0, matchIndex);
    const firstChild = listEl.firstChild || null;
    for (const entry of newItems) {
      listEl.insertBefore(buildLogItem(entry, doc), firstChild);
    }
    while (listEl.children.length > 40 && listEl.lastChild) {
      listEl.removeChild(listEl.lastChild);
    }
    renderedKeysByList.set(listEl, newKeys);
    return;
  }

  listEl.replaceChildren();
  for (const entry of visible) {
    listEl.appendChild(buildLogItem(entry, doc));
  }
  renderedKeysByList.set(listEl, newKeys);
}
