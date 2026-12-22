/**
 * Homecast-engine automation MCP tool tests.
 *
 * The sibling suite `automations.test.ts` covers HomeKit's automation API.
 * This one covers the Homecast engine — the capabilities HomeKit does not have
 * (numeric thresholds, stored state via virtual accessories, condition trees)
 * and the compile step from the flat MCP grammar to `Automation` JSON.
 *
 * The Cloud Edition has a mirror suite (test_homes_hc_automations.py) using the
 * same fixture data — keep the two in sync.
 */

import { vi, describe, it, expect, beforeEach } from 'vitest';

const HOME_ID = '11111111-1111-1111-1111-111111111111';
const AIRCON_ID = '22222222-2222-2222-2222-222222222222';
const SENSOR_ID = '33333333-3333-3333-3333-333333333333';
const VIRTUAL_ID = '44444444-4444-4444-4444-444444444444';

const executeHomeKitAction = vi.fn(async (action: string, _payload?: unknown) => {
  if (action === 'homes.list') {
    return { homes: [{ id: HOME_ID, name: 'George Street' }] };
  }
  if (action === 'accessories.list') {
    return {
      accessories: [
        { id: AIRCON_ID, name: 'Bedroom 1 Air Conditioner', roomId: 'r1', roomName: 'Bedroom 1' },
        { id: SENSOR_ID, name: 'Bedroom 1 Underfloor Heating', roomId: 'r1', roomName: 'Bedroom 1' },
      ],
    };
  }
  if (action === 'scenes.list') {
    return { scenes: [{ id: 'scene-1', name: 'Good Night' }] };
  }
  if (action === 'rooms.list') {
    return {
      rooms: [
        { id: 'r1', name: 'Bedroom 1' },
        { id: 'r2', name: 'Bedroom 1 Ensuite' },
        { id: 'r3', name: 'Kitchen' },
      ],
    };
  }
  return {};
});

// In-memory stand-in for IndexedDB.
const automationRows: { id: string; homeId: string; data: string }[] = [];
const virtualRows: { id: string; homeId: string; data: string }[] = [];

vi.mock('@/relay/local-handler', () => ({
  executeHomeKitAction: (action: string, payload?: unknown) => executeHomeKitAction(action, payload),
}));

// Same reason as automations.test.ts: connection.ts pulls in websocket.ts,
// which reaches through lib/config to `window`, and these run in node.
vi.mock('@/server/connection', () => ({
  communityRequest: vi.fn().mockResolvedValue(null),
  serverConnection: { emitBroadcast: vi.fn() },
}));

vi.mock('@/server/local-auth', () => ({
  verifyToken: vi.fn().mockResolvedValue(null),
  verifyTokenFull: vi.fn().mockResolvedValue(null),
  generateCustomToken: vi.fn().mockResolvedValue('mock-token'),
}));

vi.mock('@/server/local-db', () => ({
  getHcAutomations: vi.fn(async (homeId?: string) =>
    automationRows.filter((r) => !homeId || r.homeId === homeId)),
  saveHcAutomation: vi.fn(async (homeId: string, id: string | null, data: string) => {
    const row = { id: id ?? 'generated', homeId, data };
    const existing = automationRows.findIndex((r) => r.id === row.id);
    if (existing >= 0) automationRows[existing] = row;
    else automationRows.push(row);
    return row;
  }),
  deleteHcAutomation: vi.fn(async (id: string) => {
    const i = automationRows.findIndex((r) => r.id === id);
    if (i >= 0) automationRows.splice(i, 1);
    return true;
  }),
  getVirtualAccessories: vi.fn(async (homeId?: string) =>
    virtualRows.filter((r) => !homeId || r.homeId === homeId)),
  saveVirtualAccessory: vi.fn(async (homeId: string, id: string | null, data: string) => {
    const row = { id: id ?? 'generated', homeId, data };
    const existing = virtualRows.findIndex((r) => r.id === row.id);
    if (existing >= 0) virtualRows[existing] = row;
    else virtualRows.push(row);
    return row;
  }),
  deleteVirtualAccessory: vi.fn(async (id: string) => {
    const i = virtualRows.findIndex((r) => r.id === id);
    if (i >= 0) virtualRows.splice(i, 1);
    return true;
  }),
  getSetting: vi.fn().mockResolvedValue(null),
}));

