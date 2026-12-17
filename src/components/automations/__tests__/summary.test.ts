import { describe, it, expect } from 'vitest';
import {
  accessoryEvent, actionPhrase, conditionSentence, durationText, relativeRunTime, runStatus,
  whenHcTrigger, whenHomeKit, whenHomecast,
} from '../summary';
import type { Trigger } from '@/automation/types/automation';

const names = {
  accessories: [
    { id: 'door', name: 'Front Door' },
    { id: 'motion', name: 'Hall Motion' },
    { id: 'lamp', name: 'Hall Lamp' },
    { id: 'stat', name: 'Thermostat' },
  ],
  serviceGroups: [{ id: 'windows', name: 'Windows' }],
};

describe('when an Apple Home automation runs', () => {
  it('reads a daily timer as its recurrence and clock time', () => {
    const when = whenHomeKit(
      { type: 'timer', fireDate: '2026-01-01T07:00:00Z', recurrence: '{"day":1}', timeZone: 'UTC' },
      'en-GB',
    );
    // Whether the hour is padded is the locale's call, so it is not pinned here.
    expect(when.text).toMatch(/^Every day at 0?7:00$/);
    expect(when.glyph).toBe('clock');
  });

  it('says a timer with no recurrence runs once', () => {
    expect(whenHomeKit({ type: 'timer', fireDate: '2026-01-01T07:00:00Z', timeZone: 'UTC' }, 'en-GB').text)
      .toMatch(/^Once at 0?7:00$/);
  });

  it('reads sunset with an offset in whole words', () => {
    const when = whenHomeKit({
      type: 'event',
      events: [{ type: 'significantTime', significantEvent: 'sunset', offsetMinutes: -15 }],
    });
    expect(when).toEqual({ text: '15 minutes before sunset', glyph: 'sunset' });
    expect(whenHomeKit({ type: 'event', events: [{ type: 'significantTime', significantEvent: 'sunrise' }] }))
      .toEqual({ text: 'At sunrise', glyph: 'sunrise' });
  });

  it('says what a sensor did, not what its characteristic reads', () => {
    const contact = whenHomeKit({
      type: 'event',
      events: [{ type: 'characteristic', accessoryName: 'Front Door', characteristicType: 'contact_state', triggerValue: '1' }],
    });
    expect(contact).toEqual({ text: 'When Front Door opens', glyph: 'contact' });

    const power = whenHomeKit({
      type: 'event',
      events: [{ type: 'characteristic', accessoryName: 'Hall Lamp', characteristicType: 'power_state', triggerValue: 'false' }],
    });
    expect(power).toEqual({ text: 'When Hall Lamp turns off', glyph: 'power' });
  });

  it('counts the triggers it is not naming', () => {
    const when = whenHomeKit({
      type: 'event',
      events: [
        { type: 'characteristic', accessoryName: 'Front Door', characteristicType: 'contact_state', triggerValue: '1' },
        { type: 'significantTime', significantEvent: 'sunset' },
      ],
    });
    expect(when.text).toBe('When Front Door opens, or 1 other trigger');
  });

  it('reads people arriving and leaving', () => {
    expect(whenHomeKit({ type: 'event', events: [{ type: 'presence', presenceType: 'anyUser', presenceEvent: 'notAtHome' }] }).text)
      .toBe('When the last person leaves home');
    expect(whenHomeKit({ type: 'event', events: [{ type: 'presence', presenceType: 'currentUser', presenceEvent: 'atHome' }] }).text)
      .toBe('When you arrive home');
  });

  // The fallback this replaced searched the automation's NAME for the word
  // "when" and echoed what followed. A trigger nothing here can read now says
  // so, whatever the automation happens to be called.
  it('does not invent a sentence for a trigger it cannot read', () => {
    expect(whenHomeKit({ type: 'event', events: [] })).toEqual({ text: 'Set up in Apple Home', glyph: 'none' });
    expect(whenHomeKit({ type: 'event', events: [{ type: 'something-new' }] }).text).toBe('Set up in Apple Home');
  });

  // A trigger with no events says itself through its conditions. An "any of"
  // says so; a "none of" has no sentence of this kind and so says nothing.
  it('reads a condition group as what it means', () => {
    const door = (value: number) => ({
      type: 'characteristic', accessoryName: 'Front Door', characteristicType: 'contact_state', value,
    });
    const group = (operator: string, parts: unknown[]) => ({ type: 'group', operator, conditions: JSON.stringify(parts) });
    expect(whenHomeKit({ type: 'event', events: [], conditions: [group('or', [door(1), door(0)])] }).text)
      .toBe('When Front Door opens, or 1 other');
    expect(whenHomeKit({ type: 'event', events: [], conditions: [group('not', [door(1)])] }).text)
      .toBe('Set up in Apple Home');
  });
});

