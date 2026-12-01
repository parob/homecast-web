/**
 * The demo's sandbox: one fixture household, held in memory.
 *
 * It answers the two things the app talks to — GraphQL operations, by name,
 * and relay requests, by action — from the same fixtures the screenshots are
 * taken of. Unlike the screenshot mocks it keeps state: switch a light off and
 * the next `accessories.list` says it is off, so the app's own revalidation
 * (on focus, on reconnect) agrees with what the visitor just did, and anyone
 * listening is told, as a relay would tell them.
 *
 * Everything here is thrown away with the page. Nothing is persisted and
 * nothing is sent anywhere.
 */
import {
  HOME_ID, SHARED_HOME_ID,
  HOMES, CACHED_HOMES,
  MY_HOME_ROOMS, SHARED_HOME_ROOMS,
  MY_HOME_ACCESSORIES, SHARED_HOME_ACCESSORIES,
  SCENES, SERVICE_GROUPS,
  HOME_MEMBERS, COLLECTIONS,
  MOCK_USER, MOCK_SETTINGS, MOCK_ACCOUNT,
  MOCK_ACCESS_TOKENS, MOCK_WEBHOOKS, MOCK_WEBHOOK_DELIVERIES,
  MOCK_AUTHORIZED_APPS, MOCK_ENTITY_ACCESS, MOCK_SHARING_INFO,
  MOCK_DEALS, MOCK_DEAL_PRICE_HISTORY,
  MOCK_HC_AUTOMATIONS, MOCK_HOMEKIT_AUTOMATIONS,
  MOCK_VIRTUAL_ACCESSORIES, MOCK_VIRTUAL_STATES,
  HELPER_ACCESSORIES,
} from './fixtures';
import { canonicalHistoryType } from '../history/keys';
import { getProfile } from '../history/policy';
import { mockHistoryData } from '../history/mock';

type Json = Record<string, unknown>;

/**
 * What the household is called in the demo. The fixtures call it "My Home",
 * which is right for a screenshot and wrong on a public page, where it should
 * be plain that this is nobody's home.
 */
export const DEMO_HOME_NAME = 'Demo Home';
const named = <T extends { id: string; name: string }>(home: T): T => (home.id === HOME_ID ? { ...home, name: DEMO_HOME_NAME } : home);

interface DemoCharacteristic { characteristicType: string; value: string | null }
interface DemoAccessory { id: string; services: { characteristics: DemoCharacteristic[] }[] }

// ── State ────────────────────────────────────────────────────────────────────
// Copies, so the fixtures stay as they were for anything else that reads them.

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const homeAccessories: Record<string, DemoAccessory[]> = {
  [HOME_ID]: copy([...MY_HOME_ACCESSORIES, ...HELPER_ACCESSORIES]) as unknown as DemoAccessory[],
  [SHARED_HOME_ID]: copy(SHARED_HOME_ACCESSORIES) as unknown as DemoAccessory[],
};
let settings: { data: string } = copy(MOCK_SETTINGS);

/** Layouts the household has saved, keyed "type:id". The home wears the beach. */
const layouts: Record<string, Json> = {
  [`home:${HOME_ID}`]: { background: { type: 'preset', presetId: 'nature-beach', blur: 20, brightness: 55 } },
};

function layoutRow(key: string) {
  const at = key.indexOf(':');
  const entityType = key.slice(0, at);
  const entityId = key.slice(at + 1);
  return {
    __typename: 'StoredEntity', id: `layout-${entityType}-${entityId}`, entityType, entityId,
    parentId: null, dataJson: null, layoutJson: JSON.stringify(layouts[key]), updatedAt: new Date(0).toISOString(),
  };
}

function findAccessory(accessoryId: unknown): { homeId: string; accessory: DemoAccessory } | null {
  const wanted = String(accessoryId ?? '').toLowerCase();
  for (const [homeId, list] of Object.entries(homeAccessories)) {
    const accessory = list.find((a) => a.id.toLowerCase() === wanted);
    if (accessory) return { homeId, accessory };
  }
  return null;
}

/**
 * The homes, as the relay lists them: both reachable, the first served by a
 * cloud relay — the fact every "is my home working" surface reads.
 */
function demoHomes(): Json[] {
  return HOMES.map((home, index) => {
    const accessories = homeAccessories[home.id] ?? [];
    return {
      ...named(home),
      isPrimary: index === 0,
      role: home.id === SHARED_HOME_ID ? 'control' : 'owner',
      roomCount: (home.id === SHARED_HOME_ID ? SHARED_HOME_ROOMS : MY_HOME_ROOMS).length,
      accessoryCount: accessories.length,
      relayConnected: true,
      serving: { state: 'served', by: 'demo-relay', kind: 'cloud', since: null, graceEndsAt: null },
    };
  });
}