vi.mock('@/server/community-automation', () => ({
  reloadCommunityAutomations: vi.fn().mockResolvedValue(undefined),
  reloadCommunityVirtualAccessories: vi.fn().mockResolvedValue(undefined),
}));

import {
  handleCreateHcAutomation,
  handleUpdateHcAutomation,
  handleDeleteHcAutomation,
  handleGetHcAutomations,
  handleCreateVirtualAccessory,
  handleUpdateVirtualAccessory,
  handleDeleteVirtualAccessory,
  matchRoom,
} from '@/server/local-hc-automations';

/** The stored Automation JSON for the single automation we just created. */
function storedAutomation(): any {
  return JSON.parse(automationRows[automationRows.length - 1].data);
}

function seedVirtual(name: string, type: string, extra: Record<string, unknown> = {}): string {
  virtualRows.push({
    id: VIRTUAL_ID,
    homeId: HOME_ID,
    data: JSON.stringify({ id: VIRTUAL_ID, name, homeId: HOME_ID, type, ...extra }),
  });
  return VIRTUAL_ID;
}

beforeEach(() => {
  automationRows.length = 0;
  virtualRows.length = 0;
  executeHomeKitAction.mockClear();
});

describe('numeric thresholds — the capability HomeKit does not have', () => {
  it('compiles above into a numeric_state trigger', async () => {
    await handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Bedroom 1 dry cycle',
      triggers: [{
        type: 'numeric',
        accessory: 'bedroom_1_underfloor_heating_3333',
        characteristic: 'relative_humidity',
        above: 65,
      }],
      actions: [{ type: 'device', accessory: 'bedroom_1_air_conditioner_2222', active: true }],
    });

    const trigger = storedAutomation().triggers[0];
    expect(trigger.type).toBe('numeric_state');
    expect(trigger.above).toBe(65);
    expect(trigger.accessoryId).toBe(SENSOR_ID);
    expect(trigger.characteristicType).toBe('relative_humidity');
  });

  it('rejects a numeric trigger with neither above nor below', async () => {
    await expect(handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Bad',
      triggers: [{ type: 'numeric', accessory: 'bedroom_1_underfloor_heating_3333', characteristic: 'relative_humidity' }],
      actions: [{ type: 'device', accessory: 'bedroom_1_air_conditioner_2222', active: true }],
    })).rejects.toThrow(/above.*below/i);
  });

  it('accepts a "for" duration as bare seconds or as a unit object', async () => {
    await handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Held humidity',
      triggers: [
        { type: 'numeric', accessory: 'bedroom_1_underfloor_heating_3333', characteristic: 'relative_humidity', above: 65, for: 600 },
        { type: 'numeric', accessory: 'bedroom_1_underfloor_heating_3333', characteristic: 'relative_humidity', below: 60, for: { minutes: 10 } },
      ],
      actions: [{ type: 'device', accessory: 'bedroom_1_air_conditioner_2222', active: true }],
    });

    const [held, released] = storedAutomation().triggers;
    expect(held.for).toEqual({ seconds: 600 });
    expect(released.for).toEqual({ minutes: 10 });
  });
});

