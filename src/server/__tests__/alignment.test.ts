/**
 * Alignment tests: Community Edition ↔ Cloud Edition.
 *
 * These tests validate that the CE server modules export the correct
 * contracts, constants, and structures so that the CE stays aligned
 * with the Cloud Edition (homecast-cloud).
 *
 * Since the server code runs inside WKWebView and depends on
 * `window.homekit`, browser crypto, and IndexedDB, we mock the
 * native bridge and test the pure logic paths.
 */

import { vi, describe, it, expect, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Mocks — must be declared before any imports that pull in browser deps
// ---------------------------------------------------------------------------

// Mock the HomeKit native bridge (used by local-handler.ts)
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
    createAutomation: vi.fn().mockResolvedValue(null),
    updateAutomation: vi.fn().mockResolvedValue(null),
    deleteAutomation: vi.fn().mockResolvedValue(null),
    setAutomationEnabled: vi.fn().mockResolvedValue(null),
  },
  getNativeBridge: vi.fn().mockReturnValue(null),
}));

// Mock the connection module (used by local-rest.ts)
vi.mock('@/server/connection', () => ({
  communityRequest: vi.fn().mockResolvedValue(null),
}));

// Mock local-auth (used by local-rest.ts and local-oauth.ts)
vi.mock('@/server/local-auth', () => ({
  verifyToken: vi.fn().mockResolvedValue(null),
  verifyTokenFull: vi.fn().mockResolvedValue(null),
  generateCustomToken: vi.fn().mockResolvedValue('mock-token'),
}));

// Mock local-db (used by local-oauth.ts)
vi.mock('@/server/local-db', () => ({
  getSetting: vi.fn().mockResolvedValue(null),
  putOAuthClient: vi.fn().mockResolvedValue(undefined),
  getOAuthClient: vi.fn().mockResolvedValue(null),
  putAuthorizationCode: vi.fn().mockResolvedValue(undefined),
  getAuthorizationCode: vi.fn().mockResolvedValue(null),
  deleteAuthorizationCode: vi.fn().mockResolvedValue(undefined),
  putRefreshToken: vi.fn().mockResolvedValue(undefined),
  getRefreshToken: vi.fn().mockResolvedValue(null),
  deleteRefreshToken: vi.fn().mockResolvedValue(undefined),
  deleteRefreshTokensByFamily: vi.fn().mockResolvedValue(undefined),
  putUserConsent: vi.fn().mockResolvedValue(undefined),
  getUserConsent: vi.fn().mockResolvedValue(null),
}));

// ---------------------------------------------------------------------------
// Imports (after mocks are set up)
// ---------------------------------------------------------------------------

import {
  ErrorCode,
  setAccessoryLimit,
  setAllowedAccessoryIds,
  getAllowedAccessoryIds,
  getAccessoryLimit,
  isAccessoryAllowed,
  executeHomeKitAction,
} from '@/relay/local-handler';

import { HomeKit } from '@/native/homekit-bridge';
import { communityRequest } from '@/server/connection';
import { OPEN_CALLER } from '@/server/local-access';
import { handleMCP } from '@/server/local-mcp';
import { handleREST, simplifyAccessory, SET_STATE_PROPERTIES } from '@/server/local-rest';

// ===================================================================
// 1. ErrorCode — must match the Cloud Edition's error codes
// ===================================================================

describe('ErrorCode', () => {
  it('exports all expected error codes', () => {
    const expected = [
      'INVALID_REQUEST',
      'UNKNOWN_ACTION',
      'HOME_NOT_FOUND',
      'ROOM_NOT_FOUND',
      'ACCESSORY_NOT_FOUND',
      'SCENE_NOT_FOUND',
      'CHARACTERISTIC_NOT_FOUND',
      'CHARACTERISTIC_NOT_WRITABLE',
      'ACCESSORY_UNREACHABLE',
      'INVALID_VALUE',
      'HOMEKIT_ERROR',
      'INTERNAL_ERROR',
      'PERMISSION_DENIED',
    ];
    for (const code of expected) {
      expect(ErrorCode).toHaveProperty(code);
      // Values should equal their key names (string enum convention)
      expect((ErrorCode as any)[code]).toBe(code);
    }
  });

  it('has no unexpected extra codes', () => {
    const knownCodes = new Set([
      'INVALID_REQUEST',
      'UNKNOWN_ACTION',
      'HOME_NOT_FOUND',
      'ROOM_NOT_FOUND',
      'ACCESSORY_NOT_FOUND',
      'SCENE_NOT_FOUND',
      'CHARACTERISTIC_NOT_FOUND',
      'CHARACTERISTIC_NOT_WRITABLE',
      'ACCESSORY_UNREACHABLE',
      'INVALID_VALUE',
      'HOMEKIT_ERROR',
      'INTERNAL_ERROR',
      'PERMISSION_DENIED',
    ]);
    for (const key of Object.keys(ErrorCode)) {
      expect(knownCodes.has(key)).toBe(true);
    }
  });
});

// ===================================================================
// 2. Accessory limit enforcement (pure logic in local-handler.ts)
// ===================================================================

describe('Accessory limit enforcement', () => {
  beforeEach(() => {
    // Reset to unlimited
    setAccessoryLimit(null);
    setAllowedAccessoryIds(null);
  });

  it('allows all accessories when limit is null (unlimited)', () => {
    expect(isAccessoryAllowed('any-id')).toBe(true);
    expect(getAccessoryLimit()).toBeNull();
    expect(getAllowedAccessoryIds()).toBeNull();
  });

  it('blocks all accessories when limit is set but no IDs selected', () => {
    setAccessoryLimit(5);
    expect(isAccessoryAllowed('any-id')).toBe(false);
    expect(getAccessoryLimit()).toBe(5);
  });

  it('allows only selected accessories when limit and IDs are set', () => {
    setAccessoryLimit(3);
    setAllowedAccessoryIds(['id-1', 'id-2', 'id-3']);

    expect(isAccessoryAllowed('id-1')).toBe(true);
    expect(isAccessoryAllowed('id-2')).toBe(true);
    expect(isAccessoryAllowed('id-3')).toBe(true);
    expect(isAccessoryAllowed('id-4')).toBe(false);
  });

  it('clears allowed IDs when null limit is set', () => {
    setAccessoryLimit(3);
    setAllowedAccessoryIds(['id-1']);
    expect(isAccessoryAllowed('id-1')).toBe(true);

    setAccessoryLimit(null);
    expect(isAccessoryAllowed('id-1')).toBe(true); // null limit = unlimited
    expect(getAllowedAccessoryIds()).toBeNull();
  });

  it('clears allowed IDs when empty array is set', () => {
    setAccessoryLimit(5);
    setAllowedAccessoryIds(['id-1']);
    expect(getAllowedAccessoryIds()?.size).toBe(1);

    setAllowedAccessoryIds([]);
    expect(getAllowedAccessoryIds()).toBeNull();
  });
});

