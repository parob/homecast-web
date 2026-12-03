import { describe, it, expect } from 'vitest';
import type { CollectionItem, HomeKitAccessory, HomeKitServiceGroup, RoomLayoutData } from '@/lib/graphql/types';
import { parseCollectionPayload } from '@/lib/graphql/types';
import {
  accessoriesShown,
  collectionCountLabel,
  describeItemCount,
  itemKind,
  layoutCollection,
  roomIdsOf,
  toggleRoomItem,
} from '../collection-items';

const HOME = 'HOME-1';
const KITCHEN = 'AAAAAAAA-0000-0000-0000-000000000001';
const LIVING = 'AAAAAAAA-0000-0000-0000-000000000002';

const accessory = (id: string, roomId?: string, roomName?: string, services: string[] = ['lightbulb']): HomeKitAccessory => ({
  id, name: id, homeId: HOME, roomId, roomName, isReachable: true, category: 'Lightbulb',
  services: services.map((serviceType, i) => ({ id: `${id}-s${i}`, serviceType, characteristics: [] })) as HomeKitAccessory['services'],
});
const group = (id: string, accessoryIds: string[]): HomeKitServiceGroup => ({ id, name: id, accessoryIds, serviceIds: [], homeId: HOME });

const room = (roomId: string, roomName?: string): CollectionItem => ({ home_id: HOME, room_id: roomId, room_name: roomName });
const single = (accessoryId: string): CollectionItem => ({ home_id: HOME, accessory_id: accessoryId });

const ACCESSORIES = [
  accessory('kettle', KITCHEN, 'Kitchen'),
  accessory('pendant-1', KITCHEN, 'Kitchen'),
  accessory('pendant-2', KITCHEN, 'Kitchen'),
  accessory('ceiling', LIVING, 'Living Room'),
  accessory('porch', 'garden', 'Garden'),
];

describe('what a collection item is', () => {
  it('is a room, a group or an accessory — or nothing the app can draw', () => {
    expect(itemKind(room(KITCHEN))).toBe('room');
    expect(itemKind({ home_id: HOME, service_group_id: 'g1' })).toBe('serviceGroup');
    expect(itemKind(single('kettle'))).toBe('accessory');
    expect(itemKind({ home_id: HOME })).toBeNull();
  });
});

describe('the count the left menu shows', () => {
  it('says "rooms" for a collection made only of rooms', () => {
    expect(collectionCountLabel([room(KITCHEN), room(LIVING), room('hall')])).toBe('3 rooms');
    expect(collectionCountLabel([room(KITCHEN)])).toBe('1 room');
  });

  it('counts items otherwise, as it always did', () => {
    expect(collectionCountLabel([single('a'), single('b')])).toBe('2');
    expect(collectionCountLabel([room(KITCHEN), single('a')])).toBe('2');
    expect(collectionCountLabel([])).toBe('0');
  });
});

describe('a count with its noun', () => {
  it('names rooms, accessories, or items when they are mixed', () => {
    expect(describeItemCount([room(KITCHEN), room(LIVING)], 'unavailable')).toBe('2 unavailable rooms');
    expect(describeItemCount([single('a')], 'unavailable')).toBe('1 unavailable accessory');
    expect(describeItemCount([single('a'), room(KITCHEN)])).toBe('2 items');
  });
});

describe('adding a whole room', () => {
  it('adds the room once, as a reference, and takes it out again', () => {
    const added = toggleRoomItem([single('kettle')], { id: KITCHEN, name: 'Kitchen', homeId: HOME, homeName: 'My Home' });
    expect(added).toEqual([
      single('kettle'),
      { home_id: HOME, home_name: 'My Home', room_id: KITCHEN, room_name: 'Kitchen' },
    ]);
    // Any id shape names the same room.
    expect(toggleRoomItem(added, { id: KITCHEN.toLowerCase().replace(/-/g, ''), name: 'Kitchen', homeId: HOME }))
      .toEqual([single('kettle')]);
    expect(roomIdsOf(added).has(KITCHEN.toLowerCase().replace(/-/g, ''))).toBe(true);
  });
});

