/**
 * Automation MCP tool tests.
 *
 * Covers the slug/characteristic/value transforms between the MCP grammar
 * (slugs + simple property names) and the native bridge payloads
 * (UUIDs + characteristic names), plus the tool handlers.
 *
 * The Cloud Edition has a mirror suite (test_homes_automations.py) using the
 * same fixture data — keep the two in sync.
 */

import { vi, describe, it, expect, beforeEach } from 'vitest';

vi.mock('@/native/homekit-bridge', () => ({
  HomeKit: {
    listHomes: vi.fn().mockResolvedValue([]),
    listRooms: vi.fn().mockResolvedValue([]),
    listZones: vi.fn().mockResolvedValue([]),
    listAccessories: vi.fn().mockResolvedValue([]),
    getAccessory: vi.fn().mockResolvedValue(null),
    refreshAccessory: vi.fn().mockResolvedValue(null),
    getCharacteristic: vi.fn().mockResolvedValue(null),
    setCharacteristic: vi.fn().mockResolvedValue(null),
    listScenes: vi.fn().mockResolvedValue([]),
    executeScene: vi.fn().mockResolvedValue(null),
    deleteScene: vi.fn().mockResolvedValue(null),
    createScene: vi.fn().mockResolvedValue(null),
    updateScene: vi.fn().mockResolvedValue(null),
    listServiceGroups: vi.fn().mockResolvedValue([]),
    setServiceGroupCharacteristic: vi.fn().mockResolvedValue(null),
    setState: vi.fn().mockResolvedValue(null),
    startObserving: vi.fn().mockResolvedValue(null),
    stopObserving: vi.fn().mockResolvedValue(null),
    resetObservationTimeout: vi.fn().mockResolvedValue(null),
    listAutomations: vi.fn().mockResolvedValue([]),
    listAutomationsResult: vi.fn(),
    createAutomation: vi.fn().mockResolvedValue(null),
    updateAutomation: vi.fn().mockResolvedValue(null),
    deleteAutomation: vi.fn().mockResolvedValue(null),
    setAutomationEnabled: vi.fn().mockResolvedValue(null),
  },
  getNativeBridge: vi.fn().mockReturnValue(null),
}));

vi.mock('@/server/connection', () => ({
  communityRequest: vi.fn().mockResolvedValue(null),
}));

vi.mock('@/server/local-auth', () => ({
  verifyToken: vi.fn().mockResolvedValue(null),
  verifyTokenFull: vi.fn().mockResolvedValue(null),
  generateCustomToken: vi.fn().mockResolvedValue('mock-token'),
}));

vi.mock('@/server/local-db', () => ({
  getSetting: vi.fn().mockResolvedValue(null),
}));

import { HomeKit } from '@/native/homekit-bridge';
import { OPEN_CALLER } from '@/server/local-access';
import { handleMCP, resetHomeContextCache } from '@/server/local-mcp';
import {
  convertSimpleValue,
  buildAccessoryIndex,
  resolveAccessory,
  buildTriggerPayload,
  buildActionsPayload,
  normalizeAutomation,
  validateAutomationName,
  handleGetAutomations,
  handleCreateAutomation,
  handleUpdateAutomation,
  handleDeleteAutomation,
  hasConditionGroup,
  conditionsCombinationUnknown,
  relayWritesConditionGroups,
  CONDITIONS_UNKNOWN_NOTE,
  CONDITIONS_UNKNOWN_ERROR,
  CONDITION_GROUPS_UNSUPPORTED_ERROR,
} from '@/server/local-automations';

// ---------------------------------------------------------------------------
// Fixtures — mirror test_homes_automations.py
// ---------------------------------------------------------------------------

const HOME = { id: '11111111-1111-1111-1111-11111111ABCD', name: 'My House' };
const HOME_SLUG = 'my_house_abcd';

const ACCESSORIES = [
  {
    id: '22222222-2222-2222-2222-22222222C3D4',
    name: 'Porch Light',
    roomName: 'Porch',
    roomId: '33333333-3333-3333-3333-33333333A1B2',
  },
  {
    id: '44444444-4444-4444-4444-44444444DDEE',
    name: 'Hall Motion',
    roomName: 'Hall',
    roomId: '55555555-5555-5555-5555-55555555B2C3',
  },
  {
    id: '66666666-6666-6666-6666-66666666EEFF',
    name: 'Alarm',
    roomName: 'Hall',
    roomId: '55555555-5555-5555-5555-55555555B2C3',
  },
];

const LIGHT_SLUG = 'porch_light_c3d4';
const MOTION_SLUG = 'hall_motion_ddee';
const ALARM_SLUG = 'alarm_eeff';

function mockHome() {
  vi.mocked(HomeKit.listHomes).mockResolvedValue([HOME] as any);
  vi.mocked(HomeKit.listAccessories).mockResolvedValue(ACCESSORIES as any);
}

async function index() {
  mockHome();
  return buildAccessoryIndex(HOME.id);
}

beforeEach(() => {
  vi.clearAllMocks();
  resetHomeContextCache();
  // automations.list answers with the list and, from a relay that reads
  // condition groups, `conditionGroups: true`. Tests set the list through
  // listAutomations; this wraps it the way the bridge does.
  vi.mocked(HomeKit.listAutomationsResult).mockImplementation(
    async (homeId: string) => ({ automations: await HomeKit.listAutomations(homeId) }),
  );
});

// ---------------------------------------------------------------------------
// Value conversion
// ---------------------------------------------------------------------------

