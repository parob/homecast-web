import { describe, expect, it } from 'vitest';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import {
  GLANCE_SAFE, MIN_CELL, MIN_ROW_HEIGHT, TILE_HEIGHT, TILE_WIDTH, clockWords, describeContent, formatReading, formatTimeLeft,
  layoutParts, paintTileCard, ticksEvery, tileContent,
} from '../tile-render';
import type { TileDefinition, TilePart } from '../types';

const HOME = 'aaaaaaaa-0000-4000-8000-000000000001';

function accessory(
  id: string, name: string, characteristics: Array<[string, unknown]>, over: Partial<HomeKitAccessory> & { serviceType?: string } = {},
): HomeKitAccessory {
  const { serviceType = 'x', ...rest } = over;
  return {
    id, name, homeId: HOME, category: 'other', isReachable: true,
    services: [{
      id: `${id}-s`, name, serviceType,
      characteristics: characteristics.map(([characteristicType, value], index) => ({
        id: `${id}-c${index}`, characteristicType, value, isReadable: true, isWritable: false,
      })),
    }],
    ...rest,
  };
}

const meter = accessory('AAAA', 'Meter', [['power', 3180.4]]);
const hall = accessory('BBBB', 'Hall', [['current_temperature', 20.46]]);
const lamp = accessory('CCCC', 'Lamp', [['power_state', true]], { serviceType: 'lightbulb', roomId: 'R1', roomName: 'Hall' });
const spots = accessory('C2C2', 'Spots', [['power_state', 'true']], { serviceType: 'lightbulb', roomId: 'R2', roomName: 'Kitchen' });
const strip = accessory('C3C3', 'Strip', [['power_state', 1]], { serviceType: 'lightbulb', roomId: 'R2', roomName: 'Kitchen' });
const bedside = accessory('C4C4', 'Bedside', [['power_state', false]], { serviceType: 'lightbulb', roomId: 'R3', roomName: 'Bedroom' });
const fan = accessory('DDDD', 'Fan', [['power_state', false]]);
const door = accessory('EEEE', 'Back Door', [['contact_state', 1]], { isReachable: false });
const lock = accessory('EFEF', 'Front Door', [['lock_current_state', 1]]);

const tile = (name: string, parts: TilePart[]): TileDefinition => ({ id: 't', name, homeId: HOME, kind: 'parts', parts });
const reading = (accessoryId: string, characteristicType?: string, more: object = {}): TilePart =>
  ({ type: 'reading', accessoryId, ...(characteristicType ? { characteristicType } : {}), ...more });

describe('what a tile of one thing says', () => {
  it('is the reading, its unit, and the accessory it came from', () => {
    expect(tileContent(tile('Hall', [reading('bbbb', 'current_temperature')]), [meter, hall]))
      .toEqual({ title: 'Hall', parts: [{ label: 'Hall', figure: '20.5', unit: '°' }] });
  });

  it('uses the unit and the label the part was given', () => {
    expect(tileContent(tile('Energy', [reading('AAAA', 'power', { unit: 'W', label: 'Whole house' })]), [meter]).parts)
      .toEqual([{ label: 'Whole house', figure: '3180', unit: 'W' }]);
  });

  it('says so plainly when there is nothing to read, and never draws a zero', () => {
    expect(tileContent(tile('Energy', [reading('gone', 'power')]), [meter])).toEqual({ title: 'Energy', parts: [], empty: 'No reading' });
    expect(tileContent(tile('Door', [reading('EEEE', 'contact_state')]), [door])).toEqual({ title: 'Door', parts: [], empty: 'No Response' });
    expect(tileContent(tile('Empty', []), [meter])).toEqual({ title: 'Empty', parts: [], empty: 'Nothing to show' });
  });

  it('reads values that arrive as text the same as values that arrive as values', () => {
    // A dashboard holds each value as JSON text; the relay holds the value itself.
    const warm = accessory('FFFF', 'Landing', [['current_temperature', '20.46']]);
    expect(tileContent(tile('Landing', [reading('FFFF', 'current_temperature')]), [warm]).parts[0]).toMatchObject({ figure: '20.5' });
    expect(tileContent(tile('Outside', [reading('C2C2')]), [spots]).parts[0]).toMatchObject({ figure: 'On', on: true });
  });

  it('finds a reading by the name history gives it as well as the accessory\'s own', () => {
    const damp = accessory('CDCD', 'Bathroom', [['current_relative_humidity', 61]]);
    expect(tileContent(tile('Bathroom', [reading('CDCD', 'relative_humidity')]), [damp]).parts[0]).toMatchObject({ figure: '61', unit: '%' });
  });

  it('says a state in its word, not its number', () => {
    expect(tileContent(tile('Front Door', [reading('EFEF', 'lock_current_state')]), [lock]).parts[0]).toMatchObject({ figure: 'Locked', unit: '' });
    const open = accessory('E2E2', 'Window', [['contact_state', '1']]);
    expect(tileContent(tile('Window', [reading('E2E2', 'contact_state')]), [open]).parts[0]).toMatchObject({ figure: 'Open', on: true });
  });

  it('shows what an accessory is mostly for when the part names no reading', () => {
    const sensor = accessory('ABAB', 'Sensor', [['battery_level', 80], ['current_temperature', 19.4]]);
    expect(tileContent(tile('Sensor', [reading('ABAB')]), [sensor]).parts[0]).toMatchObject({ figure: '19.4', unit: '°' });
  });
});

