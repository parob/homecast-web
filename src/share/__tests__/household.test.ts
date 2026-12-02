import { describe, it, expect } from 'vitest';
import type { PublicEntityAccessoriesData, SharedEntityData } from '@/lib/graphql/types';
import { shareHousehold } from '../household';

type Loose = Record<string, unknown>;

const HOME = 'AAAAAAAA-0000-0000-0000-000000000001';
const BEDROOM = 'BBBBBBBB-0000-0000-0000-000000000001';
const KITCHEN = 'BBBBBBBB-0000-0000-0000-000000000002';

const accessory = (id: string, roomId?: string, roomName?: string, homeId: string | undefined = HOME) =>
  ({ id, name: id, category: 'Lightbulb', isReachable: true, homeId, roomId, roomName, services: [] });

const entity = (over: Loose = {}): SharedEntityData => ({
  entityType: 'home', entityId: HOME, entityName: 'George Street', role: 'control',
  requiresPasscode: false, canUpgradeWithPasscode: false, isOwner: false, data: null, ...over,
} as SharedEntityData);

const payload = (over: Loose = {}): PublicEntityAccessoriesData => ({
  accessories: [accessory('lamp', BEDROOM, 'Bedroom'), accessory('fan', BEDROOM, 'Bedroom'), accessory('kettle', KITCHEN, 'Kitchen')],
  ...over,
} as unknown as PublicEntityAccessoriesData);

const hiddenSections = (layout: Loose | undefined) => (layout?.visibility as { hiddenSummarySections?: string[] }).hiddenSummarySections;