/** Every reading the household's accessories have a history of, by the app's own rule for what is recorded. */
function recordedSeries(homeId: unknown): Json[] {
  const list = homeAccessories[String(homeId ?? '').toLowerCase() === SHARED_HOME_ID ? SHARED_HOME_ID : HOME_ID] ?? [];
  const series: Json[] = [];
  for (const accessory of list) {
    const seen = new Set<string>();
    for (const service of accessory.services) {
      for (const characteristic of service.characteristics) {
        const type = canonicalHistoryType(characteristic.characteristicType);
        const profile = getProfile(type);
        if (!profile || seen.has(type)) continue;
        seen.add(type);
        series.push({
          accessoryId: accessory.id, characteristicType: type, kind: profile.kind, unit: profile.unit ?? null,
          enabled: true, minIntervalS: profile.minIntervalS ?? null, deadband: profile.deadband ?? null,
          firstTs: null, lastTs: null, sampleCount: 1000,
        });
      }
    }
  }
  return series;
}

// ── Automations ──────────────────────────────────────────────────────────────

// The household's Homecast automations. A copy, so one added here (Agent's
// demo creates one) is not written into the fixtures the screenshots use.
const hcAutomations: Json[] = [...(MOCK_HC_AUTOMATIONS as unknown as Json[])];

/** Add a Homecast automation to the demo home, stored as the server stores one. */
export function demoAddHcAutomation(automation: { id: string; name: string } & Json): void {
  if (hcAutomations.some((row) => row.entityId === automation.id)) return;
  const now = new Date().toISOString();
  hcAutomations.push({
    id: `se-${automation.id}`,
    entityType: 'hc_automation',
    entityId: automation.id,
    parentId: HOME_ID,
    dataJson: JSON.stringify({ ...automation, homeId: HOME_ID, metadata: { createdAt: now, updatedAt: now, triggerCount: 0 } }),
    updatedAt: now,
  });
}

// ── Broadcasts ───────────────────────────────────────────────────────────────

type Listener = (message: Json) => void;
const listeners = new Set<Listener>();