describe('what a tile of several things says', () => {
  it('says each in order, and keeps the place of one that does not answer', () => {
    const content = tileContent(tile('Downstairs', [reading('DDDD'), reading('CCCC'), reading('EEEE', 'contact_state'), reading('missing')]), [lamp, fan, door]);
    expect(content.parts).toEqual([
      { label: 'Fan', figure: 'Off', unit: '', on: false },
      { label: 'Lamp', figure: 'On', unit: '', on: true },
      { label: 'Back Door', figure: 'No Response', unit: '', quiet: true },
    ]);
  });

  it('says there is nothing to show when everything on it has left the home', () => {
    expect(tileContent(tile('Downstairs', [reading('missing'), reading('gone')]), [lamp])).toEqual({ title: 'Downstairs', parts: [], empty: 'Nothing to show' });
  });

  it('draws the tiles made before parts through the same path', () => {
    const list: TileDefinition = { id: 't', name: 'Lights', homeId: HOME, kind: 'list', accessoryIds: ['CCCC', 'DDDD'] };
    expect(tileContent(list, [lamp, fan]).parts.map((part) => `${part.label} ${part.figure}`)).toEqual(['Lamp On', 'Fan Off']);
    const few: TileDefinition = {
      id: 't', name: 'Upstairs', homeId: HOME, kind: 'readings',
      readings: [{ accessoryId: 'BBBB', characteristicType: 'current_temperature' }, { accessoryId: 'AAAA', characteristicType: 'power', unit: 'W', label: 'Whole house' }],
    };
    expect(tileContent(few, [meter, hall]).parts).toEqual([
      { label: 'Hall', figure: '20.5', unit: '°' },
      { label: 'Whole house', figure: '3180', unit: 'W' },
    ]);
  });
});

