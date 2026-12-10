import { describe, expect, it } from 'vitest';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { GLANCE_SAFE, TILE_HEIGHT, TILE_WIDTH, formatReading, formatTimeLeft, tileContent } from '../tile-render';
import type { TileDefinition } from '../types';

const HOME = 'aaaaaaaa-0000-4000-8000-000000000001';

function accessory(id: string, name: string, characteristics: Array<[string, unknown]>, isReachable = true): HomeKitAccessory {
  return {
    id, name, homeId: HOME, category: 'other', isReachable,
    services: [{
      id: `${id}-s`, name, serviceType: 'x',
      characteristics: characteristics.map(([characteristicType, value], index) => ({
        id: `${id}-c${index}`, characteristicType, value, isReadable: true, isWritable: false,
      })),
    }],
  };
}

const meter = accessory('AAAA', 'Meter', [['power', 3180.4]]);
const hall = accessory('BBBB', 'Hall', [['current_temperature', 20.46]]);
const lamp = accessory('CCCC', 'Lamp', [['power_state', true]]);
const fan = accessory('DDDD', 'Fan', [['power_state', false]]);
const door = accessory('EEEE', 'Back Door', [['contact_state', 1]], false);

describe('what a tile says', () => {
  it('draws one reading large, with its unit and where it came from', () => {
    const tile: TileDefinition = { id: 't', name: 'Hall', homeId: HOME, kind: 'reading', accessoryId: 'bbbb', characteristicType: 'current_temperature' };
    expect(tileContent(tile, [meter, hall])).toEqual({ title: 'Hall', figure: '20.5', unit: '°', caption: 'Hall' });
  });

  it('uses the unit the tile was given over a guessed one', () => {
    const tile: TileDefinition = { id: 't', name: 'Energy', homeId: HOME, kind: 'reading', accessoryId: 'AAAA', characteristicType: 'power', unit: 'W' };
    expect(tileContent(tile, [meter])).toMatchObject({ figure: '3180', unit: 'W' });
  });

  it('says so plainly when there is nothing to read, and never draws a zero', () => {
    const tile: TileDefinition = { id: 't', name: 'Energy', homeId: HOME, kind: 'reading', accessoryId: 'gone', characteristicType: 'power' };
    expect(tileContent(tile, [meter])).toEqual({ title: 'Energy', empty: 'No reading' });
    const away: TileDefinition = { ...tile, accessoryId: 'EEEE', characteristicType: 'contact_state' };
    expect(tileContent(away, [door])).toEqual({ title: 'Energy', empty: 'No Response' });
  });

  it('lists accessories with whether each is on, in the order given', () => {
    const tile: TileDefinition = { id: 't', name: 'Downstairs', homeId: HOME, kind: 'list', accessoryIds: ['DDDD', 'CCCC', 'EEEE', 'missing'] };
    expect(tileContent(tile, [lamp, fan, door]).rows).toEqual([
      { name: 'Fan', state: 'Off', on: false },
      { name: 'Lamp', state: 'On', on: true },
      { name: 'Back Door', state: 'No Response', on: false },
    ]);
  });

  it('reads values that arrive as text the same as values that arrive as values', () => {
    // A dashboard holds each value as JSON text; the relay holds the value itself.
    const warm = accessory('FFFF', 'Landing', [['current_temperature', '20.46']]);
    const on = accessory('ABAB', 'Porch', [['power_state', 'true']]);
    const reading: TileDefinition = { id: 't', name: 'Landing', homeId: HOME, kind: 'reading', accessoryId: 'FFFF', characteristicType: 'current_temperature' };
    expect(tileContent(reading, [warm])).toMatchObject({ figure: '20.5' });
    const list: TileDefinition = { id: 't', name: 'Outside', homeId: HOME, kind: 'list', accessoryIds: ['ABAB'] };
    expect(tileContent(list, [on]).rows).toEqual([{ name: 'Porch', state: 'On', on: true }]);
  });

  it('finds a reading by the name history gives it as well as the accessory\'s own', () => {
    // A tile made from a chart names humidity the way history does.
    const damp = accessory('CDCD', 'Bathroom', [['current_relative_humidity', 61]]);
    const tile: TileDefinition = { id: 't', name: 'Bathroom', homeId: HOME, kind: 'reading', accessoryId: 'CDCD', characteristicType: 'relative_humidity' };
    expect(tileContent(tile, [damp])).toMatchObject({ figure: '61' });
  });

  it('says a state in its word, not its number', () => {
    const lock = accessory('EFEF', 'Front Door', [['lock_current_state', 1]]);
    const tile: TileDefinition = { id: 't', name: 'Front Door', homeId: HOME, kind: 'reading', accessoryId: 'EFEF', characteristicType: 'lock_current_state' };
    expect(tileContent(tile, [lock])).toMatchObject({ figure: 'Locked', unit: '' });
  });

  it('says there is nothing to show for a list of accessories that are all gone', () => {
    const tile: TileDefinition = { id: 't', name: 'Downstairs', homeId: HOME, kind: 'list', accessoryIds: ['missing'] };
    expect(tileContent(tile, [lamp])).toEqual({ title: 'Downstairs', empty: 'Nothing to show' });
  });
});