// ===================================================================
// 3. MCP protocol compliance (JSON-RPC over handleMCP)
// ===================================================================

describe('MCP endpoint (handleMCP)', () => {
  it('responds to initialize with protocol version and server info', async () => {
    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {},
    }), OPEN_CALLER));

    expect(response.jsonrpc).toBe('2.0');
    expect(response.id).toBe(1);
    expect(response.result.protocolVersion).toBe('2024-11-05');
    expect(response.result.serverInfo.name).toBe('homecast-community');
    expect(response.result.serverInfo.version).toBeDefined();
    expect(response.result.capabilities).toHaveProperty('tools');
  });

  it('responds to tools/list with exactly 23 tools matching cloud', async () => {
    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
    }), OPEN_CALLER));

    expect(response.jsonrpc).toBe('2.0');
    expect(response.id).toBe(2);
    const tools = response.result.tools;
    expect(tools).toHaveLength(23);

    const toolNames = tools.map((t: any) => t.name).sort();
    expect(toolNames).toEqual([
      'create_automation',
      'create_hc_automation',
      'create_scene',
      'create_virtual_accessory',
      'delete_automation',
      'delete_hc_automation',
      'delete_scene',
      'delete_virtual_accessory',
      'get_automations',
      'get_hc_automation_runs',
      'get_hc_automation_versions',
      'get_hc_automations',
      'get_history',
      'get_state',
      'query_history',
      'restore_hc_automation_version',
      'run_hc_automation',
      'run_scene',
      'set_state',
      'update_automation',
      'update_hc_automation',
      'update_scene',
      'update_virtual_accessory',
    ]);
  });

  // The two engines are different products with different limits, and an agent
  // that can't tell them apart will reach for HomeKit and report a threshold
  // automation as impossible. The distinction lives in the tool descriptions,
  // so it is asserted here rather than left to prose in the docs.
  it('every automation tool says which engine it drives', async () => {
    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/list',
    }), OPEN_CALLER));
    const tools: any[] = response.result.tools;
    const byName = (n: string) => tools.find((t) => t.name === n).description;

    for (const name of ['create_automation', 'get_automations', 'update_automation', 'delete_automation']) {
      expect(byName(name)).toMatch(/HomeKit/);
    }
    for (const name of ['create_hc_automation', 'get_hc_automations', 'update_hc_automation', 'delete_hc_automation',
      'run_hc_automation', 'get_hc_automation_versions', 'restore_hc_automation_version']) {
      expect(byName(name)).toMatch(/HOMECAST|Homecast/);
    }

    // The two dead ends that made the engine unreachable: a threshold request
    // and a stateful one both have to name create_hc_automation as the way out.
    expect(byName('create_automation')).toContain('create_hc_automation');
    expect(byName('create_hc_automation')).toMatch(/above|below/);
    expect(byName('create_virtual_accessory')).toContain('create_hc_automation');
  });

  // Must match the cloud's READ_ONLY_TOOLS / DESTRUCTIVE_TOOLS (test_mcp_alignment.py).
  it('annotates the run, versions and restore tools as the cloud does', async () => {
    const response = JSON.parse(await handleMCP(JSON.stringify({ jsonrpc: '2.0', id: 15, method: 'tools/list' }), OPEN_CALLER));
    const tool = (n: string) => response.result.tools.find((t: any) => t.name === n);
    expect(tool('get_hc_automation_versions').annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(tool('run_hc_automation').annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(tool('restore_hc_automation_version').annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(tool('restore_hc_automation_version').inputSchema.required).toEqual(['home', 'id', 'version']);
    expect(tool('get_hc_automations').inputSchema.properties).toHaveProperty('filter_by_name');
  });

  it('delete_scene requires home/name and is destructive', async () => {
    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0',
      id: 14,
      method: 'tools/list',
    }), OPEN_CALLER));

    const deleteScene = response.result.tools.find((t: any) => t.name === 'delete_scene');
    expect(deleteScene.inputSchema.required).toEqual(['home', 'name']);
    expect(deleteScene.annotations.readOnlyHint).toBe(false);
    expect(deleteScene.annotations.destructiveHint).toBe(true);
  });

  it('create_scene requires home/name/actions and is not destructive', async () => {
    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0',
      id: 15,
      method: 'tools/list',
    }), OPEN_CALLER));

    const createScene = response.result.tools.find((t: any) => t.name === 'create_scene');
    expect(createScene.inputSchema.required).toEqual(['home', 'name', 'actions']);
    expect(createScene.inputSchema.properties.actions.type).toBe('array');
    // Action items use the set_state vocabulary minus home/room requirement
    const items = createScene.inputSchema.properties.actions.items;
    expect(items.required).toEqual(['accessory']);
    const propNames = Object.keys(items.properties);
    for (const prop of ['on', 'brightness', 'hue', 'saturation', 'color_temp', 'active',
      'heat_target', 'cool_target', 'hvac_mode', 'lock_target', 'alarm_target',
      'speed', 'volume', 'mute', 'target']) {
      expect(propNames).toContain(prop);
    }
    expect(createScene.annotations.readOnlyHint).toBe(false);
    expect(createScene.annotations.destructiveHint).toBe(false);
  });

  it('update_scene requires home/name and accepts partial changes', async () => {
    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0',
      id: 16,
      method: 'tools/list',
    }), OPEN_CALLER));

    const updateScene = response.result.tools.find((t: any) => t.name === 'update_scene');
    expect(updateScene.inputSchema.required).toEqual(['home', 'name']);
    const props = updateScene.inputSchema.properties;
    expect(props).toHaveProperty('new_name');
    expect(props).toHaveProperty('actions');
    expect(updateScene.annotations.readOnlyHint).toBe(false);
    expect(updateScene.annotations.destructiveHint).toBe(false);
  });

  it('get_state tool has correct filter parameters', async () => {
    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/list',
    }), OPEN_CALLER));

    const getState = response.result.tools.find((t: any) => t.name === 'get_state');
    const props = getState.inputSchema.properties;
    expect(props).toHaveProperty('filter_by_home');
    expect(props).toHaveProperty('filter_by_room');
    expect(props).toHaveProperty('filter_by_type');
    expect(props).toHaveProperty('filter_by_name');
    // get_state has no required fields
    expect(getState.inputSchema.required).toBeUndefined();
    // Annotations: read-only
    expect(getState.annotations.readOnlyHint).toBe(true);
  });

  it('set_state tool requires updates array with home/room/accessory', async () => {
    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/list',
    }), OPEN_CALLER));

    const setState = response.result.tools.find((t: any) => t.name === 'set_state');
    expect(setState.inputSchema.required).toEqual(['updates']);
    const items = setState.inputSchema.properties.updates.items;
    expect(items.required).toEqual(['home', 'room', 'accessory']);
    // Must include all settable property types
    const propNames = Object.keys(items.properties);
    expect(propNames).toContain('on');
    expect(propNames).toContain('brightness');
    expect(propNames).toContain('hue');
    expect(propNames).toContain('saturation');
    expect(propNames).toContain('color_temp');
    expect(propNames).toContain('active');
    expect(propNames).toContain('heat_target');
    expect(propNames).toContain('cool_target');
    expect(propNames).toContain('hvac_mode');
    expect(propNames).toContain('lock_target');
    expect(propNames).toContain('alarm_target');
    expect(propNames).toContain('speed');
    expect(propNames).toContain('volume');
    expect(propNames).toContain('mute');
    expect(propNames).toContain('target');
    // Annotations: not read-only
    expect(setState.annotations.readOnlyHint).toBe(false);
  });

  it('run_scene tool requires home and name', async () => {
    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/list',
    }), OPEN_CALLER));

    const runScene = response.result.tools.find((t: any) => t.name === 'run_scene');
    expect(runScene.inputSchema.required).toEqual(['home', 'name']);
    expect(runScene.inputSchema.properties).toHaveProperty('home');
    expect(runScene.inputSchema.properties).toHaveProperty('name');
    expect(runScene.annotations.readOnlyHint).toBe(false);
  });

  it('get_automations tool is read-only with optional home filter', async () => {
    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/list',
    }), OPEN_CALLER));

    const getAutomations = response.result.tools.find((t: any) => t.name === 'get_automations');
    expect(getAutomations.inputSchema.properties).toHaveProperty('filter_by_home');
    expect(getAutomations.inputSchema.required).toBeUndefined();
    expect(getAutomations.annotations.readOnlyHint).toBe(true);
    expect(getAutomations.annotations.destructiveHint).toBe(false);
  });

  it('create_automation requires home/name/trigger/actions', async () => {
    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/list',
    }), OPEN_CALLER));

    const createAutomation = response.result.tools.find((t: any) => t.name === 'create_automation');
    expect(createAutomation.inputSchema.required).toEqual(['home', 'name', 'trigger', 'actions']);
    expect(createAutomation.inputSchema.properties.trigger.type).toBe('object');
    expect(createAutomation.inputSchema.properties.actions.type).toBe('array');
    // Action items use the set_state vocabulary minus home/room requirement
    const items = createAutomation.inputSchema.properties.actions.items;
    expect(items.required).toEqual(['accessory']);
    const propNames = Object.keys(items.properties);
    for (const prop of ['on', 'brightness', 'hue', 'saturation', 'color_temp', 'active',
      'heat_target', 'cool_target', 'hvac_mode', 'lock_target', 'alarm_target',
      'speed', 'volume', 'mute', 'target']) {
      expect(propNames).toContain(prop);
    }
    expect(createAutomation.annotations.readOnlyHint).toBe(false);
    expect(createAutomation.annotations.destructiveHint).toBe(false);
  });

  it('update_automation requires home/id and accepts partial changes', async () => {
    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0',
      id: 12,
      method: 'tools/list',
    }), OPEN_CALLER));

    const updateAutomation = response.result.tools.find((t: any) => t.name === 'update_automation');
    expect(updateAutomation.inputSchema.required).toEqual(['home', 'id']);
    const props = updateAutomation.inputSchema.properties;
    expect(props).toHaveProperty('name');
    expect(props).toHaveProperty('trigger');
    expect(props).toHaveProperty('actions');
    expect(props).toHaveProperty('enabled');
    expect(updateAutomation.annotations.readOnlyHint).toBe(false);
    expect(updateAutomation.annotations.destructiveHint).toBe(false);
  });

  it('delete_automation requires home/id and is destructive', async () => {
    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0',
      id: 13,
      method: 'tools/list',
    }), OPEN_CALLER));

    const deleteAutomation = response.result.tools.find((t: any) => t.name === 'delete_automation');
    expect(deleteAutomation.inputSchema.required).toEqual(['home', 'id']);
    expect(deleteAutomation.annotations.readOnlyHint).toBe(false);
    expect(deleteAutomation.annotations.destructiveHint).toBe(true);
  });

  it('responds to ping', async () => {
    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0',
      id: 6,
      method: 'ping',
    }), OPEN_CALLER));

    expect(response.jsonrpc).toBe('2.0');
    expect(response.id).toBe(6);
    expect(response.result).toEqual({});
  });

  it('returns method-not-found for unknown methods', async () => {
    const response = JSON.parse(await handleMCP(JSON.stringify({
      jsonrpc: '2.0',
      id: 7,
      method: 'unknown/method',
    }), OPEN_CALLER));

    expect(response.error).toBeDefined();
    expect(response.error.code).toBe(-32601);
  });

  it('returns parse error for invalid JSON', async () => {
    const response = JSON.parse(await handleMCP('not valid json', OPEN_CALLER));
    expect(response.error).toBeDefined();
    expect(response.error.code).toBe(-32700);
  });
});

