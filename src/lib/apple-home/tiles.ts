/**
 * Tiles as things in Homecast: which kinds there are, what each can show in a
 * given home, and how the home's Tiles row is ordered.
 *
 * A tile is Homecast's own. It is made, looked at and changed on the home,
 * whether or not the home is in Apple Home; `appleHome: true` on it says it is
 * shown there as well. Nothing here knows React, Apollo or the Mac.
 */

import {
  getRecordableCharacteristics, sortByHistoryImportance, type WritableChar,
} from '@/components/automations/characteristics';
import { canonicalHistoryType } from '@/history/keys';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import type { TileDefinition, TileKind, TileReading } from './types';

/** The most accessories a list tile names. A sixth would not be readable at tile size. */
export const LIST_TILE_LIMIT = 5;
/** The most readings a tile shows side by side. */
export const READINGS_TILE_LIMIT = 4;

export interface TileKindInfo {
  kind: TileKind;
  /** What the gallery calls it. */
  name: string;
  /** What it draws, in a few words. */
  detail: string;
  /** What the home must have before the kind can be made, said when it has none. */
  needs?: string;
}

/** The kinds of tile, in the order the gallery offers them. */
export const TILE_KINDS: readonly TileKindInfo[] = [
  { kind: 'reading', name: 'One reading', detail: 'A value, drawn large' },
  { kind: 'readings', name: 'A few readings', detail: `Up to ${READINGS_TILE_LIMIT}` },
  { kind: 'list', name: 'What is on', detail: `Up to ${LIST_TILE_LIMIT} accessories` },
  { kind: 'timer', name: 'Time left', detail: 'A virtual timer', needs: 'Make a virtual timer first' },
  { kind: 'message', name: 'A message', detail: 'Text you or an automation set', needs: 'Make a virtual text accessory first' },
];

/** How many things a tile of this kind shows: one, or up to a few. */
export function tileLimit(kind: TileKind): number {
  if (kind === 'list') return LIST_TILE_LIMIT;
  if (kind === 'readings') return READINGS_TILE_LIMIT;
  return 1;
}

export function tileKindInfo(kind: TileKind): TileKindInfo {
  return TILE_KINDS.find((entry) => entry.kind === kind) ?? TILE_KINDS[0];
}

/** One thing a reading tile can show: a reading of an accessory. */
export interface ReadingChoice {
  accessoryId: string;
  characteristicType: string;
  /** "Wardrobe Sensor · Temperature". */
  label: string;
  accessoryName: string;
  readingName: string;
  roomName?: string;
  unit?: string;
  /** An amount (a temperature, a level), not a state (on, locked). */
  amount: boolean;
}

const sameId = (a: string | undefined, b: string | undefined) => !!a && !!b && a.toUpperCase() === b.toUpperCase();

/** A virtual accessory, as the relay publishes it among the home's accessories. */
type Published = HomeKitAccessory & { isVirtual?: boolean; virtualType?: string };

/** The virtual accessories whose value is an amount, and so can be read like a sensor's. */
const VIRTUAL_AMOUNTS: Record<string, string> = { input_number: 'virtual_number', counter: 'virtual_count' };

function readingsOf(accessory: HomeKitAccessory): WritableChar[] {
  const amount = VIRTUAL_AMOUNTS[(accessory as Published).virtualType ?? ''];
  if (amount) return [{ type: amount, label: 'Value', kind: 'number' }];
  return sortByHistoryImportance(getRecordableCharacteristics(accessory));
}

function asChoice(accessory: HomeKitAccessory, reading: WritableChar): ReadingChoice {
  return {
    accessoryId: accessory.id,
    characteristicType: reading.type,
    label: `${accessory.name} · ${reading.label}`,
    accessoryName: accessory.name,
    readingName: reading.label,
    roomName: accessory.roomName,
    unit: reading.unit,
    amount: reading.kind === 'number' || reading.kind === 'range',
  };
}

/**
 * The reading an accessory is mostly for: what "Show in Apple Home" on the
 * accessory makes a tile of. A sensor's temperature before its battery, a
 * plug's power before whether it is on. Null when it has nothing to read.
 */
export function mainReading(accessory: HomeKitAccessory | undefined): ReadingChoice | null {
  if (!accessory) return null;
  const [first] = readingsOf(accessory);
  return first ? asChoice(accessory, first) : null;
}

/** Every reading in the home a tile could show, an accessory's most telling first. */
export function readingChoices(accessories: readonly HomeKitAccessory[]): ReadingChoice[] {
  return accessories.flatMap((accessory) => readingsOf(accessory).map((reading) => asChoice(accessory, reading)));
}

const ON_TYPES = ['power_state', 'on', 'active', 'occupancy_detected', 'motion_detected', 'contact_state'];

/** The accessories a list tile can name: the ones that are either on or off. */
export function listChoices(accessories: readonly HomeKitAccessory[]): HomeKitAccessory[] {
  return accessories.filter((accessory) => accessory.services.some((service) =>
    service.characteristics.some((characteristic) => ON_TYPES.includes(characteristic.characteristicType))));
}

/** The virtual accessories of one type, which is what a timer or a message tile shows. */
function virtualOf(accessories: readonly HomeKitAccessory[], type: string): HomeKitAccessory[] {
  return accessories.filter((accessory) => (accessory as Published).virtualType === type);
}

/** The virtual timers a "Time left" tile can show. */
export function timerChoices(accessories: readonly HomeKitAccessory[]): HomeKitAccessory[] {
  return virtualOf(accessories, 'timer');
}

/** The virtual text accessories a message tile can show. */
export function messageChoices(accessories: readonly HomeKitAccessory[]): HomeKitAccessory[] {
  return virtualOf(accessories, 'input_text');
}