describe('a summary', () => {
  const home = [lamp, spots, strip, bedside, fan, lock, door];

  it('counts what counts now and names the first of them', () => {
    expect(tileContent(tile('Lights', [{ type: 'summary', of: 'lights_on' }]), home).parts)
      .toEqual([{ label: 'Lights on', figure: '3', unit: '', detail: 'Lamp, Spots +1', on: true }]);
  });

  it('reads values that arrive as text, and does not count a fan as a light', () => {
    // Spots is "true" as text and Strip is 1; the fan is on nothing's list of lights.
    const running = accessory('DDDD', 'Fan', [['power_state', true]]);
    expect(tileContent(tile('Lights', [{ type: 'summary', of: 'lights_on' }]), [spots, strip, running]).parts[0]).toMatchObject({ figure: '2', detail: 'Spots, Strip' });
  });

  it('is narrowed to a room when it names one', () => {
    expect(tileContent(tile('Kitchen', [{ type: 'summary', of: 'lights_on', roomId: 'r2' }]), home).parts[0]).toMatchObject({ figure: '2', detail: 'Spots, Strip' });
    expect(tileContent(tile('Bedroom', [{ type: 'summary', of: 'lights_on', roomId: 'R3' }]), home).parts[0]).toMatchObject({ figure: 'All off', quiet: true });
  });

  it('says so in words when nothing counts', () => {
    const quiet = [
      bedside, lock,
      accessory('S1', 'Window', [['contact_state', 0]]),
      accessory('S2', 'Landing', [['motion_detected', false], ['battery_level', 90]]),
    ];
    const said = (of: 'lights_on' | 'open' | 'unlocked' | 'motion' | 'low_battery' | 'no_response') =>
      tileContent(tile('T', [{ type: 'summary', of }]), quiet).parts[0];
    expect(said('lights_on')).toMatchObject({ label: 'Lights', figure: 'All off', quiet: true });
    expect(said('open')).toMatchObject({ label: 'Doors and windows', figure: 'All closed' });
    expect(said('unlocked')).toMatchObject({ label: 'Locks', figure: 'All locked' });
    expect(said('motion')).toMatchObject({ figure: 'No motion' });
    expect(said('low_battery')).toMatchObject({ label: 'Batteries', figure: 'None low' });
    expect(said('no_response')).toMatchObject({ label: 'Accessories', figure: 'All responding' });
  });

  it('says the home has none of them, not that all of none are locked', () => {
    expect(tileContent(tile('Locks', [{ type: 'summary', of: 'unlocked' }]), [lamp]).parts[0]).toMatchObject({ figure: 'No locks', quiet: true });
  });

  it('counts a door that is open, a lock that is not locked, a battery that is low, and what does not answer', () => {
    const flat = accessory('B1', 'Remote', [['battery_level', 12]]);
    const says = accessory('B2', 'Sensor', [['status_low_battery', 1], ['battery_level', 60]]);
    const unlocked = accessory('L2', 'Side Door', [['lock_current_state', 0]]);
    const all = [door, lock, unlocked, flat, says, lamp];
    const count = (of: 'open' | 'unlocked' | 'low_battery' | 'no_response') => tileContent(tile('T', [{ type: 'summary', of }]), all).parts[0];
    expect(count('open')).toMatchObject({ figure: '1', label: 'Open', detail: 'Back Door' });
    expect(count('unlocked')).toMatchObject({ figure: '1', detail: 'Side Door' });
    expect(count('low_battery')).toMatchObject({ figure: '2', detail: 'Remote, Sensor' });
    expect(count('no_response')).toMatchObject({ figure: '1', label: 'No Response', detail: 'Back Door' });
  });
});

describe('time left on a virtual timer', () => {
  const NOW = 1_800_000_000_000;
  const timer = (fields: object) => ({ ...accessory('T1', 'Laundry', [['virtual_timer', 'active']]), virtualType: 'timer', ...fields }) as HomeKitAccessory;
  const laundry = tile('Laundry', [{ type: 'timer', accessoryId: 't1' }]);

  it('counts down from when it ends, and says how far through it is', () => {
    const running = timer({ virtualTimerState: 'active', virtualDurationMs: 60 * 60_000, virtualEndsAt: NOW + 42 * 60_000 });
    const [said] = tileContent(laundry, [running], NOW).parts;
    expect(said).toMatchObject({ label: 'Laundry', figure: '42', unit: 'min', detail: 'left' });
    expect(said.progress).toBeCloseTo(0.3);
  });

  it('says paused, with what was left', () => {
    const paused = timer({ virtualTimerState: 'paused', virtualDurationMs: 60 * 60_000, virtualRemainingMs: 15 * 60_000 });
    expect(tileContent(laundry, [paused], NOW).parts[0]).toMatchObject({ figure: '15', unit: 'min', detail: 'Paused', progress: 0.75 });
  });

  it('alone, says so when it is not running, has finished, or is not there', () => {
    expect(tileContent(laundry, [timer({ virtualTimerState: 'idle' })], NOW)).toEqual({ title: 'Laundry', parts: [], empty: 'Not running' });
    expect(tileContent(laundry, [timer({ virtualTimerState: 'active', virtualEndsAt: NOW - 1 })], NOW)).toEqual({ title: 'Laundry', parts: [], empty: 'Finished' });
    expect(tileContent(laundry, [], NOW)).toEqual({ title: 'Laundry', parts: [], empty: 'No timer' });
  });

  it('among other things, keeps its place and says it is not running there', () => {
    const both = tile('Kitchen', [{ type: 'timer', accessoryId: 'T1' }, reading('BBBB', 'current_temperature')]);
    expect(tileContent(both, [timer({ virtualTimerState: 'idle' }), hall], NOW).parts).toEqual([
      { label: 'Laundry', figure: 'Not running', unit: '', quiet: true },
      { label: 'Hall', figure: '20.5', unit: '°' },
    ]);
  });

  it('writes the time as a person would say it', () => {
    expect(formatTimeLeft(42_000)).toEqual({ figure: '42', unit: 'sec' });
    expect(formatTimeLeft(42 * 60_000)).toEqual({ figure: '42', unit: 'min' });
    expect(formatTimeLeft(65 * 60_000)).toEqual({ figure: '1:05', unit: 'h' });
  });
});

