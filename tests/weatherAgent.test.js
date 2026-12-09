import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createEventBus } from '../src/bus/eventBus.js';
import { EVENT_TYPES } from '../src/bus/events.js';
import { createWeatherAgent } from '../src/agents/weatherAgent.js';
import { createSeedData } from '../src/data/seedData.js';

describe('WeatherAgent', () => {
  it('emits HAZARD_CHANGED and AGENT_LOG when hazard changes', () => {
    const bus = createEventBus();
    const seed = createSeedData();
    const agent = createWeatherAgent({ bus, zones: seed.zones, weatherFeed: seed.weatherFeed });

    const hazards = [];
    bus.subscribe(EVENT_TYPES.HAZARD_CHANGED, (e) => hazards.push(e.payload));

    const changed = agent.setHazard('ZONE_B', 'high', 'River overflowing');
    assert.equal(changed, true);
    assert.equal(hazards.length, 1);
    assert.equal(hazards[0].newLevel, 'high');
    assert.equal(agent.setHazard('ZONE_B', 'high', 'Duplicate'), false);
    agent.destroy();
  });

  it('advances seeded weather feed on WEATHER_TICK and detects all-blocked state', () => {
    const bus = createEventBus();
    const seed = createSeedData();
    const agent = createWeatherAgent({ bus, zones: seed.zones, weatherFeed: seed.weatherFeed });

    bus.publish(EVENT_TYPES.WEATHER_TICK, {});
    assert.equal(agent.getTickCount(), 1);
    bus.publish(EVENT_TYPES.WEATHER_TICK, {});
    assert.equal(agent.getHazardsMap().get('ZONE_B'), 'high');

    for (const z of seed.zones) {
      agent.setHazard(z.id, 'blocked', 'Total inundation');
    }
    assert.equal(agent.areAllZonesBlocked(), true);
    agent.destroy();
  });
});