/** Hear what a relay would broadcast: a characteristic changing, a group being set. */
export function onDemoBroadcast(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function broadcast(message: Json): void {
  for (const listener of listeners) listener(message);
}

/**
 * Set one characteristic, as a write through the relay does, and tell whoever
 * is listening. Values are kept as the relay sends them: strings.
 */
export function demoSetCharacteristic(accessoryId: unknown, characteristicType: unknown, value: unknown): boolean {
  const found = findAccessory(accessoryId);
  const type = String(characteristicType ?? '');
  if (!found || !type) return false;
  let changed = false;
  for (const service of found.accessory.services) {
    for (const characteristic of service.characteristics) {
      if (characteristic.characteristicType === type) {
        characteristic.value = value == null ? null : String(value);
        changed = true;
      }
    }
  }
  if (changed) {
    broadcast({ type: 'characteristic_update', accessoryId: found.accessory.id, homeId: found.homeId, characteristicType: type, value });
  }
  return changed;
}

// ── Relay requests ───────────────────────────────────────────────────────────

/** Answer a relay request (`homes.list`, `characteristic.set`, …) from the sandbox. */
export function demoRelay(action: string, payload: Json): Json {
  const homeId = payload.homeId as string | undefined;
  const shared = homeId === SHARED_HOME_ID;

  switch (action) {
    case 'automation.virtual_states':
      return { states: MOCK_VIRTUAL_STATES };

    case 'automation.virtual_operate':
      return {
        accessoryId: payload.accessoryId,
        operation: payload.operation,
        state: MOCK_VIRTUAL_STATES[payload.accessoryId as string],
      };

    case 'homes.list':
      return { homes: demoHomes() };

    case 'rooms.list':
      return { rooms: shared ? SHARED_HOME_ROOMS : MY_HOME_ROOMS };

    case 'accessories.list':
      return { accessories: copy(homeAccessories[shared ? SHARED_HOME_ID : HOME_ID]) };

    case 'scenes.list':
      return { scenes: shared ? [] : SCENES.map((scene) => ({ actionCount: 4, actions: [], ...scene })) };

    case 'serviceGroups.list':
      return { serviceGroups: shared ? [] : SERVICE_GROUPS };

    case 'zones.list':
      return { zones: [] };

    case 'characteristic.set':
      return { success: demoSetCharacteristic(payload.accessoryId, payload.characteristicType, payload.value) };

    case 'serviceGroup.set': {
      const wanted = String(payload.groupId ?? '').toLowerCase();
      const group = SERVICE_GROUPS.find((g) => g.id.toLowerCase() === wanted);
      const members = group?.accessoryIds ?? [];
      const affected = members.filter((id) => demoSetCharacteristic(id, payload.characteristicType, payload.value)).length;
      if (group) {
        broadcast({
          type: 'service_group_update', groupId: group.id, homeId: group.homeId,
          characteristicType: payload.characteristicType, value: payload.value, affectedCount: affected,
        });
      }
      return { success: true, affectedCount: affected };
    }

    case 'subscribe':
      return {
        subscriptions: ((payload.scopes as Array<{ type: string; id: string }>) ?? []).map((s) => ({
          type: s.type, id: s.id, expiresAt: Date.now() + 300_000,
        })),
      };

    case 'subscriptions.list':
      return { subscriptions: [] };

    default:
      return { success: true };
  }
}

// ── GraphQL operations ───────────────────────────────────────────────────────

/** Answer a GraphQL operation by name. `undefined` means the sandbox has no answer for it. */
export function demoGraphQL(opName: string | null | undefined, variables?: Json): Json | undefined {
  switch (opName) {
    // The dashboard reads over the relay; the editor's pickers read over
    // GraphQL. Both must see the same household.
    case 'GetHomes':
      return { homes: demoHomes() };
    case 'GetAccessories':
      return demoRelay('accessories.list', variables ?? {});
    case 'GetScenes':
      return demoRelay('scenes.list', variables ?? {});
    case 'GetServiceGroups':
      return demoRelay('serviceGroups.list', variables ?? {});

    case 'GetMe':
      return { me: { stagingAccess: false, ...MOCK_USER } };
    case 'GetSettings':
      return { settings };
    case 'GetAccount':
      // A paying account with a home on the cloud relay: no ads, no upsell.
      return { account: { adsenseAdsEnabled: false, hasSubscription: true, subscriptionSource: 'stripe', cloudSignupsAvailable: true, ...MOCK_ACCOUNT } };
    case 'CloudHomeAllowance':
      return { account: { cloudHomeLimit: 1, cloudHomesUsed: 1 } };
    case 'GetMyEnrollments':
      return { myCloudManagedEnrollments: [] };
    case 'GetVersion':
      return { version: 'demo', deployedAt: null };
    case 'GetSessions':
      return {
        sessions: [{
          id: 'session-relay', deviceId: 'mac_relay-1', name: 'Mac (Relay)', sessionType: 'device',
          lastSeenAt: new Date().toISOString(), homeIds: [HOME_ID],
        }],
      };

    case 'GetAccessTokens':
      return { accessTokens: MOCK_ACCESS_TOKENS };
    case 'GetCollections':
      return {
        collections: COLLECTIONS.map((c) => {
          const data = JSON.parse(c.dataJson);
          return { id: c.entityId, name: data.name, payload: c.dataJson, createdAt: c.updatedAt };
        }),
      };
    case 'GetStoredEntities':
      // The home view bulk-fetches rows here and writes them into its cache
      // itself, so a layout has to come back from this query as well.
      return { storedEntities: [...COLLECTIONS, ...Object.keys(layouts).map(layoutRow).filter((row) => !variables?.entityType || row.entityType === variables.entityType)] };
    case 'GetStoredEntityLayout': {
      const key = `${variables?.entityType}:${variables?.entityId}`;
      return { storedEntityLayout: layouts[key] ? { ...layoutRow(key), __typename: 'StoredEntityLayout' } : null };
    }
    case 'GetPendingInvitations':
      return { pendingInvitations: [] };
    case 'GetRoomGroups':
      return { roomGroups: [] };
    case 'GetHomeMembers':
      return { homeMembers: HOME_MEMBERS };
    case 'GetCachedHomes':
      return { cachedHomes: CACHED_HOMES.map(named) };
    case 'GetUserBackgrounds':
      return { userBackgrounds: [] };
    case 'GetBackgroundPresets':
      return { backgroundPresets: [] };
    case 'GetAuthorizedApps':
      return { authorizedApps: MOCK_AUTHORIZED_APPS };
    case 'GetWebhooks':
      return { webhooks: MOCK_WEBHOOKS };
    case 'GetWebhook':
      return { webhook: MOCK_WEBHOOKS[0] };
    case 'GetWebhookDeliveryHistory':
      return { webhookDeliveryHistory: { deliveries: MOCK_WEBHOOK_DELIVERIES, totalCount: MOCK_WEBHOOK_DELIVERIES.length } };
    case 'GetWebhookEventTypes':
      return { webhookEventTypes: [
        { id: 'evt-1', eventType: 'state.changed', displayName: 'State Changed', description: 'An accessory changed', category: 'device', isActive: true },
        { id: 'evt-2', eventType: 'webhook.test', displayName: 'Test Event', description: 'Manual test event', category: 'system', isActive: true },
      ] };
    case 'GetMySharedHomes':
      return { mySharedHomes: [] };
    case 'GetEntityAccess':
      return { entityAccess: MOCK_ENTITY_ACCESS };
    case 'GetSharingInfo':
      return { sharingInfo: { ...MOCK_SHARING_INFO, entityName: DEMO_HOME_NAME } };

    // Analytics. The household records, and what it recorded is generated:
    // the same deterministic history the app's own chart development uses,
    // keyed by accessory, so a reading always has the same past.
    case 'GetHistoryStorageStats':
      return { historyStorageStats: {
        enabled: true, rawRetentionDays: 30, seriesCount: recordedSeries(variables?.homeId).length,
        sampleRows: 0, rollupRows: 0, estBytes: 0, oldestTs: null, sharedAnalyticsEnabled: false,
      } };
    case 'GetHistorySeries':
      return { historySeries: recordedSeries(variables?.homeId) };
    case 'GetHistory':
      return { history: mockHistoryData(
        (variables?.series as { accessoryId: string; characteristicType: string }[]) ?? [],
        Number(variables?.fromTs), Number(variables?.toTs), Number(variables?.maxPoints) || 500,
      ) };
    case 'GetMySharedEntities':
      return { mySharedEntities: MOCK_ENTITY_ACCESS };
    case 'GetSharedEntities':
      return { sharedEntities: MOCK_ENTITY_ACCESS };
    case 'GetActiveDeals':
      return { activeDeals: MOCK_DEALS };
    case 'GetDealPriceHistory':
      return { dealPriceHistory: MOCK_DEAL_PRICE_HISTORY[(variables?.dealId as string)] ?? [] };
    case 'TrackDealClick':
      return { trackDealClick: true };

    case 'GetAutomations':
      return { automations: MOCK_HOMEKIT_AUTOMATIONS };
    case 'HcAutomations':
      return { hcAutomations };
    case 'VirtualAccessories':
      return { virtualAccessories: MOCK_VIRTUAL_ACCESSORIES };
    case 'SaveHcAutomation':
      return { saveHcAutomation: MOCK_HC_AUTOMATIONS[0] };
    case 'DeleteHcAutomation':
      return { deleteHcAutomation: true };

    case 'ExecuteScene':
      return { executeScene: { success: true, sceneId: variables?.sceneId ?? null } };
    case 'SyncEntities':
      return { syncEntities: { success: true, syncedCount: 0 } };
    case 'UpdateSettings':
      // Echoed back, as the server does: the dashboard writes its cache from this answer.
      if (typeof variables?.data === 'string') settings = { data: variables.data };
      return { updateSettings: { success: true, settings: typeof variables?.data === 'string' ? settings : null } };

    default:
      return undefined;
  }
}

// ── For Agent ────────────────────────────────────────────────────────────────

/**
 * The household as the demo's Agent reads and changes it (agent.ts): what is
 * there, a value, a write, and word of anything changing.
 */
export interface DemoSandbox {
  accessories(): { id: string; name: string; roomName: string; homeId: string }[];
  get(accessoryId: string, characteristicType: string): string | null;
  set(accessoryId: string, characteristicType: string, value: unknown): boolean;
  subscribe(listener: () => void): () => void;
}

export const demoSandbox: DemoSandbox = {
  accessories: () => Object.entries(homeAccessories).flatMap(([homeId, list]) =>
    (list as unknown as { id: string; name: string; roomName: string }[]).map((a) => ({ id: a.id, name: a.name, roomName: a.roomName, homeId }))),
  get: (accessoryId, characteristicType) => {
    const found = findAccessory(accessoryId);
    for (const service of found?.accessory.services ?? []) {
      const characteristic = service.characteristics.find((c) => c.characteristicType === characteristicType);
      if (characteristic) return characteristic.value;
    }
    return null;
  },
  set: demoSetCharacteristic,
  subscribe: (listener) => onDemoBroadcast(() => listener()),
};