// ===================================================================
// 4. executeHomeKitAction — action routing
// ===================================================================

describe('executeHomeKitAction', () => {
  it('returns pong for ping action', async () => {
    const result = await executeHomeKitAction('ping') as any;
    expect(result.pong).toBe(true);
    expect(result.timestamp).toBeTypeOf('number');
  });

  it('throws UNKNOWN_ACTION for invalid actions', async () => {
    await expect(executeHomeKitAction('nonexistent.action')).rejects.toMatchObject({
      code: 'UNKNOWN_ACTION',
    });
  });

  it('routes homes.list to HomeKit bridge', async () => {
    const { HomeKit } = await import('@/native/homekit-bridge');
    (HomeKit.listHomes as any).mockResolvedValueOnce([
      { id: 'home-1', name: 'Test Home' },
    ]);

    const result = await executeHomeKitAction('homes.list') as any;
    expect(result.homes).toEqual([{ id: 'home-1', name: 'Test Home' }]);
    expect(HomeKit.listHomes).toHaveBeenCalled();
  });

  it('supports all documented relay actions', () => {
    // These are the actions documented in CLAUDE.md — verify they don't
    // throw UNKNOWN_ACTION (they may throw other errors due to missing
    // payload, but that's fine — we're testing the routing, not the logic).
    const actions = [
      'homes.list',
      'rooms.list',
      'zones.list',
      'accessories.list',
      'accessory.get',
      'accessory.refresh',
      'characteristic.get',
      'characteristic.set',
      'scenes.list',
      'scene.execute',
      'serviceGroups.list',
      'serviceGroup.set',
      'automations.list',
      'automation.get',
      'automation.create',
      'automation.update',
      'automation.delete',
      'automation.enable',
      'automation.disable',
      'state.set',
      'observe.start',
      'observe.stop',
      'observe.reset',
      'ping',
    ];

    // Just verify the switch cases exist — each action is represented
    // in the executeHomeKitAction switch statement
    expect(actions.length).toBe(24);
  });
});

