import { describe, it, expect, vi } from 'vitest';
import { DEMO_ONLY, demoGraphQL, demoRelay, demoSetCharacteristic, onDemoBroadcast } from '../backend';
import { HOME_ID, MY_HOME_ACCESSORIES, SHARED_HOME_ID } from '../fixtures';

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
    expect(value('acc-lr-ceiling', 'brightness')).toBe('80');
    expect(demoRelay('characteristic.set', { accessoryId: 'acc-lr-ceiling', characteristicType: 'brightness', value: 25 })).toEqual({ success: true });
    expect(value('acc-lr-ceiling', 'brightness')).toBe('25');
    demoSetCharacteristic('acc-lr-ceiling', 'brightness', 80);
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
    expect(demoSetCharacteristic('acc-lr-ceiling', 'not_a_characteristic', 1)).toBe(false);
  });

  // Rob, 2026-12-06: "the demo website is showing too many scenes and other
  // accessories (it's too busy)", then "less scenes, less rooms, one room with
  // 4 accessories at least". The fixtures keep everything for the tests.
  it('is a calm home: three rooms, one of them with four things in it', () => {
    const rooms = (demoRelay('rooms.list', { homeId: HOME_ID }).rooms as { id: string; name: string }[]);
    expect(rooms.map((r) => r.name).sort()).toEqual(['Bedroom', 'Front Door', 'Living Room']);
    const living = rooms.find((r) => r.name === 'Living Room')!;
    const inLiving = listed().filter((a) => (a as unknown as { roomId: string }).roomId === living.id);
    expect(inLiving.length).toBeGreaterThanOrEqual(4);
    // No helpers and no group drawn in every room.
    expect(listed().some((a) => a.id.startsWith('helper-'))).toBe(false);
    expect(demoRelay('serviceGroups.list', { homeId: HOME_ID }).serviceGroups).toEqual([]);
    // Two of Apple Home's scenes, each with steps only for what is here.
    const scenes = demoRelay('scenes.list', { homeId: HOME_ID }).scenes as { name: string; actions: { accessoryId: string }[] }[];
    expect(scenes.map((s) => s.name)).toEqual(['Good Morning', 'Good Night']);
    const here = new Set(listed().map((a) => a.id));
    for (const scene of scenes) for (const action of scene.actions) expect(here.has(action.accessoryId)).toBe(true);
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
    expect(ask('GetCachedHomes', {}).cachedHomes).toContainEqual(expect.objectContaining({ id: HOME_ID, mqttEnabled: true }));
    expect(ask('GetHomeMqttStatus', { homeId: HOME_ID }).homeMqttStatus).toMatchObject({ enabled: true, brokerConnected: true });
    ask('AddHomeMqttBroker', { homeId: HOME_ID, name: 'Mine', host: 'broker.example.com', password: 'secret' });
    const [broker] = ask('GetHomeMqttBrokers', { homeId: HOME_ID }).homeMqttBrokers;
    expect(broker).toMatchObject({ name: 'Mine', host: 'broker.example.com' });
    expect(broker).not.toHaveProperty('password');
  });
});

describe('Apple Home on the demo home', () => {
  const ask = (name: string, variables: Record<string, unknown> = {}) => demoGraphQL(name, variables) as Record<string, any>;

  it('shows the demo home connected, with tiles drawn from accessories it really has', () => {
    const shown = ask('GetAppleHome', { homeId: HOME_ID }).appleHome;
    expect(shown).toMatchObject({ available: true, state: 'connected', canManage: true, setupCode: null });
    const tiles = ask('Tiles', { homeId: HOME_ID }).tiles.map((row: { dataJson: string }) => JSON.parse(row.dataJson));
    expect(tiles.length).toBeGreaterThan(0);
    const accessories = new Set(MY_HOME_ACCESSORIES.map((accessory) => accessory.id));
    for (const tile of tiles) {
      expect(tile.appleHome).toBe(true);
      for (const id of [tile.accessoryId, ...(tile.accessoryIds ?? [])].filter(Boolean)) {
        expect(accessories.has(id)).toBe(true);
      }
    }
  });

  it('lets a visitor switch a tile off and on, and make and delete one', () => {
    const [first] = ask('Tiles', { homeId: HOME_ID }).tiles;
    const definition = JSON.parse(first.dataJson);
    ask('SaveTile', { homeId: HOME_ID, tileId: first.entityId, data: JSON.stringify({ ...definition, appleHome: false }) });
    const after = ask('Tiles', { homeId: HOME_ID }).tiles.find((row: { entityId: string }) => row.entityId === first.entityId);
    expect(JSON.parse(after.dataJson).appleHome).toBe(false);

    const made = ask('SaveTile', { homeId: HOME_ID, data: JSON.stringify({ name: 'Mine', kind: 'list', accessoryIds: [] }) }).saveTile;
    expect(ask('Tiles', { homeId: HOME_ID }).tiles.some((row: { entityId: string }) => row.entityId === made.entityId)).toBe(true);
    expect(ask('DeleteTile', { tileId: made.entityId }).deleteTile).toBe(true);
  });

  it('refuses to add or remove the connection itself, and offers nothing for a home shared with the visitor', () => {
    expect(demoGraphQL('BeginAppleHome', { homeId: HOME_ID })).toBeUndefined();
    expect(demoGraphQL('RemoveAppleHome', { homeId: HOME_ID })).toBeUndefined();
    expect(ask('GetAppleHome', { homeId: SHARED_HOME_ID }).appleHome.available).toBe(false);
  });
});