describe('a share link, laid out as a household', () => {
  it('is one home holding what the link grants, with its rooms read off the accessories', () => {
    const household = shareHousehold(entity(), payload());
    expect(household.homeId).toBe(HOME);
    expect(household.name).toBe('George Street');
    expect(household.rooms).toEqual([
      { id: BEDROOM, name: 'Bedroom', homeId: HOME, accessoryCount: 2 },
      { id: KITCHEN, name: 'Kitchen', homeId: HOME, accessoryCount: 1 },
    ]);
  });

  it('puts every accessory in that one home, whatever home it named', () => {
    const household = shareHousehold(entity(), payload({
      accessories: [accessory('lamp', BEDROOM, 'Bedroom', HOME), accessory('fan', BEDROOM, 'Bedroom', HOME.toLowerCase()), { ...accessory('plug', KITCHEN, 'Kitchen'), homeId: undefined }],
      serviceGroups: [{ id: 'g1', name: 'Lights', homeId: 'somewhere-else', serviceIds: [], accessoryIds: ['lamp'] }],
    }));
    expect(new Set(household.accessories.map((a) => a.homeId))).toEqual(new Set([HOME]));
    expect(household.serviceGroups[0].homeId).toBe(HOME);
  });

  it('grants control only when the server said control', () => {
    expect(shareHousehold(entity({ role: 'control' }), payload()).role).toBe('control');
    expect(shareHousehold(entity({ role: 'view' }), payload()).role).toBe('view');
    expect(shareHousehold(entity({ role: 'owner' }), payload()).role).toBe('view');
    expect(shareHousehold(entity({ role: undefined }), payload()).role).toBe('view');
  });

  it("carries the owner's home layout, and keys each room's by the id the accessories use", () => {
    const household = shareHousehold(entity(), payload({
      layout: {
        roomOrder: [KITCHEN, BEDROOM],
        background: { type: 'preset', value: 'forest' },
        // Saved under the id the account knows the room by: another case, no dashes.
        rooms: { [BEDROOM.toLowerCase().replace(/-/g, '')]: { itemOrder: ['fan', 'lamp'] } },
        roomGroups: [{ id: 'rg1', name: 'Upstairs', roomIds: [BEDROOM.toLowerCase()], layout: { roomOrder: [BEDROOM] } }],
      },
    }));
    const home = household.layouts[`home:${HOME}`];
    expect(home.roomOrder).toEqual([KITCHEN, BEDROOM]);
    expect(home.background).toEqual({ type: 'preset', value: 'forest' });
    expect(home).not.toHaveProperty('rooms');
    expect(home).not.toHaveProperty('roomGroups');
    expect(household.layouts[`room:${BEDROOM}`]).toEqual({ itemOrder: ['fan', 'lamp'] });
    expect(household.roomGroups).toEqual([{ id: 'rg1', name: 'Upstairs', roomIds: [BEDROOM], layout: { roomOrder: [BEDROOM] } }]);
  });

  it('switches off scenes and the whole-home shortcuts, keeping what the owner had already hidden', () => {
    const fresh = shareHousehold(entity(), payload());
    expect(hiddenSections(fresh.layouts[`home:${HOME}`])).toEqual(['scenes', 'actions']);

    const kept = shareHousehold(entity(), payload({
      layout: { visibility: { hiddenSummarySections: ['status', 'scenes'], hiddenRooms: [KITCHEN] } },
    }));
    const visibility = kept.layouts[`home:${HOME}`].visibility as Loose;
    expect(visibility.hiddenSummarySections).toEqual(['status', 'scenes', 'actions']);
    expect(visibility.hiddenRooms).toEqual([KITCHEN]);
  });

  it("gives a room link the room's own layout, and its wallpaper to the page", () => {
    const household = shareHousehold(
      entity({ entityType: 'room', entityId: 'room-entity', entityName: 'Bedroom' }),
      payload({
        accessories: [accessory('lamp', BEDROOM, 'Bedroom'), accessory('fan', BEDROOM, 'Bedroom')],
        layout: { itemOrder: ['fan', 'lamp'], background: { type: 'preset', value: 'beach' }, visibility: { hiddenAccessories: ['lamp'] } },
      }),
    );
    expect(household.kind).toBe('room');
    expect(household.rooms).toHaveLength(1);
    expect(household.layouts[`home:${HOME}`].background).toEqual({ type: 'preset', value: 'beach' });
    expect(household.layouts[`room:${BEDROOM}`]).toMatchObject({ itemOrder: ['fan', 'lamp'], visibility: { hiddenAccessories: ['lamp'] } });
  });

  it("orders a room group's rooms by the group, falling back to the home's order", () => {
    const group = (layout: Loose) => shareHousehold(entity({ entityType: 'room_group', entityId: 'rg1', entityName: 'Upstairs' }), payload({ layout }));
    expect(group({ roomOrder: [KITCHEN, BEDROOM], homeRoomOrder: [BEDROOM, KITCHEN] }).layouts[`home:${HOME}`].roomOrder).toEqual([KITCHEN, BEDROOM]);
    const fallback = group({ homeRoomOrder: [BEDROOM, KITCHEN], rooms: { [KITCHEN]: { itemOrder: ['kettle'] } } });
    expect(fallback.layouts[`home:${HOME}`].roomOrder).toEqual([BEDROOM, KITCHEN]);
    expect(fallback.layouts[`home:${HOME}`]).not.toHaveProperty('homeRoomOrder');
    expect(fallback.layouts[`room:${KITCHEN}`]).toEqual({ itemOrder: ['kettle'] });
  });

  it('gives a single accessory nothing but its wallpaper', () => {
    const household = shareHousehold(
      entity({ entityType: 'accessory', entityId: 'lamp', entityName: 'Lamp' }),
      payload({ accessories: [accessory('lamp', BEDROOM, 'Bedroom')], layout: { background: { type: 'preset', value: 'dunes' }, itemOrder: ['x'] } }),
    );
    expect(household.layouts[`home:${HOME}`]).toEqual({
      background: { type: 'preset', value: 'dunes' },
      visibility: { hiddenSummarySections: ['scenes', 'actions'] },
    });
    expect(Object.keys(household.layouts)).toEqual([`home:${HOME}`]);
  });

  it('names the page from the relay, then the server, then the kind of thing it is', () => {
    expect(shareHousehold(entity(), payload({ entityName: 'From the relay' })).name).toBe('From the relay');
    expect(shareHousehold(entity({ entityName: '' }), payload()).name).toBe('Home');
    expect(shareHousehold(entity({ entityType: 'accessory_group', entityName: '' }), payload()).name).toBe('Accessory Group');
  });

  it('still makes a home when nothing answered with one', () => {
    const household = shareHousehold(
      entity({ entityType: 'room', entityId: 'r1', entityName: 'Bedroom' }),
      payload({ accessories: [{ ...accessory('lamp', BEDROOM, 'Bedroom'), homeId: undefined }] }),
    );
    expect(household.homeId).toBe('shared-room-r1');
    expect(household.accessories[0].homeId).toBe('shared-room-r1');
  });
});

