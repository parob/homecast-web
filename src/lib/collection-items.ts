/**
 * What a collection holds, and how its page is laid out.
 *
 * A collection holds three kinds of item, from any home:
 *
 *   - a single accessory (`accessory_id`),
 *   - an Apple Home accessory group (`service_group_id`),
 *   - a whole room (`room_id`).
 *
 * A room item is a reference, not a copy. It stands for whatever is in that
 * room when the page is drawn: add a lamp to the Kitchen in Apple Home and it
 * is in every collection that holds the Kitchen, with nothing to update. That
 * is what a Room Group used to be for, and why there are no room groups now.
 *
 * Collections used to have groups of their own as well (`groups`, and a
 * `group_id` on each item). Those are gone too; a payload that still carries
 * them is read flat, so nothing in one is lost from view.
 *
 * Pure, so it can be tested without a page.
 */
import type {
  CollectionItem, HomeKitAccessory, HomeKitServiceGroup, RoomLayoutData,
} from '@/lib/graphql/types';
import { hiddenAccessoriesOf } from '@/lib/accessory-visibility';
import { isInfoDevice } from '@/lib/info-device';

/** HomeKit UUIDs arrive upper- or lower-case, dashed or not, depending on who sent them. */
export const sameId = (id: unknown): string => String(id ?? '').replace(/-/g, '').toLowerCase();

export type CollectionItemKind = 'room' | 'accessory' | 'serviceGroup';

/** What an item is, or null for one that names nothing this app can draw. */
export function itemKind(item: CollectionItem): CollectionItemKind | null {
  if (item.room_id) return 'room';
  if (item.service_group_id) return 'serviceGroup';
  if (item.accessory_id) return 'accessory';
  return null;
}

export const isRoomItem = (item: CollectionItem): boolean => itemKind(item) === 'room';

/** The items this app can draw, in their stored order. */
export function knownItems(items: CollectionItem[]): CollectionItem[] {
  return items.filter(item => itemKind(item) !== null);
}

/**
 * How many things a collection holds, in the words the left menu uses:
 * "3 rooms" when it holds only rooms, otherwise the number of items.
 */
export function collectionCountLabel(items: CollectionItem[]): string {
  const known = knownItems(items);
  if (known.length > 0 && known.every(isRoomItem)) {
    return known.length === 1 ? '1 room' : `${known.length} rooms`;
  }
  return String(known.length);
}

/**
 * A count of items with the right noun: "1 room", "2 accessories", or
 * "3 items" when they are not all one kind — with an optional word before the
 * noun ("2 unavailable rooms"). An Apple Home group counts as an accessory
 * here, as it always has.
 */
export function describeItemCount(items: CollectionItem[], qualifier?: string): string {
  const n = items.length;
  const noun = n > 0 && items.every(isRoomItem)
    ? (n === 1 ? 'room' : 'rooms')
    : items.every(item => !isRoomItem(item))
      ? (n === 1 ? 'accessory' : 'accessories')
      : (n === 1 ? 'item' : 'items');
  return [String(n), qualifier, noun].filter(Boolean).join(' ');
}

/** Room ids a collection holds, in comparison form. */
export function roomIdsOf(items: CollectionItem[]): Set<string> {
  return new Set(items.filter(isRoomItem).map(item => sameId(item.room_id)));
}

export interface PickableRoom {
  id: string;
  name: string;
  homeId: string;
  homeName?: string;
}

/**
 * Add a whole room, or take it out again. A room is one item however many
 * accessories it holds; its name is kept only to label it while its home is
 * not answering.
 */
export function toggleRoomItem(items: CollectionItem[], room: PickableRoom): CollectionItem[] {
  const key = sameId(room.id);
  if (items.some(item => isRoomItem(item) && sameId(item.room_id) === key)) {
    return items.filter(item => !(isRoomItem(item) && sameId(item.room_id) === key));
  }
  const added: CollectionItem = {
    home_id: room.homeId,
    ...(room.homeName ? { home_name: room.homeName } : {}),
    room_id: room.id,
    room_name: room.name,
  };
  return [...items, added];
}