describe('a collection, laid out', () => {
  it('follows what is in a room now, rather than what was there when it was added', () => {
    const layout = layoutCollection({ items: [room(KITCHEN, 'Kitchen')], accessories: ACCESSORIES, serviceGroups: [] });
    expect(layout.singles).toEqual([]);
    expect(layout.rooms).toHaveLength(1);
    expect(layout.rooms[0].name).toBe('Kitchen');
    expect(layout.rooms[0].tiles.map((t) => t.type === 'accessory' && t.accessory.id)).toEqual(['kettle', 'pendant-1', 'pendant-2']);

    const moved = ACCESSORIES.map((a) => (a.id === 'porch' ? { ...a, roomId: KITCHEN } : a));
    const later = layoutCollection({ items: [room(KITCHEN, 'Kitchen')], accessories: moved, serviceGroups: [] });
    expect(later.rooms[0].tiles).toHaveLength(4);
  });

  it('puts single accessories first, without a section, and each room after in the order it was added', () => {
    const layout = layoutCollection({
      items: [room(LIVING), single('porch'), room(KITCHEN)],
      accessories: ACCESSORIES,
      serviceGroups: [],
    });
    expect(layout.singles.map((e) => e.type === 'accessory' && e.accessory.id)).toEqual(['porch']);
    expect(layout.rooms.map((r) => r.name)).toEqual(['Living Room', 'Kitchen']);
  });

  it("draws a room's Apple Home groups as one tile each, the way the room's own page does", () => {
    const layout = layoutCollection({
      items: [room(KITCHEN)],
      accessories: ACCESSORIES,
      serviceGroups: [group('pendants', ['pendant-1', 'pendant-2'])],
    });
    const tiles = layout.rooms[0].tiles;
    expect(tiles.map((t) => (t.type === 'serviceGroup' ? `group:${t.serviceGroup.id}` : t.accessory.id))).toEqual(['group:pendants', 'kettle']);
  });

  it("leaves out what the room's owner hid, and what the dashboard hides as info", () => {
    const layouts = new Map<string, RoomLayoutData>([
      [KITCHEN.toLowerCase(), { visibility: { hiddenAccessoriesHome: ['kettle'], hiddenGroups: ['pendants'] } }],
    ]);
    const withBridge = [...ACCESSORIES, { ...accessory('bridge', KITCHEN, 'Kitchen', ['accessory_information']), category: 'Bridge' }];
    const layout = layoutCollection({
      items: [room(KITCHEN)],
      accessories: withBridge,
      serviceGroups: [group('pendants', ['pendant-1', 'pendant-2'])],
      roomLayouts: layouts,
      hideInfoDevices: true,
    });
    // The kettle is hidden; the pendants' group is hidden and its members stay
    // behind it; the bridge is an info accessory.
    expect(layout.rooms[0].tiles).toEqual([]);
  });

  it("orders a room's tiles as its owner did", () => {
    const layout = layoutCollection({
      items: [room(KITCHEN)],
      accessories: ACCESSORIES,
      serviceGroups: [],
      roomLayouts: { [KITCHEN]: { itemOrder: ['pendant-2', 'kettle'] } },
    });
    expect(layout.rooms[0].tiles.map((t) => t.type === 'accessory' && t.accessory.id)).toEqual(['pendant-2', 'kettle', 'pendant-1']);
  });

  it('names a room whose home is not answering by the name it was added under', () => {
    const layout = layoutCollection({ items: [room('somewhere', 'Study')], accessories: [], serviceGroups: [] });
    expect(layout.rooms).toEqual([expect.objectContaining({ name: 'Study', tiles: [] })]);
  });

  it('keeps the saved order of single items', () => {
    const layout = layoutCollection({
      items: [single('kettle'), single('ceiling'), { home_id: HOME, service_group_id: 'g' }],
      accessories: ACCESSORIES,
      serviceGroups: [group('g', ['porch'])],
      itemOrder: ['sg-g', 'ceiling'],
    });
    expect(layout.singles.map((e) => (e.type === 'serviceGroup' ? 'sg-g' : e.accessory.id))).toEqual(['sg-g', 'ceiling', 'kettle']);
  });

  it('reads a collection that still has groups flat: every item shown', () => {
    const payload = parseCollectionPayload(JSON.stringify({
      groups: [{ id: 'evening', name: 'Evening' }],
      items: [{ ...single('kettle'), group_id: 'evening' }, single('ceiling')],
    }));
    expect(payload).toEqual({ items: [single('kettle'), single('ceiling')] });
    const layout = layoutCollection({ items: payload.items, accessories: ACCESSORIES, serviceGroups: [] });
    expect(layout.singles).toHaveLength(2);
  });

  it('counts everything the page shows, rooms included, once each', () => {
    const layout = layoutCollection({
      items: [room(KITCHEN), single('kettle'), { home_id: HOME, service_group_id: 'pendants' }],
      accessories: ACCESSORIES,
      serviceGroups: [group('pendants', ['pendant-1', 'pendant-2'])],
    });
    const members = (g: HomeKitServiceGroup) => ACCESSORIES.filter((a) => g.accessoryIds.includes(a.id));
    expect(accessoriesShown(layout, members).map((a) => a.id).sort()).toEqual(['kettle', 'pendant-1', 'pendant-2']);
  });
});
