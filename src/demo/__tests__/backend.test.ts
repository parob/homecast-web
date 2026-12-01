import { describe, it, expect, vi } from 'vitest';
import { demoGraphQL, demoRelay, demoSetCharacteristic, onDemoBroadcast } from '../backend';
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
