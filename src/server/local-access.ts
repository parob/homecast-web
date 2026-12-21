/**
 * Community mode: who is asking, and what they may do.
 *
 * Every way into the relay — GraphQL, REST, MCP and the WebSocket — resolves its
 * caller here and is held to the same two limits:
 *
 *   - a role: an account's (view, control, admin, owner), looked up as it is now
 *     rather than as it was when the sign-in was made
 *   - for an app or an access token, the homes it was given and whether each is
 *     view or control
 *
 * Anything this file does not recognise is refused to a limited caller, so a new
 * action has to be classified before one can reach it.
 */

import * as db from './local-db';
import { verifyTokenFull } from './local-auth';
import { sameId } from '../lib/collection-items';
import { uniqueKey } from '../lib/slug';

type Permission = 'view' | 'control';
type Level = Permission | 'admin';
type Role = 'owner' | 'admin' | 'control' | 'view';

export interface Caller {
  /** open: sign-in is off. user: an account. app: approved with OAuth. token: an `hc_` access token. */
  kind: 'open' | 'user' | 'app' | 'token';
  id: string | null;
  role: Role;
  /** Homes by normalised id, or null for every home. */
  homes: Map<string, Permission> | null;
}

/** An answer to give the caller, as opposed to a fault. */
export class AccessError extends Error {
  readonly code = 'PERMISSION_DENIED';
}

const RANK: Record<Role, number> = { view: 1, control: 2, admin: 3, owner: 3 };
const NEEDS: Record<Level, number> = { view: 1, control: 2, admin: 3 };

export const OPEN_CALLER: Caller = { kind: 'open', id: null, role: 'owner', homes: null };

export function hasRole(caller: Caller, level: Level): boolean {
  return RANK[caller.role] >= NEEDS[level];
}

/** Whether nothing about this caller needs checking beyond signing in. */
export function isUnlimited(caller: Caller): boolean {
  return caller.homes === null && hasRole(caller, 'admin');
}

function mayUseHome(caller: Caller, homeId: unknown, level: Permission): boolean {
  if (!hasRole(caller, level)) return false;
  if (!caller.homes) return true;
  const permission = caller.homes.get(sameId(homeId as string));
  return permission === 'control' || (level === 'view' && permission === 'view');
}

/**
 * A `{homeId: 'view' | 'control'}` list. No list at all is every home, which is
 * what tokens made before there were lists carry. An empty one is no homes, and
 * so is one that cannot be read.
 */
function homesFrom(list: unknown): Map<string, Permission> | null {
  if (list === undefined || list === null || list === '') return null;
  let parsed = list;
  if (typeof list === 'string') {
    try { parsed = JSON.parse(list); } catch { parsed = null; }
  }
  const homes = new Map<string, Permission>();
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return homes;
  for (const [id, permission] of Object.entries(parsed)) {
    homes.set(sameId(id), permission === 'control' ? 'control' : 'view');
  }
  return homes;
}

function bearer(authorization: string | undefined): string {
  return (authorization ?? '').trim().replace(/^Bearer\s+/i, '').trim();
}

/** The role an account has now. Null when the account is gone. */
async function currentRole(userId: string): Promise<Role | null> {
  const user = (await db.getUsers()).find((u: { id: string }) => u.id === userId);
  return user ? (user.role as Role) : null;
}

async function callerFor(token: string, authRequired: boolean): Promise<Caller | null> {
  if (token.startsWith('hc_')) {
    const { validateToken } = await import('./local-tokens');
    const row = await validateToken(token);
    return row ? { kind: 'token', id: row.id, role: 'control', homes: homesFrom(row.homePermissions) } : null;
  }
  const payload = await verifyTokenFull(token);
  if (!payload || typeof payload.sub !== 'string') return null;
  const isApp = payload.token_type === 'access_token';
  // The sign-in lent to an approval page while sign-in is off is good for that only.
  if (!isApp && payload.token_type) return null;
  // An app approved while sign-in was off belongs to nobody, and keeps the homes it was given.
  const role = payload.sub === 'guest' ? (isApp || !authRequired ? 'admin' : null) : await currentRole(payload.sub);
  if (!role) return null;
  return {
    kind: isApp ? 'app' : 'user',
    id: payload.sub,
    // An app acts for the person who approved it: never as an admin, and never past their own role.
    role: isApp && RANK[role] > RANK.control ? 'control' : role,
    homes: isApp ? homesFrom(payload.home_permissions) : null,
  };
}

/**
 * Who sent this request, or null when they must be turned away.
 *
 * With sign-in off anyone may do anything, so a missing or stale sign-in is
 * nobody in particular. A good app or token is still held to its own homes, and
 * a bad `hc_` token is still refused: whoever sent it meant to be someone.
 */
export async function resolveCaller(authorization: string | undefined, authRequired: boolean): Promise<Caller | null> {
  const token = bearer(authorization);
  const caller = token && token !== 'community' ? await callerFor(token, authRequired) : null;
  // Signing in cannot leave an account with less than a stranger has.
  if (caller?.kind === 'user' && !authRequired) return { ...caller, role: 'owner' };
  if (caller) return caller;
  if (authRequired || token.startsWith('hc_')) return null;
  return OPEN_CALLER;
}

