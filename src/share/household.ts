/**
 * A share link, laid out as the household the dashboard draws.
 *
 * The dashboard knows homes, rooms, accessories, service groups and the
 * layouts saved against them. A share link grants one thing — a home, a room,
 * a room group, a collection, a single accessory — and the server answers it
 * with a flat list of accessories plus whatever layout belongs to that thing.
 * This turns the second into the first: one home holding exactly what the
 * link grants, with the owner's order, hidden items and wallpaper carried
 * over, so the dashboard can draw it without knowing it is a share.
 *
 * Pure, and the only place that knows how each kind of share is shaped.
 */
import type {
  HomeKitAccessory, HomeKitServiceGroup, SharedEntityData, PublicEntityAccessoriesData,
} from '@/lib/graphql/types';
import { parseCollectionPayload } from '@/lib/graphql/types';

type Json = Record<string, unknown>;

export interface ShareRoom {
  id: string;
  name: string;
  homeId: string;
  accessoryCount: number;
}

export interface ShareRoomGroup {
  id: string;
  name: string;
  roomIds: string[];
  layout: Json;
}

export interface ShareHousehold {
  /** What the link grants: `home`, `room`, `room_group`, `collection`, … */
  kind: string;
  homeId: string;
  name: string;
  role: 'view' | 'control';
  rooms: ShareRoom[];
  accessories: HomeKitAccessory[];
  serviceGroups: HomeKitServiceGroup[];
  /** Saved layouts, keyed `home:<id>` and `room:<id>`. */
  layouts: Record<string, Json>;
  roomGroups: ShareRoomGroup[];
}

/** UUIDs arrive upper- or lower-case, dashed or not, depending on who sent them. */
export const sameShape = (id: unknown): string => String(id ?? '').replace(/-/g, '').toLowerCase();

const FALLBACK_NAME: Record<string, string> = {
  home: 'Home',
  room: 'Room',
  room_group: 'Room Group',
  accessory: 'Accessory',
  accessory_group: 'Accessory Group',
  collection: 'Collection',
  collection_group: 'Group',
};

function object(value: unknown): Json {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {};
}

function parsed(value: unknown): Json {
  if (typeof value !== 'string' || !value) return {};
  try {
    return object(JSON.parse(value));
  } catch {
    return {};
  }
}

/** The rooms a list of accessories sits in, in the order they first appear. */
function roomsOf(accessories: HomeKitAccessory[], homeId: string): ShareRoom[] {
  const rooms = new Map<string, ShareRoom>();
  for (const accessory of accessories) {
    if (!accessory.roomId) continue;
    const key = sameShape(accessory.roomId);
    const room = rooms.get(key);
    if (room) room.accessoryCount += 1;
    else rooms.set(key, { id: accessory.roomId, name: accessory.roomName || 'Room', homeId, accessoryCount: 1 });
  }
  return [...rooms.values()];
}

/**
 * Layouts are stored against the id the owner's account knows a room by; the
 * accessories name the same room by whatever id the relay answered with. Key
 * each layout by the id the accessories use, so the dashboard finds it.
 */
function roomLayouts(saved: unknown, rooms: ShareRoom[]): Record<string, Json> {
  const byShape = new Map(rooms.map((room) => [sameShape(room.id), room.id]));
  const out: Record<string, Json> = {};
  for (const [id, layout] of Object.entries(object(saved))) {
    out[`room:${byShape.get(sameShape(id)) ?? id}`] = object(layout);
  }
  return out;
}

function roomGroupsOf(saved: unknown, rooms: ShareRoom[]): ShareRoomGroup[] {
  if (!Array.isArray(saved)) return [];
  const byShape = new Map(rooms.map((room) => [sameShape(room.id), room.id]));
  return saved.map((raw) => {
    const group = object(raw);
    const roomIds = Array.isArray(group.roomIds) ? group.roomIds.map(String) : [];
    return {
      id: String(group.id ?? ''),
      name: String(group.name ?? ''),
      roomIds: roomIds.map((id) => byShape.get(sameShape(id)) ?? id),
      layout: object(group.layout),
    };
  }).filter((group) => group.id);
}

/**
 * A collection has groups where a home has rooms, and its accessories can come
 * from several homes. Drawn as one home: each group is a room, and what sits
 * in no group belongs to the home itself. The accessories are copies, so the
 * room each really lives in is not lost anywhere else.
 */
