import { EVENT_TYPES } from '../bus/events.js';

/**
 * Emits a standardized AGENT_LOG event onto the shared event bus.
 * @param {object} bus - Event bus instance.
 * @param {string} agent - Agent identifier.
 * @param {string} action - Short uppercase action label.
 * @param {string} reason - Human-readable explanation.
 * @param {object} [details={}] - Optional structured metadata.
 */
export function emitAgentLog(bus, agent, action, reason, details = {}) {
  bus.publish(
    EVENT_TYPES.AGENT_LOG,
    {
      timestamp: new Date().toISOString(),
      agent,
      action,
      reason,
      ...details
    },
    { source: agent }
  );
}

/**
 * Performs a synchronous typed query over the event bus.
 * @template T
 * @param {object} bus - Event bus instance.
 * @param {string} eventType - Query event type from EVENT_TYPES.
 * @param {object} payload - Query parameters (without reply callback).
 * @param {string} source - Calling agent identifier.
 * @returns {T | undefined} Response passed to the reply callback.
 */
export function queryBus(bus, eventType, payload, source) {
  let result;
  bus.publish(
    eventType,
    {
      ...payload,
      reply(value) {
        result = value;
      }
    },
    { source }
  );
  return result;
}
