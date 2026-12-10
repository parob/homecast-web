import { describe, expect, it } from 'vitest';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import {
  WHOLE_HOME, addableParts, asPartsTile, automaticRoomId, describePart, findReadingTile, isTileHidden, mainReading, orderTiles,
  partKey, partsOf, readingChoices, readingDraft, suggestedTiles, tileAccessoryIds, tileAutoName, tileName, whyNotSaveable,
  withTileHidden,
} from '../tiles';
import { TILE_PART_LIMIT, type TileDefinition, type TilePart } from '../types';

const HOME = 'aaaaaaaa-0000-4000-8000-000000000001';

function accessory(
  id: string, name: string, characteristics: Array<[string, unknown]>, over: Partial<HomeKitAccessory> & { serviceType?: string; virtualType?: string } = {},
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

const sensor = accessory('AAAA', 'Wardrobe Sensor', [['battery_level', 80], ['motion_detected', false], ['current_temperature', 19.4]], { roomName: 'Bedroom 2', roomId: 'R-BED' });
const lamp = accessory('BBBB', 'Lamp', [['power_state', true], ['brightness', 60]], { roomName: 'Hall', roomId: 'R-HALL', serviceType: 'lightbulb' });
const hallSensor = accessory('B2B2', 'Hall Sensor', [['current_temperature', 20.1], ['relative_humidity', 50]], { roomName: 'Hall', roomId: 'R-HALL' });
const fan = accessory('CCCC', 'Fan', [['power_state', false]], { isReachable: false });
const label = accessory('DDDD', 'Bridge', [['name', 'Bridge']]);
const lock = accessory('EEEE', 'Front Door', [['lock_current_state', 1]], { roomName: 'Hall', roomId: 'R-HALL' });
const timer = accessory('T1', 'Laundry', [['virtual_timer', 'idle']], { virtualType: 'timer' });
const note = accessory('M1', 'Note', [['virtual_text', 'Bins out']], { virtualType: 'input_text' });
const number = accessory('N1', 'Target', [['virtual_number', 21]], { virtualType: 'input_number' });
const ROOMS = [{ id: 'R-HALL', name: 'Hall' }, { id: 'R-BED', name: 'Bedroom 2' }];

const tile = (parts: TilePart[], over: Partial<TileDefinition> = {}): TileDefinition => ({ id: 't', name: 'T', homeId: HOME, kind: 'parts', parts, ...over });

describe('what a tile is made of', () => {
  it('is its parts, for a tile saved now', () => {
    const parts: TilePart[] = [{ type: 'clock' }, { type: 'summary', of: 'lights_on' }];
    expect(partsOf(tile(parts))).toEqual(parts);
  });

  it('is the parts each of the tiles before amounts to', () => {
    const base = { id: 't', name: 'T', homeId: HOME };
    expect(partsOf({ ...base, kind: 'reading', accessoryId: 'AAAA', characteristicType: 'current_temperature', unit: '°' }))
      .toEqual([{ type: 'reading', accessoryId: 'AAAA', characteristicType: 'current_temperature', unit: '°' }]);
    expect(partsOf({ ...base, kind: 'readings', readings: [{ accessoryId: 'AAAA', characteristicType: 'battery_level', label: 'Battery' }] }))
      .toEqual([{ type: 'reading', accessoryId: 'AAAA', characteristicType: 'battery_level', label: 'Battery' }]);
    // A list named accessories, not readings: each shows what it is mostly for.
    expect(partsOf({ ...base, kind: 'list', accessoryIds: ['BBBB', 'CCCC'] }))
      .toEqual([{ type: 'reading', accessoryId: 'BBBB' }, { type: 'reading', accessoryId: 'CCCC' }]);
    expect(partsOf({ ...base, kind: 'timer', accessoryId: 'T1' })).toEqual([{ type: 'timer', accessoryId: 'T1' }]);
    expect(partsOf({ ...base, kind: 'message', accessoryId: 'M1' })).toEqual([{ type: 'text', accessoryId: 'M1' }]);
    expect(partsOf({ ...base, kind: 'reading' })).toEqual([]);
  });

  it('never holds more than the limit', () => {
    const many: TilePart[] = Array.from({ length: 12 }, () => ({ type: 'clock' }));
    expect(partsOf(tile(many))).toHaveLength(TILE_PART_LIMIT);
  });

  it('is rewritten as parts when saved, and keeps nothing of its old shape', () => {
    const old: TileDefinition = { id: 't1', name: 'Lights', homeId: HOME, kind: 'list', accessoryIds: ['BBBB'], appleHome: true, appleHomeRoomId: 'R-HALL', nameFromAppleHome: true };
    expect(asPartsTile(old)).toEqual({
      id: 't1', name: 'Lights', homeId: HOME, kind: 'parts', parts: [{ type: 'reading', accessoryId: 'BBBB' }],
      appleHome: true, appleHomeRoomId: 'R-HALL', nameFromAppleHome: true,
    });
  });

  it('names every accessory on it once', () => {
    const parts: TilePart[] = [
      { type: 'reading', accessoryId: 'AAAA', characteristicType: 'current_temperature' },
      { type: 'reading', accessoryId: 'aaaa', characteristicType: 'battery_level' },
      { type: 'timer', accessoryId: 'T1' }, { type: 'text', accessoryId: 'M1' }, { type: 'text', text: 'Hello' },
      { type: 'clock' }, { type: 'summary', of: 'open' },
    ];
    expect(tileAccessoryIds(tile(parts))).toEqual(['AAAA', 'T1', 'M1']);
  });
});

describe('the room a tile is in when nobody has chosen one', () => {
  it('is the one room everything on it is in', () => {
    expect(automaticRoomId(tile([{ type: 'reading', accessoryId: 'BBBB' }, { type: 'summary', of: 'lights_on', roomId: 'r-hall' }, { type: 'clock' }]), [lamp, sensor])).toBe('R-HALL');
  });

  it('is none when it is in several rooms, or in no room at all', () => {
    expect(automaticRoomId(tile([{ type: 'reading', accessoryId: 'BBBB' }, { type: 'reading', accessoryId: 'AAAA' }]), [lamp, sensor])).toBeUndefined();
    expect(automaticRoomId(tile([{ type: 'clock' }, { type: 'summary', of: 'open' }]), [lamp])).toBeUndefined();
  });
});

describe('what an accessory is mostly for', () => {
  it('is its temperature before its motion or its battery', () => {
    expect(mainReading(sensor)).toMatchObject({ accessoryId: 'AAAA', characteristicType: 'current_temperature', roomName: 'Bedroom 2' });
    expect(mainReading(sensor)?.label).toBe('Wardrobe Sensor · Temperature');
  });

  it('is nothing for an accessory with nothing to read', () => {
    expect(mainReading(label)).toBeNull();
    expect(mainReading(undefined)).toBeNull();
  });

  it('is a virtual number\'s value', () => {
    expect(mainReading(number)).toMatchObject({ accessoryId: 'N1', characteristicType: 'virtual_number', label: 'Target · Value' });
  });
});

describe('what can be put on a tile', () => {
  const home = [sensor, lamp, hallSensor, lock, fan, label, timer, note, number];
  const listed = addableParts(home);
  const find = (title: string, detail?: string, group?: string) =>
    listed.find((entry) => entry.title === title && (!detail || entry.detail === detail) && (!group || entry.group === group));

  it('is every reading of every accessory, under its room, the most telling first', () => {
    const wardrobe = listed.filter((entry) => entry.title === 'Wardrobe Sensor');
    expect(wardrobe.map((entry) => entry.group)).toEqual(['Bedroom 2', 'Bedroom 2', 'Bedroom 2']);
    expect(wardrobe[0].part).toMatchObject({ type: 'reading', accessoryId: 'AAAA', characteristicType: 'current_temperature' });
    expect(readingChoices([label])).toEqual([]);
    expect(find('Bridge')).toBeUndefined();
  });

  it('is each virtual timer, text and number, as what it is', () => {
    expect(find('Laundry')?.part).toEqual({ type: 'timer', accessoryId: 'T1' });
    expect(find('Note')?.part).toEqual({ type: 'text', accessoryId: 'M1' });
    expect(find('Target')?.part).toMatchObject({ type: 'reading', accessoryId: 'N1', characteristicType: 'virtual_number' });
    expect(find('Laundry')?.group).toBe(WHOLE_HOME);
  });

  it('is the time, and words typed into the tile', () => {
    expect(find('Clock')?.part).toEqual({ type: 'clock' });
    expect(find('Words')?.part).toEqual({ type: 'text', text: '' });
  });

  it('is the summaries the home has something to count for, and each room\'s own', () => {
    expect(find('Lights on', undefined, WHOLE_HOME)?.part).toEqual({ type: 'summary', of: 'lights_on' });
    expect(find('Unlocked locks', undefined, WHOLE_HOME)).toBeDefined();
    expect(find('Not responding', undefined, WHOLE_HOME)).toBeDefined();
    // No contact sensor anywhere, so nothing could ever be open.
    expect(find('Open doors and windows')).toBeUndefined();
    expect(find('Lights on', undefined, 'Hall')?.part).toEqual({ type: 'summary', of: 'lights_on', roomId: 'R-HALL' });
    expect(find('Lights on', undefined, 'Bedroom 2')).toBeUndefined();
  });

  it('knows the same thing however it is spelled or labelled', () => {
    expect(partKey({ type: 'reading', accessoryId: 'aaaa', characteristicType: 'current_relative_humidity', label: 'Damp' }))
      .toBe(partKey({ type: 'reading', accessoryId: 'AAAA', characteristicType: 'relative_humidity' }));
    expect(partKey({ type: 'summary', of: 'open', roomId: 'r1' })).not.toBe(partKey({ type: 'summary', of: 'open' }));
  });

  it('says what a part is, in the editor\'s own list', () => {
    expect(describePart({ type: 'reading', accessoryId: 'aaaa', characteristicType: 'current_temperature' }, home))
      .toEqual({ title: 'Wardrobe Sensor', detail: 'Bedroom 2 · Temperature' });
    expect(describePart({ type: 'reading', accessoryId: 'AAAA', characteristicType: 'current_temperature', label: 'Upstairs' }, home))
      .toEqual({ title: 'Upstairs', detail: 'Wardrobe Sensor · Temperature' });
    expect(describePart({ type: 'summary', of: 'lights_on', roomId: 'R-HALL' }, home)).toEqual({ title: 'Lights on', detail: 'Hall' });
    expect(describePart({ type: 'text', text: 'Back at six' }, home)).toEqual({ title: 'Back at six', detail: 'Typed here' });
    expect(describePart({ type: 'timer', accessoryId: 'gone' }, home).detail).toBe('No longer in this home');
  });
});

describe('what a tile is called when nobody has named it', () => {
  const home = [sensor, lamp, hallSensor, lock, timer];

  it('is the room of the one thing on it, else that thing\'s own name', () => {
    expect(tileAutoName([{ type: 'reading', accessoryId: 'AAAA', characteristicType: 'current_temperature' }], home, ROOMS)).toBe('Bedroom 2');
    expect(tileAutoName([{ type: 'timer', accessoryId: 'T1' }], home, ROOMS)).toBe('Laundry');
    expect(tileAutoName([{ type: 'clock' }], home, ROOMS)).toBe('Clock');
    expect(tileAutoName([{ type: 'text', text: 'Back at six tonight or later' }], home, ROOMS)).toBe('Back at six tonight');
  });

  it('is a lone summary\'s own words, with the room it is narrowed to', () => {
    expect(tileAutoName([{ type: 'summary', of: 'lights_on' }], home, ROOMS)).toBe('Lights on');
    expect(tileAutoName([{ type: 'summary', of: 'lights_on', roomId: 'r-hall' }], home, ROOMS)).toBe('Hall · Lights on');
  });

  it('is the room, for several things all in one', () => {
    expect(tileAutoName([{ type: 'reading', accessoryId: 'BBBB' }, { type: 'reading', accessoryId: 'B2B2' }, { type: 'summary', of: 'lights_on', roomId: 'R-HALL' }], home, ROOMS)).toBe('Hall');
  });

  it('is the first thing\'s name, for things in several rooms or in none', () => {
    expect(tileAutoName([{ type: 'reading', accessoryId: 'BBBB' }, { type: 'reading', accessoryId: 'AAAA' }], home, ROOMS)).toBe('Hall');
    expect(tileAutoName([{ type: 'summary', of: 'lights_on' }, { type: 'clock' }], home, ROOMS)).toBe('Lights on');
    expect(tileAutoName([], home, ROOMS)).toBe('Tile');
  });

  it('takes a room\'s name from the home\'s rooms before the accessory\'s copy of it', () => {
    expect(tileAutoName([{ type: 'reading', accessoryId: 'BBBB' }], home, [{ id: 'r-hall', name: 'Hallway' }])).toBe('Hallway');
  });

  it('gives way to a name a person typed', () => {
    const parts: TilePart[] = [{ type: 'reading', accessoryId: 'AAAA' }];
    expect(tileName({ name: 'Upstairs', homeId: HOME, kind: 'parts', parts }, home, ROOMS)).toBe('Upstairs');
    expect(tileName({ name: 'Upstairs', nameIsAutomatic: true, homeId: HOME, kind: 'parts', parts }, home, ROOMS)).toBe('Bedroom 2');
    expect(tileName({ name: ' ', homeId: HOME, kind: 'parts', parts }, home, ROOMS)).toBe('Bedroom 2');
  });
});

describe('"Show in Apple Home" on an accessory', () => {
  it('makes a tile of the one reading, named for where it is until someone names it', () => {
    expect(readingDraft(HOME, mainReading(sensor)!)).toEqual({
      name: 'Bedroom 2', nameIsAutomatic: true, homeId: HOME, kind: 'parts',
      parts: [{ type: 'reading', accessoryId: 'AAAA', characteristicType: 'current_temperature', unit: '°' }],
    });
  });

  it('finds the tile that already shows that reading and nothing else, however it is spelled or was saved', () => {
    const old: TileDefinition = { id: 't1', name: 'Bedroom 2', homeId: HOME, kind: 'reading', accessoryId: 'aaaa', characteristicType: 'current_temperature' };
    const now = tile([{ type: 'reading', accessoryId: 'bbbb', characteristicType: 'power_state' }], { id: 't2' });
    const both = tile([{ type: 'reading', accessoryId: 'AAAA', characteristicType: 'battery_level' }, { type: 'clock' }], { id: 't3' });
    expect(findReadingTile([old, now, both], 'AAAA', 'current_temperature')).toBe(old);
    expect(findReadingTile([old, now, both], 'BBBB', 'power_state')).toBe(now);
    expect(findReadingTile([old, now, both], 'AAAA', 'battery_level')).toBeUndefined();
  });
});

describe('the tiles a home suggests for itself', () => {
  const door = accessory('F1', 'Back Door', [['contact_state', 0]], { roomName: 'Kitchen', roomId: 'R-KIT' });
  const home = [sensor, lamp, hallSensor, lock, door];
  const suggested = suggestedTiles(HOME, home);
  const named = (name: string) => suggested.find((entry) => entry.draft.name === name)?.draft;

  it('are worked out from what the home has, each ready to save', () => {
    for (const { draft } of suggested) {
      expect(draft.kind).toBe('parts');
      expect(draft.homeId).toBe(HOME);
      expect(whyNotSaveable(draft)).toBeNull();
    }
    expect(new Set(suggested.map((entry) => entry.key)).size).toBe(suggested.length);
  });

  it('count the home at a glance', () => {
    expect(named('Home')?.parts).toEqual([
      { type: 'summary', of: 'lights_on' }, { type: 'summary', of: 'open' }, { type: 'summary', of: 'unlocked' }, { type: 'summary', of: 'motion' },
    ]);
  });

  it('put one temperature from each room side by side, under the room\'s name', () => {
    expect(named('Temperatures')?.parts).toEqual([
      { type: 'reading', accessoryId: 'AAAA', characteristicType: 'current_temperature', unit: '°', label: 'Bedroom 2' },
      { type: 'reading', accessoryId: 'B2B2', characteristicType: 'current_temperature', unit: '°', label: 'Hall' },
    ]);
  });

  it('make one for a room with two or more things worth showing, and none for a room with one', () => {
    expect(named('Hall')?.parts).toEqual([
      { type: 'reading', accessoryId: 'B2B2', characteristicType: 'current_temperature', unit: '°', label: 'Temperature' },
      { type: 'reading', accessoryId: 'B2B2', characteristicType: 'relative_humidity', unit: '%', label: 'Humidity' },
      { type: 'summary', of: 'lights_on', roomId: 'R-HALL' },
    ]);
    expect(named('Bedroom 2')?.parts).toHaveLength(2);
    expect(named('Kitchen')).toBeUndefined();
  });

  it('suggest nothing a home has nothing for', () => {
    expect(suggestedTiles(HOME, [label])).toEqual([]);
    expect(suggestedTiles(HOME, [lamp]).map((entry) => entry.draft.name)).toEqual(['What is on']);
  });
});

describe('whether a tile can be saved', () => {
  it('can, once there is something on it, with or without a name', () => {
    expect(whyNotSaveable({ name: '', homeId: HOME, kind: 'parts', parts: [{ type: 'clock' }] })).toBeNull();
    expect(whyNotSaveable({ name: 'On', homeId: HOME, kind: 'list', accessoryIds: ['BBBB'] })).toBeNull();
  });

  it('says what is missing', () => {
    expect(whyNotSaveable({ name: 'Empty', homeId: HOME, kind: 'parts', parts: [] })).toBe('Add something to show');
    expect(whyNotSaveable({ name: 'Old', homeId: HOME, kind: 'list', accessoryIds: [] })).toBe('Add something to show');
    expect(whyNotSaveable({ name: 'Note', homeId: HOME, kind: 'parts', parts: [{ type: 'text', text: '  ' }] })).toBe('Type the words');
  });
});

describe('the order of the home\'s tiles', () => {
  const tiles = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('is as arranged, with anything not arranged after, as it was made', () => {
    expect(orderTiles(tiles, ['c', 'a']).map((entry) => entry.id)).toEqual(['c', 'a', 'b']);
    expect(orderTiles(tiles, undefined).map((entry) => entry.id)).toEqual(['a', 'b', 'c']);
  });

  it('skips a tile that has since been deleted, and one named twice', () => {
    expect(orderTiles(tiles, ['gone', 'b', 'b']).map((entry) => entry.id)).toEqual(['b', 'a', 'c']);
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
