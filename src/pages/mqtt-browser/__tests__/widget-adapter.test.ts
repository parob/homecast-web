import { describe, it, expect } from 'vitest';
import { inferServiceType, mqttToAccessory, mqttPublishFor } from '../widget-adapter';

// The payloads the cloud bridge actually publishes for a virtual accessory —
// one key, named after the characteristic. Captured from production.
const VIRTUAL_PAYLOADS: Array<[string, string, string, unknown]> = [
  // payload,                 inferred type,      virtualType,      value
  ['{"number": 0}',           'virtual_number',   'input_number',   0],
  ['{"count": 3}',            'virtual_count',    'counter',        3],
  ['{"mode": "Home"}',        'virtual_mode',     'input_select',   'Home'],
  ['{"timer": "idle"}',       'virtual_timer',    'timer',          'idle'],
  ['{"text": "yo"}',          'virtual_text',     'input_text',     'yo'],
  ['{"datetime": ""}',        'virtual_datetime', 'input_datetime', ''],
];

describe('virtual accessories in the MQTT browser', () => {
  it.each(VIRTUAL_PAYLOADS)(
    'renders %s as a virtual widget',
    (payload, expectedType, virtualType, value) => {
      const out = mqttToAccessory(`homecast/home-1111/helper-abcd`, payload, true);
      // Before these were mapped, inferServiceType returned 'unknown' and
      // mqttToAccessory returned null — the inspector showed no widget at all.
      expect(out, `${payload} produced no accessory`).not.toBeNull();
      expect(out!.type).toBe(expectedType);

      const acc = out!.accessory as unknown as Record<string, unknown>;
      expect(acc.isVirtual).toBe(true);
      expect(acc.virtualType).toBe(virtualType);
      // resolve-widget-type selects the virtual widget off this prefix
      expect(out!.accessory.services![0].serviceType).toMatch(/^virtual/);

      const char = out!.accessory.services![0].characteristics![0];
      expect(char.characteristicType).toBe(expectedType);
      expect(char.value).toBe(value);
      // A helper exists to be set — a read-only control would be pointless
      expect(char.isWritable).toBe(true);
    },
  );

  it('feeds the timer widget its running state, which over MQTT is the value', () => {
    const running = mqttToAccessory('homecast/home-1111/timer-abcd', '{"timer": "active"}', true);
    expect((running!.accessory as unknown as Record<string, unknown>).virtualTimerState).toBe('active');
    const idle = mqttToAccessory('homecast/home-1111/timer-abcd', '{"timer": "idle"}', true);
    expect((idle!.accessory as unknown as Record<string, unknown>).virtualTimerState).toBe('idle');
  });

  it('reads the countdown instants so the tile can show more than "active"', () => {
    const out = mqttToAccessory(
      'homecast/home-1111/timer-abcd',
      '{"timer": "active", "timer_started_at": 1000, "timer_ends_at": 301000, "timer_duration_ms": 300000}',
      true,
    );
    const acc = out!.accessory as unknown as Record<string, unknown>;
    expect(acc.virtualStartedAt).toBe(1000);
    expect(acc.virtualEndsAt).toBe(301000);
    expect(acc.virtualDurationMs).toBe(300000);
    // The countdown keys are metadata, not a second characteristic
    expect(out!.accessory.services![0].characteristics).toHaveLength(1);
  });

  it('omits a countdown field rather than passing NaN to the readout', () => {
    // An older relay publishes the state alone; a malformed value must not
    // become a countdown to nowhere.
    const bare = mqttToAccessory('homecast/home-1111/timer-abcd', '{"timer": "active"}', true);
    const bareAcc = bare!.accessory as unknown as Record<string, unknown>;
    expect('virtualEndsAt' in bareAcc).toBe(false);

    const junk = mqttToAccessory(
      'homecast/home-1111/timer-abcd', '{"timer": "active", "timer_ends_at": "soon"}', true);
    expect('virtualEndsAt' in (junk!.accessory as unknown as Record<string, unknown>)).toBe(false);
  });

  it('publishes a widget change back under the key the bridge accepts', () => {
    const acc = (payload: string) => mqttToAccessory('homecast/home-1111/helper-abcd', payload, true)!.accessory;
    expect(mqttPublishFor(acc('{"mode": "Home"}'), 'virtual_mode', 'Away')).toEqual({ key: 'mode', value: 'Away' });
    expect(mqttPublishFor(acc('{"count": 3}'), 'virtual_count', 7)).toEqual({ key: 'count', value: 7 });
    expect(mqttPublishFor(acc('{"text": ""}'), 'virtual_text', 'hi')).toEqual({ key: 'text', value: 'hi' });
  });

  it('leaves a boolean helper looking like the switch it is', () => {
    // It publishes plain `on`, indistinguishable from a real switch — and it
    // renders identically either way, so there is nothing to disambiguate.
    expect(inferServiceType({ on: false })).toBe('switch');
  });

  it('draws a garage door from its words, and writes words back', () => {
    const topic = 'homecast/home-1111/garage-2222/garage-door-3333';
    const info = { keys: {
      on: { service: 'lightbulb', writable: true },
      door_state: { service: 'garage_door', writable: false, valid: ['open', 'closed', 'opening', 'closing', 'stopped'] },
      door_target: { service: 'garage_door', writable: true, valid: ['open', 'closed'] },
    } };
    for (const seen of [undefined, info]) {
      const out = mqttToAccessory(topic, '{"on": 1, "door_state": "closing", "door_target": "closed", "obstruction": false}', true, seen)!;
      expect(out.type).toBe('garage_door');
      const door = out.accessory.services.find(s => s.serviceType === 'garage_door')!.characteristics;
      expect(door.find(c => c.characteristicType === 'current_door_state')).toMatchObject({ value: 3, isWritable: false });
      expect(door.find(c => c.characteristicType === 'target_door_state')).toMatchObject({ value: 1, isWritable: true, validValues: [0, 1] });
      expect(mqttPublishFor(out.accessory, 'target_door_state', 0)).toEqual({ key: 'door_target', value: 'open' });
      expect(mqttPublishFor(out.accessory, 'target_door_state', 1)).toEqual({ key: 'door_target', value: 'closed' });
    }
  });

  it('does not mistake a real accessory for a virtual one', () => {
    expect(inferServiceType({ on: true, brightness: 40 })).toBe('lightbulb');
    expect(inferServiceType({ current_temp: 20.5 })).toBe('temperature_sensor');
    expect(inferServiceType({ locked: 1 })).toBe('lock');
    expect(inferServiceType({ active: 1, speed: 30 })).toBe('fan');
  });

  it('keeps a virtual helper virtual even when /info names another service', () => {
    const out = mqttToAccessory('homecast/home-1111/helper-abcd', '{"mode": "Home"}', true,
      { keys: { mode: { service: 'other', writable: true } } });
    expect(out!.type).toBe('virtual_mode');
    expect(out!.accessory.services[0].serviceType).toBe('virtual_mode');
  });
});
