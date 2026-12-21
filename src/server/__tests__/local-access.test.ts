/**
 * Who may do what on a Community relay.
 *
 * Accounts have a role, and an app or access token has a list of homes. Both
 * used to be stored and shown and then not checked: any `hc_` string opened
 * /mcp, and a view account could delete the owner's automations.
 */

import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockDb = { users: [] as any[], settings: new Map<string, string>(), tokens: new Map<string, any>() };
const claims = new Map<string, any>();

vi.mock('@/server/local-db', () => ({
  getUsers: vi.fn(async () => mockDb.users),
  getSetting: vi.fn(async (key: string) => mockDb.settings.get(key) ?? null),
  getCollections: vi.fn(async () => []),
  getSettings: vi.fn(async () => '{}'),
  getHcAutomations: vi.fn(async () => []),
  getVirtualAccessories: vi.fn(async () => []),
  getVirtualAccessoryStates: vi.fn(async () => ({})),
}));
vi.mock('@/server/local-tokens', () => ({ validateToken: vi.fn(async (token: string) => mockDb.tokens.get(token) ?? null) }));
vi.mock('@/server/local-auth', async (original) => ({
  ...(await original<object>()),
  verifyTokenFull: vi.fn(async (token: string) => claims.get(token) ?? null),
}));

const BEACH = { id: 'AAAAAAAA-0000-4000-8000-000000000001', name: 'Beach' };
const TOWN = { id: 'BBBBBBBB-0000-4000-8000-000000000002', name: 'Town' };

const relay = vi.hoisted(() => vi.fn());
vi.mock('@/relay/local-handler', () => ({ executeHomeKitAction: relay }));
vi.mock('@/server/connection', () => ({ communityRequest: relay }));

import {
  ADMIN_OPERATIONS, CONTROL_OPERATIONS, VIEW_OPERATIONS, limitedTo, resolveCaller, type Caller,
} from '@/server/local-access';
import { handleGraphQL } from '@/server/local-graphql';
import { handleMCP } from '@/server/local-mcp';
import { handleREST } from '@/server/local-rest';
import { uniqueKey } from '@/lib/slug';

const homeKey = (home: { id: string; name: string }) => uniqueKey(home.name, home.id);

beforeEach(() => {
  mockDb.users = [
    { id: 'u-owner', name: 'Olive', role: 'owner' },
    { id: 'u-admin', name: 'Ada', role: 'admin' },
    { id: 'u-control', name: 'Cam', role: 'control' },
    { id: 'u-view', name: 'Vi', role: 'view' },
  ];
  mockDb.settings = new Map([['auth-enabled', 'true']]);
  mockDb.tokens = new Map();
  claims.clear();
  for (const user of mockDb.users) claims.set(user.id, { sub: user.id, name: user.name, role: user.role });
  relay.mockReset();
  relay.mockImplementation(async (action: string, payload: any = {}) => {
    const mark = payload.homeId === BEACH.id ? 'beach' : 'town';
    switch (action) {
      case 'homes.list': return { homes: [BEACH, TOWN] };
      case 'rooms.list': return { rooms: [{ id: `${mark}-room`, name: 'Hall' }] };
      case 'accessories.list': return { accessories: [{ id: `${mark}-lamp`, name: 'Lamp', roomId: `${mark}-room`, services: [] }] };
      case 'serviceGroups.list': return { serviceGroups: [{ id: `${mark}-group`, accessoryIds: [`${mark}-lamp`] }] };
      case 'scenes.list': return { scenes: [{ id: `${mark}-scene`, name: 'Night' }] };
      case 'automations.list': return { automations: [{ id: `${mark}-auto`, name: 'Dusk' }] };
      default: return { success: true };
    }
  });
});

const token = (homes: Record<string, string>): Caller => ({
  kind: 'token', id: 't', role: 'control', homes: new Map(Object.entries(homes).map(([id, p]) => [id.replace(/-/g, '').toLowerCase(), p as 'view'])),
});
const did = (action: string) => relay.mock.calls.filter(([name]) => name === action);

