import { describe, it, expect, vi } from 'vitest';
import { DEMO_ONLY, demoGraphQL, demoRelay, demoSetCharacteristic, onDemoBroadcast } from '../backend';
import { HOME_ID, MY_HOME_ACCESSORIES, SERVICE_GROUPS, SHARED_HOME_ID } from '../fixtures';

interface Listed { id: string; services: { characteristics: { characteristicType: string; value: string | null }[] }[] }
const listed = (homeId = HOME_ID) => (demoRelay('accessories.list', { homeId }).accessories as Listed[]);
const value = (accessoryId: string, type: string, homeId = HOME_ID) =>
  listed(homeId).find((a) => a.id === accessoryId)!.services.flatMap((s) => s.characteristics).find((c) => c.characteristicType === type)!.value;

describe('the demo sandbox', () => {
  it('lists the fixture household, each home reachable and served', () => {
    const homes = demoRelay('homes.list', {}).homes as { id: string; serving: { state: string }; relayConnected: boolean }[];
    expect(homes.map((h) => h.id)).toEqual([HOME_ID, SHARED_HOME_ID]);
    for (const home of homes) {
      expect(home.serving.state).toBe('served');
      expect(home.relayConnected).toBe(true);
    }
  });

  it('remembers a write, so the next read agrees with what was just done', () => {
    expect(value('acc-br-fan', 'rotation_speed')).toBe('50');
    expect(demoRelay('characteristic.set', { accessoryId: 'acc-br-fan', characteristicType: 'rotation_speed', value: 25 })).toEqual({ success: true });
    expect(value('acc-br-fan', 'rotation_speed')).toBe('25');
    demoSetCharacteristic('acc-br-fan', 'rotation_speed', 50);
  });

  it('never changes the fixtures themselves', () => {
    const fixture = () => MY_HOME_ACCESSORIES.find((a) => a.id === 'acc-br-light')!.services[0].characteristics.find((c) => c.characteristicType === 'power_state')!.value;
    const before = fixture();
    demoSetCharacteristic('acc-br-light', 'power_state', before !== 'true');
    expect(fixture()).toBe(before);
    demoSetCharacteristic('acc-br-light', 'power_state', before === 'true');
  });

  it('tells listeners about a change, as a relay broadcasts it', () => {
    const heard = vi.fn();
    const stop = onDemoBroadcast(heard);
    demoSetCharacteristic('ACC-FD-LOCK', 'lock_target_state', 0); // ids match whatever their case
    expect(heard).toHaveBeenCalledWith({ type: 'characteristic_update', accessoryId: 'acc-fd-lock', homeId: HOME_ID, characteristicType: 'lock_target_state', value: 0 });
    stop();
    demoSetCharacteristic('acc-fd-lock', 'lock_target_state', 1);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('refuses a write to something that is not there', () => {
    expect(demoRelay('characteristic.set', { accessoryId: 'nope', characteristicType: 'power_state', value: true })).toEqual({ success: false });
    expect(demoSetCharacteristic('acc-br-fan', 'not_a_characteristic', 1)).toBe(false);
  });

  it('sets every member of a group, and says the group was set', () => {
    const group = SERVICE_GROUPS[0];
    const heard = vi.fn();
    const stop = onDemoBroadcast(heard);
    const answer = demoRelay('serviceGroup.set', { homeId: HOME_ID, groupId: group.id.toUpperCase(), characteristicType: 'power_state', value: false });
    expect(answer).toEqual({ success: true, affectedCount: group.accessoryIds.length });
    for (const id of group.accessoryIds) expect(value(id, 'power_state')).toBe('false');
    expect(heard.mock.calls.map(([m]) => m.type).filter((t: string) => t === 'service_group_update')).toHaveLength(1);
    stop();
    demoRelay('serviceGroup.set', { groupId: group.id, characteristicType: 'power_state', value: true });
  });

  it('answers the account as a paying one with nothing to sell it', () => {
    const { account } = demoGraphQL('GetAccount') as { account: Record<string, unknown> };
    expect(account.accountType).toBe('standard');
    expect(account.adsenseAdsEnabled).toBe(false);
  });

  it('echoes saved settings back and keeps them', () => {
    const saved = JSON.stringify({ onboardingCompleted: true, tutorialCompleted: true, theme: 'light' });
    expect(demoGraphQL('UpdateSettings', { data: saved })).toEqual({ updateSettings: { success: true, settings: { data: saved } } });
    expect(demoGraphQL('GetSettings')).toEqual({ settings: { data: saved } });
  });

  it('is called Demo Home, so it is plain that it is nobody\'s', () => {
    const homes = demoRelay('homes.list', {}).homes as { id: string; name: string }[];
    expect(homes.find((h) => h.id === HOME_ID)!.name).toBe('Demo Home');
    const { cachedHomes } = demoGraphQL('GetCachedHomes') as { cachedHomes: { id: string; name: string }[] };
    expect(cachedHomes.find((h) => h.id === HOME_ID)!.name).toBe('Demo Home');
  });

  it('has Analytics on, with a history for what its accessories record', () => {
    const { historyStorageStats } = demoGraphQL('GetHistoryStorageStats', { homeId: HOME_ID }) as { historyStorageStats: { enabled: boolean; seriesCount: number } };
    expect(historyStorageStats.enabled).toBe(true);
    const { historySeries } = demoGraphQL('GetHistorySeries', { homeId: HOME_ID }) as { historySeries: { accessoryId: string; characteristicType: string }[] };
    expect(historySeries.length).toBeGreaterThan(5);
    expect(historyStorageStats.seriesCount).toBe(historySeries.length);

    const now = Date.now();
    const { history } = demoGraphQL('GetHistory', { homeId: HOME_ID, series: historySeries.slice(0, 2), fromTs: now - 86_400_000, toTs: now, maxPoints: 200 }) as { history: { accessoryId: string }[] };
    expect(history.map((h) => h.accessoryId)).toEqual(historySeries.slice(0, 2).map((s) => s.accessoryId));
  });

  it('has no answer for an operation it does not know, rather than a wrong one', () => {
    expect(demoGraphQL('SomethingNew')).toBeUndefined();
  });
});

describe('what a visitor makes on the demo', () => {
  const ask = (name: string, variables: Record<string, unknown> = {}) => demoGraphQL(name, variables) as Record<string, any>;

  it('keeps a collection it is asked to make, change and remove', () => {
    const made = ask('CreateCollection', { name: 'Evening' }).createCollection;
    expect(ask('GetCollections').collections.map((c: { name: string }) => c.name)).toContain('Evening');

    const payload = JSON.stringify({ groups: [], items: [{ home_id: HOME_ID, accessory_id: 'acc-lr-lamp' }] });
    const changed = ask('UpdateCollection', { collectionId: made.id, payload }).updateCollection;
    expect(JSON.parse(changed.payload).items).toHaveLength(1);
    // The name is kept beside what the collection holds, whichever of the two is sent.
    expect(changed.name).toBe('Evening');
    expect(ask('UpdateCollection', { collectionId: made.id, name: 'Night' }).updateCollection.name).toBe('Night');
    expect(JSON.parse(ask('GetCollections').collections.find((c: { id: string }) => c.id === made.id).payload).items).toHaveLength(1);

    expect(ask('DeleteCollection', { collectionId: made.id }).deleteCollection).toBe(true);
    expect(ask('GetCollections').collections.map((c: { id: string }) => c.id)).not.toContain(made.id);
  });

  it('remembers a layout, on the row it belongs to', () => {
    const layoutJson = JSON.stringify({ background: { type: 'preset', presetId: 'nature-forest' } });
    expect(ask('UpdateStoredEntityLayout', { entityType: 'room', entityId: 'room-x', layoutJson }).updateStoredEntityLayout.success).toBe(true);
    expect(ask('GetStoredEntityLayout', { entityType: 'room', entityId: 'room-x' }).storedEntityLayout.layoutJson).toBe(layoutJson);

    // A collection carries its own layout, so there is one row for it and not two.
    ask('UpdateStoredEntityLayout', { entityType: 'collection', entityId: 'col-bedtime', layoutJson });
    const stored = ask('GetStoredEntities', { entityType: 'collection' }).storedEntities.filter((row: { entityId: string }) => row.entityId === 'col-bedtime');
    expect(stored).toHaveLength(1);
    expect(stored[0].layoutJson).toBe(layoutJson);
  });

  it('saves an automation where the list will find it, with a version to go back to', () => {
    const data = JSON.stringify({ name: 'Porch at dusk', enabled: true, triggers: [], actions: [] });
    const saved = ask('SaveHcAutomation', { homeId: HOME_ID, data }).saveHcAutomation;
    const list = () => ask('HcAutomations', { homeId: HOME_ID }).hcAutomations.map((row: { dataJson: string }) => JSON.parse(row.dataJson).name);
    expect(list()).toContain('Porch at dusk');
    expect(JSON.parse(saved.dataJson).id).toBe(saved.entityId);

    ask('SaveHcAutomation', { homeId: HOME_ID, automationId: saved.entityId, data: JSON.stringify({ name: 'Porch at night' }) });
    expect(list()).toContain('Porch at night');
    expect(list()).not.toContain('Porch at dusk');
    const versions = ask('GetAutomationVersions', { automationId: saved.entityId }).automationVersions;
    expect(versions).toHaveLength(2);
    ask('RestoreAutomationVersion', { homeId: HOME_ID, versionId: versions[1].id });
    expect(list()).toContain('Porch at dusk');

    expect(ask('DeleteHcAutomation', { automationId: saved.entityId }).deleteHcAutomation).toBe(true);
    expect(list()).not.toContain('Porch at dusk');
  });

  it('shows a new virtual accessory as a tile, and takes it away with it', () => {
    const data = JSON.stringify({ name: 'Movie Night', type: 'input_boolean' });
    const saved = ask('SaveVirtualAccessory', { homeId: HOME_ID, data }).saveVirtualAccessory;
    const tiles = () => listed().map((accessory) => accessory.id);
    expect(tiles()).toContain(saved.entityId);
    ask('DeleteVirtualAccessory', { accessoryId: saved.entityId });
    expect(tiles()).not.toContain(saved.entityId);
  });

  it('counts a share that was just made, and stops counting it once removed', () => {
    const before = ask('GetSharingInfo', { entityType: 'room', entityId: 'room-kitchen' }).sharingInfo;
    expect(before).toMatchObject({ isShared: false, shareUrl: null });
    const { access } = ask('CreateEntityAccess', { entityType: 'room', entityId: 'room-kitchen', accessType: 'public', role: 'view' }).createEntityAccess;
    expect(ask('GetSharingInfo', { entityType: 'room', entityId: 'room-kitchen' }).sharingInfo).toMatchObject({ isShared: true, hasPublic: true, publicRole: 'view' });
    ask('DeleteEntityAccess', { accessId: access.id });
    expect(ask('GetSharingInfo', { entityType: 'room', entityId: 'room-kitchen' }).sharingInfo.isShared).toBe(false);
  });

  it('gives out a token that is plainly not a real one', () => {
    const made = ask('CreateAccessToken', { name: 'Script', homePermissions: '{}' }).createAccessToken;
    expect(made.success).toBe(true);
    expect(made.rawToken).toMatch(/^hc_demo_/);
    expect(ask('RevokeAccessToken', { tokenId: made.token.id }).revokeAccessToken.success).toBe(true);
  });

  it('refuses what needs a real account, and says why', () => {
    expect(ask('ChangeMyPassword', { currentPassword: 'a', newPassword: 'b' }).changeMyPassword).toMatchObject({ success: false, message: DEMO_ONLY });
    expect(ask('DeleteMyAccount', { password: 'a' }).deleteMyAccount.success).toBe(false);
    expect(ask('CreateCheckoutSession').createCheckoutSession).toMatchObject({ url: null, error: DEMO_ONLY });
    expect(ask('CreatePortalSession').createPortalSession).toMatchObject({ url: null, error: DEMO_ONLY });
  });

  it('says a webhook test went nowhere, because it did', () => {
    expect(ask('TestWebhook', { webhookId: 'webhook-1' }).testWebhook.success).toBe(false);
  });

  it('follows a home\'s switches', () => {
    expect(ask('GetHistoryStorageStats', { homeId: HOME_ID }).historyStorageStats.enabled).toBe(true);
    ask('SetHomeHistoryEnabled', { homeId: HOME_ID, enabled: false });
    expect(ask('GetHistoryStorageStats', { homeId: HOME_ID }).historyStorageStats.enabled).toBe(false);
    ask('SetHomeHistoryEnabled', { homeId: HOME_ID, enabled: true });

    ask('SetHomeMqttEnabled', { homeId: HOME_ID, enabled: true });
    expect(ask('GetHomeMqttStatus', { homeId: HOME_ID }).homeMqttStatus).toMatchObject({ enabled: true, brokerConnected: true });
    ask('AddHomeMqttBroker', { homeId: HOME_ID, name: 'Mine', host: 'broker.example.com', password: 'secret' });
    const [broker] = ask('GetHomeMqttBrokers', { homeId: HOME_ID }).homeMqttBrokers;
    expect(broker).toMatchObject({ name: 'Mine', host: 'broker.example.com' });
    expect(broker).not.toHaveProperty('password');
  });
});