/** One reading as a tile of several keeps it. */
export function asTileReading(choice: ReadingChoice): TileReading {
  return { accessoryId: choice.accessoryId, characteristicType: choice.characteristicType, unit: choice.unit, label: choice.accessoryName };
}

/** The tile, if there is one, that already shows this reading. */
export function findReadingTile(
  tiles: readonly TileDefinition[], accessoryId: string, characteristicType: string,
): TileDefinition | undefined {
  const wanted = canonicalHistoryType(characteristicType);
  return tiles.find((tile) => tile.kind === 'reading'
    && sameId(tile.accessoryId, accessoryId)
    && !!tile.characteristicType && canonicalHistoryType(tile.characteristicType) === wanted);
}

/** Every accessory a tile names, whichever way it was made. */
export function tileAccessoryIds(tile: Pick<TileDefinition, 'accessoryId' | 'accessoryIds' | 'readings' | 'parts'>): string[] {
  const ids = new Set<string>();
  if (tile.accessoryId) ids.add(tile.accessoryId);
  for (const id of tile.accessoryIds ?? []) ids.add(id);
  for (const reading of tile.readings ?? []) ids.add(reading.accessoryId);
  for (const part of tile.parts ?? []) {
    if ('accessoryId' in part && part.accessoryId) ids.add(part.accessoryId);
  }
  return [...ids];
}

/** A tile that has not been saved yet. */
export type TileDraft = Omit<TileDefinition, 'id'> & { id?: string };

/**
 * A tile of this kind made from the home's own accessories, for the gallery to
 * draw: the picture a person sees there is the one they would get. Null when
 * the home has nothing the kind can show.
 */
export function sampleTile(kind: TileKind, homeId: string, accessories: readonly HomeKitAccessory[]): TileDraft | null {
  if (kind === 'list') {
    const reachable = listChoices(accessories).filter((accessory) => accessory.isReachable);
    const chosen = (reachable.length ? reachable : listChoices(accessories)).slice(0, 4);
    if (chosen.length === 0) return null;
    return { name: 'What is on', homeId, kind: 'list', accessoryIds: chosen.map((accessory) => accessory.id) };
  }
  if (kind === 'timer' || kind === 'message') {
    const [first] = kind === 'timer' ? timerChoices(accessories) : messageChoices(accessories);
    return first ? { name: first.name, homeId, kind, accessoryId: first.id } : null;
  }
  const choices = readingChoices(accessories.filter((accessory) => accessory.isReachable));
  const all = choices.length ? choices : readingChoices(accessories);
  if (kind === 'readings') {
    // One reading from each of the first few accessories: an accessory's own
    // readings side by side say less than four rooms' temperatures do.
    // Amounts before states: four temperatures read better side by side than four "On"s.
    const amountsFirst = [...all.filter((entry) => entry.amount), ...all.filter((entry) => !entry.amount)];
    const firsts = amountsFirst.filter((entry, index) => amountsFirst.findIndex((other) => other.accessoryId === entry.accessoryId) === index);
    const chosen = (firsts.length >= 2 ? firsts : amountsFirst).slice(0, READINGS_TILE_LIMIT);
    if (chosen.length < 2) return null;
    return { name: 'Readings', homeId, kind: 'readings', readings: chosen.map(asTileReading) };
  }
  // A temperature is what most homes have and what reads best large.
  const choice = all.find((entry) => canonicalHistoryType(entry.characteristicType) === 'current_temperature') ?? all[0];
  return choice ? readingDraft(homeId, choice) : null;
}

/** A reading tile of one choice, named for where the reading is. */
export function readingDraft(homeId: string, choice: ReadingChoice): TileDraft {
  return {
    name: choice.roomName || choice.accessoryName,
    homeId,
    kind: 'reading',
    accessoryId: choice.accessoryId,
    characteristicType: choice.characteristicType,
    unit: choice.unit,
  };
}

/** Why a tile cannot be saved as it stands, in a few words, or null if it can. */
export function whyNotSaveable(tile: TileDraft): string | null {
  if (!tile.name.trim()) return 'Give it a name';
  if (tile.kind === 'reading' && !(tile.accessoryId && tile.characteristicType)) return 'Choose what it shows';
  if (tile.kind === 'list' && !(tile.accessoryIds && tile.accessoryIds.length > 0)) return 'Choose what it shows';
  if (tile.kind === 'readings' && !(tile.readings && tile.readings.length > 0)) return 'Choose what it shows';
  if ((tile.kind === 'timer' || tile.kind === 'message') && !tile.accessoryId) return 'Choose what it shows';
  return null;
}

/**
 * The home's tiles in the order they were arranged. A tile not named in the
 * order comes after the ones that are, as it was made, so a new tile appears
 * at the end and an order written before it existed needs no change.
 */
export function orderTiles<T extends { id: string }>(tiles: readonly T[], order: readonly string[] | undefined): T[] {
  if (!order?.length) return [...tiles];
  const remaining = new Map(tiles.map((tile) => [tile.id, tile]));
  const ordered: T[] = [];
  for (const id of order) {
    const tile = remaining.get(id);
    if (!tile) continue;
    ordered.push(tile);
    remaining.delete(id);
  }
  return [...ordered, ...remaining.values()];
}

export function isTileHidden(hidden: readonly string[] | undefined, id: string): boolean {
  return !!hidden?.includes(id);
}

/** Hide a tile from the home's row, or put it back. Sorted, so the same set always writes the same list. */
export function withTileHidden(hidden: readonly string[] | undefined, id: string, hide: boolean): string[] {
  const next = new Set(hidden ?? []);
  if (hide) next.add(id); else next.delete(id);
  return [...next].sort();
}