describe('virtual accessories — the stored state HomeKit has nowhere to put', () => {
  it('creates a mode accessory with its options and defaults to the first', async () => {
    const result = await handleCreateVirtualAccessory({
      home: 'george_street_1111',
      name: 'Bedroom 1 Dry Cycle',
      type: 'mode',
      options: ['Idle', 'Running', 'Cancelled'],
    });

    const def = JSON.parse(virtualRows[0].data);
    expect(def.type).toBe('input_select');
    expect(def.options).toEqual(['Idle', 'Running', 'Cancelled']);
    expect(def.initialValue).toBe('Idle');
    expect(result.virtual_accessory.type).toBe('mode');
    expect(result.virtual_accessory.slug).toMatch(/^bedroom_1_dry_cycle_/);
  });

  it('watches the characteristic the virtual actually carries, not the one asked for', async () => {
    // A caller cannot know a mode emits virtual_mode, so it guesses — "value"
    // was the guess in the field, and it validated, stored, and could never
    // fire. The runtime cap it was guarding therefore did not exist.
    await handleCreateVirtualAccessory({
      home: 'george_street_1111', name: 'Bedroom 1 Dry Cycle', type: 'mode',
      options: ['Idle', 'Running'],
    });
    const created = await handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Runtime cap',
      triggers: [{
        type: 'device', characteristic: 'value',
        virtual: 'bedroom_1_dry_cycle', to: 'Running', for: { minutes: 120 },
      }],
      actions: [{ type: 'virtual', virtual: 'bedroom_1_dry_cycle', operation: 'set', value: 'Idle' }],
    });
    const stored = JSON.parse(automationRows.find(r => r.id === created.automation.id)!.data);
    expect(stored.triggers[0].characteristicType).toBe('virtual_mode');
    expect(stored.triggers[0].accessoryId).toBeTruthy();
  });

  it('needs no characteristic at all for a virtual trigger', async () => {
    await handleCreateVirtualAccessory({
      home: 'george_street_1111', name: 'Cycle Timer', type: 'timer', duration: 3600,
    });
    const created = await handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Timer watch',
      triggers: [{ type: 'device', virtual: 'cycle_timer', to: 'idle' }],
      actions: [{ type: 'virtual', virtual: 'cycle_timer', operation: 'turn_off' }],
    });
    const stored = JSON.parse(automationRows.find(r => r.id === created.automation.id)!.data);
    expect(stored.triggers[0].characteristicType).toBe('virtual_timer');
  });

  it('takes "virtual" as a trigger type, the way conditions and actions do', async () => {
    // The grammar names it a type everywhere else, so agents send it here too.
    // It is a device trigger with an engine-owned target, not a shape of its
    // own — so route it rather than rejecting a request that is unambiguous.
    await handleCreateVirtualAccessory({
      home: 'george_street_1111', name: 'House Mode', type: 'mode',
      options: ['Home', 'Away'],
    });
    const created = await handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Leaving',
      triggers: [{ type: 'virtual', virtual: 'house_mode', to: 'Away' }],
      actions: [{ type: 'virtual', virtual: 'house_mode', operation: 'set', value: 'Home' }],
    });
    const stored = JSON.parse(automationRows.find(r => r.id === created.automation.id)!.data);
    expect(stored.triggers[0]).toMatchObject({
      type: 'state', characteristicType: 'virtual_mode', to: 'Away',
    });
  });

  it('makes a virtual trigger numeric when a threshold comes with it', async () => {
    await handleCreateVirtualAccessory({
      home: 'george_street_1111', name: 'Wash Count', type: 'counter',
    });
    const created = await handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Too many washes',
      triggers: [{ type: 'virtual', virtual: 'wash_count', above: 3 }],
      actions: [{ type: 'notify', message: 'Three loads today' }],
    });
    const stored = JSON.parse(automationRows.find(r => r.id === created.automation.id)!.data);
    expect(stored.triggers[0]).toMatchObject({
      type: 'numeric_state', characteristicType: 'virtual_count', above: 3,
    });
  });

  it('says which key names the target when a virtual trigger has none', async () => {
    await expect(handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Nowhere',
      triggers: [{ type: 'virtual', to: 'Away' }],
      actions: [{ type: 'notify', message: 'x' }],
    })).rejects.toThrow(/virtual trigger requires "virtual"/);
  });

  it('refuses a mode accessory with no options rather than creating a useless one', async () => {
    await expect(handleCreateVirtualAccessory({
      home: 'george_street_1111', name: 'Broken', type: 'mode',
    })).rejects.toThrow(/requires "options"/);
  });

  it('requires min and max for a number', async () => {
    await expect(handleCreateVirtualAccessory({
      home: 'george_street_1111', name: 'Stashed target', type: 'number',
    })).rejects.toThrow(/requires "min" and "max"/);
  });

  it('rejects an unknown type by listing the seven that exist', async () => {
    await expect(handleCreateVirtualAccessory({
      home: 'george_street_1111', name: 'Nope', type: 'input_select',
    })).rejects.toThrow(/switch, mode, number, counter, timer, text, date|Supported/);
  });

  it('reads one in a condition through virtual(), which is what the engine understands', async () => {
    seedVirtual('Bedroom 1 Dry Cycle', 'input_select', { options: ['Idle', 'Running'] });

    await handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Start dry cycle',
      triggers: [{ type: 'numeric', accessory: 'bedroom_1_underfloor_heating_3333', characteristic: 'relative_humidity', above: 65 }],
      conditions: [{ type: 'virtual', virtual: 'bedroom_1_dry_cycle_4444', equals: 'Idle' }],
      actions: [{ type: 'device', accessory: 'bedroom_1_air_conditioner_2222', active: true }],
    });

    const condition = storedAutomation().conditions.conditions[0];
    expect(condition.type).toBe('template');
    expect(condition.expression).toBe(`virtual('${VIRTUAL_ID}') == "Idle"`);
  });

  it('writes one in an action', async () => {
    seedVirtual('Bedroom 1 Dry Cycle', 'input_select', { options: ['Idle', 'Running'] });

    await handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Start dry cycle',
      triggers: [{ type: 'numeric', accessory: 'bedroom_1_underfloor_heating_3333', characteristic: 'relative_humidity', above: 65 }],
      actions: [{ type: 'virtual', virtual: 'bedroom_1_dry_cycle_4444', operation: 'set', value: 'Running' }],
    });

    const action = storedAutomation().actions[0];
    expect(action).toMatchObject({ type: 'virtual', accessoryId: VIRTUAL_ID, operation: 'set', value: 'Running' });
  });

  it('names the alternative when the referenced accessory does not exist', async () => {
    await expect(handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Start dry cycle',
      triggers: [{ type: 'time', at: '07:00' }],
      actions: [{ type: 'virtual', virtual: 'missing_0000', operation: 'set', value: 'x' }],
    })).rejects.toThrow(/create_virtual_accessory/);
  });

  it('renames one without touching its type or options', async () => {
    seedVirtual('Dry Cycle', 'input_select', { options: ['Idle', 'Running'], initialValue: 'Idle' });

    const result = await handleUpdateVirtualAccessory({
      home: 'george_street_1111', id: 'dry_cycle_4444', name: 'Bedroom 1 Dry Cycle',
    });

    const def = JSON.parse(virtualRows[0].data);
    expect(def.name).toBe('Bedroom 1 Dry Cycle');
    expect(def.type).toBe('input_select');
    expect(def.options).toEqual(['Idle', 'Running']);
    expect(result.virtual_accessory.type).toBe('mode');
  });

  it('moves the start value inside the list when options drop it', async () => {
    seedVirtual('Dry Cycle', 'input_select', { options: ['Idle', 'Running'], initialValue: 'Running' });

    await handleUpdateVirtualAccessory({
      home: 'george_street_1111', id: 'dry_cycle_4444', options: ['Off', 'On'],
    });

    const def = JSON.parse(virtualRows[0].data);
    expect(def.options).toEqual(['Off', 'On']);
    expect(def.initialValue).toBe('Off');
  });

  it('refuses options on an accessory that has none', async () => {
    seedVirtual('Tally', 'counter', {});

    await expect(handleUpdateVirtualAccessory({
      home: 'george_street_1111', id: 'tally_4444', options: ['a', 'b'],
    })).rejects.toThrow(/only applies to a "mode"/);
  });

  it('warns that automations may still reference a deleted accessory', async () => {
    seedVirtual('Bedroom 1 Dry Cycle', 'input_select', { options: ['Idle'] });
    const result = await handleDeleteVirtualAccessory({
      home: 'george_street_1111', id: 'bedroom_1_dry_cycle_4444',
    });
    expect(result.message).toMatch(/get_hc_automations/);
    expect(virtualRows).toHaveLength(0);
  });
});

