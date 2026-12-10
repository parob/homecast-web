import { describe, expect, it } from 'vitest';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import {
  LIST_TILE_LIMIT, TILE_KINDS, findReadingTile, isTileHidden, listChoices, mainReading, orderTiles, readingChoices,
  readingDraft, sampleTile, whyNotSaveable, withTileHidden,
} from '../tiles';
import type { TileDefinition } from '../types';

const HOME = 'aaaaaaaa-0000-4000-8000-000000000001';

function accessory(id: string, name: string, characteristics: Array<[string, unknown]>, over: Partial<HomeKitAccessory> = {}): HomeKitAccessory {
  return {
    id, name, homeId: HOME, category: 'other', isReachable: true,
    services: [{
      id: `${id}-s`, name, serviceType: 'x',
      characteristics: characteristics.map(([characteristicType, value], index) => ({
        id: `${id}-c${index}`, characteristicType, value, isReadable: true, isWritable: false,
      })),
    }],
    ...over,
  };
}

const sensor = accessory('AAAA', 'Wardrobe Sensor', [['battery_level', 80], ['motion_detected', false], ['current_temperature', 19.4]], { roomName: 'Bedroom 2' });
const lamp = accessory('BBBB', 'Lamp', [['power_state', true], ['brightness', 60]], { roomName: 'Hall' });
const fan = accessory('CCCC', 'Fan', [['power_state', false]], { isReachable: false });
const label = accessory('DDDD', 'Bridge', [['name', 'Bridge']]);

describe('what an accessory is mostly for', () => {
  it('is its temperature before its motion or its battery', () => {
    expect(mainReading(sensor)).toMatchObject({ accessoryId: 'AAAA', characteristicType: 'current_temperature', roomName: 'Bedroom 2' });
    expect(mainReading(sensor)?.label).toBe('Wardrobe Sensor · Temperature');
  });

  it('is nothing for an accessory with nothing to read', () => {
    expect(mainReading(label)).toBeNull();
    expect(mainReading(undefined)).toBeNull();
  });
});

describe('what a tile can show in a home', () => {
  it('offers every reading, an accessory\'s most telling first', () => {
    const types = readingChoices([sensor]).map((choice) => choice.characteristicType);
    expect(types[0]).toBe('current_temperature');
    expect(types).toContain('battery_level');
    expect(readingChoices([label])).toEqual([]);
  });

  it('lists only accessories that are either on or off', () => {
    expect(listChoices([sensor, lamp, fan, label]).map((entry) => entry.name)).toEqual(['Wardrobe Sensor', 'Lamp', 'Fan']);
  });

  it('finds the tile that already shows a reading, however the ids and the reading are spelled', () => {
    const tile: TileDefinition = { id: 't1', name: 'Bedroom 2', homeId: HOME, kind: 'reading', accessoryId: 'aaaa', characteristicType: 'current_temperature' };
    expect(findReadingTile([tile], 'AAAA', 'current_temperature')).toBe(tile);
    expect(findReadingTile([tile], 'AAAA', 'battery_level')).toBeUndefined();
    expect(findReadingTile([tile], 'BBBB', 'current_temperature')).toBeUndefined();
  });
});

describe('the gallery', () => {
  it('draws each kind from the home\'s own accessories', () => {
    expect(sampleTile('reading', HOME, [lamp, sensor])).toMatchObject({ kind: 'reading', accessoryId: 'AAAA', characteristicType: 'current_temperature', name: 'Bedroom 2' });
    // Ones that answer come first; one that does not is only used when there is nothing else.
    expect(sampleTile('list', HOME, [fan, lamp])).toMatchObject({ kind: 'list', accessoryIds: ['BBBB'] });
    expect(sampleTile('list', HOME, [fan])).toMatchObject({ accessoryIds: ['CCCC'] });
  });

  it('has nothing to draw in a home with nothing of the kind', () => {
    expect(sampleTile('reading', HOME, [label])).toBeNull();
    expect(sampleTile('list', HOME, [label])).toBeNull();
  });

  it('names a kind for every kind of tile', () => {
    expect(TILE_KINDS.map((entry) => entry.kind)).toEqual(['reading', 'list']);
    expect(LIST_TILE_LIMIT).toBe(5);
  });
});

describe('whether a tile can be saved', () => {
  const draft = readingDraft(HOME, mainReading(sensor)!);

  it('can, once it has a name and something to show', () => {
    expect(whyNotSaveable(draft)).toBeNull();
    expect(whyNotSaveable({ name: 'On', homeId: HOME, kind: 'list', accessoryIds: ['BBBB'] })).toBeNull();
  });

  it('says what is missing', () => {
    expect(whyNotSaveable({ ...draft, name: '  ' })).toBe('Give it a name');
    expect(whyNotSaveable({ ...draft, accessoryId: undefined })).toBe('Choose what it shows');
    expect(whyNotSaveable({ name: 'On', homeId: HOME, kind: 'list', accessoryIds: [] })).toBe('Choose what it shows');
  });
});

describe('the order of the home\'s tiles', () => {
  const tiles = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('is as arranged, with anything not arranged after, as it was made', () => {
    expect(orderTiles(tiles, ['c', 'a']).map((tile) => tile.id)).toEqual(['c', 'a', 'b']);
    expect(orderTiles(tiles, undefined).map((tile) => tile.id)).toEqual(['a', 'b', 'c']);
  });

  it('skips a tile that has since been deleted, and one named twice', () => {
    expect(orderTiles(tiles, ['gone', 'b', 'b']).map((tile) => tile.id)).toEqual(['b', 'a', 'c']);
  });
});

describe('hiding a tile from the home', () => {
  it('is a list of the hidden ones, so a tile nobody has hidden is shown', () => {
    expect(isTileHidden(undefined, 'a')).toBe(false);
    expect(isTileHidden(['a'], 'a')).toBe(true);
  });

  it('writes the same list for the same set', () => {
    expect(withTileHidden(['b'], 'a', true)).toEqual(['a', 'b']);
    expect(withTileHidden(['a', 'b'], 'a', true)).toEqual(['a', 'b']);
    expect(withTileHidden(['a', 'b'], 'a', false)).toEqual(['b']);
  });
});