describe('convertSimpleValue', () => {
  it('maps alarm_target strings to HomeKit values', () => {
    expect(convertSimpleValue('alarm_target', 'home')).toBe(0);
    expect(convertSimpleValue('alarm_target', 'away')).toBe(1);
    expect(convertSimpleValue('alarm_target', 'night')).toBe(2);
    expect(convertSimpleValue('alarm_target', 'off')).toBe(3);
  });

  it('rejects invalid alarm_target strings (including triggered)', () => {
    expect(() => convertSimpleValue('alarm_target', 'triggered')).toThrow(/Invalid alarm_target/);
    expect(() => convertSimpleValue('alarm_target', 'nope')).toThrow(/home\/away\/night\/off/);
  });

  it('maps hvac_mode strings', () => {
    expect(convertSimpleValue('hvac_mode', 'auto')).toBe(0);
    expect(convertSimpleValue('hvac_mode', 'heat')).toBe(1);
    expect(convertSimpleValue('hvac_mode', 'cool')).toBe(2);
    expect(() => convertSimpleValue('hvac_mode', 'freeze')).toThrow(/auto\/heat\/cool/);
  });

  it('converts lock_target booleans to 0/1', () => {
    expect(convertSimpleValue('lock_target', true)).toBe(1);
    expect(convertSimpleValue('lock_target', false)).toBe(0);
  });

  it('does NOT misparse *_target props as numbers (regression: cloud float("away") bug)', () => {
    // heat_target/cool_target/target pass numeric values through untouched
    expect(convertSimpleValue('heat_target', 21.5)).toBe(21.5);
    expect(convertSimpleValue('target', 40)).toBe(40);
    // and alarm_target string conversion happens before any numeric handling
    expect(convertSimpleValue('alarm_target', 'away')).toBe(1);
  });

  it('passes through plain values', () => {
    expect(convertSimpleValue('on', true)).toBe(true);
    expect(convertSimpleValue('brightness', 60)).toBe(60);
  });
});

// ---------------------------------------------------------------------------
// Accessory resolution
// ---------------------------------------------------------------------------

describe('resolveAccessory', () => {
  it('resolves exact slugs, raw UUIDs, and unique name substrings', async () => {
    const idx = await index();
    expect(resolveAccessory(idx, LIGHT_SLUG)).toBe(ACCESSORIES[0].id);
    expect(resolveAccessory(idx, ACCESSORIES[0].id.toLowerCase())).toBe(ACCESSORIES[0].id);
    expect(resolveAccessory(idx, 'porch_light')).toBe(ACCESSORIES[0].id);
  });

  it('errors with available slugs for unknown accessories', async () => {
    const idx = await index();
    expect(() => resolveAccessory(idx, 'garage_door_0000')).toThrow(
      new RegExp(`Accessory not found: garage_door_0000. Available: \\[.*${LIGHT_SLUG}.*\\]`)
    );
  });

  it('errors on ambiguous references', async () => {
    const idx = await index();
    // 'l' matches porch_light_c3d4 and alarm_eeff and hall_motion_ddee
    expect(() => resolveAccessory(idx, 'l')).toThrow(/Ambiguous accessory/);
  });
});

// ---------------------------------------------------------------------------
// Write transforms
// ---------------------------------------------------------------------------

describe('buildActionsPayload', () => {
  it('expands settable props into characteristic writes', async () => {
    const idx = await index();
    const payload = buildActionsPayload(
      [{ accessory: LIGHT_SLUG, room: 'porch_a1b2', on: true, brightness: 60 }],
      idx
    );
    expect(payload).toEqual([
      { accessoryId: ACCESSORIES[0].id, characteristicType: 'power_state', targetValue: true },
      { accessoryId: ACCESSORIES[0].id, characteristicType: 'brightness', targetValue: 60 },
    ]);
  });

  it('converts friendly values (alarm_target away → security_system_target_state 1)', async () => {
    const idx = await index();
    const payload = buildActionsPayload([{ accessory: ALARM_SLUG, alarm_target: 'away' }], idx);
    expect(payload).toEqual([
      { accessoryId: ACCESSORIES[2].id, characteristicType: 'security_system_target_state', targetValue: 1 },
    ]);
  });

  it('takes a garage door in words and nothing else', async () => {
    const idx = await index();
    const target = (door_target: unknown) => buildActionsPayload([{ accessory: LIGHT_SLUG, door_target }], idx)[0].targetValue;
    expect(target('open')).toBe(0);
    expect(target('closed')).toBe(1);
    for (const value of [0, 1, true, false, 'off', 'opening']) expect(() => target(value)).toThrow(/use open\/closed/);
  });

  it('maps automation-only props (speed/target/hvac_mode)', async () => {
    const idx = await index();
    const payload = buildActionsPayload(
      [{ accessory: LIGHT_SLUG, speed: 50, target: 80, hvac_mode: 'heat' }],
      idx
    );
    expect(payload).toEqual([
      { accessoryId: ACCESSORIES[0].id, characteristicType: 'rotation_speed', targetValue: 50 },
      { accessoryId: ACCESSORIES[0].id, characteristicType: 'target_position', targetValue: 80 },
      { accessoryId: ACCESSORIES[0].id, characteristicType: 'target_heater_cooler_state', targetValue: 1 },
    ]);
  });

  it('rejects actions without settable properties or accessory', async () => {
    const idx = await index();
    expect(() => buildActionsPayload([{ accessory: LIGHT_SLUG, room: 'porch_a1b2' }], idx)).toThrow(
      /No settable properties/
    );
    expect(() => buildActionsPayload([{ on: true }], idx)).toThrow(/requires an "accessory"/);
    expect(() => buildActionsPayload([], idx)).toThrow(/non-empty/);
  });
});