/** One tile on a collection's page. */
export type CollectionTile =
  | { type: 'accessory'; accessory: HomeKitAccessory }
  | { type: 'serviceGroup'; serviceGroup: HomeKitServiceGroup };

/** A single accessory or group, with the item that put it there. */
export type CollectionEntry =
  | { type: 'accessory'; item: CollectionItem; accessory: HomeKitAccessory }
  | { type: 'serviceGroup'; item: CollectionItem; serviceGroup: HomeKitServiceGroup };

/** A whole room: its name as a heading, and what is in it now. */
export interface CollectionRoomSection {
  /** `room:<id>` — stable across renames and unique on the page. */
  key: string;
  item: CollectionItem;
  roomId: string;
  homeId: string;
  name: string;
  tiles: CollectionTile[];
}

export interface CollectionLayoutInputs {
  items: CollectionItem[];
  /** Every accessory of every home the collection draws from. */
  accessories: HomeKitAccessory[];
  /** Every Apple Home group of those homes. */
  serviceGroups: HomeKitServiceGroup[];
  /** Saved room layouts, keyed by room id in any shape. */
  roomLayouts?: Map<string, RoomLayoutData> | Record<string, RoomLayoutData>;
  /** Saved order of the single items: accessory ids and `sg-<group id>`. */
  itemOrder?: string[];
  /** The dashboard's "hide info accessories" setting. */
  hideInfoDevices?: boolean;
}

export interface CollectionLayout {
  /** The single accessories and groups, drawn first and without a heading. */
  singles: CollectionEntry[];
  /** One section per room item, in the order they were added. */
  rooms: CollectionRoomSection[];
}

function layoutFor(
  layouts: CollectionLayoutInputs['roomLayouts'],
  roomId: string,
): RoomLayoutData | undefined {
  if (!layouts) return undefined;
  const key = sameId(roomId);
  const entries = layouts instanceof Map ? [...layouts.entries()] : Object.entries(layouts);
  return entries.find(([id]) => sameId(id) === key)?.[1];
}

/** Accessory ids, in comparison form, that belong to any of these groups. */
function groupedAccessoryIds(groups: HomeKitServiceGroup[], accessories: HomeKitAccessory[]): Set<string> {
  const serviceOwner = new Map<string, string>();
  for (const accessory of accessories) {
    for (const service of accessory.services ?? []) serviceOwner.set(sameId(service.id), sameId(accessory.id));
  }
  const ids = new Set<string>();
  for (const group of groups) {
    for (const id of group.accessoryIds ?? []) ids.add(sameId(id));
    for (const serviceId of group.serviceIds ?? []) {
      const owner = serviceOwner.get(sameId(serviceId));
      if (owner) ids.add(owner);
    }
  }
  return ids;
}

/**
 * What is in a room right now, drawn the way the room's own page draws it:
 * Apple Home groups as one tile each, everything else on its own, the owner's
 * order, and nothing they have hidden.
 */
function roomTiles(
  roomId: string,
  inputs: CollectionLayoutInputs,
  grouped: Set<string>,
): CollectionTile[] {
  const key = sameId(roomId);
  const inRoom = inputs.accessories.filter(accessory => sameId(accessory.roomId) === key);
  const inRoomIds = new Set(inRoom.map(accessory => sameId(accessory.id)));
  const layout = layoutFor(inputs.roomLayouts, roomId);
  const hiddenAccessories = new Set(hiddenAccessoriesOf(layout?.visibility).map(sameId));
  const hiddenGroups = new Set((layout?.visibility?.hiddenGroups ?? []).map(sameId));

  const groups = inputs.serviceGroups.filter(group =>
    !hiddenGroups.has(sameId(group.id))
    && (group.accessoryIds ?? []).some(id => inRoomIds.has(sameId(id))));
  const singles = inRoom.filter(accessory =>
    !grouped.has(sameId(accessory.id))
    && !hiddenAccessories.has(sameId(accessory.id))
    && !(inputs.hideInfoDevices && isInfoDevice(accessory)));

  const tiles: Array<CollectionTile & { orderKey: string }> = [
    ...groups.map(serviceGroup => ({ type: 'serviceGroup' as const, serviceGroup, orderKey: `group-${sameId(serviceGroup.id)}` })),
    ...singles.map(accessory => ({ type: 'accessory' as const, accessory, orderKey: sameId(accessory.id) })),
  ];
  const saved = new Map((layout?.itemOrder ?? []).map((id, index) => {
    const normalized = id.startsWith('group-') ? `group-${sameId(id.slice('group-'.length))}` : sameId(id);
    return [normalized, index] as const;
  }));
  // Saved first, in the saved order; the rest after, groups then accessories,
  // as the room's own page does for something it has no place for yet.
  const ordered = [...tiles].sort((a, b) => {
    const ai = saved.get(a.orderKey);
    const bi = saved.get(b.orderKey);
    if (ai !== undefined && bi !== undefined) return ai - bi;
    if (ai !== undefined) return -1;
    if (bi !== undefined) return 1;
    return 0;
  });
  return ordered.map(({ orderKey: _orderKey, ...tile }) => tile as CollectionTile);
}

