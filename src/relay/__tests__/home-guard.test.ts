import { beforeEach, describe, expect, it, vi } from 'vitest';

const FLAT = 'AAAAAAAA-0000-4000-8000-000000000001';
const HOUSE = 'BBBBBBBB-0000-4000-8000-000000000002';

const bridge = vi.hoisted(() => ({
  listAccessories: vi.fn(), listScenes: vi.fn(), listServiceGroups: vi.fn(), listAutomations: vi.fn(),
  setCharacteristic: vi.fn(), setCharacteristics: vi.fn(), executeScene: vi.fn(), deleteAutomation: vi.fn(),
}));
const engine = vi.hoisted(() => ({
  getVirtualAccessory: vi.fn(), getAutomation: vi.fn(),
}));
vi.mock('../../native/homekit-bridge', () => ({ HomeKit: bridge }));
vi.mock('../../automation', () => ({ getAutomationEngine: () => engine, notifyRelayWrite: vi.fn() }));

import { executeHomeKitAction } from '../local-handler';
import { assertInItsHome, forgetWhatHomesHold } from '../home-guard';

const holding = (flat: string, house: string) => async (asked: string | { homeId: string }) => {
  const homeId = typeof asked === 'string' ? asked : asked.homeId;
  return [{ id: homeId === FLAT ? flat : house }];
};

beforeEach(() => {
  vi.clearAllMocks();
  forgetWhatHomesHold();
  bridge.listAccessories.mockImplementation(holding('FLAT-LAMP', 'HOUSE-LOCK'));
  bridge.listScenes.mockImplementation(holding('FLAT-SCENE', 'HOUSE-SCENE'));
  bridge.listServiceGroups.mockImplementation(holding('FLAT-GROUP', 'HOUSE-GROUP'));
  bridge.listAutomations.mockImplementation(holding('FLAT-AUTO', 'HOUSE-AUTO'));
  bridge.setCharacteristic.mockResolvedValue({ success: true });
  engine.getVirtualAccessory.mockReturnValue(undefined);
  engine.getAutomation.mockReturnValue(undefined);
});

describe('a request from the cloud is held to the home it names', () => {
  it.each([
    ['characteristic.set', { accessoryId: 'HOUSE-LOCK' }, 'ACCESSORY_NOT_FOUND'],
    ['characteristics.set', { writes: [{ accessoryId: 'FLAT-LAMP' }, { accessoryId: 'HOUSE-LOCK' }] }, 'ACCESSORY_NOT_FOUND'],
    ['accessory.get', { accessoryId: 'HOUSE-LOCK' }, 'ACCESSORY_NOT_FOUND'],
    ['scene.execute', { sceneId: 'HOUSE-SCENE' }, 'SCENE_NOT_FOUND'],
    ['serviceGroup.set', { groupId: 'HOUSE-GROUP' }, 'ACCESSORY_NOT_FOUND'],
    ['automation.delete', { automationId: 'HOUSE-AUTO' }, 'INVALID_REQUEST'],
  ])('%s of something in another home is not found', async (action, payload, code) => {
    await expect(executeHomeKitAction(action, { homeId: FLAT, ...payload }, 'cloud')).rejects.toMatchObject({ code });
    expect(bridge.setCharacteristic).not.toHaveBeenCalled();
    expect(bridge.setCharacteristics).not.toHaveBeenCalled();
    expect(bridge.executeScene).not.toHaveBeenCalled();
    expect(bridge.deleteAutomation).not.toHaveBeenCalled();
  });

  it('lets through what is in it, however the ids are written', async () => {
    await executeHomeKitAction('characteristic.set',
      { homeId: FLAT.toLowerCase(), accessoryId: 'flat-lamp', characteristicType: 'power_state', value: true }, 'cloud');
    expect(bridge.setCharacteristic).toHaveBeenCalledOnce();
  });

  it('asks HomeKit once, and again only for something it has not seen', async () => {
    const set = (accessoryId: string) => assertInItsHome('characteristic.set', { homeId: FLAT, accessoryId });
    await Promise.all([set('FLAT-LAMP'), set('FLAT-LAMP')]);
    await set('FLAT-LAMP');
    expect(bridge.listAccessories).toHaveBeenCalledOnce();
    bridge.listAccessories.mockResolvedValue([{ id: 'FLAT-LAMP' }, { id: 'JUST-ADDED' }]);
    await set('JUST-ADDED');
    expect(bridge.listAccessories).toHaveBeenCalledTimes(2);
  });

  it("knows Homecast's own accessories and automations by the home they say", async () => {
    engine.getVirtualAccessory.mockImplementation((id: string) => (id === 'MODE' ? { homeId: HOUSE } : undefined));
    engine.getAutomation.mockImplementation((id: string) => (id === 'HC' ? { homeId: HOUSE.toLowerCase() } : undefined));
    await assertInItsHome('automation.virtual_operate', { homeId: HOUSE, accessoryId: 'MODE' });
    await assertInItsHome('automation.test', { homeId: HOUSE, automationId: 'HC' });
    await expect(assertInItsHome('automation.virtual_operate', { homeId: FLAT, accessoryId: 'MODE' })).rejects.toThrow();
    await expect(assertInItsHome('automation.test', { homeId: FLAT, automationId: 'HC' })).rejects.toThrow();
  });

  it("leaves this Mac's own requests, and those that name no home, alone", async () => {
    await executeHomeKitAction('characteristic.set', { homeId: FLAT, accessoryId: 'HOUSE-LOCK', characteristicType: 'x', value: 1 });
    await assertInItsHome('characteristic.set', { accessoryId: 'HOUSE-LOCK' });
    expect(bridge.listAccessories).not.toHaveBeenCalled();
  });
});
