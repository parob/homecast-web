/**
 * Where you are in Analytics, written down and read back.
 */
import { describe, expect, it } from 'vitest';

import { addressParams, parseAddress, settingsForWindow, windowLabel, windowOfSettings } from '../address';

const read = (query: string) => parseAddress(new URLSearchParams(query));
const FROM = Date.parse('2026-12-01T20:16:00Z');
const TO = Date.parse('2026-12-02T20:16:00Z');

describe('reading an address', () => {
  it('finds the home and the place inside it', () => {
    expect(read('home=H1')).toEqual({ homeId: 'H1', scope: { level: 'home' } });
    expect(read('home=H1&room=Bedroom%202').scope).toEqual({ level: 'room', room: 'Bedroom 2' });
    expect(read('accessory=A1').scope).toEqual({ level: 'accessory', accessoryId: 'A1' });
    expect(read('group=G1').scope).toEqual({ level: 'group', groupId: 'G1' });
    // Room groups are retired; a link to one opens on the home.
    expect(read('home=H1&roomGroup=RG1')).toEqual({ homeId: 'H1', scope: { level: 'home' } });
    // The most specific wins when a link names more than one.
    expect(read('room=Kitchen&accessory=A1').scope).toEqual({ level: 'accessory', accessoryId: 'A1' });
  });

  it('still honours a link from before places replaced categories', () => {
    expect(read('preset=climate:Kitchen').scope).toEqual({ level: 'room', room: 'Kitchen' });
  });

  it('reads when as well as where: the last so long, or two instants', () => {
    expect(read('range=7d').window).toEqual({ rangeMs: 7 * 86_400_000 });
    expect(read('from=2026-12-01T20:16:00Z&to=2026-12-02T20:16:00Z').window).toEqual({ from: FROM, to: TO });
  });

  it('says nothing about when rather than guess from a bad window', () => {
    expect(read('range=fortnight').window).toBeUndefined();
    expect(read('from=yesterday&to=today').window).toBeUndefined();
    expect(read('from=2026-12-02T20:16:00Z&to=2026-12-01T20:16:00Z').window).toBeUndefined();   // backwards
    expect(read('from=2026-12-01T20:16:00Z').window).toBeUndefined();                             // half a window
  });
});

describe('writing an address', () => {
  it('uses the names the standalone page always has, and leaves the default window unsaid', () => {
    expect(addressParams({ homeId: 'H1', scope: { level: 'room', room: 'Bedroom 2' }, window: { rangeMs: 24 * 3_600_000 } }))
      .toEqual({ home: 'H1', room: 'Bedroom 2' });
    expect(addressParams({ scope: { level: 'accessory', accessoryId: 'A1' }, window: { rangeMs: 7 * 86_400_000 } }))
      .toEqual({ accessory: 'A1', range: '7d' });
    expect(addressParams({ scope: { level: 'home' } })).toEqual({});
  });

  it('writes a fixed window as two instants', () => {
    expect(addressParams({ scope: { level: 'home' }, window: { from: FROM, to: TO } }))
      .toEqual({ from: '2026-12-01T20:16:00Z', to: '2026-12-02T20:16:00Z' });
  });

  it('reads back what it wrote', () => {
    for (const address of [
      { homeId: 'H1', scope: { level: 'room' as const, room: 'Kitchen' }, window: { rangeMs: 30 * 86_400_000 } },
      { homeId: 'H2', scope: { level: 'accessory' as const, accessoryId: 'A9' }, window: { from: FROM, to: TO } },
      { scope: { level: 'group' as const, groupId: 'G1' }, window: { rangeMs: 6 * 3_600_000 } },
    ]) {
      expect(parseAddress(new URLSearchParams(addressParams(address)))).toEqual(address);
    }
  });
});

describe('a window as the session holds it', () => {
  it('pins a fixed window to its own end, and ends a moving one now', () => {
    expect(settingsForWindow({ from: FROM, to: TO }, 123)).toEqual({ rangeMs: 86_400_000, windowEnd: TO, pinned: true });
    expect(settingsForWindow({ rangeMs: 3_600_000 }, 123)).toEqual({ rangeMs: 3_600_000, windowEnd: 123, pinned: false });
  });

  it('turns back into the window it came from', () => {
    expect(windowOfSettings({ rangeMs: 86_400_000, windowEnd: TO, pinned: true })).toEqual({ from: FROM, to: TO });
    expect(windowOfSettings({ rangeMs: 86_400_000, windowEnd: TO })).toEqual({ rangeMs: 86_400_000 });
  });

  it('is said in words: times within a day, days and times across two, days alone across weeks', () => {
    // In whatever way this machine writes a date and a time: what is fixed is
    // which parts are said, not how the locale spells them.
    const day = (at: number) => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' });
    const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const morning = Date.parse('2026-12-01T05:40:00Z');
    const later = Date.parse('2026-12-01T10:00:00Z');
    expect(windowLabel(morning, later)).toBe(`${day(morning)}, ${clock(morning)} to ${clock(later)}`);
    expect(windowLabel(FROM, TO)).toBe(`${day(FROM)}, ${clock(FROM)} to ${day(TO)}, ${clock(TO)}`);
    const november = Date.parse('2026-11-01T00:00:00Z');
    const december = Date.parse('2026-12-01T00:00:00Z');
    expect(windowLabel(november, december)).toBe(`${day(november)} to ${day(december)}`);
  });
});

describe('one measure, and what it is read against', () => {
  it('reads and writes the measure opened out', () => {
    expect(read('room=Kitchen&measure=temperature').measure).toBe('temperature');
    expect(addressParams({ scope: { level: 'home' }, measure: 'humidity' })).toEqual({ measure: 'humidity' });
    // An identifier the app made up, never free text.
    expect(read('measure=Temp%20%3Cb%3E').measure).toBeUndefined();
  });

  it('reads and writes a comparison: the stretch before, or one starting at an instant', () => {
    expect(read('compare=previous').compare).toEqual({ kind: 'previous' });
    expect(read('compare=2026-11-12T20:16:00Z').compare).toEqual({ kind: 'from', from: Date.parse('2026-11-12T20:16:00Z') });
    expect(read('compare=nonsense').compare).toBeUndefined();
    expect(addressParams({ scope: { level: 'home' }, compare: { kind: 'previous' } })).toEqual({ compare: 'previous' });
    expect(addressParams({ scope: { level: 'home' }, compare: { kind: 'from', from: FROM } })).toEqual({ compare: '2026-12-01T20:16:00Z' });
  });

  it('round-trips a whole view', () => {
    const address = {
      homeId: 'H1', scope: { level: 'room' as const, room: 'Bedroom 2' }, measure: 'temperature',
      window: { from: FROM, to: TO }, compare: { kind: 'previous' as const },
    };
    expect(parseAddress(new URLSearchParams(addressParams(address)))).toEqual(address);
  });
});
