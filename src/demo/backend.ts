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
  SCENES,
  HOME_MEMBERS, COLLECTIONS,
  MOCK_USER, MOCK_SETTINGS, MOCK_ACCOUNT,
  MOCK_ACCESS_TOKENS, MOCK_WEBHOOKS, MOCK_WEBHOOK_DELIVERIES,
  MOCK_AUTHORIZED_APPS, MOCK_ENTITY_ACCESS, MOCK_SHARING_INFO,
  MOCK_DEALS, MOCK_DEAL_PRICE_HISTORY,
  MOCK_HC_AUTOMATIONS, MOCK_HOMEKIT_AUTOMATIONS,
  MOCK_VIRTUAL_STATES,
} from './fixtures';
import { canonicalHistoryType } from '../history/keys';
import { getProfile } from '../history/policy';
import { mockHistoryData } from '../history/mock';
import { readyMadeTile } from '@/tile-engine';
import { toVirtualAccessory } from '../relay/virtual-accessories';
import type { VirtualAccessoryDefinition } from '../automation/types/automation';
import { demoCameraFrame, keepDemoLive, startDemoLive, stopDemoLive } from './cameras';

type Json = Record<string, unknown>;

/**
 * What the household is called in the demo. The fixtures call it "My Home",
 * which is right for a screenshot and wrong on a public page, where it should
 * be plain that this is nobody's home.
 */
export const DEMO_HOME_NAME = 'Demo Home';
const named = <T extends { id: string; name: string }>(home: T): T => (home.id === HOME_ID ? { ...home, name: DEMO_HOME_NAME } : home);

interface DemoCharacteristic { characteristicType: string; value: string | null }
interface DemoAccessory { id: string; name?: string; roomId?: string; services: { characteristics: DemoCharacteristic[] }[] }

