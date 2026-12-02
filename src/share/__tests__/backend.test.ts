import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { DocumentNode } from 'graphql';
import type { PublicEntityAccessoriesData, SharedEntityData } from '@/lib/graphql/types';
import * as mutations from '@/lib/graphql/mutations';
import * as queries from '@/lib/graphql/queries';
import {
  PUBLIC_OPERATIONS, SHARE_ONLY, currentShare, onShareBroadcast, openShare, shareBroadcast, shareGraphQL, shareRelay,
  type ShareTransport, type ShareWriteResult, type SharedHcAutomationRow, sharesAutomations,
} from '../backend';
import type { HomeKitAutomation } from '@/lib/graphql/types';

type Loose = Record<string, unknown>;

const HOME = 'AAAAAAAA-0000-0000-0000-000000000001';
const ROOM = 'BBBBBBBB-0000-0000-0000-000000000001';

const lamp = () => ({
  id: 'LAMP-01', name: 'Lamp', category: 'Lightbulb', isReachable: true, homeId: HOME, roomId: ROOM, roomName: 'Bedroom',
  services: [{ id: 's1', name: 'Lamp', serviceType: 'lightbulb', characteristics: [{ id: 'c1', characteristicType: 'power_state', value: 'false', isReadable: true, isWritable: true }] }],
});

const entity = (over: Loose = {}) => ({
  entityType: 'home', entityId: HOME, entityName: 'George Street', role: 'control',
  requiresPasscode: false, canUpgradeWithPasscode: false, isOwner: false, data: null, ...over,
} as SharedEntityData);

const payload = (over: Loose = {}) => ({
  accessories: [lamp()],
  serviceGroups: [{ id: 'GROUP-01', name: 'Lights', homeId: HOME, serviceIds: [], accessoryIds: ['LAMP-01'] }],
  layout: { roomOrder: [ROOM], rooms: { [ROOM]: { itemOrder: ['LAMP-01'] } } },
  ...over,
} as unknown as PublicEntityAccessoriesData);

const AUTOMATION = { id: 'HK-1', name: 'Lights at sunset', isEnabled: true, actions: [] } as unknown as HomeKitAutomation;
const HC_ROW: SharedHcAutomationRow = {
  id: 'hc-1', entityType: 'hc_automation', entityId: 'hc-1', parentId: null,
  dataJson: JSON.stringify({ id: 'hc-1', name: 'Door', enabled: true, triggers: [], actions: [] }), updatedAt: '2026-12-02T00:00:00Z',
};

function transport() {
  return {
    readAccessories: vi.fn(async () => payload()),
    setCharacteristic: vi.fn(async (): Promise<ShareWriteResult> => ({ success: true })),
    setServiceGroup: vi.fn(async (): Promise<ShareWriteResult> => ({ success: true })),
    readAutomations: vi.fn(async (): Promise<HomeKitAutomation[]> => [AUTOMATION]),
    readHcAutomations: vi.fn(async (): Promise<SharedHcAutomationRow[]> => [HC_ROW]),
  } satisfies ShareTransport;
}

const power = async () => {
  const { accessories } = await shareRelay('accessories.list', {}) as { accessories: ReturnType<typeof lamp>[] };
  return accessories[0].services[0].characteristics[0].value;
};