describe('when a Homecast automation runs', () => {
  const state = (over: Partial<Trigger> = {}): Trigger =>
    ({ id: 't', type: 'state', accessoryId: 'door', characteristicType: 'contact_state', to: 1, ...over }) as Trigger;

  it('names the accessory and what it did', () => {
    expect(whenHcTrigger(state(), names)).toEqual({ text: 'When Front Door opens', glyph: 'contact' });
    expect(whenHcTrigger(state({ accessoryId: 'motion', characteristicType: 'motion_detected', to: true } as Partial<Trigger>), names))
      .toEqual({ text: 'When Hall Motion detects motion', glyph: 'motion' });
  });

  it('names a group the same way', () => {
    const trigger = { id: 't', type: 'state', serviceGroupId: 'windows', characteristicType: 'contact_state', to: 1 } as Trigger;
    expect(whenHcTrigger(trigger, names).text).toBe('When Windows opens');
  });

  it('adds how long it has to stay that way', () => {
    expect(whenHcTrigger(state({ for: { minutes: 2 } } as Partial<Trigger>), names).text)
      .toBe('When Front Door opens for 2 minutes');
  });

  // Never an id. Before the accessories arrive there is no name to give, and
  // afterwards a missing one means the accessory has gone; the row says "an
  // accessory" for both and the editor is where a missing one is dealt with.
  it('never shows an id for an accessory it cannot name', () => {
    const lost = state({ accessoryId: '84541D39-03A7-5F29-B324-308D33B3BCC5' } as Partial<Trigger>);
    expect(whenHcTrigger(lost, names).text).toBe('When an accessory opens');
    expect(whenHcTrigger(lost, undefined).text).toBe('When an accessory opens');
    expect(whenHcTrigger(lost, names).text).not.toMatch(/84541D39/);
  });

  it('reads thresholds as crossing them', () => {
    const numeric = (over: object) => ({ id: 't', type: 'numeric_state', accessoryId: 'stat', characteristicType: 'current_temperature', ...over }) as Trigger;
    expect(whenHcTrigger(numeric({ above: 25 }), names).text).toMatch(/^When Thermostat .* goes above 25/);
    expect(whenHcTrigger(numeric({ below: 16 }), names).text).toMatch(/^When Thermostat .* drops below 16/);
    expect(whenHcTrigger(numeric({ above: 16, below: 25 }), names).glyph).toBe('climate');
  });

  it('reads schedules', () => {
    expect(whenHcTrigger({ id: 't', type: 'time', at: '07:30:00' } as Trigger).text).toBe('Every day at 07:30');
    expect(whenHcTrigger({ id: 't', type: 'time', at: '07:30', weekdays: [1, 2, 3, 4, 5] } as Trigger).text).toBe('Weekdays at 07:30');
    expect(whenHcTrigger({ id: 't', type: 'time', at: '09:00', weekdays: [6, 0] } as Trigger).text).toBe('Weekends at 09:00');
    expect(whenHcTrigger({ id: 't', type: 'time', at: '09:00', weekdays: [1, 3] } as Trigger).text).toBe('Mon, Wed at 09:00');
    expect(whenHcTrigger({ id: 't', type: 'time_pattern', minutes: '/5' } as Trigger).text).toBe('Every 5 minutes');
    expect(whenHcTrigger({ id: 't', type: 'time_pattern', hours: '/1' } as Trigger).text).toBe('Every hour');
    expect(whenHcTrigger({ id: 't', type: 'sun', event: 'sunset', offset: { minutes: -30 } } as Trigger).text)
      .toBe('30 minutes before sunset');
  });

  it('reads an accessory going quiet', () => {
    expect(whenHcTrigger({ id: 't', type: 'device_availability', accessoryId: 'lamp', to: 'unavailable' } as Trigger, names))
      .toEqual({ text: 'When Hall Lamp stops responding', glyph: 'offline' });
  });

  it('leads with the first trigger and counts the rest, skipping ones switched off', () => {
    const triggers = [
      state({ id: 'a', enabled: false } as Partial<Trigger>),
      state({ id: 'b', accessoryId: 'motion', characteristicType: 'motion_detected', to: true } as Partial<Trigger>),
      { id: 'c', type: 'time', at: '07:00' } as Trigger,
    ];
    expect(whenHomecast(triggers, names).text).toBe('When Hall Motion detects motion, or 1 other trigger');
    expect(whenHomecast([], names)).toEqual({ text: 'No trigger yet', glyph: 'none' });
  });
});