describe('who is asking', () => {
  it('is nobody without a sign-in while sign-in is on', async () => {
    for (const header of [undefined, '', 'Bearer ', 'Bearer community', 'Bearer nonsense', 'Bearer hc_made_up']) {
      expect(await resolveCaller(header, true), String(header)).toBeNull();
    }
  });

  it('is anyone while sign-in is off, but never a made-up access token', async () => {
    expect(await resolveCaller(undefined, false)).toMatchObject({ kind: 'open', role: 'owner', homes: null });
    expect(await resolveCaller('Bearer stale', false)).toMatchObject({ kind: 'open' });
    expect(await resolveCaller('Bearer hc_made_up', false)).toBeNull();
  });

  it('goes by the role an account has now, and by whether it still exists', async () => {
    claims.set('old', { sub: 'u-view', role: 'admin' });
    expect(await resolveCaller('Bearer old', true)).toMatchObject({ role: 'view' });
    claims.set('gone', { sub: 'u-deleted', role: 'admin' });
    expect(await resolveCaller('Bearer gone', true)).toBeNull();
  });

  it('does not take the sign-in lent to an approval page', async () => {
    claims.set('guest', { sub: 'guest', role: 'admin' });
    expect(await resolveCaller('Bearer guest', true)).toBeNull();
    claims.set('refresh', { sub: 'u-owner', token_type: 'refresh_token' });
    expect(await resolveCaller('Bearer refresh', true)).toBeNull();
  });

  it('holds an app to its homes and to the role of whoever approved it', async () => {
    claims.set('app', { sub: 'u-view', token_type: 'access_token', home_permissions: { [BEACH.id]: 'control' } });
    const caller = await resolveCaller('Bearer app', true);
    expect(caller).toMatchObject({ kind: 'app', role: 'view' });
    expect(caller!.homes!.size).toBe(1);
    claims.set('owners', { sub: 'u-owner', token_type: 'access_token', home_permissions: {} });
    expect(await resolveCaller('Bearer owners', true)).toMatchObject({ role: 'control', homes: new Map() });
  });

  it('reads no list as every home, an empty one as none, and nonsense as none', async () => {
    for (const [stored, homes] of [[null, null], ['{}', new Map()], ['{oops', new Map()], ['["A"]', new Map()]] as const) {
      mockDb.tokens.set('hc_x', { id: 't', homePermissions: stored });
      expect((await resolveCaller('Bearer hc_x', true))!.homes, String(stored)).toEqual(homes);
    }
  });
});

describe('HomeKit actions', () => {
  it('shows a token only its homes, and says which it may control', async () => {
    const act = limitedTo(token({ [BEACH.id]: 'view' }), relay);
    expect(await act('homes.list')).toEqual({ homes: [{ ...BEACH, role: 'view' }] });
    await expect(act('rooms.list', { homeId: TOWN.id })).rejects.toThrow();
    const everything = await act('accessories.list', {}) as any;
    expect(everything.accessories.map((a: any) => a.id)).toEqual(['beach-lamp']);
  });

  it('refuses an accessory in another home, even beside the id of one it has', async () => {
    const act = limitedTo(token({ [BEACH.id]: 'control' }), relay);
    await act('characteristic.set', { accessoryId: 'beach-lamp', value: true });
    await expect(act('characteristic.set', { accessoryId: 'town-lamp', value: true })).rejects.toThrow();
    await expect(act('characteristic.set', { accessoryId: 'town-lamp', homeId: BEACH.id, value: true })).rejects.toThrow();
    await expect(act('scene.execute', { sceneId: 'town-scene' })).rejects.toThrow();
    await expect(act('serviceGroup.set', { groupId: 'town-group', value: 1 })).rejects.toThrow();
    expect(did('characteristic.set')).toHaveLength(1);
  });

  it('lets view look and not touch, for a token and for an account', async () => {
    const callers = [token({ [BEACH.id]: 'view' }), (await resolveCaller('Bearer u-view', true))!];
    for (const caller of callers) {
      const act = limitedTo(caller, relay);
      await act('accessory.get', { accessoryId: 'beach-lamp' });
      for (const [action, payload] of [
        ['characteristic.set', { accessoryId: 'beach-lamp' }], ['scene.execute', { sceneId: 'beach-scene' }],
        ['automation.delete', { automationId: 'beach-auto' }], ['state.set', { homeId: BEACH.id, state: {} }],
      ] as const) await expect(act(action, payload), action).rejects.toThrow();
    }
  });

  it('refuses a limited caller anything it has not been told about', async () => {
    const act = limitedTo((await resolveCaller('Bearer u-control', true))!, relay);
    for (const action of ['app.reload', 'automation.sync_all', 'debug.getActivity', 'something.new']) {
      await expect(act(action, {}), action).rejects.toThrow();
    }
  });

  it('asks a limited token to say which home, when nothing else does', async () => {
    await expect(limitedTo(token({ [BEACH.id]: 'control' }), relay)('state.set', { state: {} })).rejects.toThrow();
  });

  it('leaves an admin alone', async () => {
    expect(limitedTo((await resolveCaller('Bearer u-admin', true))!, relay)).toBe(relay);
  });
});

