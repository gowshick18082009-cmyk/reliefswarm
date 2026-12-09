import { EVENT_TYPES } from '../bus/events.js';
import { isValidHazardLevel, sanitizeText } from '../logic/validation.js';
import { emitAgentLog } from './agentUtils.js';

const AGENT_NAME = 'WeatherAgent';

/**
 * Creates an autonomous Weather Agent that tracks zone hazard levels and reacts
 * to a seeded weather timeline or live hazard escalations.
 * @param {object} params - Agent configuration.
 * @param {object} params.bus - Shared EventBus instance.
 * @param {Array<object>} params.zones - Initial zone list.
 * @param {Array<object>} [params.weatherFeed=[]] - Seeded timeline of hazard changes.
 * @returns {{
 *   setHazard: (zoneId: string, newLevel: string, reason?: string) => boolean,
 *   advanceFeed: (reason?: string) => number,
 *   getZones: () => Array<object>,
 *   getHazardsMap: () => Map<string, string>,
 *   areAllZonesBlocked: () => boolean,
 *   getTickCount: () => number,
 *   destroy: () => void
 * }} WeatherAgent API.
 */
export function createWeatherAgent({ bus, zones, weatherFeed = [] }) {
  const zoneMap = new Map(zones.map((z) => [z.id, { ...z }]));
  const feed = structuredClone(weatherFeed);
  let tickCount = 0;

  function getHazardsMap() {
    const map = new Map();
    for (const [id, zone] of zoneMap.entries()) {
      map.set(id, zone.hazard);
    }
    return map;
  }

  function setHazard(zoneId, newLevel, reason = 'Hazard level updated') {
    const zone = zoneMap.get(zoneId);
    if (!zone) {
      throw new Error(`Unknown zone: ${zoneId}`);
    }
    if (!isValidHazardLevel(newLevel)) {
      throw new Error(`Invalid hazard level: ${newLevel}`);
    }
    const cleanReason = sanitizeText(reason, 180) || 'Hazard level updated';
    const previousLevel = zone.hazard;
    if (previousLevel === newLevel) {
      return false;
    }

    zone.hazard = newLevel;
    bus.publish(
      EVENT_TYPES.HAZARD_CHANGED,
      {
        zoneId,
        zoneName: zone.name,
        previousLevel,
        newLevel,
        reason: cleanReason
      },
      { source: AGENT_NAME }
    );
    emitAgentLog(
      bus,
      AGENT_NAME,
      'HAZARD_CHANGED',
      `${zone.name} hazard ${previousLevel} -> ${newLevel}: ${cleanReason}`,
      { zoneId, previousLevel, newLevel }
    );
    return true;
  }

  function advanceFeed() {
    tickCount += 1;
    let changes = 0;
    for (const entry of feed) {
      if (entry.tick === tickCount && zoneMap.has(entry.zoneId)) {
        if (setHazard(entry.zoneId, entry.level, entry.reason)) {
          changes += 1;
        }
      }
    }
    return changes;
  }

  const unsubTick = bus.subscribe(EVENT_TYPES.WEATHER_TICK, () => {
    advanceFeed();
  });

  const unsubQuery = bus.subscribe(EVENT_TYPES.HAZARDS_QUERY, (event) => {
    if (typeof event.payload.reply === 'function') {
      event.payload.reply({
        hazardsMap: getHazardsMap(),
        zones: getZones(),
        allBlocked: areAllZonesBlocked()
      });
    }
  });

  function getZones() {
    return [...zoneMap.values()].map((z) => ({ ...z }));
  }

  function areAllZonesBlocked() {
    if (zoneMap.size === 0) {
      return true;
    }
    for (const zone of zoneMap.values()) {
      if (zone.hazard !== 'blocked') {
        return false;
      }
    }
    return true;
  }

  function destroy() {
    unsubTick();
    unsubQuery();
  }

  return {
    setHazard,
    advanceFeed,
    getZones,
    getHazardsMap,
    areAllZonesBlocked,
    getTickCount: () => tickCount,
    destroy
  };
}