describe('when it last ran', () => {
  const now = new Date(2026, 11, 2, 15, 0, 0);
  const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m, d, h, min);

  it('counts minutes inside the hour', () => {
    expect(relativeRunTime(at(2026, 11, 2, 14, 48), now, 'en-GB')).toBe('12 minutes ago');
    expect(relativeRunTime(at(2026, 11, 2, 14, 59), now, 'en-GB')).toBe('1 minute ago');
    expect(relativeRunTime(new Date(now.getTime() - 20_000), now, 'en-GB')).toBe('just now');
  });

  it('names today, yesterday, then the weekday, then the date', () => {
    expect(relativeRunTime(at(2026, 11, 2, 7, 0), now, 'en-GB')).toMatch(/^today at 0?7:00$/);
    expect(relativeRunTime(at(2026, 11, 1, 15, 38), now, 'en-GB')).toBe('yesterday at 15:38');
    expect(relativeRunTime(at(2026, 10, 30, 8, 52), now, 'en-GB')).toMatch(/^Monday at 0?8:52$/);
    expect(relativeRunTime(at(2026, 9, 3, 8, 52), now, 'en-GB')).toBe('on 3 October');
    expect(relativeRunTime(at(2025, 9, 3, 8, 52), now, 'en-GB')).toBe('on 3 October 2025');
  });

  it('says paused before anything else, and never-run when there is no run', () => {
    expect(runStatus(false, { at: at(2026, 11, 2, 7, 0).toISOString() }, now, 'en-GB')).toEqual({ text: 'Paused', tone: 'quiet' });
    expect(runStatus(true, null, now, 'en-GB')).toEqual({ text: 'Not run yet', tone: 'quiet' });
    expect(runStatus(true, { at: 'not a date' }, now, 'en-GB').text).toBe('Not run yet');
  });

  it('marks a failed run as a warning', () => {
    expect(runStatus(true, { at: at(2026, 11, 1, 21, 14).toISOString(), failed: true }, now, 'en-GB'))
      .toEqual({ text: 'Failed yesterday at 21:14', tone: 'warning' });
    const ran = runStatus(true, { at: at(2026, 11, 2, 7, 0).toISOString() }, now, 'en-GB');
    expect(ran.text).toMatch(/^Ran today at 0?7:00$/);
    expect(ran.tone).toBe('quiet');
  });

  it('writes a duration in words', () => {
    expect(durationText({ hours: 1, minutes: 30 })).toBe('1 hour 30 minutes');
    expect(durationText({ seconds: 1 })).toBe('1 second');
    expect(durationText(undefined)).toBe('');
  });
});

// The Apple Home editor is a page of sentences, one per thing chosen.
describe('what an editor row says', () => {
  it('reads a trigger as an event', () => {
    expect(accessoryEvent('Front Door', 'contact_state', 1).text).toBe('When Front Door opens');
    expect(accessoryEvent('Hall Lamp', 'power_state', false).text).toBe('When Hall Lamp turns off');
    expect(accessoryEvent('Thermostat', 'current_temperature', 25, 'greater').text).toMatch(/^When Thermostat .* goes above 25/);
    expect(accessoryEvent('Thermostat', 'current_temperature', 16, 'less').text).toMatch(/^When Thermostat .* drops below 16/);
  });

  it('reads a condition as a state, not an event', () => {
    // "opens" is something that happens; a condition is how things stand.
    expect(conditionSentence('Bedroom Window', 'contact_state', 0).text).toBe('Bedroom Window is closed');
    expect(conditionSentence('Bedroom Window', 'contact_state', 1).text).toBe('Bedroom Window is open');
    expect(conditionSentence('Hall Lamp', 'on', true).text).toBe('Hall Lamp is on');
    expect(conditionSentence('Hall Motion', 'motion_detected', false).text).toBe('Hall Motion detects no motion');
    expect(conditionSentence('Thermostat', 'current_temperature', 25, 'greater').text).toMatch(/^Thermostat .* is above 25/);
  });

  it('reads an action as what it does to the accessory', () => {
    expect(actionPhrase('power_state', '1')).toBe('Turn on');
    expect(actionPhrase('on', false)).toBe('Turn off');
    expect(actionPhrase('target_position', '100')).toBe('Open fully');
    expect(actionPhrase('target_position', 0)).toBe('Close');
    expect(actionPhrase('target_position', 40)).toBe('Open to 40%');
    expect(actionPhrase('brightness', 80)).toBe('Brightness 80%');
    expect(actionPhrase('', null)).toBe('');
  });
});