describe('REST', () => {
  it('lists and changes only what a token has', async () => {
    const caller = token({ [BEACH.id]: 'view' });
    const homes = await handleREST({ method: 'GET', path: '/rest/homes' } as any, caller) as any;
    expect(JSON.stringify(homes)).toContain('Beach');
    expect(JSON.stringify(homes)).not.toContain('Town');
    const state = await handleREST({ method: 'GET', path: '/rest/state' } as any, caller) as any;
    expect(Object.keys(state)).not.toContain(homeKey(TOWN));
    await handleREST({ method: 'POST', path: '/rest/scenes/beach-scene/execute' } as any, caller).catch(() => null);
    await handleREST({ method: 'DELETE', path: '/rest/scenes/beach-scene' } as any, caller).catch(() => null);
    await handleREST({
      method: 'POST', path: '/rest/state', body: JSON.stringify({ [homeKey(BEACH)]: { 'hall-beac': { 'lamp-beac': { on: true } } } }),
    } as any, caller).catch(() => null);
    for (const action of ['scene.execute', 'scene.delete', 'characteristic.set', 'state.set']) expect(did(action), action).toHaveLength(0);
  });
});

describe('MCP', () => {
  const mcp = async (method: string, params: unknown, caller: Caller) =>
    JSON.parse(await handleMCP(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), caller));
  const refused = (response: any) => !!response.error || !!response.result?.isError;

  it('names only its own homes, and offers changes only to who can make them', async () => {
    const view = await mcp('tools/list', {}, token({ [BEACH.id]: 'view' }));
    expect(JSON.stringify(view)).not.toContain('town-');
    const names = view.result.tools.map((tool: any) => tool.name);
    expect(names).toContain('get_state');
    expect(names).not.toContain('set_state');
    const control = await mcp('tools/list', {}, token({ [BEACH.id]: 'control' }));
    expect(control.result.tools.map((tool: any) => tool.name)).toContain('set_state');
  });

  it('refuses every changing tool in a home it may not control', async () => {
    const all = await mcp('tools/list', {}, token({ [BEACH.id]: 'control' }));
    const changing = all.result.tools.filter((tool: any) => !tool.annotations.readOnlyHint).map((tool: any) => tool.name);
    expect(changing.length).toBeGreaterThan(5);
    for (const caller of [token({ [BEACH.id]: 'control' }), token({ [TOWN.id]: 'view' }), token({})]) {
      for (const name of changing) {
        const args = name === 'set_state' ? { updates: [{ home: homeKey(TOWN), room: 'x', accessory: 'y', on: true }] } : { home: homeKey(TOWN), id: 'x', name: 'x' };
        expect(refused(await mcp('tools/call', { name, arguments: args }, caller)), name).toBe(true);
      }
    }
    expect(relay.mock.calls.every(([action]) => String(action).endsWith('.list'))).toBe(true);
  });

  it('refuses a batch when any of it is out of bounds', async () => {
    const updates = [{ home: homeKey(BEACH), room: 'x', accessory: 'y', on: true }, { home: homeKey(TOWN), room: 'x', accessory: 'y', on: true }];
    expect(refused(await mcp('tools/call', { name: 'set_state', arguments: { updates } }, token({ [BEACH.id]: 'control' })))).toBe(true);
  });

  it('reads automations only in its own homes', async () => {
    for (const name of ['get_automations', 'get_hc_automations', 'get_state']) {
      const response = await mcp('tools/call', { name, arguments: {} }, token({ [BEACH.id]: 'view' }));
      expect(refused(response), name).toBe(false);
      expect(JSON.stringify(response), name).not.toContain(homeKey(TOWN));
    }
  });
});