describe('what the dashboard is told on a share link', () => {
  let wire: ReturnType<typeof transport>;
  beforeEach(() => {
    wire = transport();
    openShare(entity(), payload(), wire);
  });

  it('lists one home: the one the link grants, served and reachable, with the access the link gives', async () => {
    const { homes } = await shareRelay('homes.list', {}) as { homes: Loose[] };
    expect(homes).toHaveLength(1);
    expect(homes[0]).toMatchObject({ id: HOME, name: 'George Street', role: 'control', relayConnected: true, isAdmin: false });
    expect((homes[0].serving as Loose).state).toBe('served');
    expect((shareGraphQL('GetHomes') as { homes: Loose[] }).homes[0].id).toBe(HOME);

    openShare(entity({ role: 'view' }), payload(), wire);
    expect(((await shareRelay('homes.list', {})) as { homes: Loose[] }).homes[0].role).toBe('view');
  });

  it('answers the first read from what the page already has, and asks the server after that', async () => {
    await shareRelay('accessories.list', {});
    expect(wire.readAccessories).not.toHaveBeenCalled();
    await shareRelay('accessories.list', {});
    expect(wire.readAccessories).toHaveBeenCalledTimes(1);
  });

  it('sets a characteristic through the share, and says so when the accessory did not take it', async () => {
    expect(await shareRelay('characteristic.set', { accessoryId: 'LAMP-01', characteristicType: 'power_state', value: true })).toEqual({ success: true });
    expect(wire.setCharacteristic).toHaveBeenCalledWith('LAMP-01', 'power_state', true);

    wire.setCharacteristic.mockResolvedValueOnce({ success: false, error: 'Not reachable' });
    await expect(shareRelay('characteristic.set', { accessoryId: 'LAMP-01', characteristicType: 'power_state', value: false })).rejects.toThrow('Not reachable');
  });

  it('sets a service group through the share', async () => {
    expect(await shareRelay('serviceGroup.set', { groupId: 'GROUP-01', characteristicType: 'on', value: true })).toMatchObject({ success: true });
    expect(wire.setServiceGroup).toHaveBeenCalledWith('GROUP-01', 'on', true);
  });

  it('sends nothing for a link that can only view', async () => {
    openShare(entity({ role: 'view' }), payload(), wire);
    await expect(shareRelay('characteristic.set', { accessoryId: 'LAMP-01', characteristicType: 'power_state', value: true })).rejects.toThrow('View-only');
    await expect(shareRelay('serviceGroup.set', { groupId: 'GROUP-01', characteristicType: 'on', value: true })).rejects.toThrow('View-only');
    expect(wire.setCharacteristic).not.toHaveBeenCalled();
    expect(wire.setServiceGroup).not.toHaveBeenCalled();
  });

  it('refuses what a relay would do for an account and a link has no right to', async () => {
    for (const action of ['scene.execute', 'automation.create', 'automation.delete', 'state.set', 'made.up']) {
      await expect(shareRelay(action, {})).rejects.toThrow(SHARE_ONLY);
    }
    expect(await shareRelay('scenes.list', {})).toEqual({ scenes: [] });
    expect(await shareRelay('automations.list', {})).toEqual({ automations: [] });
  });

  it("passes on what the share's socket heard, in the ids the dashboard was given", async () => {
    const heard = vi.fn();
    const stop = onShareBroadcast(heard);
    // The socket names the accessory in whatever case the server holds it.
    shareBroadcast({ type: 'characteristic_update', accessoryId: 'lamp-01', characteristicType: 'power_state', value: true });
    expect(heard).toHaveBeenCalledWith({ type: 'characteristic_update', accessoryId: 'LAMP-01', homeId: HOME, characteristicType: 'power_state', value: true });
    // Kept, so the next read agrees with it.
    expect(await power()).toBe('true');

    shareBroadcast({ type: 'service_group_update', groupId: 'group-01', characteristicType: 'on', value: false, affectedCount: 1 });
    expect(heard).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'service_group_update', groupId: 'GROUP-01', homeId: HOME }));

    shareBroadcast({ type: 'reachability_update', accessoryId: 'LAMP-01', isReachable: false });
    expect(currentShare()!.accessories[0].isReachable).toBe(false);
    stop();
  });

  it('drops an update about something the link does not grant', () => {
    const heard = vi.fn();
    const stop = onShareBroadcast(heard);
    shareBroadcast({ type: 'characteristic_update', accessoryId: 'someone-elses', characteristicType: 'power_state', value: true });
    shareBroadcast({ type: 'reachability_update', accessoryId: 'someone-elses', isReachable: false });
    shareBroadcast({ type: 'service_group_update', groupId: 'someone-elses', characteristicType: 'on', value: true });
    expect(heard).not.toHaveBeenCalled();
    stop();
  });

  it("serves the owner's layouts, and keeps what the dashboard writes back for this visit only", () => {
    const read = (entityType: string, entityId: string) =>
      (shareGraphQL('GetStoredEntityLayout', { entityType, entityId }) as { storedEntityLayout: { layoutJson: string } | null }).storedEntityLayout;
    expect(JSON.parse(read('home', HOME.toLowerCase())!.layoutJson).roomOrder).toEqual([ROOM]);
    expect(JSON.parse(read('room', ROOM)!.layoutJson)).toEqual({ itemOrder: ['LAMP-01'] });
    expect(read('room', 'no-such-room')).toBeNull();

    const written = shareGraphQL('UpdateStoredEntityLayout', { entityType: 'room', entityId: ROOM.toLowerCase(), layoutJson: '{"itemOrder":[]}' }) as { updateStoredEntityLayout: { success: boolean } };
    expect(written.updateStoredEntityLayout.success).toBe(true);
    expect(JSON.parse(read('room', ROOM)!.layoutJson)).toEqual({ itemOrder: [] });
    // Nothing of it reached the server: the layout is the owner's.
    expect(wire.readAccessories).not.toHaveBeenCalled();
    expect(wire.setCharacteristic).not.toHaveBeenCalled();

    // A fresh opening starts from the owner's again.
    openShare(entity(), payload(), wire);
    expect(JSON.parse(read('room', ROOM)!.layoutJson)).toEqual({ itemOrder: ['LAMP-01'] });
  });

  it('is a guest with nothing to set up, sell to or administer', () => {
    const me = (shareGraphQL('GetMe') as { me: Loose }).me;
    expect(me).toMatchObject({ email: '', isAdmin: false, stagingAccess: false });
    const settings = JSON.parse((shareGraphQL('GetSettings') as { settings: { data: string } }).settings.data);
    expect(settings).toMatchObject({ onboardingCompleted: true, tutorialCompleted: true, homeOrder: [HOME] });
    expect(shareGraphQL('GetAccount')).toMatchObject({ account: { smartDealsEnabled: false, adsenseAdsEnabled: false } });
    expect(shareGraphQL('GetCollections')).toEqual({ collections: [] });
    expect(shareGraphQL('VirtualAccessories')).toEqual({ virtualAccessories: [] });
  });

  it("asks the server for a whole home's automations, through the share", async () => {
    expect(sharesAutomations()).toBe(true);
    expect(await shareGraphQL('GetAutomations', { homeId: HOME })).toEqual({ automations: [AUTOMATION] });
    expect(await shareGraphQL('HcAutomations', { homeId: HOME })).toEqual({ hcAutomations: [HC_ROW] });
    expect(wire.readAutomations).toHaveBeenCalledTimes(1);
    expect(wire.readHcAutomations).toHaveBeenCalledTimes(1);
  });

  it('gives a narrower link no automations, and does not ask', async () => {
    for (const kind of ['room', 'room_group', 'accessory', 'accessory_group', 'collection', 'collection_group']) {
      openShare(entity({ entityType: kind, entityId: 'x1', data: null }), payload(), wire);
      expect(sharesAutomations()).toBe(false);
      expect(await shareGraphQL('GetAutomations', { homeId: HOME })).toEqual({ automations: [] });
      expect(await shareGraphQL('HcAutomations', { homeId: HOME })).toEqual({ hcAutomations: [] });
    }
    expect(wire.readAutomations).not.toHaveBeenCalled();
    expect(wire.readHcAutomations).not.toHaveBeenCalled();
  });

  it('has no answer for anything else, so a change is refused rather than faked', () => {
    expect(shareGraphQL('CreateEntityAccess', {})).toBeUndefined();
    expect(shareGraphQL('DeleteCollection', {})).toBeUndefined();
    expect(shareGraphQL(null)).toBeUndefined();
  });
});