describe('compilation details', () => {
  it('splits a multi-property device action into one action per characteristic', async () => {
    await handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Cool the bedroom',
      triggers: [{ type: 'time', at: '22:00' }],
      actions: [{
        type: 'device',
        accessory: 'bedroom_1_air_conditioner_2222',
        active: true,
        hvac_mode: 'cool',
        cool_target: 18,
      }],
    });

    const actions = storedAutomation().actions;
    expect(actions).toHaveLength(3);
    expect(actions.every((a: any) => a.type === 'set_characteristic' && a.accessoryId === AIRCON_ID)).toBe(true);
    // hvac_mode is a friendly name for a numeric HomeKit value — cool = 2.
    const hvac = actions.find((a: any) => a.characteristicType === 'target_heater_cooler_state');
    expect(hvac.value).toBe(2);
  });

  it('emits no uiState, so the editor lays the graph out itself', async () => {
    await handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Simple',
      triggers: [{ type: 'time', at: '07:00' }],
      actions: [{ type: 'device', accessory: 'bedroom_1_air_conditioner_2222', active: false }],
    });
    expect(storedAutomation().uiState).toBeUndefined();
  });

  it('takes a list holding one or block as that block', async () => {
    await handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Either sensor',
      triggers: [{ type: 'time', at: '07:00' }],
      conditions: [{
        operator: 'or',
        conditions: [
          { type: 'numeric', accessory: 'bedroom_1_underfloor_heating_3333', characteristic: 'relative_humidity', above: 70 },
          { type: 'device', accessory: 'bedroom_1_air_conditioner_2222', characteristic: 'active', value: true },
        ],
      }],
    actions: [{ type: 'device', accessory: 'bedroom_1_air_conditioner_2222', active: true }],
    });

    // The OR is the whole condition. A list is the only shape the cloud's
    // tool schema can carry, so a block standing alone in one is that block.
    const root = storedAutomation().conditions;
    expect(root.operator).toBe('or');
    expect(root.conditions).toHaveLength(2);
  });

  it('nests an or block beside other conditions inside the default and', async () => {
    await handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Either sensor, in the day',
      triggers: [{ type: 'time', at: '07:00' }],
      conditions: [
        { type: 'time', after: '08:00' },
        {
          operator: 'or',
          conditions: [
            { type: 'numeric', accessory: 'bedroom_1_underfloor_heating_3333', characteristic: 'relative_humidity', above: 70 },
            { type: 'device', accessory: 'bedroom_1_air_conditioner_2222', characteristic: 'active', value: true },
          ],
        },
      ],
      actions: [{ type: 'device', accessory: 'bedroom_1_air_conditioner_2222', active: true }],
    });

    const root = storedAutomation().conditions;
    expect(root.operator).toBe('and');
    expect(root.conditions[1].operator).toBe('or');
    expect(root.conditions[1].conditions).toHaveLength(2);
  });

  it('resolves a scene action by name', async () => {
    await handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Night',
      triggers: [{ type: 'sun', event: 'sunset' }],
      actions: [{ type: 'scene', scene: 'Good Night' }],
    });
    expect(storedAutomation().actions[0]).toMatchObject({ type: 'execute_scene', sceneId: 'scene-1' });
  });

  it('requires at least one trigger and one action', async () => {
    await expect(handleCreateHcAutomation({
      home: 'george_street_1111', name: 'Empty', triggers: [], actions: [],
    })).rejects.toThrow(/trigger is required/);
  });
});

