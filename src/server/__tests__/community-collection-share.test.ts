/**
 * A shared collection, on a Community relay.
 *
 * The relay is the server here, so it answers for a collection link itself:
 * its single accessories, its Apple Home groups and their members, and
 * everything in each whole room it holds — what is in the room now. It used to
 * look the collection up among the stored entities, where collections are not
 * kept, and so shared nothing at all.
 */

import { vi, describe, it, expect, beforeEach } from 'vitest';

const HOME = 'F9015AD6-FCFD-5336-B9E0-1181C011BEFC';
const KITCHEN = 'AAAAAAAA-0000-0000-0000-000000000001';
const LIVING = 'AAAAAAAA-0000-0000-0000-000000000002';

const mockDb = {
  access: new Map<string, any>(),
  collections: [] as any[],
  rooms: [] as any[],
};

const acc = (id: string, roomId: string) => ({ id, name: id, homeId: HOME, roomId, roomName: roomId === KITCHEN ? 'Kitchen' : 'Living Room', services: [] });
const ACCESSORIES = [acc('kettle', KITCHEN), acc('pendant', KITCHEN), acc('ceiling', LIVING), acc('lamp', LIVING)];
const GROUPS = [
  { id: 'kitchen-lights', name: 'Kitchen Lights', accessoryIds: ['pendant'], serviceIds: [] },
  { id: 'living-lights', name: 'Living Lights', accessoryIds: ['ceiling', 'lamp'], serviceIds: [] },
];

vi.mock('@/server/local-db', () => ({
  getEntityAccess: vi.fn(async () => Array.from(mockDb.access.values())),
  getCollections: vi.fn(async () => mockDb.collections),
  getStoredEntities: vi.fn(async (type?: string) => (type === 'room' ? mockDb.rooms : [])),
  getSetting: vi.fn(async () => null),
  getUsers: vi.fn(async () => []),
}));

vi.mock('@/relay/local-handler', () => ({
  executeHomeKitAction: vi.fn(async (action: string) => {
    if (action === 'accessories.list') return { accessories: ACCESSORIES };
    if (action === 'serviceGroups.list') return { serviceGroups: GROUPS };
    return null;
  }),
}));
vi.mock('@/server/connection', () => ({ communityRequest: vi.fn(async () => null) }));
vi.mock('@/server/local-server', () => ({
  refreshAuthEnabled: vi.fn(async () => {}),
  refreshRelayName: vi.fn(async () => {}),
  clearAuthenticatedClients: vi.fn(() => {}),
}));

import { handleGraphQL } from '@/server/local-graphql';

const call = (operationName: string, variables: Record<string, unknown> = {}) =>
  handleGraphQL({ operationName, variables, local: true }) as Promise<any>;

function share(items: unknown[]) {
  mockDb.collections = [{ id: 'col-1', name: 'Downstairs', payload: JSON.stringify({ items }), createdAt: '' }];
  mockDb.access.set('a1', {
    id: 'a1', entityType: 'collection', entityId: 'col-1', accessType: 'public', role: 'view', shareHash: 'h1',
  });
}

async function accessoriesOf(): Promise<{ accessories: any[]; serviceGroups: any[]; layout: any }> {
  const res = await call('GetPublicEntityAccessories', { shareHash: 'h1' });
  return JSON.parse(res.data.publicEntityAccessories);
}

beforeEach(() => {
  mockDb.access.clear();
  mockDb.collections = [];
  mockDb.rooms = [];
});

describe('a shared collection on a Community relay', () => {
  it("shares what is in a whole room now, and the room's own groups", async () => {
    share([{ home_id: HOME, room_id: KITCHEN.toLowerCase(), room_name: 'Kitchen' }]);
    const { accessories, serviceGroups } = await accessoriesOf();
    expect(accessories.map(a => a.id).sort()).toEqual(['kettle', 'pendant']);
    expect(serviceGroups.map(g => g.id)).toEqual(['kitchen-lights']);
  });

  it('shares single accessories and an Apple Home group with its members', async () => {
    share([
      { home_id: HOME, accessory_id: 'kettle' },
      { home_id: HOME, service_group_id: 'living-lights' },
    ]);
    const { accessories, serviceGroups } = await accessoriesOf();
    expect(accessories.map(a => a.id).sort()).toEqual(['ceiling', 'kettle', 'lamp']);
    expect(serviceGroups.map(g => g.id)).toEqual(['living-lights']);
  });

  it("carries the owner's layout for each room it holds", async () => {
    share([{ home_id: HOME, room_id: KITCHEN }]);
    mockDb.rooms = [
      { entityType: 'room', entityId: KITCHEN, layoutJson: JSON.stringify({ visibility: { hiddenAccessories: ['kettle'] } }) },
      { entityType: 'room', entityId: LIVING, layoutJson: JSON.stringify({ itemOrder: ['lamp'] }) },
    ];
    const { layout } = await accessoriesOf();
    expect(layout).toEqual({ rooms: { [KITCHEN]: { visibility: { hiddenAccessories: ['kettle'] } } } });
  });

  it('hands the share page its items, flat, so it can lay the rooms out', async () => {
    share([{ home_id: HOME, room_id: KITCHEN, group_id: 'retired' }]);
    const res = await call('GetPublicEntity', { shareHash: 'h1' });
    const data = JSON.parse(res.data.publicEntity.data);
    expect(JSON.parse(data.payload)).toEqual({ items: [{ home_id: HOME, room_id: KITCHEN }] });
  });
});