describe('buildTriggerPayload', () => {
  it('passes timer triggers through', async () => {
    const idx = await index();
    const payload = buildTriggerPayload(
      { type: 'timer', hour: 7, minute: 30, recurrenceType: 'daily', timeZone: 'Europe/London' },
      idx
    );
    expect(payload).toEqual({
      type: 'timer', hour: 7, minute: 30, recurrenceType: 'daily', timeZone: 'Europe/London',
    });
  });

  it('transforms characteristic events to accessoryId/characteristicType/triggerValue', async () => {
    const idx = await index();
    const payload = buildTriggerPayload(
      {
        type: 'event',
        events: [{ type: 'characteristic', accessory: MOTION_SLUG, characteristic: 'motion', value: true }],
        conditions: [{ type: 'characteristic', accessory: ALARM_SLUG, characteristic: 'alarm_state', value: 'away' }],
        executeOnce: true,
      },
      idx
    );
    expect(payload).toEqual({
      type: 'event',
      events: [{
        type: 'characteristic',
        accessoryId: ACCESSORIES[1].id,
        characteristicType: 'motion_detected',
        triggerValue: true,
      }],
      conditions: [{
        type: 'characteristic',
        accessoryId: ACCESSORIES[2].id,
        characteristicType: 'security_system_current_state',
        value: 1,
      }],
      executeOnce: true,
    });
  });

  it('passes significantTime/calendar/duration events through', async () => {
    const idx = await index();
    const payload = buildTriggerPayload(
      {
        type: 'event',
        events: [{ type: 'significantTime', significantEvent: 'sunset', offsetMinutes: -15 }],
        recurrences: [{ weekday: 2 }, { weekday: 3 }],
      },
      idx
    );
    expect(payload.events).toEqual([
      { type: 'significantTime', significantEvent: 'sunset', offsetMinutes: -15 },
    ]);
    expect(payload.recurrences).toEqual([{ weekday: 2 }, { weekday: 3 }]);
  });

  it('rejects non-creatable event and condition types', async () => {
    const idx = await index();
    expect(() =>
      buildTriggerPayload({ type: 'event', events: [{ type: 'presence', presenceEvent: 'atHome' }] }, idx)
    ).toThrow(/Unsupported event type: presence/);
    expect(() =>
      buildTriggerPayload(
        {
          type: 'event',
          events: [{ type: 'significantTime', significantEvent: 'sunset' }],
          conditions: [{ type: 'time', beforeTime: '22:00' }],
        },
        idx
      )
    ).toThrow(/Unsupported condition type/);
    expect(() => buildTriggerPayload({ type: 'unknown' }, idx)).toThrow(/Unsupported trigger type/);
    expect(() => buildTriggerPayload({ type: 'event', events: [] }, idx)).toThrow(/non-empty "events"/);
  });
});

// ---------------------------------------------------------------------------
// Read transforms
// ---------------------------------------------------------------------------

const RAW_EVENT_AUTOMATION = {
  id: 'AUTO-1',
  name: 'Motion light',
  isEnabled: true,
  trigger: {
    type: 'event',
    events: [{
      type: 'characteristic',
      accessoryId: ACCESSORIES[1].id,
      accessoryName: 'Hall Motion',
      characteristicType: 'motion_detected',
      triggerValue: true,
    }],
    conditions: [{
      type: 'characteristic',
      accessoryId: ACCESSORIES[2].id,
      characteristicType: 'security_system_current_state',
      value: 1,
    }],
    executeOnce: false,
    activationState: 'enabled',
  },
  actions: [
    {
      accessoryId: ACCESSORIES[0].id,
      accessoryName: 'Porch Light',
      characteristicType: 'power_state',
      targetValue: true,
    },
    {
      accessoryId: ACCESSORIES[0].id,
      accessoryName: 'Porch Light',
      characteristicType: 'brightness',
      targetValue: 60,
    },
  ],
  lastFireDate: '2026-07-09T20:41:00Z',
};

describe('normalizeAutomation', () => {
  it('emits slugs, simple names, and friendly values; groups actions per accessory', async () => {
    const idx = await index();
    const normalized = normalizeAutomation(RAW_EVENT_AUTOMATION, idx);
    expect(normalized).toEqual({
      id: 'AUTO-1',
      name: 'Motion light',
      enabled: true,
      editable: true,
      trigger: {
        type: 'event',
        events: [{ type: 'characteristic', accessory: MOTION_SLUG, characteristic: 'motion', value: true }],
        conditions: [{ type: 'characteristic', accessory: ALARM_SLUG, characteristic: 'alarm_state', value: 'away' }],
      },
      actions: [{ accessory: LIGHT_SLUG, room: 'porch_a1b2', on: true, brightness: 60 }],
      last_fired: '2026-07-09T20:41:00Z',
    });
  });

  it('round-trips: normalized output is valid create input', async () => {
    const idx = await index();
    const normalized = normalizeAutomation(RAW_EVENT_AUTOMATION, idx);
    // The normalized trigger/actions must be accepted by the write transforms
    const trigger = buildTriggerPayload(normalized.trigger, idx);
    const actions = buildActionsPayload(normalized.actions, idx);
    expect(trigger.events[0].accessoryId).toBe(ACCESSORIES[1].id);
    expect(trigger.conditions[0].value).toBe(1);
    expect(actions).toHaveLength(2);
  });

  it('marks presence/location/unknown triggers as not editable', async () => {
    const idx = await index();
    const presence = normalizeAutomation({
      id: 'AUTO-2', name: 'Arrive home', isEnabled: true,
      trigger: { type: 'event', events: [{ type: 'presence', presenceType: 'anyone', presenceEvent: 'atHome' }] },
      actions: [],
    }, idx);
    expect(presence.editable).toBe(false);

    const opaque = normalizeAutomation({
      id: 'AUTO-3', name: 'Shortcut thing', isEnabled: false,
      trigger: { type: 'unknown' },
      actions: [],
    }, idx);
    expect(opaque.editable).toBe(false);
    expect(opaque.enabled).toBe(false);
    expect(opaque.trigger).toEqual({ type: 'unknown' });
  });

  it('marks non-equality conditions as not editable', async () => {
    const idx = await index();
    const normalized = normalizeAutomation({
      id: 'AUTO-4', name: 'Temp guard', isEnabled: true,
      trigger: {
        type: 'event',
        events: [{ type: 'significantTime', significantEvent: 'sunset' }],
        conditions: [{
          type: 'characteristic',
          accessoryId: ACCESSORIES[1].id,
          characteristicType: 'current_temperature',
          value: 20,
          comparisonOperator: 'greaterThan',
        }],
      },
      actions: [],
    }, idx);
    expect(normalized.editable).toBe(false);
  });

  it('surfaces activation issues (e.g. disabledNoHomeHub)', async () => {
    const idx = await index();
    const normalized = normalizeAutomation({
      id: 'AUTO-5', name: 'Hub needed', isEnabled: true,
      trigger: {
        type: 'event',
        events: [{ type: 'significantTime', significantEvent: 'sunrise' }],
        activationState: 'disabledNoHomeHub',
      },
      actions: [],
    }, idx);
    expect(normalized.trigger.activation_issue).toBe('disabledNoHomeHub');
  });
});

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