describe('round trip', () => {
  it('returns automations in the shape update accepts', async () => {
    await handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Dry cycle',
      triggers: [{ type: 'numeric', accessory: 'bedroom_1_underfloor_heating_3333', characteristic: 'relative_humidity', above: 65 }],
      actions: [{ type: 'device', accessory: 'bedroom_1_air_conditioner_2222', active: true }],
    });

    const listed = await handleGetHcAutomations();
    const automation = listed['george_street_1111'][0];
    expect(automation.triggers[0]).toMatchObject({
      type: 'numeric',
      accessory: 'bedroom_1_underfloor_heating_3333',
      characteristic: 'relative_humidity',
      above: 65,
    });
    expect(automation.actions[0]).toMatchObject({
      type: 'device',
      accessory: 'bedroom_1_air_conditioner_2222',
      active: true,
    });
    expect(listed._meta.engine).toBe('homecast');
  });

  it('takes and gives back a garage door in words', async () => {
    const accessory = 'bedroom_1_air_conditioner_2222';
    await handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Shut the garage',
      triggers: [{ type: 'device', accessory, characteristic: 'door_state', to: 'open' }],
      actions: [{ type: 'device', accessory, door_target: 'closed' }],
    });
    expect(storedAutomation().triggers[0]).toMatchObject({ characteristicType: 'current_door_state', to: 0 });
    expect(storedAutomation().actions[0]).toMatchObject({ characteristicType: 'target_door_state', value: 1 });

    const automation = (await handleGetHcAutomations())['george_street_1111'][0];
    expect(automation.triggers[0]).toMatchObject({ characteristic: 'door_state', to: 'open' });
    expect(automation.actions[0]).toMatchObject({ door_target: 'closed' });
  });

  it('keeps a stored door value it has no word for under its own name, so it can be saved again', async () => {
    automationRows.push({
      id: 'odd-door', homeId: HOME_ID,
      data: JSON.stringify({
        id: 'odd-door', name: 'Odd', homeId: HOME_ID, enabled: true, mode: 'single',
        triggers: [{ id: 't1', type: 'time', at: '07:00' }], conditions: { operator: 'and', conditions: [] },
        actions: [{ id: 'a1', type: 'set_characteristic', accessoryId: 'X', characteristicType: 'target_door_state', value: true }],
        metadata: { createdAt: '', updatedAt: '', triggerCount: 0 },
      }),
    });
    const [action] = (await handleGetHcAutomations())['george_street_1111'][0].actions;
    expect(action.target_door_state).toBe(true);
    expect(action).not.toHaveProperty('door_target');
  });

  it('reads a step built in the editor back in full rather than marking it unreadable', async () => {
    automationRows.push({
      id: 'editor-built',
      homeId: HOME_ID,
      data: JSON.stringify({
        id: 'editor-built', name: 'Built in the editor', homeId: HOME_ID, enabled: true, mode: 'single',
        triggers: [{ id: 't1', type: 'time', at: '07:00' }],
        conditions: { operator: 'and', conditions: [] },
        actions: [{ id: 'a1', type: 'code', code: 'return 1' }],
        metadata: { createdAt: '', updatedAt: '', triggerCount: 0 },
      }),
    });

    const listed = await handleGetHcAutomations();
    const automation = listed['george_street_1111'][0];
    expect(automation.actions[0]).toEqual({ id: 'a1', type: 'code', code: 'return 1' });
    expect(JSON.stringify(automation)).not.toContain('_unsupported');
  });

  it('toggles enabled without needing the definition resent', async () => {
    await handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Dry cycle',
      triggers: [{ type: 'time', at: '07:00' }],
      actions: [{ type: 'device', accessory: 'bedroom_1_air_conditioner_2222', active: true }],
    });
    const id = storedAutomation().id;

    await handleUpdateHcAutomation({ home: 'george_street_1111', id, enabled: false });

    const after = storedAutomation();
    expect(after.enabled).toBe(false);
    expect(after.triggers).toHaveLength(1);
    // Unlike HomeKit, editing does not recreate the automation under a new id.
    expect(after.id).toBe(id);
  });

  // Editing one part must not silently destroy the others. Compiling the whole
  // automation from the arguments made "change just the actions" arrive with no
  // triggers (an error) and dropped any conditions the caller didn't resend.
  describe('partial updates', () => {
    async function seedFullAutomation(): Promise<string> {
      seedVirtual('Bedroom 1 Dry Cycle', 'input_select', { options: ['Idle', 'Running'] });
      await handleCreateHcAutomation({
        home: 'george_street_1111',
        name: 'Dry cycle',
        triggers: [{ type: 'numeric', accessory: 'bedroom_1_underfloor_heating_3333', characteristic: 'relative_humidity', above: 65 }],
        conditions: [{ type: 'virtual', virtual: 'bedroom_1_dry_cycle_4444', equals: 'Idle' }],
        actions: [{ type: 'device', accessory: 'bedroom_1_air_conditioner_2222', active: true }],
      });
      return storedAutomation().id;
    }

    it('changes only the actions, keeping triggers and conditions', async () => {
      const id = await seedFullAutomation();

      await handleUpdateHcAutomation({
        home: 'george_street_1111',
        id,
        actions: [{ type: 'device', accessory: 'bedroom_1_air_conditioner_2222', active: true, cool_target: 20 }],
      });

      const after = storedAutomation();
      expect(after.actions).toHaveLength(2);
      expect(after.triggers[0]).toMatchObject({ type: 'numeric_state', above: 65 });
      expect(after.conditions.conditions).toHaveLength(1);
    });

    it('changes only the triggers, keeping actions and conditions', async () => {
      const id = await seedFullAutomation();

      await handleUpdateHcAutomation({
        home: 'george_street_1111',
        id,
        triggers: [{ type: 'numeric', accessory: 'bedroom_1_underfloor_heating_3333', characteristic: 'relative_humidity', above: 70 }],
      });

      const after = storedAutomation();
      expect(after.triggers[0].above).toBe(70);
      expect(after.actions).toHaveLength(1);
      expect(after.conditions.conditions).toHaveLength(1);
    });

    it('does not wipe conditions when they are simply not resent', async () => {
      const id = await seedFullAutomation();

      await handleUpdateHcAutomation({ home: 'george_street_1111', id, name: 'Dry cycle v2' });

      const after = storedAutomation();
      expect(after.name).toBe('Dry cycle v2');
      expect(after.conditions.conditions).toHaveLength(1);
    });

    it('clears conditions only when an empty list is sent explicitly', async () => {
      const id = await seedFullAutomation();

      await handleUpdateHcAutomation({ home: 'george_street_1111', id, conditions: [] });

      expect(storedAutomation().conditions.conditions).toHaveLength(0);
    });

    it('still refuses an explicitly empty trigger list', async () => {
      const id = await seedFullAutomation();

      await expect(handleUpdateHcAutomation({
        home: 'george_street_1111', id, triggers: [],
      })).rejects.toThrow(/trigger is required/);
    });
  });

  it('deletes by id and reports the name', async () => {
    await handleCreateHcAutomation({
      home: 'george_street_1111',
      name: 'Dry cycle',
      triggers: [{ type: 'time', at: '07:00' }],
      actions: [{ type: 'device', accessory: 'bedroom_1_air_conditioner_2222', active: true }],
    });
    const id = storedAutomation().id;

    const result = await handleDeleteHcAutomation({ home: 'george_street_1111', id });
    expect(result.message).toContain('Dry cycle');
    expect(automationRows).toHaveLength(0);
  });

  it('refuses an unknown id instead of silently creating one', async () => {
    await expect(handleDeleteHcAutomation({ home: 'george_street_1111', id: 'nope' }))
      .rejects.toThrow(/not found/);
  });
});

