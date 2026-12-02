/**
 * What the dashboard is told on a share link's page.
 *
 * It answers the two things the app talks to — GraphQL operations, by name,
 * and relay requests, by action — from one share: the household in
 * `household.ts`, a guest who owns nothing, and no account behind either.
 * The demo's sandbox (`src/demo/backend.ts`) is the same idea fed by fixtures.
 *
 * Only three things here reach the server, and each goes through a public
 * share operation that carries the hash: reading the accessories again,
 * setting a characteristic, and setting a service group. They are handed in
 * by the page (`openShare`) rather than imported, so this module has no route
 * to the network of its own.
 *
 * Anything it has no answer for is answered with nothing, and any change it
 * cannot make is refused: a link holder has no settings, automations, scenes
 * or sharing of their own, and the server would refuse each of them anyway.
 */
import type {
  HomeKitAccessory, HomeKitAutomation, SharedEntityData, PublicEntityAccessoriesData,
} from '@/lib/graphql/types';
import { shareHousehold, sameShape, type ShareHousehold } from './household';

type Json = Record<string, unknown>;

/** Said in place of anything a link holder cannot do. */
export const SHARE_ONLY = 'This is a shared link. Only its owner can change that.';

/** The public share operations, which go to the server as they are. */
export const PUBLIC_OPERATIONS = new Set([
  'GetPublicEntity', 'GetPublicEntityAccessories',
  'PublicEntitySetCharacteristic', 'PublicEntitySetServiceGroup',
  'GetPublicEntityHistorySeries', 'GetPublicEntityHistory',
  'GetPublicEntityAutomations', 'GetPublicEntityHcAutomations',
]);

export interface ShareWriteResult {
  success: boolean;
  error?: string | null;
}

/** A Homecast automation as the server hands it to a link: a stored row, reduced to its card. */
export interface SharedHcAutomationRow {
  id: string;
  entityType: string;
  entityId: string;
  parentId: string | null;
  dataJson: string;
  updatedAt: string;
}

/** What a share asks of the server, as the page performs it. */
export interface ShareTransport {
  readAccessories(): Promise<PublicEntityAccessoriesData>;
  setCharacteristic(accessoryId: string, characteristicType: string, value: unknown): Promise<ShareWriteResult>;
  setServiceGroup(groupId: string, characteristicType: string, value: unknown): Promise<ShareWriteResult>;
  /** A whole home's automations, read-only. Asked for only on a link to a whole home. */
  readAutomations(): Promise<HomeKitAutomation[]>;
  readHcAutomations(): Promise<SharedHcAutomationRow[]>;
}

interface OpenShare {
  entity: SharedEntityData;
  household: ShareHousehold;
  transport: ShareTransport;
  /** The answer the page already has, used once so the first frame does not wait on a second round trip. */
  fresh: boolean;
}

let open: OpenShare | null = null;
/** Layouts as they are now: the owner's, plus anything the dashboard writes back this session. */
let layouts: Record<string, Json> = {};
let settings: { data: string } = { data: '{}' };

/**
 * Start answering for this share. Called by the page once it holds both of
 * the server's answers, and again when a passcode changes what the link grants.
 */
export function openShare(entity: SharedEntityData, payload: PublicEntityAccessoriesData, transport: ShareTransport): ShareHousehold {
  const household = shareHousehold(entity, payload);
  open = { entity, household, transport, fresh: true };
  layouts = { ...household.layouts };
  const home = layouts[`home:${household.homeId}`] ?? {};
  settings = {
    data: JSON.stringify({
      // Nobody to welcome and nothing to teach: the page is someone else's home.
      onboardingCompleted: true,
      tutorialCompleted: true,
      homeOrder: [household.homeId],
      lastView: { type: 'home', homeId: household.homeId },
      ...(home.iconStyle ? { iconStyle: home.iconStyle } : {}),
    }),
  };
  return household;
}

/** The household being shown, or null before the page has opened one. */
export function currentShare(): ShareHousehold | null {
  return open?.household ?? null;
}

function household(): ShareHousehold {
  if (!open) throw new Error('No share is open');
  return open.household;
}

// ── Broadcasts ───────────────────────────────────────────────────────────────