describe('handleGetAutomations', () => {
  it('returns {home_key: [automation]} with _meta', async () => {
    mockHome();
    vi.mocked(HomeKit.listAutomations).mockResolvedValue([RAW_EVENT_AUTOMATION] as any);

    const result = await handleGetAutomations();
    expect(Object.keys(result)).toEqual([HOME_SLUG, '_meta']);
    expect(result[HOME_SLUG]).toHaveLength(1);
    expect(result[HOME_SLUG][0].id).toBe('AUTO-1');
    expect(result._meta.message).toBe('Found 1 automation across 1 home');
    expect(result._meta.fetched_at).toMatch(/\+00:00$/);
  });

  it('filters by home substring', async () => {
    mockHome();
    const result = await handleGetAutomations('beach');
    expect(Object.keys(result)).toEqual(['_meta']);
    expect(result._meta.message).toBe('No homes match filter: beach');
  });

  it('notes view-only homes in _meta when the relay reports isAdmin=false', async () => {
    vi.mocked(HomeKit.listHomes).mockResolvedValue([{ ...HOME, isAdmin: false }] as any);
    vi.mocked(HomeKit.listAccessories).mockResolvedValue(ACCESSORIES as any);
    vi.mocked(HomeKit.listAutomations).mockResolvedValue([RAW_EVENT_AUTOMATION] as any);

    const result = await handleGetAutomations();
    expect(result._meta.view_only_homes).toEqual([HOME_SLUG]);
    expect(result._meta.message).toContain(
      `The relay has view-only access to ${HOME_SLUG}; HomeKit automations there are read-only from Homecast.`
    );
  });

  it('stays silent about view-only when isAdmin is absent (older relay)', async () => {
    mockHome();
    vi.mocked(HomeKit.listAutomations).mockResolvedValue([RAW_EVENT_AUTOMATION] as any);

    const result = await handleGetAutomations();
    expect(result._meta.view_only_homes).toBeUndefined();
    expect(result._meta.message).not.toContain('view-only');
  });
});

describe('handleCreateAutomation', () => {
  it('resolves slugs and calls automation.create with native payloads', async () => {
    mockHome();
    vi.mocked(HomeKit.createAutomation).mockResolvedValue({
      ...RAW_EVENT_AUTOMATION, id: 'NEW-1', name: 'Sunset light',
    } as any);

    const result = await handleCreateAutomation({
      home: HOME_SLUG,
      name: 'Sunset light',
      trigger: { type: 'event', events: [{ type: 'significantTime', significantEvent: 'sunset' }] },
      actions: [{ accessory: LIGHT_SLUG, on: true }],
    });

    expect(HomeKit.createAutomation).toHaveBeenCalledWith(
      HOME.id,
      'Sunset light',
      { type: 'event', events: [{ type: 'significantTime', significantEvent: 'sunset' }] },
      [{ accessoryId: ACCESSORIES[0].id, characteristicType: 'power_state', targetValue: true }],
    );
    expect(result.home).toBe(HOME_SLUG);
    expect(result.automation.id).toBe('NEW-1');
    expect(result.message).toBe('Created automation "Sunset light"');
  });

  it('errors with available home slugs for unknown home', async () => {
    mockHome();
    await expect(handleCreateAutomation({
      home: 'wrong_home_0000',
      name: 'X',
      trigger: { type: 'timer', fireDate: '2026-07-11T07:00:00Z' },
      actions: [{ accessory: LIGHT_SLUG, on: true }],
    })).rejects.toThrow(`Home not found: wrong_home_0000. Available: [${HOME_SLUG}]`);
  });
});

describe('handleUpdateAutomation', () => {
  it('passes enabled-only updates straight through (no editable guard)', async () => {
    mockHome();
    vi.mocked(HomeKit.updateAutomation).mockResolvedValue({ ...RAW_EVENT_AUTOMATION, isEnabled: false } as any);

    const result = await handleUpdateAutomation({ home: HOME_SLUG, id: 'AUTO-1', enabled: false });

    expect(HomeKit.updateAutomation).toHaveBeenCalledWith('AUTO-1', { enabled: false });
    expect(HomeKit.listAutomations).not.toHaveBeenCalled();
    expect(result.automation.enabled).toBe(false);
  });

  it('rejects trigger changes on non-editable automations', async () => {
    mockHome();
    vi.mocked(HomeKit.listAutomations).mockResolvedValue([{
      id: 'AUTO-2', name: 'Arrive home', isEnabled: true,
      trigger: { type: 'event', events: [{ type: 'presence', presenceEvent: 'atHome' }] },
      actions: [],
    }] as any);

    await expect(handleUpdateAutomation({
      home: HOME_SLUG, id: 'AUTO-2',
      trigger: { type: 'timer', fireDate: '2026-07-11T07:00:00Z' },
    })).rejects.toThrow(/Only name and enabled can be changed/);
    expect(HomeKit.updateAutomation).not.toHaveBeenCalled();
  });

  it('notes when a trigger change produced a new id', async () => {
    mockHome();
    vi.mocked(HomeKit.listAutomations).mockResolvedValue([RAW_EVENT_AUTOMATION] as any);
    vi.mocked(HomeKit.updateAutomation).mockResolvedValue({ ...RAW_EVENT_AUTOMATION, id: 'AUTO-99' } as any);

    const result = await handleUpdateAutomation({
      home: HOME_SLUG, id: 'AUTO-1',
      trigger: { type: 'timer', fireDate: '2026-07-11T07:00:00Z' },
    });
    expect(result.automation.id).toBe('AUTO-99');
    expect(result.message).toContain('recreated with a new id: AUTO-99');
  });

  it('requires at least one change', async () => {
    mockHome();
    await expect(handleUpdateAutomation({ home: HOME_SLUG, id: 'AUTO-1' }))
      .rejects.toThrow(/at least one of/);
  });
});