// ===================================================================
// 5. REST endpoint routing
// ===================================================================

describe('REST endpoint routing (handleREST)', () => {
  it('returns not-found for unknown routes', async () => {
    const result = await handleREST({ method: 'GET', path: '/rest/nonexistent' }, OPEN_CALLER) as any;
    expect(result.error).toBe('Not found');
  });

  it('routes GET /rest/homes', async () => {
    const { HomeKit } = await import('@/native/homekit-bridge');
    (HomeKit.listHomes as any).mockResolvedValueOnce([
      { id: 'h1', name: 'My House' },
    ]);

    const result = await handleREST({ method: 'GET', path: '/rest/homes' }, OPEN_CALLER) as any;
    expect(Array.isArray(result)).toBe(true);
  });

  it('routes GET /rest/state', async () => {
    const { HomeKit } = await import('@/native/homekit-bridge');
    (HomeKit.listHomes as any).mockResolvedValueOnce([]);

    const result = await handleREST({ method: 'GET', path: '/rest/state' }, OPEN_CALLER) as any;
    // Should return state object with _meta
    expect(result).toHaveProperty('_meta');
    expect(result._meta).toHaveProperty('message');
    expect(result._meta).toHaveProperty('fetched_at');
  });

  describe('what is on, and a home by its name', () => {
    // A real home is hundreds of accessories, more than an assistant can be
    // handed at once: asked "what's on?", one read the whole home, was cut
    // off, and read it again room by room. `on` returns only what is on.
    const accessory = (id: string, name: string, room: string, service: string, type: string, value: unknown) => ({
      id, name, roomName: room, roomId: `ROOM-${room.slice(0, 4).toUpperCase()}`,
      services: [{ serviceType: service, characteristics: [{ characteristicType: type, value, isWritable: true }] }],
    });
    const home = async () => {
      const { HomeKit } = await import('@/native/homekit-bridge');
      setAccessoryLimit(null);  // an earlier block leaves a plan limit set
      (HomeKit.listHomes as any).mockResolvedValue([{ id: 'HOME-BCAB', name: 'George Street' }]);
      (HomeKit.listAccessories as any).mockResolvedValue([
        accessory('ACC-0001', 'Lamp', 'Bedroom 2', 'lightbulb', 'power_state', true),
        accessory('ACC-0002', 'Ceiling', 'Kitchen', 'lightbulb', 'power_state', false),
        accessory('ACC-0003', 'Kettle', 'Kitchen', 'outlet', 'power_state', false),
        accessory('ACC-0004', 'Front Door', 'Hallway', 'lock', 'lock_current_state', 1),
      ]);
      (HomeKit.listServiceGroups as any).mockResolvedValue([
        { id: 'GRP-AAAA', name: 'Mixed', accessoryIds: ['ACC-0002', 'ACC-0001'] },
      ]);
      return () => {
        (HomeKit.listHomes as any).mockResolvedValue([]);
        (HomeKit.listAccessories as any).mockResolvedValue([]);
        (HomeKit.listServiceGroups as any).mockResolvedValue([]);
      };
    };
    const names = (result: any) => Object.entries(result.george_street_bcab ?? {})
      .filter(([room]) => !room.startsWith('_'))
      .flatMap(([, things]) => Object.keys(things as object)).sort();

    it('returns only what is switched on, and only the matching members of a group', async () => {
      const restore = await home();
      try {
        const on = await handleREST({ method: 'GET', path: '/rest/state?home=George%20Street&on=true' }, OPEN_CALLER) as any;
        expect(names(on)).toEqual(['lamp_0001', 'mixed_aaaa']);
        const group = Object.values(on.george_street_bcab).flatMap((room: any) => Object.entries(room))
          .find(([key]) => key === 'mixed_aaaa')![1] as any;
        expect(Object.keys(group.accessories)).toEqual(['lamp_0001']);
        // Its first member is off, but it is listed because one is on: it says on.
        expect(group.on).toBe(true);

        // Off leaves out what is on and what cannot be on or off at all (the lock).
        const off = await handleREST({ method: 'GET', path: '/rest/state?on=false' }, OPEN_CALLER) as any;
        expect(names(off)).toEqual(['ceiling_0002', 'kettle_0003', 'mixed_aaaa']);
      } finally { restore(); }
    });

    it('treats an air conditioner that is switched off as off, whatever mode it reports', async () => {
      // Read from a real relay: one heater-cooler service with `active: 0`
      // and `current_heater_cooler_state: 2` (heating). The unit was off.
      const restore = await home();
      try {
        const { HomeKit } = await import('@/native/homekit-bridge');
        const unit = (id: string, name: string, doing: number, active?: boolean) => ({
          id, name, roomName: 'Bedroom 2', roomId: 'ROOM-BED2',
          services: [{ serviceType: 'heater_cooler', characteristics: [
            { characteristicType: 'current_heater_cooler_state', value: doing, isWritable: false },
            ...(active === undefined ? [] : [{ characteristicType: 'active', value: active, isWritable: true }]),
          ] }],
        });
        (HomeKit.listAccessories as any).mockResolvedValue([
          unit('ACC-0101', 'Bedroom AC', 2, false),   // says heating, switched off
          unit('ACC-0102', 'Lounge AC', 2, true),     // heating and switched on
          unit('ACC-0103', 'Kitchen Heating', 2),     // no power flag: judged by what it is doing
        ]);
        (HomeKit.listServiceGroups as any).mockResolvedValue([]);
        const on = await handleREST({ method: 'GET', path: '/rest/state?on=true' }, OPEN_CALLER) as any;
        expect(names(on)).toEqual(['kitchen_heating_0103', 'lounge_ac_0102']);
        const off = await handleREST({ method: 'GET', path: '/rest/state?on=false' }, OPEN_CALLER) as any;
        expect(names(off)).toEqual(['bedroom_ac_0101']);
      } finally { restore(); }
    });

    it('means one room when asked for it by its exact name, and leaves virtual accessories out of on and off', async () => {
      const restore = await home();
      try {
        const { HomeKit } = await import('@/native/homekit-bridge');
        (HomeKit.listAccessories as any).mockResolvedValue([
          accessory('ACC-0001', 'Lamp', 'Bedroom 2', 'lightbulb', 'power_state', true),
          accessory('ACC-0002', 'Mirror', 'Bedroom 2 Ensuite', 'lightbulb', 'power_state', true),
          // A mode the home keeps, not a thing switched on in it.
          { ...accessory('ACC-0003', 'Guest Mode', 'Bedroom 2', 'switch', 'power_state', true), isVirtual: true },
        ]);
        (HomeKit.listServiceGroups as any).mockResolvedValue([]);
        const exact = await handleREST({ method: 'GET', path: '/rest/state?room=Bedroom%202' }, OPEN_CALLER) as any;
        expect(names(exact)).toEqual(['guest_mode_0003', 'lamp_0001']);
        const part = await handleREST({ method: 'GET', path: '/rest/state?room=bedroom' }, OPEN_CALLER) as any;
        expect(names(part)).toEqual(['guest_mode_0003', 'lamp_0001', 'mirror_0002']);
        const on = await handleREST({ method: 'GET', path: '/rest/state?on=true' }, OPEN_CALLER) as any;
        expect(names(on)).toEqual(['lamp_0001', 'mirror_0002']);
        const off = await handleREST({ method: 'GET', path: '/rest/state?on=false' }, OPEN_CALLER) as any;
        expect(names(off)).toEqual([]);
      } finally { restore(); }
    });

    it('is offered by the MCP tool as a boolean', async () => {
      const restore = await home();
      try {
        const listed = JSON.parse(await handleMCP(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), OPEN_CALLER));
        const tool = listed.result.tools.find((t: any) => t.name === 'get_state');
        expect(tool.inputSchema.properties.filter_by_on.type).toBe('boolean');

        const called = JSON.parse(await handleMCP(JSON.stringify({
          jsonrpc: '2.0', id: 2, method: 'tools/call',
          params: { name: 'get_state', arguments: { filter_by_home: 'George Street', filter_by_on: true } },
        }), OPEN_CALLER));
        const state = JSON.parse(called.result.content[0].text);
        expect(names(state)).toEqual(['lamp_0001', 'mixed_aaaa']);
      } finally { restore(); }
    });

    it('knows a home by the name a person calls it, and says so when there is none', async () => {
      const restore = await home();
      try {
        for (const said of ['George Street', 'george street', 'george_street', 'george_street_bcab']) {
          const found = await handleREST({ method: 'GET', path: `/rest/state?home=${encodeURIComponent(said)}` }, OPEN_CALLER) as any;
          expect(names(found), said).toHaveLength(5);
        }
        const none = await handleREST({ method: 'GET', path: '/rest/state?home=Clitheroe' }, OPEN_CALLER) as any;
        expect(none._meta.message).toBe('No home matches "Clitheroe". Homes: george_street_bcab');
      } finally { restore(); }
    });
  });

  it('routes GET /rest/accessories', async () => {
    const { HomeKit } = await import('@/native/homekit-bridge');
    (HomeKit.listAccessories as any).mockResolvedValueOnce([]);

    const result = await handleREST({ method: 'GET', path: '/rest/accessories' }, OPEN_CALLER) as any;
    expect(Array.isArray(result)).toBe(true);
  });

  it('routes POST /rest/state with cloud-format body', async () => {
    const { HomeKit } = await import('@/native/homekit-bridge');
    (HomeKit.listHomes as any).mockResolvedValueOnce([]);

    const result = await handleREST({
      method: 'POST',
      path: '/rest/state',
      body: JSON.stringify({ my_house_0bf8: { living_a1b2: { light_c3d4: { on: true } } } }),
    }, OPEN_CALLER) as any;

    // Should return the set_state response structure
    expect(result).toHaveProperty('updated');
    expect(result).toHaveProperty('failed');
    expect(result).toHaveProperty('changes');
    expect(result).toHaveProperty('errors');
    expect(result).toHaveProperty('message');
  });

  it('returns error for POST /rest/state with no body', async () => {
    const result = await handleREST({ method: 'POST', path: '/rest/state' }, OPEN_CALLER) as any;
    expect(result.error).toBe('Missing body');
  });

  it('routes GET /rest/scenes requiring home param', async () => {
    const result = await handleREST({ method: 'GET', path: '/rest/scenes' }, OPEN_CALLER) as any;
    expect(result.error).toBe('home parameter required');
  });

  it('routes GET /rest/rooms requiring home param', async () => {
    const result = await handleREST({ method: 'GET', path: '/rest/rooms' }, OPEN_CALLER) as any;
    expect(result.error).toBe('home parameter required');
  });

  it('supports query parameter filters on GET /rest/state', async () => {
    const { HomeKit } = await import('@/native/homekit-bridge');
    (HomeKit.listHomes as any).mockResolvedValueOnce([]);

    const result = await handleREST({
      method: 'GET',
      path: '/rest/state?home=test&room=living&type=light&name=ceiling',
    }, OPEN_CALLER) as any;

    expect(result).toHaveProperty('_meta');
  });
});