// ── State ────────────────────────────────────────────────────────────────────
// Copies, so the fixtures stay as they were for anything else that reads them.

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * The public demo is a calm home, not every kind of tile Homecast can draw
 * (Rob, 2026-12-06: "the demo website is showing too many scenes and other
 * accessories (it's too busy)", then "less scenes, less rooms, one room with 4
 * accessories at least"). The fixtures keep all of it, because they are what
 * the browser tests photograph; the sandbox leaves some out.
 *
 * Three rooms: the Living Room full (two lights, the thermostat, the HomePod),
 * the Bedroom's lamp and blinds, and the Front Door's lock and doorbell
 * camera. No helpers (Home Mode, Guest Staying, Door Opens Today) and no
 * groups; a visitor can make either.
 */
const DEMO_ROOMS = MY_HOME_ROOMS.filter((room) => room.name !== 'Kitchen' && room.name !== 'Garden');
const LEFT_OUT_OF_DEMO = new Set(['acc-lr-360', 'acc-br-fan', 'acc-br-camera']);
const demoHome = MY_HOME_ACCESSORIES.filter((accessory) =>
  DEMO_ROOMS.some((room) => room.id === accessory.roomId) && !LEFT_OUT_OF_DEMO.has(accessory.id));
const inDemo = new Set(demoHome.map((accessory) => accessory.id));
/** None: the fixtures' "All Lights" spans four rooms, and drew the same tile in each. */
const DEMO_GROUPS: Array<{ id: string; homeId: string; accessoryIds: string[] }> = [];
const roomsOf = (homeId: string) => (homeId === SHARED_HOME_ID ? SHARED_HOME_ROOMS : DEMO_ROOMS);

/** Good Morning and Good Night on the shelf; their steps only for what is here. */
const DEMO_SCENES = SCENES
  .filter((scene) => scene.id === 'scene-morning' || scene.id === 'scene-night' || scene.homeId !== HOME_ID)
  .map((scene) => ({ ...scene, actions: scene.actions.filter((action) => scene.homeId !== HOME_ID || inDemo.has(action.accessoryId)) }));

/** A collection holds only what the demo home still has. */
const DEMO_COLLECTIONS = COLLECTIONS.map((row) => {
  const data = parsed<{ items?: Array<{ room_id?: string; accessory_id?: string }> }>(row.dataJson, {});
  const items = (data.items ?? []).filter((item) =>
    item.accessory_id ? inDemo.has(item.accessory_id) : !item.room_id || DEMO_ROOMS.some((room) => room.id === item.room_id));
  return { ...row, dataJson: JSON.stringify({ ...data, items }) };
});

const homeAccessories: Record<string, DemoAccessory[]> = {
  [HOME_ID]: copy(demoHome) as unknown as DemoAccessory[],
  [SHARED_HOME_ID]: copy(SHARED_HOME_ACCESSORIES) as unknown as DemoAccessory[],
};
let settings: { data: string } = copy(MOCK_SETTINGS);

let serial = 0;
const newId = (kind: string) => `demo-${kind}-${++serial}`;
const stamp = () => new Date().toISOString();
const sameId = (a: unknown, b: unknown) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase();
function remove(list: Json[], matches: (row: Json) => boolean): boolean {
  const at = list.findIndex(matches);
  if (at < 0) return false;
  list.splice(at, 1);
  return true;
}
/** A JSON string argument, read. Anything that is not an object or a list is nothing. */
function parsed<T>(value: unknown, otherwise: T): T {
  try {
    const result = JSON.parse(String(value ?? ''));
    return result && typeof result === 'object' ? result as T : otherwise;
  } catch {
    return otherwise;
  }
}

// What a visitor can make and change. Each starts as the fixtures have it and
// is then the sandbox's own, so a thing created here is there on the next read.
const rows = <T>(value: readonly T[]): Json[] => copy(value) as unknown as Json[];
const collections = rows(DEMO_COLLECTIONS);
// actionCount is the list's own length: a count the list falls short of reads
// as a relay too old to say what the scene sets, and the sheet says so.
const scenes = rows(DEMO_SCENES.map((scene) => ({ actionSetType: 'userDefined', automationName: null, ...scene, actionCount: scene.actions.length })));
const homekitAutomations = rows(MOCK_HOMEKIT_AUTOMATIONS).map((row) => homekitAutomation({}, row));
// None to start with: see LEFT_OUT_OF_DEMO. A visitor can still make one.
const virtualAccessories: Json[] = [];
// Tiles: pictures Homecast draws. The demo home starts with two, both shown
// in Apple Home, drawn from accessories it really has so that what a visitor
// sees on a tile is something they can find on the dashboard beside it: a
// graph of the home's temperature, and a room's reading with its lights.
const tiles: Json[] = [];
const accessTokens = rows(MOCK_ACCESS_TOKENS);
const webhooks = rows(MOCK_WEBHOOKS).map((row) => webhookRow({}, row));
const entityAccess: Json[] = rows(MOCK_ENTITY_ACCESS).map((row) => ({ userEmail: null, hasPasscode: !!row.passcodeHash, entityName: null, ...row }));
const members = rows(HOME_MEMBERS);
const authorizedApps: Json[] = rows(MOCK_AUTHORIZED_APPS).map((row) => ({ clientUri: null, lastUsedAt: null, ...row }));
const credentials: Json[] = [];
const notificationMutes: Json[] = [];
const automationVersions: Json[] = [];
const sessions: Json[] = [{
  id: 'session-relay', deviceId: 'mac_relay-1', name: 'Mac (Relay)', sessionType: 'device',
  lastSeenAt: new Date().toISOString(), homeIds: [HOME_ID], subscriptions: [],
}];
const mqttBrokers: Record<string, Json[]> = {};
/** Per-home switches. Recording is on, so Analytics has something to show; the rest start off. */
const homeFlags: Record<string, { history: boolean; sharedAnalytics: boolean; mqtt: boolean; cameras: boolean }> = {};
// Cameras on: the demo home has cameras with pictures (demo/cameras.ts), and a
// camera with its switch off shows nothing at all.
const flags = (homeId: unknown) => (homeFlags[String(homeId)] ??= { history: true, sharedAnalytics: false, mqtt: false, cameras: true });
/** What a visitor changed about how one reading is recorded, keyed "accessory|type". */
const seriesConfig: Record<string, Json> = {};
let userName: string | null = MOCK_USER.name;
let smartDeals = true;

/**
 * Said in place of anything that needs a real account behind it: a password,
 * a payment, deleting the account. The home is a sandbox; there is no one to
 * charge and nothing to delete.
 */
export const DEMO_ONLY = 'This is a demo home. Sign up to do this with your own.';

/** Layouts the household has saved, keyed "type:id". The home wears the beach. */
const layouts: Record<string, Json> = {
  [`home:${HOME_ID}`]: {
    background: { type: 'preset', presetId: 'nature-beach', blur: 20, brightness: 55 },
    // Three scenes on the shelf: Lights, Good Morning, Good Night. The other
    // shortcuts are hidden as a household hides one, so Edit still shows them
    // dimmed and one tap brings them back.
    visibility: { hiddenActions: ['blinds', 'locks', 'fans', 'switches', 'climate-off', 'security', 'everything-off'] },
    // Good Morning's steps are all in the Bedroom now; it stays on the shelf.
    sceneRooms: { 'scene-morning': null },
  },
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

/** A collection keeps its layout on its own row, as the server stores it. */
const layoutOwner = (entityType: unknown, entityId: unknown) =>
  collections.find((row) => row.entityType === entityType && sameId(row.entityId, entityId));

/**
 * An accessory as a relay lists it: every field there, the ones that do not
 * apply as null. The fixtures leave out what a screenshot never reads.
 */
function listed(accessory: DemoAccessory, homeId: string): Json {
  const full = copy(accessory) as unknown as Json & { services: (Json & { characteristics: Json[] })[] };
  return {
    roomId: null, roomName: null, ...full, homeId,
    services: full.services.map((service) => ({
      ...service,
      characteristics: service.characteristics.map((characteristic) => ({ validValues: null, minValue: null, maxValue: null, stepValue: null, ...characteristic })),
    })),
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
      isAdmin: home.id !== SHARED_HOME_ID,
      role: home.id === SHARED_HOME_ID ? 'control' : 'owner',
      roomCount: roomsOf(home.id).length,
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
          ...seriesConfig[`${accessory.id}|${type}`],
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

/**
 * A tile on the demo home, as it stands: made, changed or taken away by the
 * demo's Agent, the way the server's does. The dashboard is told its tiles
 * changed, as it is told when a real home's do.
 */
export function demoTile(id: string): Json | null {
  const row = demoTiles().find((entry) => sameId(entry.entityId, id));
  return row ? parsed<Json | null>(row.dataJson, null) : null;
}

export function demoSaveTile(tile: { id: string; name: string } & Json): void {
  saveStored(demoTiles(), 'hc_tile', { homeId: HOME_ID, data: JSON.stringify({ ...tile, homeId: HOME_ID }) }, tile.id);
  tilesChanged();
}

export function demoDeleteTile(id: string): void {
  remove(demoTiles(), (row) => sameId(row.entityId, id));
  tilesChanged();
}

/**
 * The name the app hears "your tiles changed" under (`APPLE_HOME_UPDATE_EVENT`
 * in server/websocket.ts). Written out here, not imported, so the sandbox
 * does not pull the app's connection in with it; a test holds the two equal.
 */
export const DEMO_TILES_CHANGED = 'homecast:apple-home-update';

function tilesChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(DEMO_TILES_CHANGED));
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
    if (type === 'target_position') demoTravel(found.accessory.id);
    if (type === 'lock_target_state') demoBolt(found.accessory.id);
  }
  return changed;
}

// ── A lock takes a moment ────────────────────────────────────────────────────

const BOLT_MS = 900;
const bolts = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Throw the bolt a moment after the lock is told to, and report it — the demo
 * set the target and never moved the bolt, so a lock you unlocked said
 * "Unlocking…" until it gave up and went back to "Locked".
 */
function demoBolt(accessoryId: string): void {
  clearTimeout(bolts.get(accessoryId));
  bolts.set(accessoryId, setTimeout(() => {
    bolts.delete(accessoryId);
    const target = demoSandbox.get(accessoryId, 'lock_target_state');
    if (target === null) return;
    const locked = target === '1' || target === 'true' ? 1 : 0;
    if (Number(demoSandbox.get(accessoryId, 'lock_current_state')) !== locked) {
      demoSetCharacteristic(accessoryId, 'lock_current_state', locked);
    }
  }, BOLT_MS));
}

// ── A blind takes its time ───────────────────────────────────────────────────

/** How long the motor takes to answer, how often it reports, and how far it gets between reports. */
const TRAVEL_START_MS = 600;
const TRAVEL_REPORT_MS = 1000;
const TRAVEL_STEP = 10;

const travels = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Move a blind towards its target the way a real one goes: nothing for a
 * moment, then `position_state` says which way, `current_position` is reported
 * about once a second, and `position_state` says stopped.
 *
 * The demo used to set the target and leave the position where it was, so a
 * blind told to close said it was closing for ever. A real one reports its way
 * down, and the app's account of a move in progress is only worth showing —
 * and only testable — against something that moves.
 */
function demoTravel(accessoryId: string): void {
  const read = (type: string): number | null => {
    const value = demoSandbox.get(accessoryId, type);
    return value === null ? null : Number(value);
  };
  /** Only a change is a report: a blind does not repeat itself. */
  const report = (type: string, value: number) => {
    if (read(type) !== value) demoSetCharacteristic(accessoryId, type, value);
  };
  const step = () => {
    travels.delete(accessoryId);
    const target = read('target_position');
    const current = read('current_position');
    if (target === null || current === null) return;
    if (current === target) { report('position_state', 2); return; }
    // HomeKit position_state: 0 decreasing, 1 increasing.
    report('position_state', target > current ? 1 : 0);
    const next = Math.abs(target - current) <= TRAVEL_STEP ? target : current + Math.sign(target - current) * TRAVEL_STEP;
    report('current_position', next);
    if (next === target) report('position_state', 2);
    else travels.set(accessoryId, setTimeout(step, TRAVEL_REPORT_MS));
  };
  // A new target mid-journey turns the blind round from where it is.
  const moving = travels.has(accessoryId);
  clearTimeout(travels.get(accessoryId));
  travels.set(accessoryId, setTimeout(step, moving ? TRAVEL_REPORT_MS : TRAVEL_START_MS));
}

/**
 * Run a scene as HomeKit does when the relay asks: every accessory takes its
 * value, and nobody is told. HomeKit fires no observer for a write the relay
 * itself made, so the app hears nothing about what a scene set — only what the
 * accessories then do, which for a blind is to start reporting its way there.
 */
function demoRunScene(sceneId: unknown): void {
  const scene = scenes.find((row) => sameId(row.id, sceneId));
  for (const action of (scene?.actions as Array<{ accessoryId: string; characteristicType: string; targetValue: string }> | undefined) ?? []) {
    const found = findAccessory(action.accessoryId);
    if (!found) continue;
    for (const service of found.accessory.services) {
      for (const characteristic of service.characteristics) {
        if (characteristic.characteristicType === action.characteristicType) {
          characteristic.value = String(parsedValue(action.targetValue));
        }
      }
    }
    if (action.characteristicType === 'target_position') demoTravel(found.accessory.id);
    if (action.characteristicType === 'lock_target_state') demoBolt(found.accessory.id);
  }
}

/** A scene's stored value, which is JSON: `"100"`, `"true"`. */
function parsedValue(value: string): unknown {
  try { return JSON.parse(value); } catch { return value; }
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
      return { rooms: shared ? SHARED_HOME_ROOMS : DEMO_ROOMS };

    case 'accessories.list':
      return { accessories: homeAccessories[shared ? SHARED_HOME_ID : HOME_ID].map((accessory) => listed(accessory, shared ? SHARED_HOME_ID : HOME_ID)) };

    case 'scenes.list':
      return { scenes: scenes.filter((scene) => sameId(scene.homeId, shared ? SHARED_HOME_ID : HOME_ID)) };

    case 'serviceGroups.list':
      return { serviceGroups: shared ? [] : DEMO_GROUPS };

    case 'zones.list':
      return { zones: [] };

    case 'characteristic.set':
      return { success: demoSetCharacteristic(payload.accessoryId, payload.characteristicType, payload.value) };

    case 'serviceGroup.set': {
      const wanted = String(payload.groupId ?? '').toLowerCase();
      const group = DEMO_GROUPS.find((g) => g.id.toLowerCase() === wanted);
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

    // The demo's cameras draw their own pictures (demo/cameras.ts).
    case 'camera.snapshot': {
      const frame = demoCameraFrame(String(payload.accessoryId ?? ''));
      return frame
        ? { ...frame, capturedAt: new Date().toISOString(), source: 'stream', mimeType: 'image/jpeg' }
        : { success: false };
    }
    case 'camera.live.start':
      return startDemoLive(payload, broadcast);
    case 'camera.live.keepalive':
      return keepDemoLive(payload.watchId);
    case 'camera.live.stop':
      return stopDemoLive(payload.watchId);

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
      return { me: { stagingAccess: false, ...MOCK_USER, name: userName } };
    case 'GetSettings':
      return { settings };
    case 'GetAccount':
      // A paying account with a home on the cloud relay: no ads, no upsell.
      return { account: { adsenseAdsEnabled: false, hasSubscription: true, subscriptionSource: 'stripe', cloudSignupsAvailable: true, ...MOCK_ACCOUNT, smartDealsEnabled: smartDeals } };
    case 'CloudHomeAllowance':
      return { account: { cloudHomeLimit: 1, cloudHomesUsed: 1 } };
    case 'GetMyEnrollments':
      return { myCloudManagedEnrollments: [] };
    case 'GetVersion':
      return { version: 'demo', deployedAt: null };
    case 'GetSessions':
      return { sessions };
    case 'GetSession':
      return { session: sessions.find((session) => session.deviceId === variables?.deviceId) ?? null };

    case 'GetAccessTokens':
      return { accessTokens };
    case 'GetCollections':
      return {
        collections: collections.map(collectionAnswer),
      };
    case 'GetStoredEntities':
      // The home view bulk-fetches rows here and writes them into its cache
      // itself, so a layout has to come back from this query as well.
      return { storedEntities: [...collections, ...Object.keys(layouts).map(layoutRow)].filter((row) => !variables?.entityType || row.entityType === variables.entityType) };
    case 'GetStoredEntityLayout': {
      const owner = layoutOwner(variables?.entityType, variables?.entityId);
      if (owner) return { storedEntityLayout: owner.layoutJson ? { ...owner, __typename: 'StoredEntityLayout' } : null };
      const key = `${variables?.entityType}:${variables?.entityId}`;
      return { storedEntityLayout: layouts[key] ? { ...layoutRow(key), __typename: 'StoredEntityLayout' } : null };
    }
    case 'UpdateStoredEntityLayout': {
      const layoutJson = String(variables?.layoutJson ?? '{}');
      const owner = layoutOwner(variables?.entityType, variables?.entityId);
      if (owner) {
        Object.assign(owner, { layoutJson, updatedAt: stamp() });
        return { updateStoredEntityLayout: { success: true, entity: owner } };
      }
      const key = `${variables?.entityType}:${variables?.entityId}`;
      layouts[key] = parsed<Json>(layoutJson, {});
      return { updateStoredEntityLayout: { success: true, entity: { ...layoutRow(key), updatedAt: stamp() } } };
    }
    case 'GetPendingInvitations':
      return { pendingInvitations: [] };
    case 'GetHomeMembers':
      return { homeMembers: members.filter((member) => !variables?.homeId || sameId(member.homeId, variables.homeId)) };
    case 'GetCachedHomes':
      return { cachedHomes: CACHED_HOMES.map(named) };
    case 'GetUserBackgrounds':
      return { userBackgrounds: [] };
    case 'GetBackgroundPresets':
      return { backgroundPresets: [] };
    case 'GetAuthorizedApps':
      return { authorizedApps };
    case 'GetWebhooks':
      return { webhooks };
    case 'GetWebhook':
      return { webhook: webhooks.find((hook) => hook.id === variables?.webhookId) ?? webhooks[0] ?? null };
    case 'GetWebhookDeliveryHistory':
      return { webhookDeliveryHistory: {
        deliveries: MOCK_WEBHOOK_DELIVERIES.map((delivery) => ({ responseBody: null, errorMessage: null, nextRetryAt: null, ...delivery })),
        totalCount: MOCK_WEBHOOK_DELIVERIES.length, total: MOCK_WEBHOOK_DELIVERIES.length,
        offset: Number(variables?.offset) || 0, limit: Number(variables?.limit) || MOCK_WEBHOOK_DELIVERIES.length,
      } };
    case 'GetWebhookEventTypes':
      return { webhookEventTypes: [
        { id: 'evt-1', eventType: 'state.changed', displayName: 'State Changed', description: 'An accessory changed', category: 'device', isActive: true },
        { id: 'evt-2', eventType: 'webhook.test', displayName: 'Test Event', description: 'Manual test event', category: 'system', isActive: true },
      ] };
    case 'GetMySharedHomes':
      return { mySharedHomes: [] };
    case 'GetEntityAccess':
      return { entityAccess };
    case 'GetSharingInfo':
    {
      // Worked out from what is shared now, so a link made or removed here shows at once.
      const shares = entityAccess.filter((access) => access.entityType === variables?.entityType && sameId(access.entityId, variables?.entityId));
      const open = shares.find((access) => access.accessType === 'public');
      const isHome = variables?.entityType === 'home' && sameId(variables?.entityId, HOME_ID);
      return { sharingInfo: {
        ...(isHome ? { ...MOCK_SHARING_INFO, entityName: DEMO_HOME_NAME } : { entityType: variables?.entityType, entityId: variables?.entityId, memberCount: 0 }),
        isShared: shares.length > 0, hasPublic: !!open, publicRole: open?.role ?? null,
        passcodeCount: shares.filter((access) => access.accessType === 'passcode').length,
        userCount: shares.filter((access) => access.accessType === 'user').length,
        accessCount: shares.length,
        shareHash: shares.length > 0 ? 'demo' : null,
        shareUrl: shares.length > 0 ? MOCK_SHARING_INFO.shareUrl : null,
        roomCount: null, accessoryCount: null, groupCount: null,
      } };
    }

    // Analytics. The household records, and what it recorded is generated:
    // the same deterministic history the app's own chart development uses,
    // keyed by accessory, so a reading always has the same past.
    case 'GetHistoryStorageStats':
      return { historyStorageStats: {
        enabled: flags(variables?.homeId).history, rawRetentionDays: 30, seriesCount: recordedSeries(variables?.homeId).length,
        sampleRows: 0, rollupRows: 0, estBytes: 0, oldestTs: null, sharedAnalyticsEnabled: flags(variables?.homeId).sharedAnalytics,
      } };
    case 'GetHistorySeries':
      return { historySeries: recordedSeries(variables?.homeId) };
    case 'GetHistory':
      return { history: mockHistoryData(
        (variables?.series as { accessoryId: string; characteristicType: string }[]) ?? [],
        Number(variables?.fromTs), Number(variables?.toTs), Number(variables?.maxPoints) || 500,
      ) };
    case 'GetMySharedEntities':
      return { mySharedEntities: entityAccess };
    case 'GetSharedEntities':
      return { sharedEntities: entityAccess };
    case 'GetActiveDeals':
      return { activeDeals: MOCK_DEALS.map((deal) => ({ atlIsMeaningful: false, baselineSource: null, mappings: [], ...deal })) };
    case 'GetDealPriceHistory':
      return { dealPriceHistory: MOCK_DEAL_PRICE_HISTORY[(variables?.dealId as string)] ?? [] };
    case 'TrackDealClick':
      return { trackDealClick: true };

    case 'GetAutomations':
      return { automations: homekitAutomations };
    case 'HcAutomations':
      return { hcAutomations: hcAutomations.filter((row) => !variables?.homeId || sameId(row.parentId, variables.homeId)) };
    case 'VirtualAccessories':
      return { virtualAccessories: virtualAccessories.filter((row) => !variables?.homeId || sameId(row.parentId, variables.homeId)) };
    case 'Tiles':
      return { tiles: demoTiles().filter((row) => !variables?.homeId || sameId(row.parentId, variables.homeId)) };
    case 'GetAppleHome':
      return { appleHome: demoAppleHome(variables?.homeId) };

    case 'ExecuteScene':
      demoRunScene(variables?.sceneId);
      return { executeScene: { success: true, sceneId: variables?.sceneId ?? null } };
    case 'SyncEntities':
      return { syncEntities: { success: true, syncedCount: 0 } };
    case 'UpdateSettings':
      // Echoed back, as the server does: the dashboard writes its cache from this answer.
      if (typeof variables?.data === 'string') settings = { data: variables.data };
      return { updateSettings: { success: true, settings: typeof variables?.data === 'string' ? settings : null } };

    default:
      return demoChange(opName ?? '', variables ?? {});
  }
}

// ── What a visitor makes and changes ──────────────────────────────────────────

function collectionAnswer(row: Json): Json {
  const data = parsed<Json>(row.dataJson, {});
  return { id: row.entityId, name: data.name ?? '', payload: row.dataJson, createdAt: row.updatedAt };
}

/** A row as the server stores a home's own things: an automation, a virtual accessory. */
function storedRow(entityType: string, entityId: string, homeId: unknown, data: Json): Json {
  return {
    __typename: 'StoredEntity', id: `se-${entityId}`, entityType, entityId, parentId: homeId ?? HOME_ID,
    dataJson: JSON.stringify(data), layoutJson: null, updatedAt: stamp(),
  };
}

/** The tile the demo home has for the whole home: a graph. Agent's "change that tile" is about this one. */
export const DEMO_GRAPH_TILE = 'tile-home';

/** The demo home's tiles, made the first time they are asked for. */
function demoTiles(): Json[] {
  if (tiles.length > 0 || tilesSeeded) return tiles;
  tilesSeeded = true;
  const here = homeAccessories[HOME_ID] ?? [];
  const has = (accessory: DemoAccessory, type: string) =>
    accessory.services.some((service) => service.characteristics.some((characteristic) => characteristic.characteristicType === type));
  // One in a room and one about the whole home, so a visitor meets both: a
  // tile is in the room everything on it is in, and on the home otherwise.
  const warm = here.find((accessory) => has(accessory, 'current_temperature'));
  if (warm) {
    const room = DEMO_ROOMS.find((entry) => entry.id === warm.roomId);
    tiles.push(storedRow('hc_tile', 'tile-temperature', HOME_ID, {
      id: 'tile-temperature', name: room?.name ?? warm.name, nameIsAutomatic: true, homeId: HOME_ID, kind: 'parts',
      parts: [
        { type: 'reading', accessoryId: warm.id, characteristicType: 'current_temperature', label: 'Temperature' },
        ...(room ? [{ type: 'summary', of: 'lights_on', roomId: room.id }] : []),
      ],
      appleHome: true,
    }));
  }
  // The home's own tile is a graph: the ready-made Home temperature, drawn by
  // the engine from the demo home's recorded day. It is the first thing on the
  // dashboard, and a graph says "a tile can show anything" where two counts did not.
  tiles.push(storedRow('hc_tile', DEMO_GRAPH_TILE, HOME_ID, {
    id: DEMO_GRAPH_TILE, name: 'Home temperature', homeId: HOME_ID, kind: 'program',
    program: { source: readyMadeTile('home-temperature')?.source ?? '', readyMade: 'home-temperature' },
    appleHome: true,
  }));
  return tiles;
}
let tilesSeeded = false;

/**
 * The demo home's Apple Home connection. It is shown connected, as the demo
 * home is shown lived-in everywhere else: the things switched on to show are
 * real and can be changed, and only the connection itself is pretend (adding
 * or removing it is refused, like anything that needs a real home behind it).
 * The home shared with the visitor is someone else's, so it offers nothing.
 */
function demoAppleHome(homeId: unknown): Json {
  const off = {
    __typename: 'AppleHomeInfo', available: false, state: 'unavailable', hosted: null, canManage: false,
    since: null, serial: null, setupCode: null, announcementJson: null, events: [],
  };
  if (String(homeId ?? '').toLowerCase() === SHARED_HOME_ID.toLowerCase()) return off;
  const hour = 3_600_000;
  return {
    ...off, available: true, state: 'connected', hosted: 'front_door', canManage: true,
    since: new Date(Date.now() - 5 * hour).toISOString(), serial: 'D0E1F2A3B4C5',
    events: [
      { __typename: 'AppleHomeEventInfo', kind: 'connected', detail: '8s', at: new Date(Date.now() - 5 * hour).toISOString() },
      { __typename: 'AppleHomeEventInfo', kind: 'disconnected', detail: null, at: new Date(Date.now() - 5 * hour - 8_000).toISOString() },
      { __typename: 'AppleHomeEventInfo', kind: 'added', detail: null, at: new Date(Date.now() - 9 * 24 * hour).toISOString() },
    ],
  };
}

/** Save a row whose data is the JSON the editor sends, keeping its id inside the data as the editor expects. */
function saveStored(list: Json[], entityType: string, v: Json, givenId: unknown): Json {
  const data = parsed<Json>(v.data, {});
  const entityId = String(givenId ?? data.id ?? newId(entityType));
  const row = storedRow(entityType, entityId, v.homeId, { ...data, id: entityId, homeId: v.homeId ?? HOME_ID });
  const existing = list.find((item) => sameId(item.entityId, entityId));
  if (existing) Object.assign(existing, { dataJson: row.dataJson, updatedAt: row.updatedAt });
  else list.push(row);
  return existing ?? row;
}

/** A virtual accessory is also a tile. Put it among the home's accessories, or take it away. */
function showVirtualAccessory(row: Json | null, accessoryId: string): void {
  for (const list of Object.values(homeAccessories)) remove(list as unknown as Json[], (a) => sameId(a.id, accessoryId));
  if (!row) return;
  const definition = parsed<VirtualAccessoryDefinition | null>(row.dataJson, null);
  if (!definition) return;
  const homeId = String(row.parentId) === SHARED_HOME_ID ? SHARED_HOME_ID : HOME_ID;
  const accessory = toVirtualAccessory(definition, (definition as unknown as Json).initialValue ?? null);
  homeAccessories[homeId].push(copy({ ...accessory, homeId }) as unknown as DemoAccessory);
}

function homekitAutomation(v: Json, existing?: Json): Json {
  const trigger = v.trigger === undefined || v.trigger === null ? existing?.trigger : parsed<Json>(v.trigger, {});
  const actions = v.actions === undefined || v.actions === null ? existing?.actions : parsed<Json[]>(v.actions, []);
  return {
    lastFireDate: null,
    ...existing,
    id: existing?.id ?? newId('automation'),
    homeId: v.homeId ?? existing?.homeId ?? HOME_ID,
    name: v.name ?? existing?.name ?? 'Automation',
    isEnabled: typeof v.enabled === 'boolean' ? v.enabled : existing?.isEnabled ?? true,
    trigger: {
      type: 'time', fireDate: null, recurrence: null, recurrences: null, timeZone: null, executeOnce: false,
      activationState: 'enabled', conditions: [], endEvents: [],
      // The demo's relay reads conditions as the tree they are.
      conditionGroups: true,
      ...(trigger as Json), events: ((trigger as Json)?.events as Json[]) ?? [],
    },
    actions: actions ?? [],
  };
}

function webhookRow(v: Json, existing?: Json): Json {
  const list = (key: string) => (Array.isArray(v[key]) ? v[key] : existing?.[key] ?? []);
  return {
    status: 'active', consecutiveFailures: 0, lastTriggeredAt: null, lastSuccessAt: null, lastFailureAt: null,
    secretPrefix: 'whsec_demo', createdAt: stamp(),
    ...existing,
    id: existing?.id ?? newId('webhook'),
    name: v.name ?? existing?.name,
    url: v.url ?? existing?.url,
    eventTypes: list('eventTypes'), homeIds: list('homeIds'), roomIds: list('roomIds'),
    accessoryIds: list('accessoryIds'), collectionIds: list('collectionIds'),
    maxRetries: v.maxRetries ?? existing?.maxRetries ?? 3,
    rateLimitPerMinute: v.rateLimitPerMinute ?? existing?.rateLimitPerMinute ?? 60,
    timeoutMs: v.timeoutMs ?? existing?.timeoutMs ?? 10_000,
  };
}

/** A home that has been up all along: what the reliability screens draw for the demo. */
function uptime(): Json {
  const now = Date.now();
  const hour = 60 * 60 * 1000;
  const iso = (at: number) => new Date(at).toISOString();
  const hours = Array.from({ length: 24 }, (_, i) => now - (23 - i) * hour);
  const window = (label: string, seconds: number) =>
    ({ label, connectedSeconds: seconds, offlineSeconds: 0, unknownSeconds: 0, coveragePercent: 100, availabilityPercent: 100 });
  return {
    currentStatus: 'verified', uptimePercent24h: 100, uptimePercent7d: 100, uptimePercent30d: 100, verifiedRatio7d: 1,
    avgLatencyMs: 180, statusSince: null,
    lastProbe: { probedAt: iso(now - 4 * 60_000), status: 'verified', accessoryName: 'Kitchen Sensor', characteristicType: 'current_temperature', value: '22.3', reason: null },
    timeline: hours.map((at) => ({ bucketStart: iso(at), verified: 12, connected: 0, degraded: 0, offline: 0, total: 12 })),
    outages: [],
    reliability: {
      // Named, because the query reads these through a fragment on the type.
      __typename: 'HomeReliability',
      asOf: iso(now), connectionState: 'served', checkStatus: 'verified', firstObservedAt: iso(now - 30 * 24 * hour),
      lastHeardAt: iso(now - 20_000), checkedAt: iso(now - 4 * 60_000), checkReason: null,
      checksVerified: 288, checksFailed: 0, checksInconclusive: 0,
      windows: [window('24h', 24 * 3600), window('7d', 7 * 24 * 3600), window('30d', 30 * 24 * 3600)],
      timeline: hours.map((at) => ({ bucketStart: iso(at), connectedSeconds: 3600, offlineSeconds: 0, unknownSeconds: 0, checksVerified: 12, checksFailed: 0, checksInconclusive: 0 })),
      interruptions: [],
    },
  };
}

/** A day of what one home recorded, as the CSV the export button saves. */
function historyCsv(v: Json): string {
  const wanted = recordedSeries(v.homeId).filter((series) =>
    (!v.accessoryId || sameId(series.accessoryId, v.accessoryId)) && (!v.characteristicType || series.characteristicType === v.characteristicType));
  const refs = wanted.slice(0, 20).map((series) => ({ accessoryId: String(series.accessoryId), characteristicType: String(series.characteristicType) }));
  const lines = ['time,accessory_id,characteristic_type,value'];
  for (const series of mockHistoryData(refs, Date.now() - 24 * 60 * 60 * 1000, Date.now(), 96)) {
    for (const point of series.points) lines.push(`${new Date(point.ts).toISOString()},${series.accessoryId},${series.characteristicType},${Math.round(point.avg * 100) / 100}`);
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Everything the app can ask to have made, changed or removed, and the few
 * reads that only matter once something has been. `undefined` means the
 * sandbox has no answer.
 */
function demoChange(opName: string, v: Json): Json | undefined {
  const refused = { success: false, error: DEMO_ONLY, message: DEMO_ONLY };
  const done = { success: true, error: null };

  switch (opName) {
    // ── Accessories ──
    case 'SetCharacteristic':
      return { setCharacteristic: {
        success: demoSetCharacteristic(v.accessoryId, v.characteristicType, v.value),
        accessoryId: v.accessoryId, characteristicType: v.characteristicType, value: v.value,
      } };
    case 'SetServiceGroup': {
      const result = demoRelay('serviceGroup.set', v);
      return { setServiceGroup: { success: true, groupId: v.groupId, affectedCount: result.affectedCount ?? 0 } };
    }
    case 'GetAccessory':
    {
      const found = findAccessory(v.accessoryId);
      return { accessory: found ? listed(found.accessory, found.homeId) : null };
    }
    case 'GetRooms': {
      const shared = sameId(v.homeId, SHARED_HOME_ID);
      const inHome = homeAccessories[shared ? SHARED_HOME_ID : HOME_ID];
      return { rooms: (shared ? SHARED_HOME_ROOMS : DEMO_ROOMS).map((room) => ({
        id: room.id, name: room.name, accessoryCount: inHome.filter((a) => sameId(a.roomId, room.id)).length,
      })) };
    }

    // ── Scenes ──
    case 'CreateScene': {
      const actions = parsed<Json[]>(v.actions, []);
      const scene = { id: newId('scene'), name: v.name, homeId: v.homeId ?? HOME_ID, actions, actionCount: actions.length };
      scenes.push(scene);
      return { createScene: scene };
    }
    case 'UpdateScene': {
      const scene = scenes.find((item) => sameId(item.id, v.sceneId));
      if (!scene) return { updateScene: null };
      if (typeof v.name === 'string') scene.name = v.name;
      if (typeof v.actions === 'string') Object.assign(scene, { actions: parsed<Json[]>(v.actions, []), actionCount: parsed<Json[]>(v.actions, []).length });
      return { updateScene: scene };
    }
    case 'DeleteScene':
      return { deleteScene: { success: remove(scenes, (scene) => sameId(scene.id, v.sceneId)), sceneId: v.sceneId } };

    // ── Apple Home automations ──
    case 'CreateAutomation': {
      const automation = homekitAutomation(v);
      homekitAutomations.push(automation);
      return { createAutomation: automation };
    }
    case 'UpdateAutomation':
    case 'SetAutomationEnabled': {
      const at = homekitAutomations.findIndex((item) => sameId(item.id, v.automationId));
      if (at < 0) return { [opName === 'UpdateAutomation' ? 'updateAutomation' : 'setAutomationEnabled']: null };
      homekitAutomations[at] = homekitAutomation(v, homekitAutomations[at]);
      return { [opName === 'UpdateAutomation' ? 'updateAutomation' : 'setAutomationEnabled']: homekitAutomations[at] };
    }
    case 'DeleteAutomation':
      return { deleteAutomation: { success: remove(homekitAutomations, (item) => sameId(item.id, v.automationId)), automationId: v.automationId, error: null } };

    // ── Homecast automations ──
    case 'SaveHcAutomation': {
      const row = saveStored(hcAutomations, 'hc_automation', v, v.automationId);
      automationVersions.push({
        id: newId('version'), automationId: row.entityId, dataJson: row.dataJson, savedAt: row.updatedAt,
        version: automationVersions.filter((item) => item.automationId === row.entityId).length + 1,
      });
      return { saveHcAutomation: row };
    }
    case 'DeleteHcAutomation':
      return { deleteHcAutomation: remove(hcAutomations, (row) => sameId(row.entityId, v.automationId)) };
    case 'GetAutomationVersions':
      return { automationVersions: automationVersions.filter((item) => sameId(item.automationId, v.automationId)).reverse() };
    case 'RestoreAutomationVersion': {
      const version = automationVersions.find((item) => item.id === v.versionId);
      const row = version && hcAutomations.find((item) => sameId(item.entityId, version.automationId));
      if (row && version) Object.assign(row, { dataJson: version.dataJson, updatedAt: stamp() });
      return { restoreAutomationVersion: { success: !!row } };
    }
    case 'GetExecutionHistory':
      return { hcExecutionTraces: [] };
    case 'GetCredentials':
      return { credentials };
    case 'SaveCredential': {
      const existing = credentials.find((item) => item.id === v.id);
      const credential = { id: existing?.id ?? newId('credential'), name: v.name, type: v.type, createdAt: existing?.createdAt ?? stamp(), updatedAt: stamp() };
      if (existing) Object.assign(existing, credential);
      else credentials.push(credential);
      return { saveCredential: credential };
    }
    case 'DeleteCredential':
      return { deleteCredential: remove(credentials, (item) => item.id === v.id) };

    // ── Virtual accessories ──
    case 'SaveVirtualAccessory': {
      const row = saveStored(virtualAccessories, 'hc_helper', v, v.accessoryId);
      showVirtualAccessory(row, String(row.entityId));
      return { saveVirtualAccessory: row };
    }
    case 'DeleteVirtualAccessory': {
      showVirtualAccessory(null, String(v.accessoryId));
      return { deleteVirtualAccessory: remove(virtualAccessories, (row) => sameId(row.entityId, v.accessoryId)) };
    }

    // ── Tiles ──
    // Made, changed and switched on to show in Apple Home, all for real: a
    // tile is Homecast's own. BeginAppleHome and RemoveAppleHome have no case
    // on purpose: the connection needs a real iPhone at a real home, so they
    // are refused in the sandbox's usual words.
    case 'SaveTile':
      return { saveTile: saveStored(demoTiles(), 'hc_tile', v, v.tileId) };
    case 'DeleteTile':
      return { deleteTile: remove(demoTiles(), (row) => sameId(row.entityId, v.tileId)) };

    // ── Collections ──
    case 'CreateCollection': {
      const entityId = newId('collection');
      const row = { ...storedRow('collection', entityId, null, { name: v.name }), parentId: null };
      collections.push(row);
      return { createCollection: collectionAnswer(row) };
    }
    case 'UpdateCollection': {
      const row = collections.find((item) => sameId(item.entityId, v.collectionId) || sameId(item.id, v.collectionId));
      if (!row) return { updateCollection: null };
      const before = parsed<Json>(row.dataJson, {});
      // The payload is the whole of what the collection holds; its name is kept beside it.
      const payload = typeof v.payload === 'string' ? parsed<Json | Json[]>(v.payload, before) : before;
      const data = Array.isArray(payload) ? { items: payload } : payload;
      Object.assign(row, { dataJson: JSON.stringify({ ...data, name: v.name ?? data.name ?? before.name }), updatedAt: stamp() });
      return { updateCollection: collectionAnswer(row) };
    }
    case 'DeleteCollection':
      return { deleteCollection: remove(collections, (row) => sameId(row.entityId, v.collectionId) || sameId(row.id, v.collectionId)) };

    // ── Sharing ──
    case 'CreateEntityAccess': {
      const access = {
        id: newId('access'), entityType: v.entityType, entityId: v.entityId, homeId: v.homeId ?? HOME_ID, ownerId: MOCK_USER.id,
        accessType: v.accessType, role: v.role, name: v.name ?? null, userId: null, userEmail: v.userEmail ?? null,
        hasPasscode: !!v.passcode, passcodeHash: v.passcode ? 'demo' : null, accessSchedule: v.accessSchedule ?? null, createdAt: stamp(),
      };
      entityAccess.push(access);
      return { createEntityAccess: { ...done, access } };
    }
    case 'UpdateEntityAccess': {
      const access = entityAccess.find((item) => item.id === v.accessId);
      if (!access) return { updateEntityAccess: { success: false, error: 'Not found', access: null } };
      if (typeof v.role === 'string') access.role = v.role;
      if (v.name !== undefined) access.name = v.name;
      if (v.accessSchedule !== undefined) access.accessSchedule = v.accessSchedule;
      if (typeof v.passcode === 'string') Object.assign(access, { hasPasscode: v.passcode !== '', passcodeHash: v.passcode ? 'demo' : null });
      return { updateEntityAccess: { ...done, access } };
    }
    case 'DeleteEntityAccess':
      return { deleteEntityAccess: { success: remove(entityAccess, (item) => item.id === v.accessId), error: null } };
    case 'InviteHomeMember': {
      const email = String(v.email ?? '');
      const existing = members.find((item) => sameId(item.homeId, v.homeId) && sameId(item.email, email));
      // Nothing is sent: there is no one behind the address. They wait as an invitation does.
      const member = existing ?? { id: newId('member'), homeId: v.homeId, email, name: null, role: v.role, isPending: true, status: 'awaiting_signup', createdAt: stamp() };
      if (!existing) members.push(member);
      return { inviteHomeMember: { ...done, member } };
    }
    case 'UpdateHomeMemberRole': {
      const member = members.find((item) => sameId(item.homeId, v.homeId) && sameId(item.email, v.email));
      if (member) member.role = v.role;
      return { updateHomeMemberRole: { success: !!member, error: member ? null : 'Not found', member: member ?? null } };
    }
    case 'RemoveHomeMember':
      return { removeHomeMember: { success: remove(members, (item) => sameId(item.homeId, v.homeId) && sameId(item.email, v.email)), error: null } };
    case 'AcceptHomeInvitation':
      return { acceptHomeInvitation: done };
    case 'RejectHomeInvitation':
      return { rejectHomeInvitation: done };

    // ── API access ──
    case 'CreateAccessToken': {
      // Shaped like a token and good for nothing: there is no API behind the demo to accept it.
      const rawToken = `hc_demo_${newId('token').replace(/-/g, '')}`;
      const token = { id: newId('token'), name: v.name, tokenPrefix: rawToken.slice(0, 7), homePermissions: v.homePermissions, createdAt: stamp(), lastUsedAt: null, expiresAt: v.expiresAt ?? null };
      accessTokens.push(token);
      return { createAccessToken: { ...done, rawToken, token } };
    }
    case 'RevokeAccessToken':
      return { revokeAccessToken: { success: remove(accessTokens, (item) => item.id === v.tokenId), error: null } };
    case 'RevokeAuthorizedApp':
      return { revokeAuthorizedApp: { success: remove(authorizedApps, (item) => item.clientId === v.clientId), error: null } };
    case 'UpdateAuthorizedApp': {
      const app = authorizedApps.find((item) => item.clientId === v.clientId);
      if (app) app.homePermissions = v.homePermissions;
      return { updateAuthorizedApp: { success: !!app, error: app ? null : 'Not found', app: app ? { clientUri: null, ...app } : null } };
    }
    case 'CreateWebhook': {
      const webhook = webhookRow(v);
      webhooks.push(webhook);
      return { createWebhook: { ...done, rawSecret: `whsec_demo_${serial}`, webhook } };
    }
    case 'UpdateWebhook':
    case 'PauseWebhook':
    case 'ResumeWebhook':
    case 'RotateWebhookSecret': {
      const field = `${opName.charAt(0).toLowerCase()}${opName.slice(1)}`;
      const at = webhooks.findIndex((item) => item.id === v.webhookId);
      if (at < 0) return { [field]: { success: false, error: 'Not found', webhook: null, rawSecret: null } };
      if (opName === 'UpdateWebhook') webhooks[at] = webhookRow(v, webhooks[at]);
      if (opName === 'PauseWebhook') webhooks[at].status = 'paused';
      if (opName === 'ResumeWebhook') Object.assign(webhooks[at], { status: 'active', consecutiveFailures: 0 });
      return { [field]: { ...done, webhook: webhooks[at], rawSecret: opName === 'RotateWebhookSecret' ? `whsec_demo_${newId('secret')}` : null } };
    }
    case 'DeleteWebhook':
      return { deleteWebhook: { success: remove(webhooks, (item) => item.id === v.webhookId), error: null } };
    case 'TestWebhook':
      // Honest about it: nothing leaves the demo, so there is no delivery to report.
      return { testWebhook: { success: false, statusCode: null, responseTimeMs: null, error: 'Nothing is sent from the demo home.' } };

    // ── A home's own settings ──
    case 'GetHomeUptime':
      return { homeUptime: uptime() };
    case 'GetConnectionDebugInfo':
      return { connectionDebugInfo: { serverInstanceId: 'demo', pubsubEnabled: false, pubsubSlot: null, deviceConnected: true, deviceId: 'mac_relay-1', deviceInstanceId: 'demo', routingMode: 'direct' } };
    case 'GetHomeCamerasEnabled':
      return { homeCamerasEnabled: flags(v.homeId).cameras };
    case 'SetHomeCamerasEnabled':
      flags(v.homeId).cameras = !!v.enabled;
      return { setHomeCamerasEnabled: true };
    case 'GetHomeMqttEnabled':
      return { homeMqttEnabled: flags(v.homeId).mqtt };
    case 'SetHomeMqttEnabled':
      flags(v.homeId).mqtt = !!v.enabled;
      return { setHomeMqttEnabled: true };
    case 'GetHomeMqttStatus': {
      const enabled = flags(v.homeId).mqtt;
      return { homeMqttStatus: { enabled, brokerConnected: enabled, serving: enabled, subscribed: enabled, lastPublishAt: enabled ? Date.now() : null } };
    }
    case 'GetHomeMqttBrokers':
      return { homeMqttBrokers: mqttBrokers[String(v.homeId)] ?? [] };
    case 'AddHomeMqttBroker': {
      // The password is not kept: nothing here will ever connect to it.
      const { password: _password, homeId, ...broker } = v;
      (mqttBrokers[String(homeId)] ??= []).push({ id: newId('broker'), port: 8883, useTls: true, haDiscovery: false, ...broker });
      return { addHomeMqttBroker: true };
    }
    case 'RemoveHomeMqttBroker':
      return { removeHomeMqttBroker: remove(mqttBrokers[String(v.homeId)] ?? [], (broker) => broker.id === v.brokerId) };
    case 'SetHomeHistoryEnabled':
      flags(v.homeId).history = !!v.enabled;
      return { setHomeHistoryEnabled: true };
    case 'SetHomeSharedAnalyticsEnabled':
      flags(v.homeId).sharedAnalytics = !!v.enabled;
      return { setHomeSharedAnalyticsEnabled: true };
    case 'SetHistorySeriesConfig': {
      const { homeId: _homeId, accessoryId, characteristicType, ...config } = v;
      const at = `${accessoryId}|${characteristicType}`;
      seriesConfig[at] = { ...seriesConfig[at], ...Object.fromEntries(Object.entries(config).filter(([, value]) => value !== undefined && value !== null)) };
      return { setHistorySeriesConfig: true };
    }
    case 'PurgeHistory':
      // The history is generated, not stored, so there is nothing to remove.
      return { purgeHistory: 0 };
    case 'ExportHistory':
      return { exportHistory: historyCsv(v) };

    // ── Notifications ──
    case 'GetNotificationMutes':
      return { notificationMutes };
    case 'SetNotificationMute': {
      const same = (mute: Json) => mute.deviceFingerprint === v.deviceFingerprint && mute.scope === v.scope && (mute.scopeId ?? null) === (v.scopeId ?? null);
      remove(notificationMutes, same);
      if (v.muted) notificationMutes.push({ id: newId('mute'), deviceFingerprint: v.deviceFingerprint, scope: v.scope, scopeId: v.scopeId ?? null });
      return { setNotificationMute: done };
    }
    case 'GetNotificationHistory':
      return { notificationHistory: [] };
    case 'ClearNotificationHistory':
      return { clearNotificationHistory: true };
    case 'SendTestNotification':
      // A browser tab is not registered for push, and the demo registers nothing.
      return { sendTestNotification: false };

    // ── Deals ──
    case 'GetTrackedAccessories':
      return { trackedAccessories: [] };
    case 'GetAccessoryPriceInfo':
      return { accessoryPriceInfo: null };
    case 'GetSmartDealsEnabled':
      return { smartDealsEnabled: smartDeals };
    case 'SetSmartDealsEnabled':
      smartDeals = !!v.enabled;
      return { setSmartDealsEnabled: smartDeals };

    // ── The account ──
    case 'UpdateMyName':
      userName = typeof v.name === 'string' && v.name.trim() ? v.name.trim() : null;
      return { updateMyName: { success: true, error: null, message: null } };
    case 'RemoveSession':
      return { removeSession: remove(sessions, (session) => session.deviceId === v.deviceId) };
    case 'ChangeMyPassword':
      return { changeMyPassword: refused };
    case 'DeleteMyAccount':
      return { deleteMyAccount: refused };
    case 'CreateCheckoutSession':
      return { createCheckoutSession: { url: null, error: DEMO_ONLY, upgraded: false } };
    case 'CreatePortalSession':
      return { createPortalSession: { url: null, error: DEMO_ONLY } };
    case 'RestoreApplePurchases':
      return { restoreApplePurchases: { accountType: null, productId: null, restored: false, error: DEMO_ONLY } };
    case 'CreateCloudManagedCheckout':
      return { createCloudManagedCheckout: { success: false, checkoutUrl: null, enrollmentId: null, error: DEMO_ONLY } };
    case 'CancelCloudManagedEnrollment':
      return { cancelCloudManagedEnrollment: true };
    case 'RegisterCloudInterest':
      return { registerCloudInterest: true };
    case 'AvailableCloudRelays':
      return { availableCloudRelays: [] };
    case 'DismissHome':
      return { dismissHome: true };
    case 'ClientLog':
      return { log: true };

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