describe('personalized tool descriptions (tools/list)', () => {
  it('appends the home/room context block to get_state and get_automations only', async () => {
    mockHome();
    vi.mocked(HomeKit.listRooms).mockResolvedValue([
      { id: 'R1', name: 'Porch' },
      { id: 'R2', name: 'Hall' },
    ] as any);

    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/list',
    }), OPEN_CALLER));

    const byName: Record<string, any> = {};
    for (const tool of response.result.tools) byName[tool.name] = tool;

    for (const name of ['get_state', 'get_automations']) {
      expect(byName[name].description).toContain(`This account's homes: ${HOME_SLUG} (rooms: Hall, Porch)`);
    }
    for (const name of ['set_state', 'run_scene', 'create_automation', 'update_automation', 'delete_automation']) {
      expect(byName[name].description).not.toContain("This account's homes");
    }
  });

  it('annotates view-only homes in the context block (isAdmin=false only)', async () => {
    vi.mocked(HomeKit.listHomes).mockResolvedValue([{ ...HOME, isAdmin: false }] as any);
    vi.mocked(HomeKit.listRooms).mockResolvedValue([{ id: 'R1', name: 'Porch' }] as any);

    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/list',
    }), OPEN_CALLER));
    const getState = response.result.tools.find((t: any) => t.name === 'get_state');
    expect(getState.description).toContain(
      `This account's homes: ${HOME_SLUG} (rooms: Porch; HomeKit automations read-only)`
    );
  });

  it('omits the block when no homes exist and caches the lookup', async () => {
    vi.mocked(HomeKit.listHomes).mockResolvedValue([] as any);

    const call = () => handleMCP(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), OPEN_CALLER);
    const first = JSON.parse(await call());
    expect(first.result.tools.find((t: any) => t.name === 'get_state').description)
      .not.toContain("This account's homes");

    await call();
    expect(HomeKit.listHomes).toHaveBeenCalledTimes(1);
  });
});

describe('validateAutomationName', () => {
  it('rejects trailing punctuation with a suggested valid name (mirrors cloud suite)', () => {
    expect(() => validateAutomationName('Aircon Off Every 2 Hours (9am-9pm)'))
      .toThrow(/end with a letter or number.*Try "Aircon Off Every 2 Hours 9am-9pm"/s);
    expect(() => validateAutomationName('Lights (evening)')).toThrow(/Try "Lights evening"/);
    expect(() => validateAutomationName('Good night!!')).toThrow(/Try "Good night"/);
  });

  it('accepts valid names unchanged (inner punctuation is fine)', () => {
    expect(validateAutomationName('Aircon Off Every 2 Hours 9am to 9pm')).toBe('Aircon Off Every 2 Hours 9am to 9pm');
    expect(validateAutomationName('Heating (winter) schedule')).toBe('Heating (winter) schedule');
    expect(validateAutomationName('  Wake up 7  ')).toBe('Wake up 7');
  });

  it('rejects names with no letters or numbers (no suggestion possible)', () => {
    expect(() => validateAutomationName('!!!')).toThrow(/end with a letter or number/);
    expect(() => validateAutomationName('   ')).toThrow(/end with a letter or number/);
  });

  it('blocks bad names before anything reaches the bridge (no half-created debris)', async () => {
    mockHome();
    await expect(handleCreateAutomation({
      home: HOME_SLUG,
      name: 'Test (evening)',
      trigger: { type: 'timer', fireDate: '2027-01-01T07:00:00Z' },
      actions: [{ accessory: LIGHT_SLUG, on: true }],
    })).rejects.toThrow(/Try "Test evening"/);
    expect(HomeKit.createAutomation).not.toHaveBeenCalled();
  });
});

describe('HomeKit privileges error translation', () => {
  it('translates "Insufficient privileges" from the bridge into actionable guidance', async () => {
    mockHome();
    vi.mocked(HomeKit.createAutomation).mockRejectedValue(
      Object.assign(new Error('Automation creation failed: Insufficient privileges.'), {
        code: 'AUTOMATION_CREATION_FAILED',
      })
    );

    await expect(handleCreateAutomation({
      home: HOME_SLUG,
      name: 'X',
      trigger: { type: 'timer', fireDate: '2027-01-01T07:00:00Z' },
      actions: [{ accessory: LIGHT_SLUG, on: true }],
    })).rejects.toThrow(/Add & Edit Accessories/);
  });

  it('translates the new INSUFFICIENT_HOMEKIT_PRIVILEGES code', async () => {
    mockHome();
    vi.mocked(HomeKit.updateAutomation).mockRejectedValue(
      Object.assign(new Error('The relay cannot edit this home'), {
        code: 'INSUFFICIENT_HOMEKIT_PRIVILEGES',
      })
    );

    await expect(handleUpdateAutomation({ home: HOME_SLUG, id: 'AUTO-1', enabled: false }))
      .rejects.toThrow(/Allow Editing/);
  });

  it('passes unrelated bridge errors through untouched', async () => {
    mockHome();
    vi.mocked(HomeKit.createAutomation).mockRejectedValue(
      new Error('Automation creation failed: Fire date is in the past.')
    );

    await expect(handleCreateAutomation({
      home: HOME_SLUG,
      name: 'X',
      trigger: { type: 'timer', hour: 4, minute: 0, recurrenceType: 'daily' },
      actions: [{ accessory: LIGHT_SLUG, on: true }],
    })).rejects.toThrow('Fire date is in the past.');
  });
});

describe('delete_scene tool', () => {
  it('deletes a free-standing scene by name', async () => {
    mockHome();
    vi.mocked(HomeKit.listScenes).mockResolvedValue([
      { id: 'S1', name: 'Movie Night', actionCount: 3 },
    ] as any);
    vi.mocked(HomeKit.deleteScene).mockResolvedValue({ success: true, sceneId: 'S1' } as any);

    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'delete_scene', arguments: { home: HOME_SLUG, name: 'movie night' } },
    }), OPEN_CALLER));
    const result = JSON.parse(response.result.content[0].text);
    expect(result.success).toBe(true);
    expect(HomeKit.deleteScene).toHaveBeenCalledWith('S1');
  });

  it('refuses to delete automation-owned scenes with guidance', async () => {
    mockHome();
    vi.mocked(HomeKit.listScenes).mockResolvedValue([
      { id: 'S2', name: 'Aircon Off Daily', actionCount: 6, automationName: 'Aircon Off Daily' },
    ] as any);

    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'delete_scene', arguments: { home: HOME_SLUG, name: 'Aircon Off Daily' } },
    }), OPEN_CALLER));
    expect(response.result.isError).toBe(true);
    expect(response.result.content[0].text).toContain('delete the automation instead');
    expect(HomeKit.deleteScene).not.toHaveBeenCalled();
  });
});