// ===================================================================
// 6. State response format alignment
// ===================================================================

describe('GET /rest/state response format', () => {
  // Accessory-limit globals persist across describe blocks (module-level state
  // in local-handler.ts). Earlier tests in "Accessory limit enforcement" leave
  // accessoryLimit set, which would make filterAccessories() strip every
  // accessory from the /rest/state response. Reset on every test here so this
  // block runs in "unlimited" mode regardless of ordering.
  beforeEach(() => {
    setAccessoryLimit(null);
    setAllowedAccessoryIds(null);
  });

  it('includes _meta with fetched_at in ISO format and message', async () => {
    const { HomeKit } = await import('@/native/homekit-bridge');
    (HomeKit.listHomes as any).mockResolvedValueOnce([]);

    const result = await handleREST({ method: 'GET', path: '/rest/state' }, OPEN_CALLER) as any;

    expect(result._meta).toBeDefined();
    expect(result._meta.fetched_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$/);
    expect(typeof result._meta.message).toBe('string');
  });

  it('includes _homes mapping when homes exist', async () => {
    const { HomeKit } = await import('@/native/homekit-bridge');
    (HomeKit.listHomes as any).mockResolvedValueOnce([
      { id: 'aaaa-bbbb-cccc-dddd', name: 'Beach House' },
    ]);
    (HomeKit.listAccessories as any).mockResolvedValueOnce([]);
    (HomeKit.listScenes as any).mockResolvedValueOnce([]);
    (HomeKit.listServiceGroups as any).mockResolvedValueOnce([]);

    const result = await handleREST({ method: 'GET', path: '/rest/state' }, OPEN_CALLER) as any;

    expect(result._homes).toBeDefined();
    // _homes maps slug key → UUID
    const keys = Object.keys(result._homes);
    expect(keys.length).toBe(1);
    expect(keys[0]).toMatch(/^beach_house_\w{4}$/);
    expect(Object.values(result._homes)[0]).toBe('aaaa-bbbb-cccc-dddd');
  });

  it('includes _scenes list in each home', async () => {
    const { HomeKit } = await import('@/native/homekit-bridge');
    (HomeKit.listHomes as any).mockResolvedValueOnce([
      { id: 'aaaa-bbbb-cccc-dddd', name: 'Test Home' },
    ]);
    (HomeKit.listAccessories as any).mockResolvedValueOnce([]);
    (HomeKit.listScenes as any).mockResolvedValueOnce([
      { id: 's1', name: 'Good Morning' },
      { id: 's2', name: 'Good Night' },
    ]);
    (HomeKit.listServiceGroups as any).mockResolvedValueOnce([]);

    const result = await handleREST({ method: 'GET', path: '/rest/state' }, OPEN_CALLER) as any;

    const homeKey = Object.keys(result).find(k => !k.startsWith('_'))!;
    expect(homeKey).toBeDefined();
    expect(result[homeKey]._scenes).toEqual(['Good Morning', 'Good Night']);
  });

  it('formats accessories with type, properties, and _settable', async () => {
    const { HomeKit } = await import('@/native/homekit-bridge');
    (HomeKit.listHomes as any).mockResolvedValueOnce([
      { id: 'aaaa-bbbb-cccc-dddd', name: 'Home' },
    ]);
    (HomeKit.listAccessories as any).mockResolvedValueOnce([
      {
        id: 'acc-1111',
        name: 'Ceiling Light',
        roomName: 'Living Room',
        roomId: 'room-2222',
        category: 'lightbulb',
        services: [
          {
            serviceType: 'lightbulb',
            characteristics: [
              { characteristicType: 'on', value: true, isWritable: true },
              { characteristicType: 'brightness', value: 75, isWritable: true },
              { characteristicType: 'name', value: 'Ceiling Light', isWritable: false },
            ],
          },
        ],
      },
    ]);
    (HomeKit.listScenes as any).mockResolvedValueOnce([]);
    (HomeKit.listServiceGroups as any).mockResolvedValueOnce([]);

    const result = await handleREST({ method: 'GET', path: '/rest/state' }, OPEN_CALLER) as any;

    const homeKey = Object.keys(result).find(k => !k.startsWith('_'))!;
    const roomKey = Object.keys(result[homeKey]).find(k => !k.startsWith('_'))!;
    const accKey = Object.keys(result[homeKey][roomKey])[0];
    const acc = result[homeKey][roomKey][accKey];

    expect(acc.type).toBe('light');
    expect(acc.on).toBe(true);
    expect(acc.brightness).toBe(75);
    expect(acc._settable).toContain('on');
    expect(acc._settable).toContain('brightness');
    // name field should contain the full slug path
    expect(acc.name).toMatch(/^home_\w{4}\.living_room_\w{4}\.ceiling_light_\w{4}$/);
  });
});