describe('words', () => {
  it('are the words a virtual text accessory holds', () => {
    const note = accessory('M1', 'Note', [['virtual_text', 'Bins out tonight']]);
    expect(tileContent(tile('Note', [{ type: 'text', accessoryId: 'M1' }]), [note]).parts).toEqual([{ label: 'Note', figure: '', unit: '', words: 'Bins out tonight' }]);
    const old: TileDefinition = { id: 't', name: 'Note', homeId: HOME, kind: 'message', accessoryId: 'm1' };
    expect(tileContent(old, [note]).parts[0].words).toBe('Bins out tonight');
  });

  it('or the words typed into the tile', () => {
    expect(tileContent(tile('Note', [{ type: 'text', text: ' Back at six ' }]), []).parts[0].words).toBe('Back at six');
  });

  it('say so when there are none', () => {
    expect(tileContent(tile('Note', [{ type: 'text', accessoryId: 'M1' }]), [accessory('M1', 'Note', [['virtual_text', '  ']])])).toEqual({ title: 'Note', parts: [], empty: 'No message' });
    expect(tileContent(tile('Note', [{ type: 'text', accessoryId: 'M1' }]), [])).toEqual({ title: 'Note', parts: [], empty: 'No message' });
  });
});

describe('the time', () => {
  const at = new Date(2026, 11, 10, 7, 5).getTime();

  it('is the time, with the date beneath', () => {
    expect(clockWords(at)).toEqual({ figure: '07:05', detail: 'Thu 10 Dec' });
    expect(tileContent(tile('Clock', [{ type: 'clock' }]), [], at)).toEqual({ title: 'Clock', parts: [{ label: 'Thu 10 Dec', figure: '07:05', unit: '' }], clock: true });
  });

  it('is what makes a tile want drawing again by itself, as a timer does sooner', () => {
    expect(ticksEvery(tile('Clock', [{ type: 'clock' }]))).toBe(5000);
    expect(ticksEvery(tile('Pasta', [{ type: 'clock' }, { type: 'timer', accessoryId: 'T1' }]))).toBe(1000);
    expect(ticksEvery(tile('Hall', [reading('BBBB', 'current_temperature')]))).toBeNull();
  });
});

describe('where each part goes', () => {
  const said = (count: number, words: number[] = []) =>
    Array.from({ length: count }, (_, index) => (words.includes(index) ? { words: 'w' } : {}));
  const shown = (placed: ReturnType<typeof layoutParts>) => placed.filter((entry) => entry.index >= 0);
  const more = (placed: ReturnType<typeof layoutParts>) => placed.find((entry) => entry.index < 0)?.more;

  it('gives one part the whole space', () => {
    expect(layoutParts(said(1), 300, 140)).toEqual([{ index: 0, as: 'solo', x: 0, y: 0, width: 300, height: 140 }]);
  });

  it('puts up to four side by side as cells, in the grid that draws them largest', () => {
    expect(layoutParts(said(2), 300, 140).map((entry) => [entry.as, entry.x, entry.y])).toEqual([['cell', 0, 0], ['cell', 150, 0]]);
    expect(new Set(layoutParts(said(3), 300, 140).map((entry) => entry.y)).size).toBe(1);
    const four = layoutParts(said(4), 300, 140);
    expect(four.map((entry) => [entry.x, entry.y])).toEqual([[0, 0], [150, 0], [0, 70], [150, 70]]);
  });

  it('stacks cells where the space is taller than it is wide', () => {
    expect(layoutParts(said(2), 156, 190).map((entry) => [entry.x, entry.y])).toEqual([[0, 0], [0, 95]]);
  });

  it('gives words a band of their own', () => {
    const placed = layoutParts(said(3, [0]), 300, 140);
    expect(placed[0]).toMatchObject({ as: 'band', x: 0, y: 0, width: 300 });
    expect(placed.slice(1).map((entry) => [entry.as, entry.y])).toEqual([['cell', 70], ['cell', 70]]);
  });

  it('turns more than four into rows, and into two columns of them when one would be cramped', () => {
    const six = layoutParts(said(6), 300, 140);
    expect(six.every((entry) => entry.as === 'row' && entry.x === 0)).toBe(true);
    const eight = layoutParts(said(8), 300, 140);
    expect(shown(eight)).toHaveLength(8);
    expect(new Set(eight.map((entry) => Math.round(entry.x))).size).toBe(2);
  });

  it('never draws a part smaller than can be read: what does not fit is counted', () => {
    // A Regular card with its name across the foot: about 156 by 57.
    const regular = layoutParts(said(4), 156, 57);
    expect(shown(regular)).toHaveLength(2);
    expect(more(regular)).toBe(2);
    for (const entry of shown(regular)) {
      expect(entry.width).toBeGreaterThanOrEqual(MIN_CELL.width);
      expect(entry.height).toBeGreaterThanOrEqual(MIN_CELL.height);
    }
    const eight = layoutParts(said(8), 156, 57);
    expect(shown(eight).length + (more(eight) ?? 0)).toBe(8);
    expect(shown(eight).length).toBeGreaterThanOrEqual(1);
    // A room in Apple Home: five rows fit, so four are shown and the rest counted.
    const glance = layoutParts(said(8), 243, 96);
    expect(glance.every((entry) => entry.height >= MIN_ROW_HEIGHT - 1)).toBe(true);
    expect(shown(glance).length + (more(glance) ?? 0)).toBe(8);
  });

  it('shows every part where there is the room: an opened tile', () => {
    for (const count of [1, 2, 3, 4, 5, 6, 7, 8]) {
      expect(shown(layoutParts(said(count), 350, 190))).toHaveLength(count);
    }
  });

  it('places nothing in no space', () => {
    expect(layoutParts(said(3), 0, 100)).toEqual([]);
    expect(layoutParts([], 100, 100)).toEqual([]);
  });
});