describe('create_scene tool', () => {
  it('creates a scene with translated action payloads', async () => {
    mockHome();
    vi.mocked(HomeKit.createScene).mockResolvedValue({
      id: 'S9', name: 'Evening lights', actionCount: 1,
    } as any);

    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: {
        name: 'create_scene',
        arguments: { home: HOME_SLUG, name: 'Evening lights', actions: [{ accessory: LIGHT_SLUG, on: true }] },
      },
    }), OPEN_CALLER));
    const result = JSON.parse(response.result.content[0].text);
    expect(result.success).toBe(true);
    expect(result.scene).toBe('Evening lights');
    expect(HomeKit.createScene).toHaveBeenCalledWith(
      HOME.id,
      'Evening lights',
      [{ accessoryId: ACCESSORIES[0].id, characteristicType: 'power_state', targetValue: true }],
    );
  });

  it('rejects invalid scene names before anything reaches the bridge', async () => {
    mockHome();

    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: {
        name: 'create_scene',
        arguments: { home: HOME_SLUG, name: '(evening)', actions: [{ accessory: LIGHT_SLUG, on: true }] },
      },
    }), OPEN_CALLER));
    expect(response.result.isError).toBe(true);
    expect(response.result.content[0].text).toContain('end with a letter or number');
    expect(HomeKit.createScene).not.toHaveBeenCalled();
  });
});

describe('update_scene tool', () => {
  it('refuses to modify automation-owned scenes with guidance', async () => {
    mockHome();
    vi.mocked(HomeKit.listScenes).mockResolvedValue([
      { id: 'S2', name: 'Aircon Off Daily', actionCount: 6, automationName: 'Aircon Off Daily' },
    ] as any);

    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'update_scene', arguments: { home: HOME_SLUG, name: 'Aircon Off Daily', new_name: 'Aircon Off' } },
    }), OPEN_CALLER));
    expect(response.result.isError).toBe(true);
    expect(response.result.content[0].text).toContain('delete or edit the automation instead');
    expect(HomeKit.updateScene).not.toHaveBeenCalled();
  });

  it('renames and replaces actions on a free-standing scene', async () => {
    mockHome();
    vi.mocked(HomeKit.listScenes).mockResolvedValue([
      { id: 'S1', name: 'Movie Night', actionCount: 3 },
    ] as any);
    vi.mocked(HomeKit.updateScene).mockResolvedValue({
      id: 'S1', name: 'Cinema Night', actionCount: 1,
    } as any);

    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: {
        name: 'update_scene',
        arguments: { home: HOME_SLUG, name: 'movie night', new_name: 'Cinema Night', actions: [{ accessory: LIGHT_SLUG, on: false }] },
      },
    }), OPEN_CALLER));
    const result = JSON.parse(response.result.content[0].text);
    expect(result.success).toBe(true);
    expect(HomeKit.updateScene).toHaveBeenCalledWith('S1', {
      name: 'Cinema Night',
      actions: [{ accessoryId: ACCESSORIES[0].id, characteristicType: 'power_state', targetValue: false }],
    });
  });
});

describe('handleDeleteAutomation', () => {
  it('deletes by id and reports success', async () => {
    mockHome();
    vi.mocked(HomeKit.deleteAutomation).mockResolvedValue({ success: true, automationId: 'AUTO-1' } as any);

    const result = await handleDeleteAutomation({ home: HOME_SLUG, id: 'AUTO-1' });
    expect(HomeKit.deleteAutomation).toHaveBeenCalledWith('AUTO-1');
    expect(result).toEqual({ success: true, id: 'AUTO-1', home: HOME_SLUG, message: 'Automation deleted' });
  });
});

// ---------------------------------------------------------------------------
// Condition groups: any-of and not (mirror test_homes_automations.py)
//
// HomeKit conditions are a predicate tree. A relay that reads the tree marks
// the trigger `conditionGroups: true`; before that, every compound was
// flattened into the plain all-of list, so "alarm is home OR off" read as
// "home AND off".
// ---------------------------------------------------------------------------

const ALARM_ID = ACCESSORIES[2].id;
const MOTION_ID = ACCESSORIES[1].id;
const ALARM_HOME = {
  type: 'characteristic', accessoryId: ALARM_ID, accessoryName: 'Alarm',
  characteristicType: 'security_system_current_state', operator: 'equalTo', value: 0,
};
const ALARM_OFF = { ...ALARM_HOME, value: 3 };
const MOTION_ON = {
  type: 'characteristic', accessoryId: MOTION_ID, accessoryName: 'Hall Motion',
  characteristicType: 'motion_detected', operator: 'equalTo', value: true,
};
const AT_FIVE = [{ type: 'calendar', calendarComponents: { hour: 5, minute: 0 } }];

function groupedAutomation(conditions: unknown[], { exact = true, id = 'AUTO-G' } = {}) {
  const trigger: Record<string, unknown> = { type: 'event', events: AT_FIVE, conditions, activationState: 'enabled' };
  if (exact) trigger.conditionGroups = true;
  return {
    id, name: 'Alert: Check Alarm Armed', isEnabled: true, trigger,
    actions: [{ accessoryId: ACCESSORIES[0].id, characteristicType: 'power_state', targetValue: true }],
  };
}

const mcp = (accessory: string, characteristic: string, value: unknown) =>
  ({ type: 'characteristic', accessory, characteristic, value });

