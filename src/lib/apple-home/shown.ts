/**
 * How one of Homecast's things is named in the list of what Apple Home shows.
 *
 * A tile is saved under the name of the chart it was made from — "Bedroom 2 ·
 * Wardrobe Motion Sensor · Temperature Temperature" — which is the whole path
 * to a reading, said as one string, and it was the row's title with the word
 * "Tile" beneath. A reading tile also records *what* it reads: the accessory
 * and the characteristic. So the row is built from those instead: the
 * accessory's own name, and beneath it where it is and what kind of thing it
 * is. Nothing is taken apart from the saved name; where the accessory cannot
 * be found the saved name is shown whole.
 *
 * Pure: the accessories are handed in.
 */

import type { VirtualAccessoryDefinition } from '@/automation/types/automation';
import { SUMMARY_WORDS } from './summaries';
import { appleHomeKind } from './things';
import { partsOf } from './tiles';
import type { AppleHomeThing, TileDefinition } from './types';

export interface ShownRow {
  title: string;
  /** Where it is and what it is, in a few words. */
  detail: string;
  /** What it is, for the row's icon: a tile by what it mostly shows, an accessory by what Apple Home shows it as. */
  kind: 'reading' | 'readings' | 'list' | 'timer' | 'message' | Exclude<AppleHomeThing['kind'], 'tile'>;
}

interface NamedAccessory {
  id: string;
  name: string;
  roomName?: string | null;
}

/**
 * A tile's row. One that shows a single reading is named from the accessory it
 * reads; any other by its own name, with what is on it said beneath.
 */
export function shownTileRow(
  tile: TileDefinition,
  accessories: readonly NamedAccessory[],
  /** What the characteristic is called on the dashboard ("Temperature"). */
  characteristicName: (type: string) => string,
): ShownRow {
  const parts = partsOf(tile);
  if (parts.length !== 1) {
    // The tiles from before parts that listed accessories keep saying so.
    if (tile.kind === 'list') {
      return { title: tile.name, detail: parts.length > 0 ? `List of ${parts.length} ${parts.length === 1 ? 'accessory' : 'accessories'}` : 'List', kind: 'list' };
    }
    // One that does not record what it reads is still a reading.
    if (tile.kind === 'reading') return { title: tile.name, detail: 'Reading', kind: 'reading' };
    return { title: tile.name, detail: parts.length === 0 ? 'Nothing on it' : `Shows ${parts.length} things`, kind: 'readings' };
  }
  const [part] = parts;
  if (tile.kind === 'list') return { title: tile.name, detail: 'List of 1 accessory', kind: 'list' };
  if (tile.kind === 'readings') return { title: tile.name, detail: '1 reading', kind: 'readings' };
  if (part.type === 'timer') return { title: tile.name, detail: 'Time left', kind: 'timer' };
  if (part.type === 'text') return { title: tile.name, detail: part.accessoryId ? 'Message' : 'Words', kind: 'message' };
  if (part.type === 'clock') return { title: tile.name, detail: 'Clock', kind: 'timer' };
  if (part.type === 'summary') return { title: tile.name, detail: SUMMARY_WORDS[part.of].name, kind: 'list' };
  // Ids are UUIDs, and the relay and the server spell them in different cases.
  const wanted = part.accessoryId.toUpperCase();
  const accessory = accessories.find(a => a.id.toUpperCase() === wanted);
  const reading = part.characteristicType ? `${characteristicName(part.characteristicType)} reading` : 'Reading';
  if (!accessory) return { title: tile.name, detail: reading, kind: 'reading' };
  return {
    title: accessory.name,
    detail: accessory.roomName ? `${accessory.roomName} · ${reading}` : reading,
    kind: 'reading',
  };
}

/** Whether a tile's row is named from an accessory, and so needs the home's accessories to say it. */
export function namedFromAccessory(tile: TileDefinition): boolean {
  const parts = partsOf(tile);
  return parts.length === 1 && parts[0].type === 'reading';
}

const VIRTUAL_KIND: Record<Exclude<AppleHomeThing['kind'], 'tile'>, string> = {
  switch: 'Virtual switch',
  sensor: 'Virtual sensor',
  mode: 'Virtual mode',
  number: 'Virtual slider',
};

/** A virtual accessory's row: its name, and what Apple Home shows it as. */
export function shownAccessoryRow(accessory: VirtualAccessoryDefinition): ShownRow | null {
  const kind = appleHomeKind(accessory);
  if (!kind || kind === 'tile') return null;
  return { title: accessory.name, detail: VIRTUAL_KIND[kind], kind };
}