/** Lay a collection out: its single items, then a section for each room it holds. */
export function layoutCollection(inputs: CollectionLayoutInputs): CollectionLayout {
  const accessoryById = new Map(inputs.accessories.map(accessory => [sameId(accessory.id), accessory]));
  const groupById = new Map(inputs.serviceGroups.map(group => [sameId(group.id), group]));
  const grouped = groupedAccessoryIds(inputs.serviceGroups, inputs.accessories);

  const singles: CollectionEntry[] = [];
  const rooms: CollectionRoomSection[] = [];
  const seenSingles = new Set<string>();
  const seenRooms = new Set<string>();

  for (const item of inputs.items) {
    const kind = itemKind(item);
    if (kind === 'room') {
      const key = sameId(item.room_id);
      if (seenRooms.has(key)) continue;
      seenRooms.add(key);
      const tiles = roomTiles(item.room_id!, inputs, grouped);
      const live = inputs.accessories.find(accessory => sameId(accessory.roomId) === key);
      rooms.push({
        key: `room:${item.room_id}`,
        item,
        roomId: item.room_id!,
        homeId: item.home_id,
        name: live?.roomName || item.room_name || 'Room',
        tiles,
      });
    } else if (kind === 'serviceGroup') {
      const serviceGroup = groupById.get(sameId(item.service_group_id));
      const key = `sg-${sameId(item.service_group_id)}`;
      if (!serviceGroup || seenSingles.has(key)) continue;
      seenSingles.add(key);
      singles.push({ type: 'serviceGroup', item, serviceGroup });
    } else if (kind === 'accessory') {
      const accessory = accessoryById.get(sameId(item.accessory_id));
      const key = sameId(item.accessory_id);
      if (!accessory || seenSingles.has(key)) continue;
      seenSingles.add(key);
      singles.push({ type: 'accessory', item, accessory });
    }
  }

  const saved = inputs.itemOrder ?? [];
  if (saved.length > 0) {
    const index = new Map(saved.map((id, i) => [id, i]));
    const keyOf = (entry: CollectionEntry) =>
      entry.type === 'serviceGroup' ? `sg-${entry.serviceGroup.id}` : entry.item.accessory_id!;
    singles.sort((a, b) => (index.get(keyOf(a)) ?? Infinity) - (index.get(keyOf(b)) ?? Infinity));
  }

  return { singles, rooms };
}

/** Every accessory a collection shows, singles and rooms alike — for its status row. */
export function accessoriesShown(
  layout: CollectionLayout,
  membersOf: (group: HomeKitServiceGroup) => HomeKitAccessory[],
): HomeKitAccessory[] {
  const out = new Map<string, HomeKitAccessory>();
  const add = (tile: CollectionTile) => {
    if (tile.type === 'accessory') out.set(sameId(tile.accessory.id), tile.accessory);
    else for (const member of membersOf(tile.serviceGroup)) out.set(sameId(member.id), member);
  };
  for (const entry of layout.singles) add(entry);
  for (const room of layout.rooms) room.tiles.forEach(add);
  return [...out.values()];
}
