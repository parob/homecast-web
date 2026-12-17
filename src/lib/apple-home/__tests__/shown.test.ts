import { describe, expect, it } from 'vitest';
import type { VirtualAccessoryDefinition } from '@/automation/types/automation';
import { shownAccessoryRow, shownTileRow } from '../shown';
import type { TileDefinition } from '../types';

const named = (type: string) => ({ current_temperature: 'Temperature', relative_humidity: 'Humidity' }[type] ?? type);

// The name a tile is saved under: the whole path to the reading, from the
// chart it was made on. This is what the row used to show, over "Tile".
const SAVED = 'Bedroom 2 · Wardrobe Motion Senso · Temperature Temperature';

const tile = (over: Partial<TileDefinition> = {}): TileDefinition => ({
  id: 't1', name: SAVED, homeId: 'H1', kind: 'reading',
  accessoryId: 'ACC-1', characteristicType: 'current_temperature', ...over,
});

const ACCESSORIES = [
  { id: 'acc-1', name: 'Wardrobe Motion Sensor', roomName: 'Bedroom 2' },
  { id: 'ACC-2', name: 'Hall Sensor', roomName: null },
];

describe('shownTileRow', () => {
  it("names a reading by its accessory, with where it is and what it reads beneath", () => {
    expect(shownTileRow(tile(), ACCESSORIES, named)).toEqual({
      title: 'Wardrobe Motion Sensor',
      detail: 'Bedroom 2 · Temperature reading',
      kind: 'reading',
    });
  });

  it('finds the accessory whatever case its id arrives in', () => {
    // The relay spells ids in upper case and the server in lower.
    expect(shownTileRow(tile({ accessoryId: 'acc-2' }), ACCESSORIES, named).title).toBe('Hall Sensor');
  });

  it('leaves the room out for an accessory that has none', () => {
    expect(shownTileRow(tile({ accessoryId: 'ACC-2' }), ACCESSORIES, named).detail).toBe('Temperature reading');
  });

  it('shows the saved name whole when the accessory cannot be found, never a part of it', () => {
    // The relay is offline, or the accessory has gone.
    expect(shownTileRow(tile(), [], named)).toEqual({ title: SAVED, detail: 'Temperature reading', kind: 'reading' });
  });

  it('says only "Reading" for a tile that does not record what it reads', () => {
    expect(shownTileRow(tile({ accessoryId: undefined, characteristicType: undefined }), ACCESSORIES, named).detail).toBe('Reading');
  });

  it('names a list by its own name, and says how long it is', () => {
    const list = tile({ kind: 'list', name: 'Downstairs lights', accessoryIds: ['a', 'b', 'c'] });
    expect(shownTileRow(list, ACCESSORIES, named)).toEqual({ title: 'Downstairs lights', detail: 'List of 3 accessories', kind: 'list' });
    expect(shownTileRow({ ...list, accessoryIds: ['a'] }, ACCESSORIES, named).detail).toBe('List of 1 accessory');
    expect(shownTileRow({ ...list, accessoryIds: [] }, ACCESSORIES, named).detail).toBe('List');
  });
});

describe('a tile made of parts', () => {
  const parts = (list: TileDefinition['parts'], name = 'Kitchen'): TileDefinition => ({ id: 't', name, homeId: 'H1', kind: 'parts', parts: list });

  it('that shows one reading is named from its accessory, as the tiles before it were', () => {
    expect(shownTileRow(parts([{ type: 'reading', accessoryId: 'acc-1', characteristicType: 'current_temperature' }]), ACCESSORIES, named))
      .toEqual({ title: 'Wardrobe Motion Sensor', detail: 'Bedroom 2 · Temperature reading', kind: 'reading' });
  });

  it('that shows several things keeps its own name and says how many', () => {
    expect(shownTileRow(parts([{ type: 'clock' }, { type: 'summary', of: 'lights_on' }]), ACCESSORIES, named))
      .toEqual({ title: 'Kitchen', detail: 'Shows 2 things', kind: 'readings' });
  });

  it('that shows one other thing says what that is', () => {
    expect(shownTileRow(parts([{ type: 'summary', of: 'lights_on' }]), ACCESSORIES, named).detail).toBe('Lights on');
    expect(shownTileRow(parts([{ type: 'timer', accessoryId: 'T1' }]), ACCESSORIES, named)).toMatchObject({ detail: 'Time left', kind: 'timer' });
    expect(shownTileRow(parts([{ type: 'text', text: 'Hello' }]), ACCESSORIES, named)).toMatchObject({ detail: 'Words', kind: 'message' });
  });
});

describe('shownAccessoryRow', () => {
  const virtual = (over: Record<string, unknown>) => ({ id: 'v1', name: 'Test', ...over }) as unknown as VirtualAccessoryDefinition;

  it('says what Apple Home shows a virtual accessory as', () => {
    expect(shownAccessoryRow(virtual({ type: 'input_boolean' }))).toEqual({ title: 'Test', detail: 'Virtual switch', kind: 'switch' });
    expect(shownAccessoryRow(virtual({ type: 'input_boolean', controllable: false }))?.detail).toBe('Virtual sensor');
    expect(shownAccessoryRow(virtual({ type: 'input_select', options: ['Home', 'Away'] }))?.detail).toBe('Virtual mode');
    expect(shownAccessoryRow(virtual({ type: 'input_number', min: 0, max: 10, step: 1 }))?.detail).toBe('Virtual slider');
  });

  it('has no row for something Apple Home cannot show', () => {
    expect(shownAccessoryRow(virtual({ type: 'input_text' }))).toBeNull();
  });
});
