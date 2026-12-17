/**
 * A share link, laid out as the household the dashboard draws.
 *
 * The dashboard knows homes, rooms, accessories, service groups and the
 * layouts saved against them. A share link grants one thing — a home, a room,
 * a collection, a single accessory — and the server answers it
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

export interface ShareHousehold {
  /** What the link grants: `home`, `room`, `collection`, … */
  kind: string;
  homeId: string;
  name: string;
  role: 'view' | 'control';
  rooms: ShareRoom[];
  accessories: HomeKitAccessory[];
  serviceGroups: HomeKitServiceGroup[];
  /** Saved layouts, keyed `home:<id>` and `room:<id>`. */
  layouts: Record<string, Json>;
}

/** UUIDs arrive upper- or lower-case, dashed or not, depending on who sent them. */
export const sameShape = (id: unknown): string => String(id ?? '').replace(/-/g, '').toLowerCase();

const FALLBACK_NAME: Record<string, string> = {
  home: 'Home',
  room: 'Room',
  accessory: 'Accessory',
  accessory_group: 'Accessory Group',
  collection: 'Collection',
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

/** The saved layout of one room, found by its id in any shape. */
function savedRoomLayout(saved: unknown, roomId: string): Json | undefined {
  const wanted = sameShape(roomId);
  const entry = Object.entries(object(saved)).find(([id]) => sameShape(id) === wanted);
  return entry ? object(entry[1]) : undefined;
}

/**
 * A collection, drawn as one home. Its accessories can come from several
 * homes, so they are copies placed in this one: the room each really lives in
 * is not lost anywhere else.
 *
 * Each whole room the collection holds is a room here, under its own name,
 * holding whatever the server found in it — the owner's order and hidden
 * accessories come with it, from the room's saved layout. Single accessories
 * and Apple Home groups belong to the home itself, in the collection's order.
 * A payload from before groups inside collections were retired still carries
 * them; they are read flat, so their accessories are on the home too.
 */
function collectionHousehold(
  entity: SharedEntityData, payload: PublicEntityAccessoriesData, homeId: string,
): Pick<ShareHousehold, 'rooms' | 'accessories' | 'serviceGroups' | 'layouts'> {
  const data = parsed(entity.data);
  const collection = typeof data.payload === 'string' ? parseCollectionPayload(data.payload) : { items: [] };
  const listed = payload.accessories ?? [];
  const accessoryByShape = new Map(listed.map((accessory) => [sameShape(accessory.id), accessory]));
  const groupByShape = new Map((payload.serviceGroups ?? []).map((group) => [sameShape(group.id), group]));
  const saved = object(payload.layout);

  const placed = new Map<string, HomeKitAccessory>();
  const serviceGroups: HomeKitServiceGroup[] = [];
  const homeOrder: string[] = [];
  const rooms: ShareRoom[] = [];
  const layouts: Record<string, Json> = {};

  const place = (accessory: HomeKitAccessory, room?: { id: string; name: string }) => {
    if (placed.has(sameShape(accessory.id))) return;
    placed.set(sameShape(accessory.id), { ...accessory, homeId, roomId: room?.id, roomName: room?.name });
  };
  const addGroup = (group: HomeKitServiceGroup) => {
    if (serviceGroups.some((known) => sameShape(known.id) === sameShape(group.id))) return;
    serviceGroups.push({ ...group, homeId });
  };

  for (const item of collection.items) {
    if (item.room_id) {
      const key = sameShape(item.room_id);
      if (rooms.some((room) => sameShape(room.id) === key)) continue;
      const members = listed.filter((accessory) => sameShape(accessory.roomId) === key);
      const room = { id: item.room_id, name: members[0]?.roomName || item.room_name || 'Room' };
      members.forEach((member) => place(member, room));
      // Its Apple Home groups, drawn as one tile each the way the room's own
      // page draws them.
      const memberIds = new Set(members.map((member) => sameShape(member.id)));
      for (const group of payload.serviceGroups ?? []) {
        if (group.accessoryIds.some((id) => memberIds.has(sameShape(id)))) addGroup(group);
      }
      rooms.push({ ...room, homeId, accessoryCount: 0 });
      layouts[`room:${room.id}`] = savedRoomLayout(saved.rooms, room.id) ?? {};
    } else if (item.accessory_id) {
      const accessory = accessoryByShape.get(sameShape(item.accessory_id));
      if (!accessory) continue;
      place(accessory);
      homeOrder.push(accessory.id);
    } else if (item.service_group_id) {
      const group = groupByShape.get(sameShape(item.service_group_id));
      if (!group) continue;
      addGroup(group);
      for (const memberId of group.accessoryIds) {
        const member = accessoryByShape.get(sameShape(memberId));
        if (member) place(member);
      }
      homeOrder.push(`group-${group.id}`);
    }
  }

  // A link whose payload names nothing it can place (a retired collection
  // group carried no list): everything it answered with belongs to the home.
  if (collection.items.length === 0) {
    for (const accessory of listed) place(accessory);
    for (const group of payload.serviceGroups ?? []) addGroup(group);
  }

  const accessories = [...placed.values()];
  for (const room of rooms) {
    room.accessoryCount = accessories.filter((accessory) => accessory.roomId === room.id).length;
  }

  layouts[`home:${homeId}`] = {
    ...(saved.background ? { background: saved.background } : {}),
    roomOrder: rooms.map((room) => room.id),
    ...(homeOrder.length ? { dashboardItemOrder: homeOrder } : {}),
  };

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

  if (kind === 'collection') {
    const homeId = `shared-${kind}-${entity.entityId}`;
    return {
      kind, homeId, name, role,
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

  if (kind === 'home') {
    // An older server still sends the home's room groups; they are retired.
    const { rooms: savedRooms, roomGroups: _retired, ...home } = saved;
    void _retired;
    layouts[`home:${homeId}`] = home;
    Object.assign(layouts, roomLayouts(savedRooms, rooms));
  } else if (kind === 'room') {
    // The room's wallpaper is the page's: there is no home view behind it.
    layouts[`home:${homeId}`] = saved.background ? { background: saved.background } : {};
    if (rooms[0]) layouts[`room:${rooms[0].id}`] = saved;
  } else {
    layouts[`home:${homeId}`] = saved.background ? { background: saved.background } : {};
  }

  return {
    kind, homeId, name, role, rooms, accessories, serviceGroups, layouts,
  };
}