describe('a few readings', () => {
  it('puts each beside the others under the accessory\'s name, or the label it was given', () => {
    const tile: TileDefinition = {
      id: 't', name: 'Upstairs', homeId: HOME, kind: 'readings',
      readings: [
        { accessoryId: 'BBBB', characteristicType: 'current_temperature' },
        { accessoryId: 'AAAA', characteristicType: 'power', unit: 'W', label: 'Whole house' },
      ],
    };
    expect(tileContent(tile, [meter, hall]).cells).toEqual([
      { label: 'Hall', figure: '20.5', unit: '°' },
      { label: 'Whole house', figure: '3180', unit: 'W' },
    ]);
  });

  it('keeps the place of one that does not answer, and leaves out one that is gone', () => {
    const tile: TileDefinition = {
      id: 't', name: 'Doors', homeId: HOME, kind: 'readings',
      readings: [
        { accessoryId: 'EEEE', characteristicType: 'contact_state' },
        { accessoryId: 'gone', characteristicType: 'contact_state' },
        { accessoryId: 'BBBB', characteristicType: 'current_temperature' },
      ],
    };
    expect(tileContent(tile, [door, hall]).cells).toEqual([
      { label: 'Back Door', figure: '–', unit: '' },
      { label: 'Hall', figure: '20.5', unit: '°' },
    ]);
    expect(tileContent({ ...tile, readings: [] }, [hall])).toEqual({ title: 'Doors', empty: 'No reading' });
  });
});

describe('time left on a virtual timer', () => {
  const NOW = 1_800_000_000_000;
  const timer = (fields: object) => ({ ...accessory('T1', 'Laundry', [['virtual_timer', 'active']]), virtualType: 'timer', ...fields }) as HomeKitAccessory;
  const tile: TileDefinition = { id: 't', name: 'Laundry', homeId: HOME, kind: 'timer', accessoryId: 't1' };

  it('counts down from when it ends, and says how far through it is', () => {
    const running = timer({ virtualTimerState: 'active', virtualDurationMs: 60 * 60_000, virtualEndsAt: NOW + 42 * 60_000 });
    const content = tileContent(tile, [running], NOW);
    expect(content).toMatchObject({ title: 'Laundry', figure: '42', unit: 'min', caption: 'left' });
    expect(content.progress).toBeCloseTo(0.3);
  });

  it('says paused, with what was left', () => {
    const paused = timer({ virtualTimerState: 'paused', virtualDurationMs: 60 * 60_000, virtualRemainingMs: 15 * 60_000 });
    expect(tileContent(tile, [paused], NOW)).toMatchObject({ figure: '15', unit: 'min', caption: 'Paused', progress: 0.75 });
  });

  it('says so when it is not running, has finished, or is not there', () => {
    expect(tileContent(tile, [timer({ virtualTimerState: 'idle' })], NOW)).toEqual({ title: 'Laundry', empty: 'Not running' });
    expect(tileContent(tile, [timer({ virtualTimerState: 'active', virtualEndsAt: NOW - 1 })], NOW)).toEqual({ title: 'Laundry', empty: 'Finished' });
    expect(tileContent(tile, [], NOW)).toEqual({ title: 'Laundry', empty: 'No timer' });
  });

  it('writes the time as a person would say it', () => {
    expect(formatTimeLeft(42_000)).toEqual({ figure: '42', unit: 'sec' });
    expect(formatTimeLeft(42 * 60_000)).toEqual({ figure: '42', unit: 'min' });
    expect(formatTimeLeft(65 * 60_000)).toEqual({ figure: '1:05', unit: 'h' });
  });
});

describe('a message', () => {
  const tile: TileDefinition = { id: 't', name: 'Note', homeId: HOME, kind: 'message', accessoryId: 'M1' };

  it('is the words a virtual text accessory holds', () => {
    const note = accessory('M1', 'Note', [['virtual_text', 'Bins out tonight']]);
    expect(tileContent(tile, [note])).toEqual({ title: 'Note', message: 'Bins out tonight' });
  });

  it('says so when there are none', () => {
    expect(tileContent(tile, [accessory('M1', 'Note', [['virtual_text', '  ']])])).toEqual({ title: 'Note', empty: 'No message' });
    expect(tileContent(tile, [])).toEqual({ title: 'Note', empty: 'No message' });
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