describe('condition groups: read', () => {
  it('reads an any-of as an or block', async () => {
    const n = normalizeAutomation(groupedAutomation([{ type: 'group', operator: 'or', conditions: [ALARM_HOME, ALARM_OFF] }]), await index());
    expect(n.trigger.conditions).toEqual([{
      operator: 'or',
      conditions: [mcp(ALARM_SLUG, 'alarm_state', 'home'), mcp(ALARM_SLUG, 'alarm_state', 'off')],
    }]);
    expect(n.editable).toBe(true);
    expect(n.trigger.conditionsNote).toBeUndefined();
  });

  it('reads not and nesting', async () => {
    const nested = { type: 'group', operator: 'not', conditions: [
      { type: 'group', operator: 'or', conditions: [
        ALARM_OFF,
        { type: 'group', operator: 'and', conditions: [ALARM_HOME, MOTION_ON] },
      ] },
    ] };
    const n = normalizeAutomation(groupedAutomation([nested, MOTION_ON]), await index());
    expect(n.trigger.conditions).toEqual([
      { operator: 'not', conditions: [
        { operator: 'or', conditions: [
          mcp(ALARM_SLUG, 'alarm_state', 'off'),
          { operator: 'and', conditions: [mcp(ALARM_SLUG, 'alarm_state', 'home'), mcp(MOTION_SLUG, 'motion', true)] },
        ] },
      ] },
      mcp(MOTION_SLUG, 'motion', true),
    ]);
  });

  it('reads a plain all-of exactly as it always has', async () => {
    const n = normalizeAutomation(groupedAutomation([ALARM_HOME, MOTION_ON]), await index());
    expect(n.trigger.conditions).toEqual([mcp(ALARM_SLUG, 'alarm_state', 'home'), mcp(MOTION_SLUG, 'motion', true)]);
    expect(n.trigger.conditionsNote).toBeUndefined();
  });

  it('says an older relay cannot tell all-of from any-of when there are several', async () => {
    // Exactly what production showed for "Alert: Check Alarm Armed".
    const n = normalizeAutomation(groupedAutomation([ALARM_HOME, ALARM_OFF], { exact: false }), await index());
    expect(n.trigger.conditionsNote).toBe(CONDITIONS_UNKNOWN_NOTE);
    expect(CONDITIONS_UNKNOWN_NOTE).toContain('ALL or ANY');
    expect(n.editable).toBe(true); // actions, name and enabled still change
  });

  it('does not flag one condition from an older relay', async () => {
    const n = normalizeAutomation(groupedAutomation([ALARM_HOME], { exact: false }), await index());
    expect(n.trigger.conditionsNote).toBeUndefined();
  });

  it("reads the comparison from the relay's own key", async () => {
    // The relay sends "operator"; this used to read "comparisonOperator", so an
    // above/below condition read as an equality and counted as editable.
    const above = { ...MOTION_ON, characteristicType: 'current_temperature', operator: 'greaterThan', value: 20 };
    const n = normalizeAutomation(groupedAutomation([above]), await index());
    expect(n.trigger.conditions[0].operator).toBe('greaterThan');
    expect(n.editable).toBe(false);
  });

  it('looks inside groups for editable', async () => {
    const night = { type: 'group', operator: 'or', conditions: [
      { type: 'significantEvent', afterEvent: 'sunset', offsetMinutes: -30 },
      { type: 'significantEvent', beforeEvent: 'sunrise' },
    ] };
    const n = normalizeAutomation(groupedAutomation([night]), await index());
    expect(n.editable).toBe(false);
    expect(n.trigger.conditions).toEqual([{ operator: 'or', conditions: [
      { type: 'significantEvent', afterEvent: 'sunset', offsetMinutes: -30 },
      { type: 'significantEvent', beforeEvent: 'sunrise' },
    ] }]);
  });
});

describe('condition groups: write', () => {
  it('round-trips exactly', async () => {
    const idx = await index();
    const n = normalizeAutomation(groupedAutomation([{ type: 'group', operator: 'or', conditions: [ALARM_HOME, ALARM_OFF] }]), idx);
    expect(buildTriggerPayload(n.trigger, idx).conditions).toEqual([{ type: 'group', operator: 'or', conditions: [
      { type: 'characteristic', accessoryId: ALARM_ID, characteristicType: 'security_system_current_state', value: 0 },
      { type: 'characteristic', accessoryId: ALARM_ID, characteristicType: 'security_system_current_state', value: 3 },
    ] }]);
  });

  it('round-trips nesting', async () => {
    const idx = await index();
    const nested: any[] = [{ type: 'group', operator: 'not', conditions: [
      { type: 'group', operator: 'or', conditions: [
        ALARM_OFF, { type: 'group', operator: 'and', conditions: [ALARM_HOME, MOTION_ON] },
      ] },
    ] }, MOTION_ON];
    const strip = (c: any): any => c.type === 'group'
      ? { type: 'group', operator: c.operator, conditions: c.conditions.map(strip) }
      : { type: c.type, accessoryId: c.accessoryId, characteristicType: c.characteristicType, value: c.value };
    const payload = buildTriggerPayload(normalizeAutomation(groupedAutomation(nested), idx).trigger, idx);
    expect(payload.conditions).toEqual(nested.map(strip));
  });

  it('refuses a group without a valid operator', async () => {
    const idx = await index();
    for (const bad of [
      { conditions: [mcp(ALARM_SLUG, 'alarm_state', 'home')] },
      { operator: 'xor', conditions: [mcp(ALARM_SLUG, 'alarm_state', 'home')] },
      { operator: 'or', conditions: [] },
    ]) {
      expect(() => buildTriggerPayload({ type: 'event', events: AT_FIVE, conditions: [bad] }, idx))
        .toThrow(/condition group/);
    }
  });

  it('refuses a non-equality operator rather than dropping it', async () => {
    // It used to be ignored, and the relay wrote an equality.
    const idx = await index();
    expect(() => buildTriggerPayload({ type: 'event', events: AT_FIVE, conditions: [
      { ...mcp(MOTION_SLUG, 'current_temp', 20), operator: 'greaterThan' },
    ] }, idx)).toThrow(/equality only/);
  });

  it('finds groups', () => {
    expect(hasConditionGroup([{ type: 'group', operator: 'or', conditions: [] }])).toBe(true);
    expect(hasConditionGroup([{ operator: 'not', conditions: [ALARM_HOME] }])).toBe(true);
    expect(hasConditionGroup([ALARM_HOME, MOTION_ON])).toBe(false);
    expect(hasConditionGroup(undefined)).toBe(false);
  });
});