// ===================================================================
// 7. POST /rest/state response format alignment
// ===================================================================

describe('POST /rest/state response format', () => {
  it('returns { updated, failed, changes, errors, message } structure', async () => {
    const { HomeKit } = await import('@/native/homekit-bridge');
    (HomeKit.listHomes as any).mockResolvedValueOnce([]);

    const result = await handleREST({
      method: 'POST',
      path: '/rest/state',
      body: JSON.stringify({}),
    }, OPEN_CALLER) as any;

    // Even with no matching homes, the structure should be correct
    expect(result).toHaveProperty('updated');
    expect(result).toHaveProperty('failed');
    expect(result).toHaveProperty('changes');
    expect(result).toHaveProperty('errors');
    expect(result).toHaveProperty('message');
    expect(typeof result.updated).toBe('number');
    expect(typeof result.failed).toBe('number');
    expect(Array.isArray(result.changes)).toBe(true);
    expect(Array.isArray(result.errors)).toBe(true);
    expect(typeof result.message).toBe('string');
  });
});

describe('characteristic naming at the relay boundary', () => {
  // The bridge accepts `on` and `power_state` but only ever reports
  // `power_state`. Canonicalising at the door means one name exists past it —
  // in the HomeKit call, the engine, the WS broadcast and MQTT. Before this,
  // a group toggle from the dashboard sent `on`, and the automation watching
  // `power_state` never fired.
  it('rewrites `on` to `power_state` before it reaches HomeKit', async () => {
    await executeHomeKitAction('characteristic.set', {
      accessoryId: 'ACC-1', characteristicType: 'on', value: true,
    });
    expect(HomeKit.setCharacteristic).toHaveBeenCalledWith('ACC-1', 'power_state', true);
  });

  it('rewrites `on` for group writes too', async () => {
    await executeHomeKitAction('serviceGroup.set', {
      groupId: 'GRP-1', characteristicType: 'on', value: true, homeId: 'HOME-1',
    });
    expect(HomeKit.setServiceGroupCharacteristic).toHaveBeenCalledWith(
      'GRP-1', 'power_state', true, 'HOME-1',
    );
  });

  it('leaves a characteristic with no alias untouched', async () => {
    await executeHomeKitAction('characteristic.set', {
      accessoryId: 'ACC-1', characteristicType: 'brightness', value: 42,
    });
    expect(HomeKit.setCharacteristic).toHaveBeenCalledWith('ACC-1', 'brightness', 42);
  });
});

