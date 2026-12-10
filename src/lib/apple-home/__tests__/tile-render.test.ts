import { describe, expect, it } from 'vitest';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { GLANCE_SAFE, TILE_HEIGHT, TILE_WIDTH, formatReading, tileContent } from '../tile-render';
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