/**
 * A virtual accessory can sit in a room, and can be moved between them.
 *
 * Mirror of TestRoomPlacement in test_homes_hc_automations.py. It had no way to
 * say which room it was in at all: created without one it landed at the top of
 * the home and stayed there.
 */
describe('the agent action', () => {
  const trigger = { type: 'time', at: '23:00' };

  async function create(action: Record<string, unknown>) {
    return handleCreateHcAutomation({
      home: 'george_street_1111', name: 'Night check', triggers: [trigger], actions: [action],
    });
  }

  it('compiles to an Agent step that may only read unless told otherwise', async () => {
    await create({ type: 'agent', prompt: 'Is anything left on downstairs?' });
    expect(storedAutomation().actions[0]).toMatchObject({
      type: 'agent', prompt: 'Is anything left on downstairs?', access: 'read',
    });
    expect(typeof storedAutomation().actions[0].id).toBe('string');
  });

  it('may control when that is asked for by name', async () => {
    await create({ type: 'agent', prompt: 'Turn off whatever was left on', access: 'control' });
    expect(storedAutomation().actions[0]).toMatchObject({ type: 'agent', access: 'control' });
  });

  it('refuses an access it does not know rather than guessing', async () => {
    await expect(create({ type: 'agent', prompt: 'Check the doors', access: 'everything' }))
      .rejects.toThrow(/"access" must be "read" or "control"/);
  });

  it('needs something to ask', async () => {
    await expect(create({ type: 'agent' })).rejects.toThrow(/requires "prompt"/);
    await expect(create({ type: 'agent', prompt: '   ' })).rejects.toThrow(/requires "prompt"/);
  });

  it('comes back in the shape it went in, so it can be edited and resent', async () => {
    await handleCreateHcAutomation({
      home: 'george_street_1111', name: 'Night check', triggers: [trigger],
      actions: [
        { type: 'agent', prompt: 'Is anything left on downstairs?' },
        { type: 'notify', message: "{{ nodes['agent'].data.text }}" },
      ],
    });
    const listed = await handleGetHcAutomations();
    const automation = listed['george_street_1111'][0];
    expect(automation.actions[0]).toEqual({
      id: automation.actions[0].id, type: 'agent', prompt: 'Is anything left on downstairs?', access: 'read',
    });

    await handleUpdateHcAutomation({
      home: 'george_street_1111', id: automation.id, actions: [{ ...automation.actions[0], access: 'control' }],
    });
    expect(storedAutomation().actions[0]).toMatchObject({ type: 'agent', access: 'control' });
  });
});