type Listener = (message: Json) => void;
const listeners = new Set<Listener>();

/** Hear what a relay would broadcast: a characteristic changing, a group being set. */
export function onShareBroadcast(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function eachCharacteristic(accessory: HomeKitAccessory, type: string, apply: (characteristic: { value?: unknown }) => void): void {
  for (const service of accessory.services ?? []) {
    for (const characteristic of service.characteristics ?? []) {
      if (characteristic.characteristicType === type) apply(characteristic as { value?: unknown });
    }
  }
}

/**
 * Pass on a change the share's own socket reported, as a relay's would arrive:
 * kept, so the next read agrees with it, and told to whoever is listening.
 */
export function shareBroadcast(message: Json): void {
  if (!open) return;
  const { accessories, homeId } = open.household;
  const find = (id: unknown) => accessories.find((accessory) => sameShape(accessory.id) === sameShape(id));
  let out = message;

  if (message.type === 'characteristic_update') {
    const accessory = find(message.accessoryId);
    if (!accessory) return;
    const value = message.value;
    eachCharacteristic(accessory, String(message.characteristicType), (characteristic) => {
      characteristic.value = value == null ? null : typeof value === 'string' ? value : JSON.stringify(value);
    });
    out = { ...message, accessoryId: accessory.id, homeId };
  } else if (message.type === 'reachability_update') {
    const accessory = find(message.accessoryId);
    if (!accessory) return;
    accessory.isReachable = message.isReachable === true;
    out = { ...message, accessoryId: accessory.id, homeId };
  } else if (message.type === 'service_group_update') {
    const group = open.household.serviceGroups.find((candidate) => sameShape(candidate.id) === sameShape(message.groupId));
    if (!group) return;
    out = { ...message, groupId: group.id, homeId };
  }
  for (const listener of listeners) listener(out);
}

// ── Relay requests ───────────────────────────────────────────────────────────

function listedHome(): Json {
  const { homeId, name, role, rooms, accessories } = household();
  return {
    id: homeId,
    name,
    isPrimary: true,
    // Not the relay's Apple ID, and nothing here edits Apple Home.
    isAdmin: false,
    role,
    roomCount: rooms.length,
    accessoryCount: accessories.length,
    relayConnected: true,
    serving: { state: 'served', by: 'share', kind: 'cloud', since: null, graceEndsAt: null },
  };
}

async function refreshed(): Promise<ShareHousehold> {
  if (!open) throw new Error('No share is open');
  if (open.fresh) {
    open.fresh = false;
    return open.household;
  }
  const payload = await open.transport.readAccessories();
  // The layouts the dashboard was given stay as they are: it has already read
  // them, and anything it reordered this session is not the owner's to lose.
  open.household = shareHousehold(open.entity, payload);
  return open.household;
}

function written(result: ShareWriteResult): Json {
  if (!result.success) throw new Error(result.error || 'The accessory did not respond');
  return { success: true };
}

/** Answer a relay request (`homes.list`, `characteristic.set`, …) from the share. */
export async function shareRelay(action: string, payload: Json): Promise<Json> {
  switch (action) {
    case 'homes.list':
      return { homes: [listedHome()] };

    case 'rooms.list':
      return { rooms: household().rooms };

    case 'accessories.list':
      return { accessories: (await refreshed()).accessories };

    case 'accessory.get': {
      const wanted = sameShape(payload.accessoryId);
      return { accessory: household().accessories.find((accessory) => sameShape(accessory.id) === wanted) ?? null };
    }

    case 'serviceGroups.list':
      return { serviceGroups: household().serviceGroups };

    // A link does not carry the home's scenes, zones or automations.
    case 'scenes.list':
      return { scenes: [] };
    case 'zones.list':
      return { zones: [] };
    case 'automations.list':
      return { automations: [] };
    case 'automation.virtual_states':
      return { states: {} };

    case 'characteristic.set': {
      if (!open) throw new Error('No share is open');
      if (open.household.role !== 'control') throw new Error('View-only access');
      return written(await open.transport.setCharacteristic(
        String(payload.accessoryId ?? ''), String(payload.characteristicType ?? ''), payload.value,
      ));
    }

    case 'serviceGroup.set': {
      if (!open) throw new Error('No share is open');
      if (open.household.role !== 'control') throw new Error('View-only access');
      const result = await open.transport.setServiceGroup(
        String(payload.groupId ?? ''), String(payload.characteristicType ?? ''), payload.value,
      );
      return { ...written(result), affectedCount: 0 };
    }

    case 'subscribe':
      return {
        subscriptions: ((payload.scopes as Array<{ type: string; id: string }>) ?? []).map((scope) => ({
          type: scope.type, id: scope.id, expiresAt: Date.now() + 300_000,
        })),
      };

    case 'unsubscribe':
      return { success: true };

    case 'subscriptions.list':
      return { subscriptions: [] };

    case 'observe.start':
    case 'observe.stop':
    case 'observe.reset':
    case 'accessory.refresh':
      return { success: true };

    default:
      throw new Error(SHARE_ONLY);
  }
}

// ── GraphQL operations ───────────────────────────────────────────────────────

function layoutRow(key: string): Json {
  const at = key.indexOf(':');
  const entityType = key.slice(0, at);
  const entityId = key.slice(at + 1);
  return {
    __typename: 'StoredEntity', id: `share-${entityType}-${entityId}`, entityType, entityId,
    parentId: entityType === 'room' ? household().homeId : null,
    dataJson: null, layoutJson: JSON.stringify(layouts[key] ?? {}), updatedAt: new Date(0).toISOString(),
  };
}

function roomGroupRows(): Json[] {
  const { roomGroups, homeId } = household();
  return roomGroups.map((group) => ({
    __typename: 'StoredEntity', id: `share-room_group-${group.id}`, entityType: 'room_group', entityId: group.id,
    parentId: homeId,
    dataJson: JSON.stringify({ name: group.name, roomIds: group.roomIds }),
    layoutJson: JSON.stringify(layouts[`room_group:${group.id}`] ?? group.layout),
    updatedAt: new Date(0).toISOString(),
  }));
}

function layoutKey(entityType: unknown, entityId: unknown): string | null {
  const wanted = `${entityType}:${sameShape(entityId)}`;
  return Object.keys(layouts).find((key) => {
    const at = key.indexOf(':');
    return `${key.slice(0, at)}:${sameShape(key.slice(at + 1))}` === wanted;
  }) ?? null;
}

/** Whether this link carries its home's automations: only a link to the whole home does. */
export function sharesAutomations(): boolean {
  return open?.household.kind === 'home';
}

/**
 * Answer a GraphQL operation by name. `undefined` means the share has no answer
 * for it; a promise means the answer is the server's, asked through the share.
 */
export function shareGraphQL(opName: string | null | undefined, variables?: Json): Json | Promise<Json> | undefined {
  if (!open) return undefined;
  const { homeId, name, accessories, serviceGroups } = open.household;

  switch (opName) {
    // The dashboard reads over the relay; a few pickers read over GraphQL.
    // Both must see the same household.
    case 'GetHomes':
      return { homes: [listedHome()] };
    case 'GetAccessories':
      return { accessories };
    case 'GetServiceGroups':
      return { serviceGroups };
    case 'GetScenes':
      return { scenes: [] };
    case 'GetRooms':
      return { rooms: open.household.rooms };

    // A guest: no email, no plan to sell to, nothing to administer.
    case 'GetMe':
      return { me: {
        id: `share-${homeId}`, email: '', name: 'Guest', createdAt: new Date(0).toISOString(), lastLoginAt: null,
        isAdmin: false, accountType: 'standard', stagingAccess: false,
      } };
    case 'GetAccount':
      return { account: {
        accountType: 'standard', accessoryLimit: null, smartDealsEnabled: false,
        adsenseAdsEnabled: false, hasSubscription: true, subscriptionSource: null, cloudSignupsAvailable: false,
      } };
    case 'CloudHomeAllowance':
      return { account: { cloudHomeLimit: 0, cloudHomesUsed: 0 } };
    case 'GetMyEnrollments':
      return { myCloudManagedEnrollments: [] };
    case 'GetSettings':
      return { settings };
    case 'UpdateSettings':
      // Kept for the session and echoed back, as the server does: the
      // dashboard writes its cache from this answer.
      if (typeof variables?.data === 'string') settings = { data: variables.data };
      return { updateSettings: { success: true, settings: typeof variables?.data === 'string' ? settings : null } };

    // The relay is whatever answered the share: one, connected, serving this home.
    case 'GetSessions':
      return { sessions: [{
        id: 'share-relay', deviceId: 'mac_share-relay', name: 'Homecast Relay', sessionType: 'device',
        lastSeenAt: new Date().toISOString(), homeIds: [homeId], subscriptions: [],
      }] };
    case 'GetSession':
      return { session: null };
    case 'GetCachedHomes':
      return { cachedHomes: [{
        id: homeId, name, updatedAt: new Date().toISOString(), role: open.household.role, ownerEmail: null,
        mqttEnabled: false, relayConnected: true, relayLastSeenAt: new Date().toISOString(),
      }] };

    case 'GetStoredEntities': {
      const rows = [...Object.keys(layouts).filter((key) => !key.startsWith('room_group:')).map(layoutRow), ...roomGroupRows()];
      return { storedEntities: rows.filter((row) => !variables?.entityType || row.entityType === variables.entityType) };
    }
    case 'GetStoredEntityLayout': {
      if (variables?.entityType === 'room_group') {
        const row = roomGroupRows().find((candidate) => sameShape(candidate.entityId) === sameShape(variables.entityId));
        return { storedEntityLayout: row ? { ...row, __typename: 'StoredEntityLayout' } : null };
      }
      const key = layoutKey(variables?.entityType, variables?.entityId);
      return { storedEntityLayout: key ? { ...layoutRow(key), __typename: 'StoredEntityLayout' } : null };
    }
    case 'UpdateStoredEntityLayout': {
      // The dashboard tidies layouts as it reads them. Kept for the session,
      // so it reads back what it wrote; never sent — the layout is the owner's.
      const key = layoutKey(variables?.entityType, variables?.entityId) ?? `${variables?.entityType}:${variables?.entityId}`;
      try {
        layouts[key] = JSON.parse(String(variables?.layoutJson ?? '{}')) as Json;
      } catch { /* left as it was */ }
      return { updateStoredEntityLayout: { success: true, entity: { ...layoutRow(key), updatedAt: new Date().toISOString() } } };
    }
    case 'GetRoomGroups':
      return { roomGroups: roomGroupRows() };

    // What an account has and a link does not.
    case 'GetCollections':
      return { collections: [] };
    case 'GetPendingInvitations':
      return { pendingInvitations: [] };
    case 'GetHomeMembers':
      return { homeMembers: [] };
    case 'GetMySharedHomes':
      return { mySharedHomes: [] };
    case 'GetMySharedEntities':
      return { mySharedEntities: [] };
    case 'GetSharedEntities':
      return { sharedEntities: [] };
    case 'GetEntityAccess':
      return { entityAccess: [] };
    case 'GetUserBackgrounds':
      return { userBackgrounds: [] };
    case 'GetBackgroundPresets':
      return { backgroundPresets: [] };
    case 'GetActiveDeals':
      return { activeDeals: [] };
    // A whole home's automations, from the server, to look at. A narrower link
    // has none: an automation reaches across every room, so a room has no
    // honest subset of them — and the server refuses to say otherwise.
    case 'GetAutomations':
      if (!sharesAutomations()) return { automations: [] };
      return open.transport.readAutomations().then((automations) => ({ automations }));
    case 'HcAutomations':
      if (!sharesAutomations()) return { hcAutomations: [] };
      return open.transport.readHcAutomations().then((hcAutomations) => ({ hcAutomations }));
    case 'VirtualAccessories':
      return { virtualAccessories: [] };
    case 'GetAccessTokens':
      return { accessTokens: [] };
    case 'GetWebhooks':
      return { webhooks: [] };
    case 'GetAuthorizedApps':
      return { authorizedApps: [] };
    case 'GetHomeCamerasEnabled':
      return { homeCamerasEnabled: false };
    case 'GetHomeMqttEnabled':
      return { homeMqttEnabled: false };
    case 'GetVersion':
      return { version: null, deployedAt: null };
    case 'SyncEntities':
      return { syncEntities: { success: true, syncedCount: 0 } };

    default:
      return undefined;
  }
}