function collectionHousehold(
  entity: SharedEntityData, payload: PublicEntityAccessoriesData, homeId: string,
): Pick<ShareHousehold, 'rooms' | 'accessories' | 'serviceGroups' | 'layouts'> {
  const data = parsed(entity.data);
  const collection = typeof data.payload === 'string' ? parseCollectionPayload(data.payload) : { groups: [], items: [] };
  const groupName = new Map(collection.groups.map((group) => [group.id, group.name]));
  const accessoryByShape = new Map((payload.accessories ?? []).map((accessory) => [sameShape(accessory.id), accessory]));
  const groupByShape = new Map((payload.serviceGroups ?? []).map((group) => [sameShape(group.id), group]));

  const placed = new Map<string, HomeKitAccessory>();
  const serviceGroups: HomeKitServiceGroup[] = [];
  const order: Record<string, string[]> = {};
  const homeOrder: string[] = [];

  const place = (accessory: HomeKitAccessory, groupId: string | undefined) => {
    const inGroup = groupId && groupName.has(groupId);
    placed.set(sameShape(accessory.id), {
      ...accessory,
      homeId,
      roomId: inGroup ? groupId : undefined,
      roomName: inGroup ? groupName.get(groupId) : undefined,
    });
  };

  for (const item of collection.items) {
    const groupId = item.group_id && groupName.has(item.group_id) ? item.group_id : undefined;
    const into = groupId ? (order[groupId] ??= []) : homeOrder;
    if (item.accessory_id) {
      const accessory = accessoryByShape.get(sameShape(item.accessory_id));
      if (!accessory) continue;
      place(accessory, groupId);
      into.push(accessory.id);
    } else if (item.service_group_id) {
      const group = groupByShape.get(sameShape(item.service_group_id));
      if (!group) continue;
      serviceGroups.push({ ...group, homeId });
      for (const memberId of group.accessoryIds) {
        const member = accessoryByShape.get(sameShape(memberId));
        if (member && !placed.has(sameShape(member.id))) place(member, groupId);
      }
      into.push(`group-${group.id}`);
    }
  }

  // A collection group share carries no item list: everything it answered
  // with is the group, and belongs to the home itself.
  if (collection.items.length === 0) {
    for (const accessory of payload.accessories ?? []) place(accessory, undefined);
    for (const group of payload.serviceGroups ?? []) serviceGroups.push({ ...group, homeId });
  }

  const accessories = [...placed.values()];
  const rooms = collection.groups
    .map((group) => ({
      id: group.id, name: group.name, homeId,
      accessoryCount: accessories.filter((accessory) => accessory.roomId === group.id).length,
    }))
    .filter((room) => room.accessoryCount > 0);

  const saved = object(payload.layout);
  const layouts: Record<string, Json> = {
    [`home:${homeId}`]: {
      ...(saved.background ? { background: saved.background } : {}),
      roomOrder: rooms.map((room) => room.id),
      ...(homeOrder.length ? { dashboardItemOrder: homeOrder } : {}),
    },
  };
  for (const room of rooms) layouts[`room:${room.id}`] = { itemOrder: order[room.id] ?? [] };

  return { rooms, accessories, serviceGroups, layouts };
}

/**
 * A link carries a home's accessories, not its scenes, and the shortcuts
 * Homecast builds for a whole home ("All lights") are the owner's to offer.
 * Both are switched off the way the owner would switch them off — in the
 * home's layout — so the dashboard needs no rule of its own about it.
 */
function withoutScenes(layout: Json | undefined): Json {
  const visibility = object(layout?.visibility);
  const hidden = Array.isArray(visibility.hiddenSummarySections) ? visibility.hiddenSummarySections.map(String) : [];
  return {
    ...layout,
    visibility: { ...visibility, hiddenSummarySections: [...new Set([...hidden, 'scenes', 'actions'])] },
  };
}

/** The household a share link grants, from the two answers the server gives about it. */
export function shareHousehold(entity: SharedEntityData, payload: PublicEntityAccessoriesData): ShareHousehold {
  const household = laidOut(entity, payload);
  const key = `home:${household.homeId}`;
  household.layouts[key] = withoutScenes(household.layouts[key]);
  return household;
}

function laidOut(entity: SharedEntityData, payload: PublicEntityAccessoriesData): ShareHousehold {
  const kind = entity.entityType;
  const role = entity.role === 'control' ? 'control' : 'view';
  const name = payload.entityName || entity.entityName || FALLBACK_NAME[kind] || 'Shared';
  const listed = payload.accessories ?? [];
  const accessoryHomeId = listed.find((accessory) => accessory.homeId)?.homeId ?? null;

  if (kind === 'collection' || kind === 'collection_group') {
    const homeId = `shared-${kind}-${entity.entityId}`;
    return {
      kind, homeId, name, role, roomGroups: [],
      ...collectionHousehold(entity, payload, homeId),
    };
  }

  const homeId = accessoryHomeId ?? (kind === 'home' ? entity.entityId : `shared-${kind}-${entity.entityId}`);
  // One home: an accessory that named none, or named it in another shape,
  // would otherwise be filtered out of its own home's view.
  const accessories = listed.map((accessory) => ({ ...accessory, homeId }));
  const serviceGroups = (payload.serviceGroups ?? []).map((group) => ({ ...group, homeId }));
  const rooms = roomsOf(accessories, homeId);
  const saved = object(payload.layout);
  const layouts: Record<string, Json> = {};
  let roomGroups: ShareRoomGroup[] = [];

  if (kind === 'home') {
    const { rooms: savedRooms, roomGroups: savedGroups, ...home } = saved;
    layouts[`home:${homeId}`] = home;
    Object.assign(layouts, roomLayouts(savedRooms, rooms));
    roomGroups = roomGroupsOf(savedGroups, rooms);
  } else if (kind === 'room_group') {
    // The group's own layout orders its rooms; the home's order is the fallback
    // the owner's dashboard uses too.
    const { rooms: savedRooms, homeRoomOrder, ...group } = saved;
    layouts[`home:${homeId}`] = { ...group, roomOrder: group.roomOrder ?? homeRoomOrder ?? undefined };
    Object.assign(layouts, roomLayouts(savedRooms, rooms));
  } else if (kind === 'room') {
    // The room's wallpaper is the page's: there is no home view behind it.
    layouts[`home:${homeId}`] = saved.background ? { background: saved.background } : {};
    if (rooms[0]) layouts[`room:${rooms[0].id}`] = saved;
  } else {
    layouts[`home:${homeId}`] = saved.background ? { background: saved.background } : {};
  }

  return {
    kind, homeId, name, role, rooms, accessories, serviceGroups, layouts, roomGroups,
  };
}