// --- HomeKit actions -------------------------------------------------------

const VIEW_ACTIONS: ReadonlySet<string> = new Set([
  'homes.list', 'rooms.list', 'zones.list', 'serviceGroups.list', 'accessories.list', 'accessory.get',
  'accessory.refresh', 'characteristic.get', 'scenes.list', 'automations.list', 'automation.get',
  'automation.virtual_states', 'observe.start', 'ping',
  'camera.capabilities', 'camera.snapshot', 'camera.live.start', 'camera.live.keepalive', 'camera.live.stop',
]);

const CONTROL_ACTIONS: ReadonlySet<string> = new Set([
  'characteristic.set', 'serviceGroup.set', 'state.set',
  'scene.execute', 'scene.create', 'scene.update', 'scene.delete',
  'automation.create', 'automation.update', 'automation.delete', 'automation.enable', 'automation.disable',
  'automation.test', 'automation.virtual_operate',
  'room.create', 'room.delete',
]);

/** Actions that touch no home, so there is no home to check. */
const NO_HOME_ACTIONS: ReadonlySet<string> = new Set(['observe.start', 'ping', 'camera.capabilities']);

function levelOf(action: string): Level {
  if (VIEW_ACTIONS.has(action)) return 'view';
  return CONTROL_ACTIONS.has(action) ? 'control' : 'admin';
}

type Run = (action: string, payload?: Record<string, unknown>) => Promise<unknown>;

/** What an id in a payload is, and the list of a home it has to be in. */
const ID_LISTS = [
  { field: 'accessoryId', action: 'accessories.list', list: 'accessories' },
  { field: 'groupId', action: 'serviceGroups.list', list: 'serviceGroups' },
  { field: 'roomId', action: 'rooms.list', list: 'rooms' },
  { field: 'sceneId', action: 'scenes.list', list: 'scenes' },
  { field: 'automationId', action: 'automations.list', list: 'automations' },
] as const;

/**
 * `run`, held to what this caller may do.
 *
 * An id is looked up in the homes the caller has rather than taken with the
 * `homeId` sent beside it: HomeKit acts on the id alone, so a home the caller
 * does have would otherwise carry an accessory from one they do not.
 */
export function limitedTo(caller: Caller, run: Run): Run {
  if (isUnlimited(caller)) return run;

  return async (action, payload = {}) => {
    const level = levelOf(action);
    if (level === 'admin' || !hasRole(caller, level)) {
      throw new AccessError(level === 'admin' ? 'Only an admin can do that.' : 'This sign-in can view but not control.');
    }

    if (action === 'homes.list') {
      const result = await run(action, payload) as { homes?: Array<{ id: string }> } | null;
      const homes = (result?.homes ?? []).filter(home => mayUseHome(caller, home.id, 'view'));
      // The role is what makes the app hide controls that would be refused.
      return { ...result, homes: homes.map(home => ({ ...home, role: mayUseHome(caller, home.id, 'control') ? 'control' : 'view' })) };
    }
    if (!caller.homes || NO_HOME_ACTIONS.has(action)) return run(action, payload);

    const permission = level as Permission;
    const everyHome = ((await run('homes.list') as { homes?: Array<{ id: string }> } | null)?.homes ?? []).map(home => home.id);
    let homes = everyHome.filter(id => mayUseHome(caller, id, permission));
    if (payload.homeId) {
      homes = homes.filter(id => sameId(id) === sameId(payload.homeId as string));
      if (homes.length === 0) {
        throw new AccessError(mayUseHome(caller, payload.homeId, 'view')
          ? 'This sign-in can view this home but not control it.'
          : 'This sign-in does not include that home.');
      }
    }

    const ids = ID_LISTS.filter(({ field }) => payload[field]);
    for (const { field, action: listAction, list } of ids) {
      const wanted = sameId(payload[field] as string);
      const found = await Promise.all(homes.map(async homeId => {
        const result = await run(listAction, { homeId, ...(field === 'accessoryId' ? { includeAll: true } : {}) }) as Record<string, Array<{ id?: string }>> | null;
        return (result?.[list] ?? []).some(item => item.id && sameId(item.id) === wanted);
      }));
      homes = homes.filter((_, index) => found[index]);
      if (homes.length === 0) throw new AccessError('This sign-in does not include that.');
    }

    if (action === 'accessories.list' && !payload.homeId) {
      const lists = await Promise.all(homes.map(homeId => run(action, { ...payload, homeId }) as Promise<{ accessories?: unknown[] } | null>));
      return { accessories: lists.flatMap(result => result?.accessories ?? []) };
    }
    if (!payload.homeId && ids.length === 0) throw new AccessError('Say which home.');
    return run(action, payload);
  };
}

