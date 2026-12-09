import { isValidEventType } from './events.js';

const MAX_HISTORY_SIZE = 500;

/**
 * Creates a typed publish/subscribe event bus for inter-agent communication.
 * Agents communicate exclusively through events published on this bus.
 * @returns {{
 *   subscribe: (type: string, handler: Function) => () => void,
 *   unsubscribe: (type: string, handler: Function) => void,
 *   publish: (type: string, payload?: object, meta?: object) => object,
 *   clear: () => void,
 *   getHistory: () => Array<object>
 * }} Event bus instance.
 */
export function createEventBus() {
  /** @type {Map<string, Set<Function>>} */
  const listeners = new Map();
  /** @type {Array<object>} */
  const history = [];

  function assertEventType(type) {
    if (!isValidEventType(type)) {
      throw new TypeError(`Unknown event type: ${String(type)}`);
    }
  }

  /**
   * Subscribes a handler to a typed event.
   * @param {string} type - Event type from EVENT_TYPES.
   * @param {(event: object) => void} handler - Callback invoked on publish.
   * @returns {() => void} Unsubscribe function.
   */
  function subscribe(type, handler) {
    assertEventType(type);
    if (typeof handler !== 'function') {
      throw new TypeError('Event handler must be a function');
    }
    if (!listeners.has(type)) {
      listeners.set(type, new Set());
    }
    listeners.get(type).add(handler);
    return () => unsubscribe(type, handler);
  }

  /**
   * Unsubscribes a handler from an event type.
   * @param {string} type - Event type from EVENT_TYPES.
   * @param {Function} handler - Previously registered callback.
   */
  function unsubscribe(type, handler) {
    assertEventType(type);
    const set = listeners.get(type);
    if (set) {
      set.delete(handler);
      if (set.size === 0) {
        listeners.delete(type);
      }
    }
  }

  /**
   * Publishes a typed event to all registered subscribers.
   * @param {string} type - Event type from EVENT_TYPES.
   * @param {object} [payload={}] - Event payload data.
   * @param {object} [meta={}] - Optional metadata (e.g. source agent, timestamp).
   * @returns {object} Dispatched event envelope.
   */
  function publish(type, payload = {}, meta = {}) {
    assertEventType(type);
    const event = Object.freeze({
      type,
      payload: payload ?? {},
      meta: {
        timestamp: meta.timestamp ?? new Date().toISOString(),
        source: meta.source ?? 'system'
      }
    });

    history.push(event);
    if (history.length > MAX_HISTORY_SIZE) {
      history.shift();
    }

    const set = listeners.get(type);
    if (set) {
      for (const handler of [...set]) {
        handler(event);
      }
    }
    return event;
  }

  /**
   * Clears all subscriptions and recorded event history.
   */
  function clear() {
    listeners.clear();
    history.length = 0;
  }

  /**
   * Returns a shallow copy of recent published events.
   * @returns {Array<object>} Event history list.
   */
  function getHistory() {
    return [...history];
  }

  return { subscribe, unsubscribe, publish, clear, getHistory };
}