describe('condition groups: older relays', () => {
  it('knows when the combination is unknown', () => {
    expect(conditionsCombinationUnknown(groupedAutomation([ALARM_HOME, ALARM_OFF], { exact: false }).trigger)).toBe(true);
    expect(conditionsCombinationUnknown(groupedAutomation([ALARM_HOME, ALARM_OFF]).trigger)).toBe(false);
    expect(conditionsCombinationUnknown(groupedAutomation([ALARM_HOME], { exact: false }).trigger)).toBe(false);
    expect(conditionsCombinationUnknown({ type: 'timer' })).toBe(false);
  });

  it('knows which relays write groups', () => {
    expect(relayWritesConditionGroups({ automations: [], conditionGroups: true })).toBe(true);
    // A relay page older than its app drops the envelope's flag; a trigger still says it.
    expect(relayWritesConditionGroups({ automations: [groupedAutomation([])] })).toBe(true);
    expect(relayWritesConditionGroups({ automations: [groupedAutomation([ALARM_HOME], { exact: false })] })).toBe(false);
    expect(relayWritesConditionGroups({ automations: [] })).toBe(false);
  });
});

describe('condition groups: create/update_automation', () => {
  const GROUP_TRIGGER = { type: 'event', events: AT_FIVE, conditions: [{ operator: 'or', conditions: [
    mcp(ALARM_SLUG, 'alarm_state', 'home'), mcp(ALARM_SLUG, 'alarm_state', 'off'),
  ] }] };

  function relay(answer: { automations: any[]; conditionGroups?: boolean }) {
    mockHome();
    vi.mocked(HomeKit.listAutomationsResult).mockResolvedValue(answer as any);
    const echo = (trigger: any) => ({ ...groupedAutomation([]), trigger: { ...trigger, conditionGroups: true } });
    vi.mocked(HomeKit.updateAutomation).mockImplementation(async (_id: string, params: any) =>
      echo(params.trigger ?? answer.automations[0].trigger) as any);
    vi.mocked(HomeKit.createAutomation).mockImplementation(async (_h: string, _n: string, trigger: any) => echo(trigger) as any);
  }

  it('update refuses a trigger rewrite it cannot read', async () => {
    relay({ automations: [groupedAutomation([ALARM_HOME, ALARM_OFF], { exact: false })] });
    const flat = { type: 'event', events: [{ type: 'calendar', calendarComponents: { hour: 6, minute: 0 } }],
      conditions: [mcp(ALARM_SLUG, 'alarm_state', 'home'), mcp(ALARM_SLUG, 'alarm_state', 'off')] };
    await expect(handleUpdateAutomation({ home: HOME_SLUG, id: 'AUTO-G', trigger: flat }))
      .rejects.toThrow(CONDITIONS_UNKNOWN_ERROR);
    expect(HomeKit.updateAutomation).not.toHaveBeenCalled();
  });

  it('update still changes actions on an older relay', async () => {
    relay({ automations: [groupedAutomation([ALARM_HOME, ALARM_OFF], { exact: false })] });
    const result = await handleUpdateAutomation({ home: HOME_SLUG, id: 'AUTO-G', actions: [{ accessory: LIGHT_SLUG, on: false }] });
    expect(result.automation).toBeDefined();
    expect(vi.mocked(HomeKit.updateAutomation).mock.calls[0][1]).not.toHaveProperty('trigger');
  });

  it('update refuses a group an older relay would drop', async () => {
    relay({ automations: [groupedAutomation([ALARM_HOME], { exact: false })] });
    await expect(handleUpdateAutomation({ home: HOME_SLUG, id: 'AUTO-G', trigger: GROUP_TRIGGER }))
      .rejects.toThrow(CONDITION_GROUPS_UNSUPPORTED_ERROR);
    expect(HomeKit.updateAutomation).not.toHaveBeenCalled();
  });

  it('update sends the group to a relay that reads them', async () => {
    relay({ automations: [groupedAutomation([{ type: 'group', operator: 'or', conditions: [ALARM_HOME, MOTION_ON] }])], conditionGroups: true });
    const result = await handleUpdateAutomation({ home: HOME_SLUG, id: 'AUTO-G', trigger: GROUP_TRIGGER });
    const sent = (vi.mocked(HomeKit.updateAutomation).mock.calls[0][1] as any).trigger.conditions;
    expect(sent[0]).toMatchObject({ type: 'group', operator: 'or' });
    expect(sent[0].conditions.map((c: any) => c.value)).toEqual([0, 3]);
    expect(result.automation.trigger.conditions[0].operator).toBe('or');
  });

  it('create refuses a group an older relay would drop', async () => {
    relay({ automations: [] });
    await expect(handleCreateAutomation({
      home: HOME_SLUG, name: 'Alarm check', trigger: GROUP_TRIGGER, actions: [{ accessory: LIGHT_SLUG, on: true }],
    })).rejects.toThrow(CONDITION_GROUPS_UNSUPPORTED_ERROR);
    expect(HomeKit.createAutomation).not.toHaveBeenCalled();
  });

  it('create sends the group to a relay that reads them', async () => {
    relay({ automations: [], conditionGroups: true });
    await handleCreateAutomation({
      home: HOME_SLUG, name: 'Alarm check', trigger: GROUP_TRIGGER, actions: [{ accessory: LIGHT_SLUG, on: true }],
    });
    const trigger = vi.mocked(HomeKit.createAutomation).mock.calls[0][2] as any;
    expect(trigger.conditions[0]).toMatchObject({ type: 'group', operator: 'or' });
  });

  it('create without groups does not ask', async () => {
    relay({ automations: [] });
    await handleCreateAutomation({
      home: HOME_SLUG, name: 'Alarm check',
      trigger: { type: 'event', events: AT_FIVE, conditions: [mcp(ALARM_SLUG, 'alarm_state', 'home')] },
      actions: [{ accessory: LIGHT_SLUG, on: true }],
    });
    expect(HomeKit.listAutomationsResult).not.toHaveBeenCalled();
    expect(HomeKit.createAutomation).toHaveBeenCalled();
  });

  it('passes the relay\'s conditionGroups through automations.list', async () => {
    relay({ automations: [], conditionGroups: true });
    const { executeHomeKitAction } = await import('@/relay/local-handler');
    expect(await executeHomeKitAction('automations.list', { homeId: HOME.id })).toEqual({ automations: [], conditionGroups: true });
  });
});