describe('room placement', () => {
  const ROOMS = [
    { id: 'r1', name: 'Bedroom 1' },
    { id: 'r2', name: 'Bedroom 1 Ensuite' },
    { id: 'r3', name: 'Kitchen' },
  ];

  /** The stored definition for the virtual accessory we just wrote. */
  function storedVirtual(): any {
    return JSON.parse(virtualRows[virtualRows.length - 1].data);
  }

  it('matches an exact name over a longer one containing it', () => {
    // "Bedroom 1" is also a substring of "Bedroom 1 Ensuite"; naming a room
    // exactly must never land the accessory in its neighbour.
    expect(matchRoom(ROOMS, 'Bedroom 1').id).toBe('r1');
  });

  it('matches regardless of case and padding', () => {
    expect(matchRoom(ROOMS, '  kitchen ').id).toBe('r3');
  });

  it('matches an unambiguous substring', () => {
    expect(matchRoom(ROOMS, 'ensuite').id).toBe('r2');
  });

  it('matches a raw id', () => {
    expect(matchRoom(ROOMS, 'R3').id).toBe('r3');
  });

  it('refuses an ambiguous substring', () => {
    expect(() => matchRoom(ROOMS, 'bedroom')).toThrow(/matches more than one room/);
  });

  it('lists the real rooms when there is no match', () => {
    expect(() => matchRoom(ROOMS, 'Garage'))
      .toThrow(/Available: \[Bedroom 1, Bedroom 1 Ensuite, Kitchen\]/);
  });

  it('carries the room onto a new accessory', async () => {
    await handleCreateVirtualAccessory({
      home: 'george_street_1111',
      name: 'Bedroom 1 Dry Cycle',
      type: 'mode',
      options: ['Idle', 'Running'],
      room: 'Bedroom 1',
    });

    expect(storedVirtual().roomId).toBe('r1');
  });

  it('stores no room key at all when none is given', async () => {
    // Absent and null are the same state to the app — "top of the home" — and
    // storing null would make them look like different ones.
    await handleCreateVirtualAccessory({
      home: 'george_street_1111',
      name: 'House Mode',
      type: 'mode',
      options: ['Home', 'Away'],
    });

    expect(storedVirtual()).not.toHaveProperty('roomId');
  });

  it('moves an existing accessory to another room', async () => {
    const id = seedVirtual('Dry Cycle', 'input_select', {
      options: ['Idle', 'Running'], roomId: 'r1',
    });

    const result = await handleUpdateVirtualAccessory({
      home: 'george_street_1111', id, room: 'Kitchen',
    });

    expect(storedVirtual().roomId).toBe('r3');
    expect(result.message).toContain('Moved to Kitchen');
  });

  it('moves it to the top of the home when given an empty room', async () => {
    const id = seedVirtual('Dry Cycle', 'input_select', {
      options: ['Idle', 'Running'], roomId: 'r1',
    });

    await handleUpdateVirtualAccessory({ home: 'george_street_1111', id, room: '' });

    expect(storedVirtual()).not.toHaveProperty('roomId');
  });

  it('leaves the room alone on an unrelated edit', async () => {
    // The distinction the `room === undefined` check exists for: "no room"
    // is both "move it out of its room" and "this edit is not about rooms".
    const id = seedVirtual('Dry Cycle', 'input_select', {
      options: ['Idle', 'Running'], roomId: 'r1',
    });

    await handleUpdateVirtualAccessory({
      home: 'george_street_1111', id, name: 'Drying Cycle',
    });

    expect(storedVirtual().roomId).toBe('r1');
  });

  it('refuses a room the home does not have, rather than dropping it', async () => {
    await expect(handleCreateVirtualAccessory({
      home: 'george_street_1111',
      name: 'Garage Mode',
      type: 'mode',
      options: ['Idle'],
      room: 'Garage',
    })).rejects.toThrow(/No room named "Garage"/);
  });
});