/**
 * Hold a caller to the home a tool names, for the tools that take its exact key.
 * `homeKeys` is every home named, `write` whether the tool changes anything.
 */
export async function requireHomes(caller: Caller, homeKeys: unknown[], write: boolean, run: Run): Promise<void> {
  if (isUnlimited(caller)) return;
  const level: Permission = write ? 'control' : 'view';
  if (!hasRole(caller, level)) throw new AccessError('This sign-in can view but not control.');
  if (!caller.homes) return;
  const all = (await run('homes.list') as { homes?: Array<{ id: string; name: string }> } | null)?.homes ?? [];
  const mine = new Set(all.filter(home => mayUseHome(caller, home.id, level)).map(home => uniqueKey(home.name, home.id)));
  if (homeKeys.length === 0 || homeKeys.some(key => !mine.has(String(key)))) {
    throw new AccessError(`This sign-in can ${level} only: ${[...mine].join(', ') || 'no homes'}`);
  }
}

// --- GraphQL operations ----------------------------------------------------

/** Accounts, sign-ins, links and anything that carries a secret. */
export const ADMIN_OPERATIONS: ReadonlySet<string> = new Set([
  'SetAuthEnabled', 'SetRelayName',
  'GetCommunityUsers', 'CreateCommunityUser', 'DeleteCommunityUser', 'UpdateCommunityUserRole',
  'GetAccessTokens', 'CreateAccessToken', 'RevokeAccessToken',
  'GetAuthorizedApps', 'RevokeAuthorizedApp', 'UpdateAuthorizedApp',
  'GetWebhooks', 'GetWebhook', 'CreateWebhook', 'UpdateWebhook', 'DeleteWebhook', 'PauseWebhook',
  'ResumeWebhook', 'RotateWebhookSecret', 'TestWebhook', 'GetWebhookDeliveryHistory',
  'GetCredentials', 'SaveCredential', 'DeleteCredential',
  'GetEntityAccess', 'GetSharingInfo', 'CreateEntityAccess', 'UpdateEntityAccess', 'DeleteEntityAccess', 'GetMySharedEntities',
  'InviteHomeMember', 'UpdateHomeMemberRole', 'RemoveHomeMember',
  'SetHomeHistoryEnabled', 'SetHomeSharedAnalyticsEnabled', 'SetHistorySeriesConfig', 'PurgeHistory',
]);

/** Changes to what the home does. */
export const CONTROL_OPERATIONS: ReadonlySet<string> = new Set([
  'ExecuteScene', 'CreateScene', 'UpdateScene', 'DeleteScene',
  'CreateAutomation', 'UpdateAutomation', 'DeleteAutomation', 'SetAutomationEnabled',
  'SaveHcAutomation', 'DeleteHcAutomation', 'RestoreAutomationVersion',
  'SaveVirtualAccessory', 'DeleteVirtualAccessory',
  // What a collection holds is also what a link to it shares.
  'CreateCollection', 'UpdateCollection', 'DeleteCollection',
]);

/** Reading, and how the dashboard looks, which Community keeps once for everyone. */
export const VIEW_OPERATIONS: ReadonlySet<string> = new Set([
  'GetMe', 'GetRelayName', 'GetSettings', 'UpdateSettings', 'GetAccount', 'GetCollections',
  'GetStoredEntities', 'GetStoredEntityLayout', 'SyncEntities', 'UpdateStoredEntityLayout',
  'HcAutomations', 'VirtualAccessories', 'GetExecutionHistory', 'GetExecutionTrace', 'GetAutomationVersions',
  'GetSessions', 'RemoveSession', 'GetScenes', 'GetAutomations', 'GetHomes', 'GetMqttHomes', 'GetCachedHomes',
  'GetPendingInvitations', 'GetMySharedHomes', 'GetMyEnrollments', 'GetActiveDeals',
  'GetBackgroundPresets', 'GetUserBackgrounds', 'GetConnectionDebugInfo', 'GetHomeMembers',
  'AcceptHomeInvitation', 'RejectHomeInvitation', 'DismissHome', 'GetWebhookEventTypes',
  'GetHistorySeries', 'GetHistory', 'GetHistoryStorageStats', 'ExportHistory',
]);

/** Throws unless this caller may run a GraphQL operation that needs a sign-in. */
export function requireOperation(caller: Caller, operation: string, variables: Record<string, unknown>): void {
  // The app's own interface. Apps and tokens have REST and MCP, which know about homes.
  if (caller.kind === 'app' || caller.kind === 'token') {
    throw new AccessError('Use REST or MCP with an access token.');
  }
  if (hasRole(caller, 'admin')) return;
  // Anyone may change their own password.
  if (operation === 'ChangeCommunityUserPassword' && variables.userId === caller.id) return;
  if (CONTROL_OPERATIONS.has(operation) && hasRole(caller, 'control')) return;
  if (VIEW_OPERATIONS.has(operation)) return;
  throw new AccessError(CONTROL_OPERATIONS.has(operation) ? 'Your account can view but not control.' : 'Only an admin can do that.');
}