describe('the operations a share sends to the server', () => {
  function names(module: Record<string, unknown>): string[] {
    const found: string[] = [];
    for (const value of Object.values(module)) {
      const document = value as DocumentNode;
      if (!document || document.kind !== 'Document') continue;
      for (const definition of document.definitions) {
        if (definition.kind === 'OperationDefinition' && definition.name) found.push(definition.name.value);
      }
    }
    return found;
  }

  // The server decides what a hash may do: it names those fields `publicEntity…`.
  // Everything else is an account's, and the share answers or refuses it itself.
  it('are exactly the ones the server made public', () => {
    const selectsOnlyPublicFields = (document: DocumentNode) => document.definitions.every((definition) =>
      definition.kind !== 'OperationDefinition' || definition.selectionSet.selections.every((selection) =>
        selection.kind === 'Field' && selection.name.value.startsWith('publicEntity')));
    const publicByField = new Set<string>();
    for (const module of [queries, mutations] as Record<string, unknown>[]) {
      for (const value of Object.values(module)) {
        const document = value as DocumentNode;
        if (!document || document.kind !== 'Document' || !selectsOnlyPublicFields(document)) continue;
        for (const definition of document.definitions) {
          if (definition.kind === 'OperationDefinition' && definition.name) publicByField.add(definition.name.value);
        }
      }
    }
    expect([...PUBLIC_OPERATIONS].sort()).toEqual([...publicByField].sort());
    for (const name of PUBLIC_OPERATIONS) expect(names(queries).concat(names(mutations))).toContain(name);
  });
});