describe('a collection, laid out as a household', () => {
  const collection = (items: Loose[], groups: Loose[] = [{ id: 'evening', name: 'Evening' }, { id: 'empty', name: 'Empty' }]) =>
    entity({
      entityType: 'collection', entityId: 'col1', entityName: 'Routine',
      data: JSON.stringify({ payload: JSON.stringify({ groups, items }), settings_json: null }),
    });
  const everything = payload({
    accessories: [accessory('lamp', BEDROOM, 'Bedroom', 'home-a'), accessory('fan', BEDROOM, 'Bedroom', 'home-a'), accessory('kettle', KITCHEN, 'Kitchen', 'home-b')],
    serviceGroups: [{ id: 'G1', name: 'Bedroom things', homeId: 'home-a', serviceIds: [], accessoryIds: ['lamp', 'fan'] }],
    layout: { background: { type: 'preset', value: 'cliffs' } },
  });

  it('turns its groups into rooms and leaves the rest on the home itself', () => {
    const household = shareHousehold(collection([
      { accessory_id: 'kettle' },
      { accessory_id: 'LAMP', group_id: 'evening' },
    ]), everything);
    expect(household.homeId).toBe('shared-collection-col1');
    // A group with nothing in it is not a place to go.
    expect(household.rooms).toEqual([{ id: 'evening', name: 'Evening', homeId: household.homeId, accessoryCount: 1 }]);
    const byId = Object.fromEntries(household.accessories.map((a) => [a.id, a]));
    expect(byId.lamp).toMatchObject({ roomId: 'evening', roomName: 'Evening', homeId: household.homeId });
    expect(byId.kettle.roomId).toBeUndefined();
    expect(byId.kettle.roomName).toBeUndefined();
    // Not asked for by the collection, so not shown.
    expect(byId.fan).toBeUndefined();
  });

  it("keeps the collection's own order, in each group and on the home", () => {
    const household = shareHousehold(collection([
      { accessory_id: 'kettle' },
      { service_group_id: 'g1', group_id: 'evening' },
      { accessory_id: 'missing', group_id: 'evening' },
    ]), everything);
    const home = household.layouts[`home:${household.homeId}`];
    expect(home.dashboardItemOrder).toEqual(['kettle']);
    expect(home.roomOrder).toEqual(['evening']);
    expect(home.background).toEqual({ type: 'preset', value: 'cliffs' });
    expect(household.layouts['room:evening']).toEqual({ itemOrder: ['group-G1'] });
    // A service group brings its members with it, into the same group.
    expect(household.serviceGroups.map((g) => g.id)).toEqual(['G1']);
    expect(household.accessories.filter((a) => a.roomId === 'evening').map((a) => a.id).sort()).toEqual(['fan', 'lamp']);
  });

  it('lays a collection group out on the home: it is one group, and carries no list', () => {
    const household = shareHousehold(
      entity({ entityType: 'collection_group', entityId: 'evening', entityName: 'Evening', data: JSON.stringify({ payload: null }) }),
      everything,
    );
    expect(household.rooms).toEqual([]);
    expect(household.accessories.map((a) => a.roomId)).toEqual([undefined, undefined, undefined]);
    expect(household.serviceGroups).toHaveLength(1);
  });
});