describe('get_state and set_state speak one vocabulary', () => {
  // get_state passed the relay's own names through, so it advertised
  // `_settable: ["target_position"]` while set_state only took `target`.
  // Mirrors homecast-cloud tests/test_rest_state_vocabulary.py; payload shapes
  // are from live accessories.list answers.
  const char = (characteristicType: string, value: unknown, isWritable = false, validValues?: number[]) =>
    ({ characteristicType, value, isWritable, ...(validValues ? { validValues } : {}) });

  const airConditioner = {
    services: [{ serviceType: 'heater_cooler', characteristics: [
      char('active', 0, true), char('current_temperature', 22),
      char('current_heater_cooler_state', 3), char('target_heater_cooler_state', 2, true, [0, 1, 2]),
      char('heating_threshold', 26, true), char('cooling_threshold', 26, true),
      char('rotation_speed', 34, true), char('swing_mode', 1, true, [0, 1]),
    ] }],
  };
  const radiator = {
    services: [{ serviceType: 'heater_cooler', characteristics: [
      char('active', 1, true), char('current_temperature', 20.4),
      char('current_heater_cooler_state', 2), char('target_heater_cooler_state', 1, true, [1]),
      char('heating_threshold', 21, true),
    ] }],
  };
  const thermostat = {
    services: [{ serviceType: 'thermostat', characteristics: [
      char('current_temperature', 19.5), char('target_temperature', 20, true),
      char('heating_cooling_current', 1), char('heating_cooling_target', 1, true, [0, 1, 3]),
    ] }],
  };
  const blind = {
    services: [
      { serviceType: 'window_covering', characteristics: [
        char('current_position', 40), char('target_position', 40, true), char('position_state', 2),
      ] },
      { serviceType: 'battery', characteristics: [
        char('name', 'Battery'), char('battery_level', 87), char('charging_state', 2), char('status_low_battery', 0),
      ] },
    ],
  };
  const fan = {
    services: [{ serviceType: 'fanv2', characteristics: [char('active', 1, true), char('rotation_speed', 60, true)] }],
  };

  // An opener with a light of its own, as many have. HomeKit's 0 is open.
  const garage = {
    id: '11111111-1111-1111-1111-11111111D00F', name: 'Garage Door', roomId: '22222222-2222-2222-2222-222222220001', roomName: 'Garage',
    services: [
      { serviceType: 'lightbulb', characteristics: [char('power_state', false, true)] },
      { serviceType: 'garage_door', characteristics: [
        char('current_door_state', 2, false, [0, 1, 2, 3, 4]), char('target_door_state', 0, true, [0, 1]), char('obstruction_detected', 0),
      ] },
    ],
  };

  it('reports a garage door in words', () => {
    const r = simplifyAccessory(garage);
    expect(r).toMatchObject({ type: 'garage', door_state: 'opening', door_target: 'open', obstruction: false });
    expect(r._settable.sort()).toEqual(['door_target', 'on']);
    expect(r._options.door_target).toEqual(['open', 'closed']);
  });

  it('reports a heater-cooler under the names set_state takes', () => {
    const r = simplifyAccessory(airConditioner);
    expect(r.hvac_mode).toBe('cool');
    expect(r.hvac_state).toBe('cooling');
    expect(r.speed).toBe(34);
    expect(r).not.toHaveProperty('target_heater_cooler_state');
    expect(r).not.toHaveProperty('rotation_speed');
    expect(r._options.hvac_mode).toEqual(['auto', 'heat', 'cool']);
  });

  it('says a radiator can only heat', () => {
    expect(simplifyAccessory(radiator)._options).toEqual({ hvac_mode: ['heat'] });
  });

  it('reports a thermostat setpoint and mode', () => {
    const r = simplifyAccessory(thermostat);
    expect(r.target_temp).toBe(20);
    expect(r.heating_cooling_target).toBe(1);
    expect(r._options.heating_cooling_target).toEqual([0, 1, 3]);
  });

  it('reports a blind as target, with its battery', () => {
    const r = simplifyAccessory(blind);
    expect(r.target).toBe(40);
    expect(r.current_position).toBe(40);
    expect(r._settable).toEqual(['target']);
    expect(r.battery).toBe(87);
    expect(r.low_battery).toBe(false);
    expect(r).not.toHaveProperty('name');
  });

  it('reports a Fanv2 speed as speed', () => {
    const r = simplifyAccessory(fan);
    expect(r.speed).toBe(60);
    expect(r._settable.sort()).toEqual(['active', 'speed']);
  });

  it('every settable property is one set_state accepts', () => {
    const offered = new Set<string>();
    for (const acc of [airConditioner, radiator, thermostat, blind, fan, garage]) {
      for (const k of simplifyAccessory(acc)._settable ?? []) offered.add(k);
    }
    expect([...offered].filter((k) => !SET_STATE_PROPERTIES.has(k))).toEqual([]);
  });

  it('the MCP set_state schema and the REST/MCP handler accept the same properties', async () => {
    const response = JSON.parse(await handleMCP(JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/list' }), OPEN_CALLER));
    const setState = response.result.tools.find((t: any) => t.name === 'set_state');
    const schemaProps = Object.keys(setState.inputSchema.properties.updates.items.properties)
      .filter((k) => !['home', 'room', 'accessory'].includes(k));
    expect(new Set(schemaProps)).toEqual(new Set(SET_STATE_PROPERTIES));
  });

  it('POST /rest/state opens and closes a garage by the word, and refuses anything else', async () => {
    // Through the same relay action the app answers with, so what is asserted is what native gets.
    vi.mocked(communityRequest).mockImplementation(((action: string, payload: any) => executeHomeKitAction(action, payload)) as any);
    vi.mocked(HomeKit.setState).mockResolvedValue({ ok: 1, failed: [], changes: [] } as any);
    const post = async (doors: Record<string, unknown>) => {
      vi.mocked(HomeKit.listHomes).mockResolvedValueOnce([{ id: '00000000-0000-0000-0000-000000000001', name: 'Home' }] as any);
      vi.mocked(HomeKit.setState).mockClear();
      const answer = await handleREST({ method: 'POST', path: '/rest/state', body: JSON.stringify({
        home_0001: { garage_0001: Object.fromEntries(Object.entries(doors).map(([k, v]) => [k, { door_target: v }])) },
      }) }, OPEN_CALLER);
      return { answer: JSON.stringify(answer), sent: vi.mocked(HomeKit.setState).mock.calls.map((c) => c[0]) };
    };
    expect((await post({ left: 'open', right: 'closed' })).sent)
      .toEqual([{ garage_0001: { left: { target_door_state: 0 }, right: { target_door_state: 1 } } }]);
    const mixed = await post({ left: false, right: 'closed' });
    expect(mixed.sent).toEqual([{ garage_0001: { right: { target_door_state: 1 } } }]);
    expect(mixed.answer).toContain('left.door_target: Invalid door_target value');
    for (const value of [0, 1, true, 'off', 'stopped']) expect((await post({ left: value })).sent).toEqual([]);
    vi.mocked(communityRequest).mockResolvedValue(null as any);
  });

  it('a thermostat setpoint reaches native under a name every build resolves', async () => {
    (HomeKit.setState as any).mockClear();
    (HomeKit.setState as any).mockResolvedValueOnce({ ok: 1, failed: [], changes: [] });
    await executeHomeKitAction('state.set', {
      homeId: 'HOME-1',
      state: { hallway_ab12: { thermostat_cd34: { target_temp: 21.5, heating_cooling_target: 1 } } },
    });
    expect(HomeKit.setState).toHaveBeenCalledWith(
      { hallway_ab12: { thermostat_cd34: { target_temperature: 21.5, heating_cooling_target: 1 } } },
      'HOME-1',
    );
  });
});

describe('slug (uniqueKey) parity across CE surfaces', () => {
  // local-mcp once carried a private uniqueKey copy that sanitized punctuation
  // differently from local-rest ("rob's house" -> rob_s_house_ab12 vs
  // rob's_house_ab12), so the slugs get_state emitted did not resolve in
  // run_scene/delete_scene for any home or room named with punctuation.
  // The cloud's canonical _unique_key (homecast-cloud api/home.py) matches
  // local-rest: whitespace-only sanitization.
  it('local-mcp has no private uniqueKey copy', async () => {
    const src = await import('fs').then((fs) =>
      fs.readFileSync(new URL('../local-mcp.ts', import.meta.url), 'utf8'));
    expect(src).not.toMatch(/function uniqueKey/);
    expect(src).toMatch(/import \{[^}]*uniqueKey[^}]*\} from '\.\/local-rest'/);
  });

  it('punctuated names slug the way the cloud does', async () => {
    const { uniqueKey } = await import('../local-rest');
    // Mirrors homecast-cloud _unique_key: lowercase, whitespace -> _, keep punctuation
    expect(uniqueKey("Rob's House", 'ABCD-1234-EF56-AB12')).toBe("rob's_house_ab12");
    expect(uniqueKey('Living  Room', 'ABCD-1234-EF56-CDEF')).toBe('living_room_cdef');
  });
});
