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
import { appleHomeKind } from './things';
import type { AppleHomeThing, TileDefinition } from './types';

export interface ShownRow {
  title: string;
  /** Where it is and what it is, in a few words. */
  detail: string;
  /** What it is in Apple Home, for the row's icon. */
  kind: TileDefinition['kind'] | Exclude<AppleHomeThing['kind'], 'tile'>;
}

interface NamedAccessory {
  id: string;
  name: string;
  roomName?: string | null;
}

/** A reading tile's row, from the accessory it reads; any tile's, from its own name. */
export function shownTileRow(
  tile: TileDefinition,
  accessories: readonly NamedAccessory[],
  /** What the characteristic is called on the dashboard ("Temperature"). */
  characteristicName: (type: string) => string,
): ShownRow {
  if (tile.kind === 'list') {
    const count = tile.accessoryIds?.length ?? 0;
    return { title: tile.name, detail: count > 0 ? `List of ${count} ${count === 1 ? 'accessory' : 'accessories'}` : 'List', kind: 'list' };
  }
  if (tile.kind === 'readings') {
    const count = tile.readings?.length ?? 0;
    return { title: tile.name, detail: count === 1 ? '1 reading' : `${count} readings`, kind: 'readings' };
  }
  if (tile.kind === 'timer') return { title: tile.name, detail: 'Time left', kind: 'timer' };
  if (tile.kind === 'message') return { title: tile.name, detail: 'Message', kind: 'message' };
  // Ids are UUIDs, and the relay and the server spell them in different cases.
  const wanted = tile.accessoryId?.toUpperCase();
  const accessory = wanted ? accessories.find(a => a.id.toUpperCase() === wanted) : undefined;
  const reading = tile.characteristicType ? `${characteristicName(tile.characteristicType)} reading` : 'Reading';
  if (!accessory) return { title: tile.name, detail: reading, kind: 'reading' };
  return {
    title: accessory.name,
    detail: accessory.roomName ? `${accessory.roomName} · ${reading}` : reading,
    kind: 'reading',
  };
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