describe('GraphQL', () => {
  const ask = (operationName: string, who: string, variables: Record<string, unknown> = {}) =>
    handleGraphQL({ operationName, variables, authorization: `Bearer ${who}` }) as Promise<any>;

  it('has decided who may use every operation it answers', () => {
    const source = readFileSync(new URL('../local-graphql.ts', import.meta.url), 'utf8');
    const answered = [...source.matchAll(/^ {4}case '(\w+)'/gm)].map(match => match[1]);
    const open = ['IsOnboarded', 'GetVersion', 'Login', 'Signup', 'GetAuthEnabled', 'ChangeCommunityUserPassword'];
    const undecided = answered.filter(op =>
      !ADMIN_OPERATIONS.has(op) && !CONTROL_OPERATIONS.has(op) && !VIEW_OPERATIONS.has(op) &&
      !open.includes(op) && !/^(Get)?PublicEntity|^GetPublicEntity/.test(op));
    expect(answered.length).toBeGreaterThan(100);
    expect(undecided).toEqual([]);
  });

  it('keeps accounts, secrets and links for admins', async () => {
    for (const op of ADMIN_OPERATIONS) {
      for (const who of ['u-view', 'u-control']) {
        expect((await ask(op, who)).errors?.[0]?.message, `${op} as ${who}`).toMatch(/Only an admin/);
      }
    }
    expect((await ask('GetCommunityUsers', 'u-admin')).data.communityUsers).toHaveLength(4);
  });

  it('keeps changes from a view account, and lets it change its own password', async () => {
    for (const op of CONTROL_OPERATIONS) expect((await ask(op, 'u-view')).errors, op).toBeTruthy();
    expect((await ask('ChangeCommunityUserPassword', 'u-view', { userId: 'u-owner', password: 'x' })).errors[0].message).toMatch(/Only an admin/);
    expect((await ask('GetSettings', 'u-view')).errors).toBeUndefined();
  });

  it('is not for apps or access tokens', async () => {
    mockDb.tokens.set('hc_x', { id: 't', homePermissions: null });
    claims.set('app', { sub: 'u-owner', token_type: 'access_token', home_permissions: { [BEACH.id]: 'control' } });
    for (const who of ['hc_x', 'app']) expect((await ask('CreateAccessToken', who)).errors, who).toBeTruthy();
  });

  it('answers as whoever signed in, not as the owner', async () => {
    expect((await ask('GetMe', 'u-view')).data.me).toMatchObject({ id: 'u-view', name: 'Vi', isAdmin: false });
    expect((await ask('GetHomes', 'u-view')).data.homes.map((home: any) => home.role)).toEqual(['view', 'view']);
    expect((await ask('GetHomes', 'u-admin')).data.homes[0].role).toBe('owner');
  });

  it('never limits the relay itself', async () => {
    expect((await handleGraphQL({ operationName: 'GetCommunityUsers', local: true }) as any).data.communityUsers).toHaveLength(4);
  });
});