describe('accessories that take their time', () => {
  /** What the app hears about one accessory, in order. */
  const reports = (accessoryId: string) => {
    const heard: Array<[string, unknown]> = [];
    const stop = onDemoBroadcast((message) => {
      if (message.type === 'characteristic_update' && message.accessoryId === accessoryId) {
        heard.push([message.characteristicType as string, message.value]);
      }
    });
    return { heard, stop };
  };

  it('moves a blind to its target a report at a time, as a real one goes', () => {
    vi.useFakeTimers();
    try {
      // These blinds count how far down they are: 60 is 60% closed, 100 is shut.
      const { heard, stop } = reports('acc-br-blinds');
      demoRelay('characteristic.set', { accessoryId: 'acc-br-blinds', characteristicType: 'target_position', value: 100 });
      // The order is in; the motor has not turned.
      expect(heard).toEqual([['target_position', 100]]);
      expect(value('acc-br-blinds', 'current_position')).toBe('60');

      vi.advanceTimersByTime(700);
      // Which way first, then where it has got to.
      expect(heard.slice(1)).toEqual([['position_state', 1], ['current_position', 70]]);

      vi.advanceTimersByTime(5000);
      expect(value('acc-br-blinds', 'current_position')).toBe('100');
      expect(value('acc-br-blinds', 'position_state')).toBe('2');
      // Every position on the way was reported, and Stopped came last.
      expect(heard.filter(([type]) => type === 'current_position').map(([, v]) => v)).toEqual([70, 80, 90, 100]);
      expect(heard[heard.length - 1]).toEqual(['position_state', 2]);
      stop();

      // Back where the fixtures have it, for the cases after this one.
      demoRelay('characteristic.set', { accessoryId: 'acc-br-blinds', characteristicType: 'target_position', value: 60 });
      vi.advanceTimersByTime(10_000);
      expect(value('acc-br-blinds', 'current_position')).toBe('60');
    } finally {
      vi.useRealTimers();
    }
  });

  it('runs a scene without telling the app what it set — only what the blind then does', () => {
    vi.useFakeTimers();
    try {
      const { heard, stop } = reports('acc-br-blinds');
      // Good Morning opens the blinds: 0 on a blind that counts how far down it is.
      demoGraphQL('ExecuteScene', { sceneId: 'scene-morning' });
      // HomeKit fires no observer for a write the relay itself made.
      expect(heard).toEqual([]);
      expect(value('acc-br-blinds', 'target_position')).toBe('0');

      vi.advanceTimersByTime(10_000);
      expect(heard.some(([type]) => type === 'target_position')).toBe(false);
      expect(heard[0]).toEqual(['position_state', 0]);
      expect(value('acc-br-blinds', 'current_position')).toBe('0');
      stop();

      demoRelay('characteristic.set', { accessoryId: 'acc-br-blinds', characteristicType: 'target_position', value: 60 });
      vi.advanceTimersByTime(10_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('throws a lock\'s bolt a moment after it is told to', () => {
    vi.useFakeTimers();
    try {
      demoRelay('characteristic.set', { accessoryId: 'acc-fd-lock', characteristicType: 'lock_target_state', value: 0 });
      expect(value('acc-fd-lock', 'lock_current_state')).toBe('1');
      vi.advanceTimersByTime(1000);
      expect(value('acc-fd-lock', 'lock_current_state')).toBe('0');

      demoRelay('characteristic.set', { accessoryId: 'acc-fd-lock', characteristicType: 'lock_target_state', value: 1 });
      vi.advanceTimersByTime(1000);
      expect(value('acc-fd-lock', 'lock_current_state')).toBe('1');
    } finally {
      vi.useRealTimers();
    }
  });

  it('gives every scene a count its list of steps bears out', () => {
    // A count the list falls short of reads as a relay too old to say what the
    // scene sets, and the sheet then says exactly that.
    const scenes = demoRelay('scenes.list', { homeId: HOME_ID }).scenes as Array<{ actionCount: number; actions: unknown[] }>;
    expect(scenes.length).toBeGreaterThan(0);
    for (const scene of scenes) expect(scene.actionCount).toBe(scene.actions.length);
  });
});
