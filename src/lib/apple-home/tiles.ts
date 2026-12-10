/**
 * Tiles as things in Homecast: what a tile is made of, what can be put on one
 * in a given home, and the tiles a home suggests for itself.
 *
 * A tile is a free list of parts, in any mix: readings, a timer, words, the
 * time, and summaries that count for themselves ("3 lights on"). The picture
 * lays itself out from however many there are. Nothing is chosen from a list
 * of kinds.
 *
 * A tile is Homecast's own. It is made, looked at and changed in Homecast,
 * whether or not the home is in Apple Home; `appleHome: true` on it says it is
 * shown there as well. Nothing here knows React, Apollo or the Mac.
 */

import {
  getRecordableCharacteristics, sortByHistoryImportance, type WritableChar,
} from '@/components/automations/characteristics';
import { canonicalHistoryType } from '@/history/keys';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { SUMMARY_WORDS, summarise } from './summaries';
import { TILE_PART_LIMIT, TILE_SUMMARIES, type TileDefinition, type TilePart, type TileSummaryOf } from './types';

const sameId = (a: string | undefined, b: string | undefined) => !!a && !!b && a.toUpperCase() === b.toUpperCase();

/** A virtual accessory, as the relay publishes it among the home's accessories. */
type Published = HomeKitAccessory & { isVirtual?: boolean; virtualType?: string };

/** A tile that has not been saved yet. */
export type TileDraft = Omit<TileDefinition, 'id'> & { id?: string };

// --- what a tile is made of ---------------------------------------------------

/**
 * A tile's parts, whatever shape it was saved in.
 *
 * Tiles made before parts were one of five fixed shapes. They are read here as
 * the parts they amount to, so they draw through the one drawing and open in
 * the one editor; nothing else looks at `kind`.
 */
export function partsOf(tile: Pick<TileDraft, 'kind' | 'parts' | 'accessoryId' | 'characteristicType' | 'unit' | 'accessoryIds' | 'readings'>): TilePart[] {
  switch (tile.kind) {
    case 'parts':
      return (tile.parts ?? []).slice(0, TILE_PART_LIMIT);
    case 'reading':
      return tile.accessoryId
        ? [{ type: 'reading', accessoryId: tile.accessoryId, characteristicType: tile.characteristicType, unit: tile.unit }]
        : [];
    case 'readings':
      return (tile.readings ?? []).map((reading) => ({ type: 'reading' as const, ...reading }));
    case 'list':
      // Each accessory's main reading: whether a lamp is on, what a sensor reads.
      return (tile.accessoryIds ?? []).map((accessoryId) => ({ type: 'reading' as const, accessoryId }));
    case 'timer':
      return tile.accessoryId ? [{ type: 'timer', accessoryId: tile.accessoryId }] : [];
    case 'message':
      return tile.accessoryId ? [{ type: 'text', accessoryId: tile.accessoryId }] : [];
    default:
      return [];
  }
}

/** A tile as it is saved now: its parts, and none of the fields the old shapes kept. */
export function asPartsTile<T extends TileDraft>(tile: T, parts: TilePart[] = partsOf(tile)): T {
  const { accessoryId: _a, characteristicType: _c, unit: _u, accessoryIds: _ids, readings: _r, ...kept } = tile;
  return { ...kept, kind: 'parts', parts: parts.slice(0, TILE_PART_LIMIT) } as T;
}

/** Every accessory a tile's parts name, once each, in the order they appear. */
export function tileAccessoryIds(tile: Parameters<typeof partsOf>[0]): string[] {
  const ids: string[] = [];
  for (const part of partsOf(tile)) {
    const id = 'accessoryId' in part ? part.accessoryId : undefined;
    if (id && !ids.some((had) => sameId(had, id))) ids.push(id);
  }
  return ids;
}

/**
 * The one room everything on a tile is in, or undefined when it is in several
 * or in none: where "Automatic" puts a tile. A summary narrowed to a room
 * counts as being in it; one of the whole home, the time and typed words are
 * in no room and settle nothing.
 */
export function automaticRoomId(tile: Parameters<typeof partsOf>[0], accessories: readonly HomeKitAccessory[]): string | undefined {
  let room: string | undefined;
  for (const part of partsOf(tile)) {
    let id: string | undefined;
    if (part.type === 'summary') id = part.roomId;
    else if ('accessoryId' in part && part.accessoryId) id = accessories.find((accessory) => sameId(accessory.id, part.accessoryId))?.roomId;
    if (!id) continue;
    if (room && !sameId(room, id)) return undefined;
    room ??= id;
  }
  return room;
}

// --- what can be read ---------------------------------------------------------

/** One reading of an accessory. */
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

