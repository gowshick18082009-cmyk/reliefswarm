import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createEventBus } from '../src/bus/eventBus.js';
import { EVENT_TYPES } from '../src/bus/events.js';

describe('EventBus', () => {
  it('delivers typed events to subscribers in order', () => {
    const bus = createEventBus();
    const received = [];

    bus.subscribe(EVENT_TYPES.HAZARD_CHANGED, (evt) => received.push(`first:${evt.payload.zoneId}`));
    bus.subscribe(EVENT_TYPES.HAZARD_CHANGED, (evt) => received.push(`second:${evt.payload.newLevel}`));

    bus.publish(EVENT_TYPES.HAZARD_CHANGED, { zoneId: 'ZONE_B', newLevel: 'high' }, { source: 'weather' });

    assert.deepEqual(received, ['first:ZONE_B', 'second:high']);
    assert.equal(bus.getHistory().length, 1);
    assert.equal(bus.getHistory()[0].meta.source, 'weather');
  });

  it('supports unsubscribing and clearing listeners', () => {
    const bus = createEventBus();
    let count = 0;
    const unsub = bus.subscribe(EVENT_TYPES.WEATHER_TICK, () => {
      count += 1;
    });

    bus.publish(EVENT_TYPES.WEATHER_TICK, { tick: 1 });
    unsub();
    bus.publish(EVENT_TYPES.WEATHER_TICK, { tick: 2 });
    assert.equal(count, 1);

    bus.clear();
    assert.equal(bus.getHistory().length, 0);
  });

  it('rejects unknown event types and non-function handlers', () => {
    const bus = createEventBus();
    assert.throws(() => bus.subscribe('UNKNOWN_EVENT', () => {}), TypeError);
    assert.throws(() => bus.publish('UNKNOWN_EVENT', {}), TypeError);
    assert.throws(() => bus.subscribe(EVENT_TYPES.AGENT_LOG, 'not-a-fn'), TypeError);
  });
});
