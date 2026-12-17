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
        // An older server still sends room groups; they were retired.
        roomGroups: [{ id: 'rg1', name: 'Upstairs', roomIds: [BEDROOM.toLowerCase()], layout: { roomOrder: [BEDROOM] } }],
      },
    }));
    const home = household.layouts[`home:${HOME}`];
    expect(home.roomOrder).toEqual([KITCHEN, BEDROOM]);
    expect(home.background).toEqual({ type: 'preset', value: 'forest' });
    expect(home).not.toHaveProperty('rooms');
    expect(home).not.toHaveProperty('roomGroups');
    expect(household.layouts[`room:${BEDROOM}`]).toEqual({ itemOrder: ['fan', 'lamp'] });
    expect(household).not.toHaveProperty('roomGroups');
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
  const collection = (items: Loose[], groups: Loose[] = []) =>
    entity({
      entityType: 'collection', entityId: 'col1', entityName: 'Routine',
      data: JSON.stringify({ payload: JSON.stringify({ groups, items }), settings_json: null }),
    });
  const everything = payload({
    accessories: [accessory('lamp', BEDROOM, 'Bedroom', 'home-a'), accessory('fan', BEDROOM, 'Bedroom', 'home-a'), accessory('kettle', KITCHEN, 'Kitchen', 'home-b')],
    serviceGroups: [{ id: 'G1', name: 'Bedroom things', homeId: 'home-a', serviceIds: [], accessoryIds: ['lamp', 'fan'] }],
    layout: { background: { type: 'preset', value: 'cliffs' } },
  });

  it('puts its single accessories and groups on the home itself, in its order', () => {
    const household = shareHousehold(collection([
      { accessory_id: 'kettle' },
      { service_group_id: 'g1' },
      { accessory_id: 'missing' },
    ]), everything);
    expect(household.homeId).toBe('shared-collection-col1');
    expect(household.rooms).toEqual([]);
    const home = household.layouts[`home:${household.homeId}`];
    expect(home.dashboardItemOrder).toEqual(['kettle', 'group-G1']);
    expect(home.background).toEqual({ type: 'preset', value: 'cliffs' });
    // A service group brings its members with it.
    expect(household.serviceGroups.map((g) => g.id)).toEqual(['G1']);
    expect(household.accessories.map((a) => a.id).sort()).toEqual(['fan', 'kettle', 'lamp']);
    expect(household.accessories.every((a) => a.roomId === undefined && a.homeId === household.homeId)).toBe(true);
  });

  it('reads the groups a collection used to have flat, so nothing in one goes missing', () => {
    const household = shareHousehold(collection(
      [{ accessory_id: 'kettle' }, { accessory_id: 'LAMP', group_id: 'evening' }],
      [{ id: 'evening', name: 'Evening' }],
    ), everything);
    expect(household.rooms).toEqual([]);
    const byId = Object.fromEntries(household.accessories.map((a) => [a.id, a]));
    expect(byId.lamp.roomId).toBeUndefined();
    expect(byId.kettle.roomId).toBeUndefined();
    // Not asked for by the collection, so not shown.
    expect(byId.fan).toBeUndefined();
  });

  it('holds a whole room as a room: what is in it now, under its name, laid out as its owner has it', () => {
    const household = shareHousehold(
      collection([{ room_id: BEDROOM.toLowerCase(), room_name: 'Old name', home_id: 'home-a' }, { accessory_id: 'kettle' }]),
      payload({
        accessories: [accessory('lamp', BEDROOM, 'Bedroom', 'home-a'), accessory('fan', BEDROOM, 'Bedroom', 'home-a'), accessory('kettle', KITCHEN, 'Kitchen', 'home-b')],
        serviceGroups: [{ id: 'G1', name: 'Bedroom things', homeId: 'home-a', serviceIds: [], accessoryIds: ['lamp', 'fan'] }],
        // Keyed by the room id as the server hands it out: another shape.
        layout: { rooms: { [BEDROOM]: { itemOrder: ['fan', 'lamp'], visibility: { hiddenAccessories: ['fan'] } } } },
      }),
    );
    const roomId = BEDROOM.toLowerCase();
    expect(household.rooms).toEqual([{ id: roomId, name: 'Bedroom', homeId: household.homeId, accessoryCount: 2 }]);
    expect(household.accessories.filter((a) => a.roomId === roomId).map((a) => a.id).sort()).toEqual(['fan', 'lamp']);
    // The room's Apple Home group comes with it, drawn as the room draws it.
    expect(household.serviceGroups.map((g) => g.id)).toEqual(['G1']);
    // The owner's order and hidden accessories, which the dashboard applies.
    expect(household.layouts[`room:${roomId}`]).toEqual({ itemOrder: ['fan', 'lamp'], visibility: { hiddenAccessories: ['fan'] } });
    expect(household.layouts[`home:${household.homeId}`].roomOrder).toEqual([roomId]);
    expect(household.accessories.find((a) => a.id === 'kettle')?.roomId).toBeUndefined();
  });

  it("names a room it cannot see by the name it was added under, and keeps it", () => {
    const household = shareHousehold(collection([{ room_id: 'gone-room', room_name: 'Study', home_id: 'home-a' }]), everything);
    expect(household.rooms).toEqual([{ id: 'gone-room', name: 'Study', homeId: household.homeId, accessoryCount: 0 }]);
  });
});