/** The virtual accessories read like a sensor: an amount, or the mode it is in. */
const VIRTUAL_READINGS: Record<string, WritableChar> = {
  input_number: { type: 'virtual_number', label: 'Value', kind: 'number' },
  counter: { type: 'virtual_count', label: 'Count', kind: 'number' },
  input_select: { type: 'virtual_mode', label: 'Mode', kind: 'enum' },
};

function readingsOf(accessory: HomeKitAccessory): WritableChar[] {
  const virtual = VIRTUAL_READINGS[(accessory as Published).virtualType ?? ''];
  if (virtual) return [virtual];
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
 * accessory makes a tile of, and what a part that names no reading shows. A
 * sensor's temperature before its battery, a plug's power before whether it
 * is on. Null when it has nothing to read.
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

// --- what can be added --------------------------------------------------------

/** One thing that can be put on a tile, as the picker lists it. */
export interface AddablePart {
  /** The same for the same thing, however it is spelled: how the picker knows what a tile already has. */
  key: string;
  part: TilePart;
  /** "Wardrobe Sensor", "Lights on". */
  title: string;
  /** "Temperature", "Counted for you". */
  detail?: string;
  /** The room it is listed under, or the home's own group. */
  group: string;
}

/** The group for what belongs to the home and to no room of it. */
export const WHOLE_HOME = 'Whole home';
const NO_ROOM = 'No room';

/** A part's key: what it shows, not how it is labelled. */
export function partKey(part: TilePart): string {
  switch (part.type) {
    case 'reading': return `reading|${part.accessoryId.toUpperCase()}|${part.characteristicType ? canonicalHistoryType(part.characteristicType) : ''}`;
    case 'timer': return `timer|${part.accessoryId.toUpperCase()}`;
    case 'text': return part.accessoryId ? `text|${part.accessoryId.toUpperCase()}` : 'words';
    case 'clock': return 'clock';
    case 'summary': return `summary|${part.of}|${part.roomId?.toUpperCase() ?? ''}`;
  }
}

/**
 * Everything that can be put on a tile in this home: every reading of every
 * accessory, each virtual timer and text, words typed into the tile, the
 * time, and the summaries the home (and each room) has something to count for.
 */
export function addableParts(accessories: readonly HomeKitAccessory[]): AddablePart[] {
  const home: AddablePart[] = [
    { key: 'clock', part: { type: 'clock' }, title: 'Clock', detail: 'The time and the date', group: WHOLE_HOME },
    { key: 'words', part: { type: 'text', text: '' }, title: 'Words', detail: 'Type what it says', group: WHOLE_HOME },
  ];
  for (const what of TILE_SUMMARIES) {
    if (summarise(what, accessories).total === 0) continue;
    const part: TilePart = { type: 'summary', of: what };
    home.push({ key: partKey(part), part, title: SUMMARY_WORDS[what].name, detail: 'Counted for you', group: WHOLE_HOME });
  }

  const rooms = new Map<string, { name: string; id?: string; entries: AddablePart[] }>();
  // A virtual accessory with no room is the home's own; a real one with none has simply not been put in one.
  const groupOf = (accessory: HomeKitAccessory) => {
    const published = accessory as Published;
    return accessory.roomName || (published.isVirtual || published.virtualType ? WHOLE_HOME : NO_ROOM);
  };
  const roomOf = (accessory: HomeKitAccessory) => {
    const name = groupOf(accessory);
    let room = rooms.get(name);
    if (!room) {
      room = { name, id: accessory.roomId, entries: [] };
      rooms.set(name, room);
    }
    return room;
  };
  for (const accessory of accessories) {
    const entries = roomOf(accessory).entries;
    const group = groupOf(accessory);
    const virtual = (accessory as Published).virtualType;
    if (virtual === 'timer') {
      const part: TilePart = { type: 'timer', accessoryId: accessory.id };
      entries.push({ key: partKey(part), part, title: accessory.name, detail: 'Time left', group });
      continue;
    }
    if (virtual === 'input_text') {
      const part: TilePart = { type: 'text', accessoryId: accessory.id };
      entries.push({ key: partKey(part), part, title: accessory.name, detail: 'Its words', group });
      continue;
    }
    for (const reading of readingsOf(accessory)) {
      const part: TilePart = { type: 'reading', accessoryId: accessory.id, characteristicType: reading.type, unit: reading.unit };
      entries.push({ key: partKey(part), part, title: accessory.name, detail: reading.label, group });
    }
  }

  const listed: AddablePart[] = [...home, ...(rooms.get(WHOLE_HOME)?.entries ?? [])];
  for (const room of rooms.values()) {
    if (room.name === WHOLE_HOME) continue;
    // What the room can count for itself, before its accessories one by one.
    if (room.id) {
      for (const what of TILE_SUMMARIES) {
        if (what === 'no_response' || what === 'low_battery') continue;
        if (summarise(what, accessories, room.id).total === 0) continue;
        const part: TilePart = { type: 'summary', of: what, roomId: room.id };
        listed.push({ key: partKey(part), part, title: SUMMARY_WORDS[what].name, detail: 'Counted for you', group: room.name });
      }
    }
    listed.push(...room.entries);
  }
  return listed;
}

/** What a part is called in the editor's own list, and what it is, in a few words. */
export function describePart(part: TilePart, accessories: readonly HomeKitAccessory[]): { title: string; detail: string } {
  const accessory = 'accessoryId' in part && part.accessoryId
    ? accessories.find((entry) => sameId(entry.id, part.accessoryId))
    : undefined;
  const gone = 'No longer in this home';
  switch (part.type) {
    case 'clock':
      return { title: 'Clock', detail: 'The time and the date' };
    case 'summary': {
      const room = part.roomId ? accessories.find((entry) => sameId(entry.roomId, part.roomId))?.roomName : undefined;
      return { title: part.label || SUMMARY_WORDS[part.of].name, detail: room ?? WHOLE_HOME };
    }
    case 'timer':
      return { title: part.label || accessory?.name || 'Timer', detail: accessory ? 'Time left' : gone };
    case 'text':
      if (!part.accessoryId) return { title: part.text?.trim() || 'Words', detail: 'Typed here' };
      return { title: accessory?.name ?? 'Words', detail: accessory ? 'Its words' : gone };
    case 'reading': {
      if (!accessory) return { title: part.label || 'Reading', detail: gone };
      const wanted = part.characteristicType ? canonicalHistoryType(part.characteristicType) : undefined;
      const reading = readingsOf(accessory).find((entry) => !wanted || canonicalHistoryType(entry.type) === wanted);
      const where = [accessory.roomName, reading?.label].filter(Boolean).join(' · ');
      return { title: part.label || accessory.name, detail: part.label ? [accessory.name, reading?.label].filter(Boolean).join(' · ') : where };
    }
  }
}

/** A room, as much of it as naming a tile needs. */
export interface NamedRoom { id: string; name: string }

/**
 * What a tile is called when nobody has typed a name: worked out from what it
 * shows, and worked out again whenever that changes.
 *
 * One part is named for the room its accessory is in, else for the accessory;
 * a lone summary for its own words, with the room if it is narrowed to one.
 * Several parts all in one room take the room's name; otherwise the tile is
 * named for the first thing on it.
 */
export function tileAutoName(
  parts: readonly TilePart[], accessories: readonly HomeKitAccessory[], rooms: readonly NamedRoom[] = [],
): string {
  if (parts.length === 0) return 'Tile';
  const accessoryOf = (part: TilePart) => ('accessoryId' in part && part.accessoryId
    ? accessories.find((entry) => sameId(entry.id, part.accessoryId))
    : undefined);
  const roomName = (roomId: string | undefined, fallback?: string) =>
    (roomId ? rooms.find((room) => sameId(room.id, roomId))?.name : undefined)
    ?? fallback
    ?? (roomId ? accessories.find((entry) => sameId(entry.roomId, roomId))?.roomName : undefined);
  /** The room a part is in, or '' for one that is in none. */
  const roomOf = (part: TilePart): string => {
    if (part.type === 'summary') return roomName(part.roomId) ?? '';
    const accessory = accessoryOf(part);
    return accessory ? roomName(accessory.roomId, accessory.roomName) ?? '' : '';
  };
  const nameOf = (part: TilePart): string => {
    switch (part.type) {
      case 'clock': return 'Clock';
      case 'summary': {
        const words = SUMMARY_WORDS[part.of].counted;
        const room = roomOf(part);
        return room ? `${room} · ${words}` : words;
      }
      case 'text':
        if (!part.accessoryId) return part.text?.trim().split(/\s+/).slice(0, 4).join(' ') || 'Words';
        return accessoryOf(part)?.name ?? 'Words';
      default:
        return roomOf(part) || accessoryOf(part)?.name || 'Tile';
    }
  };
  if (parts.length === 1) return nameOf(parts[0]);
  const rooms_ = new Set(parts.map(roomOf));
  const [only] = [...rooms_];
  if (rooms_.size === 1 && only) return only;
  return nameOf(parts[0]);
}

/** The name a tile is saved under: what was typed, or the automatic one. */
export function tileName(tile: TileDraft, accessories: readonly HomeKitAccessory[], rooms: readonly NamedRoom[] = []): string {
  const typed = tile.name.trim();
  if (typed && !tile.nameIsAutomatic) return typed;
  return tileAutoName(partsOf(tile), accessories, rooms);
}

// --- "Show in Apple Home" on an accessory ------------------------------------

/** The tile, if there is one, that shows this one reading and nothing else. */
export function findReadingTile(
  tiles: readonly TileDefinition[], accessoryId: string, characteristicType: string,
): TileDefinition | undefined {
  const wanted = canonicalHistoryType(characteristicType);
  return tiles.find((tile) => {
    const parts = partsOf(tile);
    if (parts.length !== 1) return false;
    const [part] = parts;
    return part.type === 'reading' && sameId(part.accessoryId, accessoryId)
      && !!part.characteristicType && canonicalHistoryType(part.characteristicType) === wanted;
  });
}

/** A tile of one reading, named for where the reading is. */
export function readingDraft(homeId: string, choice: ReadingChoice): TileDraft {
  return {
    name: choice.roomName || choice.accessoryName,
    nameIsAutomatic: true,
    homeId,
    kind: 'parts',
    parts: [{ type: 'reading', accessoryId: choice.accessoryId, characteristicType: choice.characteristicType, unit: choice.unit }],
  };
}

// --- the tiles a home suggests for itself -------------------------------------

export interface SuggestedTile {
  key: string;
  draft: TileDraft;
}

const reads = (choice: ReadingChoice, type: string) => canonicalHistoryType(choice.characteristicType) === type;
const asPart = (choice: ReadingChoice, label?: string): TilePart => ({
  type: 'reading', accessoryId: choice.accessoryId, characteristicType: choice.characteristicType, unit: choice.unit, ...(label ? { label } : {}),
});

/**
 * Tiles worked out from the home, each ready to save: a person starts from
 * one tap and changes what they like. Only ones this home has something for.
 */
export function suggestedTiles(homeId: string, accessories: readonly HomeKitAccessory[]): SuggestedTile[] {
  const suggested: SuggestedTile[] = [];
  const add = (key: string, name: string, parts: TilePart[]) => {
    if (parts.length > 0) suggested.push({ key, draft: { name, homeId, kind: 'parts', parts: parts.slice(0, TILE_PART_LIMIT) } });
  };
  const has = (of: TileSummaryOf, roomId?: string) => summarise(of, accessories, roomId).total > 0;
  const readings = readingChoices(accessories);

  // The home at a glance: what is on, open and unlocked, counted.
  const glance: TilePart[] = (['lights_on', 'open', 'unlocked', 'motion'] as const)
    .filter((of) => has(of)).map((of) => ({ type: 'summary', of }));
  if (glance.length >= 2) add('home', 'Home', glance);

  // One temperature from each room that has one.
  const temperatures = readings.filter((choice) => reads(choice, 'current_temperature'));
  const perRoom = temperatures.filter((choice, index) =>
    temperatures.findIndex((other) => (other.roomName ?? other.accessoryId) === (choice.roomName ?? choice.accessoryId)) === index);
  if (perRoom.length >= 2) add('temperatures', 'Temperatures', perRoom.map((choice) => asPart(choice, choice.roomName || undefined)));

  const doors: TilePart[] = (['open', 'unlocked'] as const).filter((of) => has(of)).map((of) => ({ type: 'summary', of }));
  if (doors.length > 0 && glance.length !== doors.length) add('doors', 'Doors and locks', doors);
  if (has('lights_on') && glance.length < 2) add('on', 'What is on', [{ type: 'summary', of: 'lights_on' }]);
  if (has('low_battery')) add('batteries', 'Batteries', [{ type: 'summary', of: 'low_battery' }, { type: 'summary', of: 'no_response' }]);

  // A room with two or more things worth showing: what it reads, then what it counts.
  const rooms = new Map<string, string>();
  for (const accessory of accessories) {
    if (accessory.roomId && accessory.roomName && !rooms.has(accessory.roomId.toUpperCase())) rooms.set(accessory.roomId.toUpperCase(), accessory.roomName);
  }
  for (const [roomId, roomName] of rooms) {
    const inRoom = readings.filter((choice) => {
      const accessory = accessories.find((entry) => sameId(entry.id, choice.accessoryId));
      return sameId(accessory?.roomId, roomId);
    });
    const parts: TilePart[] = [];
    for (const type of ['current_temperature', 'relative_humidity']) {
      const choice = inRoom.find((entry) => reads(entry, type));
      if (choice) parts.push(asPart(choice, choice.readingName));
    }
    for (const what of ['lights_on', 'open', 'motion'] as const) {
      if (parts.length < 4 && has(what, roomId)) parts.push({ type: 'summary', of: what, roomId });
    }
    if (parts.length >= 2) add(`room|${roomId}`, roomName, parts);
  }
  return suggested;
}

// --- saving -------------------------------------------------------------------

/** Why a tile cannot be saved as it stands, in a few words, or null if it can. */
export function whyNotSaveable(tile: TileDraft): string | null {
  const parts = partsOf(tile);
  if (parts.length === 0) return 'Add something to show';
  if (parts.some((part) => part.type === 'text' && !part.accessoryId && !part.text?.trim())) return 'Type the words';
  // No name is not a reason: a tile nobody has named is named for what it shows.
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