describe('what a tile says, in words', () => {
  it('is its name and each part, for someone who cannot see the picture', () => {
    const content = tileContent(tile('Home', [reading('BBBB', 'current_temperature'), { type: 'summary', of: 'lights_on' }]), [hall, lamp]);
    expect(describeContent(content)).toBe('Home: Hall 20.5°, Lights on 1 Lamp');
    expect(describeContent({ title: 'Door', parts: [], empty: 'No Response' })).toBe('Door: No Response');
  });
});

describe('how a reading is written', () => {
  it('keeps one decimal for small numbers and none for large ones', () => {
    expect(formatReading(20.46)).toBe('20.5');
    expect(formatReading(3180.4)).toBe('3180');
    expect(formatReading(7)).toBe('7');
    expect(formatReading(true)).toBe('On');
    expect(formatReading(undefined)).toBe('');
  });
});

describe('the glance', () => {
  it('stays inside what survives both of Apple Home\'s crops', () => {
    // A wide cell keeps the middle two thirds of the height; a squarer one the middle three quarters of the width.
    expect(GLANCE_SAFE.x).toBeGreaterThanOrEqual(TILE_WIDTH * 0.125);
    expect(GLANCE_SAFE.x + GLANCE_SAFE.width).toBeLessThanOrEqual(TILE_WIDTH * 0.875);
    expect(GLANCE_SAFE.y).toBeGreaterThanOrEqual(TILE_HEIGHT / 6);
    expect(GLANCE_SAFE.y + GLANCE_SAFE.height).toBeLessThanOrEqual((TILE_HEIGHT * 5) / 6);
  });
});

it('includes parts styling in the relay signature and paints the selected background and reading', () => {
  const original = tile('Home', [reading('BBBB', 'current_temperature')]);
  const appearance = { background: 'solid' as const, start: '#fafafa', ink: '#313131', weight: 400 as const };
  const styled = tileContent({ ...original, appearance }, [hall]);
  expect(styled).toEqual({ ...tileContent(original, [hall]), appearance });
  const painted: string[] = [];
  const context = {
    fillStyle: '', font: '',
    fillRect() { painted.push(this.fillStyle); },
    fillText(text: string) { painted.push([this.fillStyle, this.font, text].join(' ')); },
    measureText(text: string) { return { width: text.length * 8 }; },
  };
  paintTileCard(context as unknown as CanvasRenderingContext2D, styled, { width: 340, height: 180 });
  expect(painted[0]).toBe('#fafafa');
  expect(painted.some(entry => /^#313131 400 .*20.5/.test(entry))).toBe(true);
});
