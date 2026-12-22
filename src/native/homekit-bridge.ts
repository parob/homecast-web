/**
 * TypeScript wrapper for the native HomeKit bridge injected by the Mac app.
 * Provides type-safe access to HomeKit operations through the WebView JS bridge.
 */

// Types for HomeKit data structures
export interface HomeKitHome {
  id: string;
  name: string;
  isPrimary: boolean;
  roomCount: number;
  accessoryCount: number;
  role?: string;
  relayConnected?: boolean;
  /** "connected" | "reconnecting" | "offline" — relayConnected is the
   *  grace-applied boolean (reconnecting counts as connected). */
  relayState?: string;
  relayLastSeenAt?: string | null;
  relayId?: string | null;
  relayOwnerEmail?: string | null;
  isCloudManaged?: boolean;
  roomFingerprint?: string;
  /** Whether the relay's Apple ID can edit this home in Apple Home
   *  ("Add & Edit Accessories"). null/undefined = unknown (older relay). */
  isAdmin?: boolean | null;
  /** The home's hub as Apple reports it to this device. Absent on apps older
   *  than the build that added it; `unknown` is a state we cannot name. */
  homeHub?: 'connected' | 'disconnected' | 'none' | 'unknown';
}

import type { AppleHomeAnnouncement, AppleHomeBridgeReport, AppleHomeReadiness, AppleHomeThing } from '@/lib/apple-home/types';

export interface HomeKitRoom {
  id: string;
  name: string;
  accessoryCount: number;
}

export interface HomeKitZone {
  id: string;
  name: string;
  roomIds: string[];
}

export interface HomeKitServiceGroup {
  id: string;
  name: string;
  serviceIds: string[];
  accessoryIds: string[];
  homeId?: string;
}

export interface HomeKitCharacteristic {
  id: string;
  characteristicType: string;
  value?: unknown;
  isReadable: boolean;
  isWritable: boolean;
  validValues?: number[];
  minValue?: number;
  maxValue?: number;
  stepValue?: number;
}

export interface HomeKitService {
  id: string;
  name: string;
  serviceType: string;
  characteristics: HomeKitCharacteristic[];
}

export interface HomeKitAccessory {
  id: string;
  name: string;
  homeId?: string;
  roomId?: string;
  roomName?: string;
  category: string;
  isReachable: boolean;
  services: HomeKitService[];
  /** `{snapshot, stream}` when the accessory has a camera profile. */
  camera?: { snapshot: boolean; stream: boolean };
}

/** One entry's outcome in a bulk characteristic write. */
export interface BulkWriteChange {
  accessoryId: string;
  characteristicType: string;
  /** The value HomeKit confirmed. Absent when the write did not land. */
  value?: unknown;
  success: boolean;
  error?: string;
  /**
   * HomeKit could not reach the accessory when this write was attempted.
   *
   * Decided natively at write time (`BulkWriteResult.unreachable`), which is
   * why it is worth carrying rather than re-deriving: a client's cached
   * accessory list can be minutes old, and the relay is the one that just
   * tried. Present only when true — absent means nothing was claimed, not that
   * the accessory was reachable.
   */
  unreachable?: boolean;
}

/**
 * The answer to one `characteristics.set`.
 *
 * `success` is all-or-nothing, so callers that care which accessories moved
 * must read `changes` — which is the whole reason this exists rather than
 * `state.set`, whose failures come back keyed by slug.
 */
export interface BulkWriteResponse {
  success: boolean;
  ok: number;
  total: number;
  changes: BulkWriteChange[];
}

export interface HomeKitScene {
  id: string;
  name: string;
  actionCount: number;
  /** HomeKit action-set type (built-ins can't be deleted). Newer relays only. */
  actionSetType?: string;
  /** Non-null when the scene is an automation's action list — delete the
   *  automation instead of the scene. Newer relays only. */
  automationName?: string | null;
  /** The scene's characteristic writes. Newer relays only (scene.create /
   *  scene.update responses). */
  actions?: AutomationAction[];
}

export interface AutomationAction {
  accessoryId: string;
  accessoryName: string;
  characteristicType: string;
  targetValue: unknown;
}

export interface AutomationEvent {
  type: 'characteristic' | 'characteristicThresholdRange' | 'location' | 'presence' | 'significantTime' | 'calendar' | 'duration' | 'unknown';
  accessoryId?: string;
  accessoryName?: string;
  characteristicType?: string;
  triggerValue?: unknown;
  thresholdMin?: unknown;
  thresholdMax?: unknown;
  significantEvent?: string;
  offsetMinutes?: number;
  latitude?: number;
  longitude?: number;
  radius?: number;
  notifyOnEntry?: boolean;
  notifyOnExit?: boolean;
  presenceType?: string;
  presenceEvent?: string;
  calendarComponents?: Record<string, number>;
  durationSeconds?: number;
}

/**
 * One condition on an event trigger, as the relay reads it from HomeKit's
 * predicate. A trigger's list is all-of; a `group` combines its parts with
 * `operator` "or" (any one holds), "not" (none holds) or "and". Groups nest.
 * On a characteristic condition `operator` is the comparison ("equalTo",
 * "greaterThan", ...).
 */
export interface AutomationCondition {
  type: 'characteristic' | 'time' | 'significantEvent' | 'presence' | 'group' | 'unknown' | string;
  accessoryId?: string;
  accessoryName?: string;
  characteristicType?: string;
  operator?: string;
  value?: unknown;
  beforeTime?: { hour?: number; minute?: number };
  afterTime?: { hour?: number; minute?: number };
  beforeEvent?: string;
  afterEvent?: string;
  /** Minutes after the sun event; negative is before it. */
  offsetMinutes?: number;
  predicateFormat?: string;
  conditions?: AutomationCondition[];
}

export interface AutomationTrigger {
  type: 'timer' | 'event' | 'unknown';
  fireDate?: string;
  recurrence?: Record<string, number>;
  timeZone?: string;
  events?: AutomationEvent[];
  endEvents?: AutomationEvent[];
  conditions?: AutomationCondition[];
  recurrences?: Array<Record<string, number>>;
  executeOnce?: boolean;
  activationState?: string;
  /** Set by relays that read conditions as the tree they are and write groups.
   *  Older relays flattened any-of and not into the plain list. */
  conditionGroups?: boolean;
}

export interface HomeKitAutomation {
  id: string;
  name: string;
  isEnabled: boolean;
  trigger: AutomationTrigger;
  actions: AutomationAction[];
  lastFireDate?: string;
  homeId?: string;
}

export interface HomeKitError {
  code: string;
  message: string;
}

export interface HomeKitEvent {
  type: 'characteristic.updated' | 'accessory.reachability' | 'homes.updated' | 'camera_frame' | 'camera_live_state'
    | 'appleHome.changed' | 'appleHome.write';
  accessoryId: string;
  // Context fields provided by native bridge for event routing
  homeId?: string;
  roomId?: string;
  serviceGroupIds?: string[];
  // Event-specific fields
  characteristicType?: string;
  value?: unknown;
  isReachable?: boolean;
  // camera_frame: one live JPEG (base64) from the relay's capture loop
  seq?: number;
  jpeg?: string;
  width?: number;
  height?: number;
  capturedAt?: string;
  // camera_live_state
  state?: 'queued' | 'starting' | 'streaming' | 'stopped';
  reason?: string;
  streamId?: string;
  viewerIds?: string[];
  viewerInstances?: string[];
}

/** What the relay can do for cameras right now. */
export interface CameraCapabilities {
  liveLeases?: boolean;
  liveViewerRouting?: boolean;
  supported: boolean;
  engineWindow: boolean;
  /** Capture readiness. Absent on build 70, which used the legacy field below. */
  captureAvailable?: boolean;
  /** Actual macOS authorization; not required to capture our own window. */
  screenRecordingAuthorization?: 'granted' | 'denied';
  /** @deprecated Capture readiness, NOT macOS permission, despite its name. */
  screenRecording: 'granted' | 'denied';
  maxStreamsPerHome: number;
  activeStreams: number;
  fps: number;
}

export interface CameraSnapshot {
  accessoryId: string;
  mimeType: string;
  /** base64 JPEG */
  jpeg: string;
  capturedAt: string;
  /** Only stream-backed stills have a frame-capture timestamp. */
  source?: 'stream' | 'snapshot';
  width: number;
  height: number;
  cached: boolean;
  stale?: boolean;
  refreshError?: { code: string; message: string };
}

export interface CameraLiveStatus {
  accessoryId: string;
  state: 'queued' | 'starting' | 'streaming' | 'stopped';
  streamId?: string;
  queuePosition?: number;
  started?: boolean;
  fps?: number;
  width?: number;
  height?: number;
  activeStreams?: number;
}

// Type for the native bridge injected by the Mac app
import {
  emitLocalRelayActivity, hasLocalActivityListeners, activityNow,
} from '../server/local-activity';
import { describeError } from '../lib/describe-error';
import { readRelayDisabled } from '@/lib/relay-preference';
import { getAccessoryDisplayName } from '../components/widgets/types';

/**
 * Put the user's name on the accessory, once, at the door.
 *
 * HomeKit hands us the manufacturer's name on `HMAccessory` and the user's on
 * the service they renamed, and everything downstream — tiles, search, scenes,
 * the REST and MCP slugs, MQTT topics, Home Assistant discovery, notification
 * text — reads `accessory.name`. Resolving it at each of those sites is how
 * "Front Door Lock" stayed "Nuki_19F252BD" in most of them; resolving it here
 * means a site cannot forget.
 *
 * Mutates rather than copies: an `accessories.list` for a large home runs to
 * megabytes, the payload is freshly parsed JSON nobody else holds, and the
 * resolver is idempotent, so re-running over a cached list is a no-op.
 */
function withUserNames<T extends { name: string; services?: Array<{ name?: string; serviceType: string }> }>(
  accessories: T[],
): T[] {
  if (!Array.isArray(accessories)) return accessories;
  for (const accessory of accessories) {
    if (!accessory || typeof accessory.name !== 'string') continue;
    accessory.name = getAccessoryDisplayName(accessory);
  }
  return accessories;
}

interface NativeBridge {
  call<T>(method: string, payload?: Record<string, unknown>): Promise<T>;
  onEvent(handler: (event: HomeKitEvent) => void): () => void;
}

// Check if the native bridge is available
export function isRelayCapable(): boolean {
  return (window as Window & { isHomeKitRelayCapable?: boolean }).isHomeKitRelayCapable === true;
}

// Check if the relay is enabled (capable + not manually disabled). The
// preference lives in lib/relay-preference.ts, which is also what a storage
// wipe consults so that it survives one.
export function isRelayEnabled(): boolean {
  return isRelayCapable() && !readRelayDisabled();
}

/**
 * Can this device talk to HomeKit itself?
 *
 * Deliberately a different question from `isRelayCapable()`, which means "this
 * device can *be* the relay" and drives relay claiming, relay duties, the relay
 * status badge, the Settings relay pane and the offline-banner suppression.
 * An iPhone can serve its own HomeKit but must never claim relay duty — so it
 * sets this flag and not that one. Every Mac sets both.
 */
export function isLocalCapable(): boolean {
  return (window as Window & { isHomeKitLocalCapable?: boolean }).isHomeKitLocalCapable === true;
}

/** What the native side reports about HomeKit availability on this device. */
export interface HomeKitStatus {
  ready: boolean;
  authorized: boolean;
  restricted: boolean;
  /** HomeKit has finished deciding. False means still asking — wait, don't conclude. */
  determined: boolean;
  homeCount: number;
}

/** Distinguishes native calls started in the same millisecond. */
let nativeCallSeq = 0;

/**
 * Wrap the native bridge so every call into HomeKit is timed and reported.
 *
 * A relay action and the HomeKit work it causes are different things, and
 * conflating them hid the question that mattered: when `characteristic.set`
 * took 30 seconds, was HomeKit slow, or was the time spent elsewhere? One row
 * covering both could not say. Now the action and the native call it makes are
 * separate entries, each with its own duration, and the difference between them
 * is time the relay spent on its own account.
 *
 * Wrapped once here rather than at each call site so reads are covered too, and
 * so a new HomeKit method cannot be added without its timing.
 */
/**
 * Why the call happening right now is happening.
 *
 * The stream shows *what* the relay asked HomeKit and how long it took, and
 * that was enough to answer "is it slow". It cannot answer "why is this being
 * asked ninety times an hour", which is the question a repeating call actually
 * raises — an `accessories.list` looks identical whether a user opened the
 * dashboard or something is re-reading the world on a timer.
 *
 * Set synchronously around the call and read when the entry is emitted, which
 * also happens synchronously. Deliberately not restored to a previous value:
 * nesting would mean a reason outliving its call, and a wrong reason is worse
 * than none.
 */
let callReason: string | undefined;

/** Tag every bridge call made inside `fn` with a reason. */
export function withCallReason<T>(reason: string, fn: () => T): T {
  callReason = reason;
  try {
    return fn();
  } finally {
    callReason = undefined;
  }
}

/**
 * Ceiling for a single native bridge call.
 *
 * A native call has no timeout of its own: `window.homekit.call()` settles when
 * Swift answers, and if Swift never answers the promise never settles. That is
 * not hypothetical — the relay has sat with its socket up and JavaScript running
 * normally while every HomeKit-backed action hung, because the calls underneath
 * them never came back. Pure-JS actions answered in 32ms throughout, so from the
 * outside it looked like a healthy relay that had stopped doing its job.
 *
 * Bounding the wait does not un-wedge the bridge. What it buys is a failure that
 * names itself: BRIDGE_TIMEOUT against a known method, instead of the cloud
 * reporting a bare timeout with nothing to say about where the time went. That
 * only happens if the relay gives up *first*, which is why the number matters.
 *
 * Reads and writes need different ceilings, because they are boxed in from
 * different sides:
 *
 * - **Reads** are unbounded natively — `characteristic.get` is what the bridge
 *   was wedged on when the watchdog caught it. Nothing else will stop them, and
 *   the cloud gives up at 10s (`route_request`), so the ceiling has to be under
 *   that to be the one that reports.
 *
 * - **Writes** are already bounded at 10s inside Swift, which returns a real
 *   per-device result ("this bulb did not confirm"). Cutting a write off sooner
 *   would throw that away and replace it with something less informative, so the
 *   ceiling sits above it and exists only to stop the promise hanging forever.
 *
 * Keep READ under `route_request`'s timeout and WRITE above Swift's write bound.
 * If either of those moves, these move with them.
 *
 * Correction, since this comment sent someone the wrong way once: the 10s above
 * is NOT the ceiling on a client-routed request. `_route_to_device` calls
 * `route_request` with no timeout argument and so takes its 30s default; the
 * 10s belongs to the identity code's own `accessories.list` calls. The READ
 * ceiling here is a watchdog against a wedged bridge, not a race against the
 * cloud — treat it as a number chosen for that job, not one derived from this.
 */
const BRIDGE_READ_TIMEOUT_MS = 8_000;
const BRIDGE_WRITE_TIMEOUT_MS = 12_000;

/**
 * Bulk writes get their own ceiling, above the other two.
 *
 * A batch answers once for every accessory in it, and Swift bounds each write
 * inside it at `bulkWriteTimeoutSeconds` (10s), with every timer starting
 * together. So a batch can legitimately take the full 10s — this has to sit
 * above that or it would cut off an answer that was about to arrive, and turn
 * a batch of mostly-successful writes into a bare BRIDGE_TIMEOUT.
 *
 * Still under the client's own 30s request timeout, so the relay stays the one
 * that names the failure.
 */
const BRIDGE_BULK_WRITE_TIMEOUT_MS = 15_000;

/** Writes that carry many accessories in one call. */
const BRIDGE_BULK_WRITE_METHODS = new Set(['characteristics.set']);

/**
 * Camera captures wait on a camera, not on this Mac: a battery camera can take
 * several seconds to wake and answer, and Swift bounds each at 20s. Above that,
 * still under the relay watchdog's 45s.
 */
const BRIDGE_CAMERA_TIMEOUT_MS = 25_000;
const BRIDGE_CAMERA_METHODS = new Set(['camera.snapshot', 'camera.live.start']);

/**
 * Methods that change something, and so are bounded by Swift's own write
 * ceiling rather than by ours. Everything not listed is treated as a read —
 * the stricter default, so a newly added method is bounded tightly by omission
 * rather than loosely by oversight.
 */
const BRIDGE_WRITE_METHODS = new Set([
  'characteristic.set',
  'serviceGroup.set',
  'state.set',
  'scene.execute',
  'scene.create',
  'scene.update',
  'scene.delete',
  'room.create',
  'room.delete',
  'automation.create',
  'automation.update',
  'automation.delete',
  'automation.enable',
  'automation.disable',
  'settings.setLaunchAtLogin',
  'file.save',
  // Apple Home: each of these changes what a bridge hosts, holds or says.
  'appleHome.serveAll',
  'appleHome.serve',
  'appleHome.stop',
  'appleHome.forgetHome',
  'appleHome.rooms',
  'appleHome.setThings',
  'appleHome.setValue',
  'appleHome.setPicture',
  'appleHome.setOwnSerials',
  'appleHome.announce',
  'appleHome.stopAnnouncing',
]);

/**
 * Methods exempt from any ceiling because they block on a person, not a device.
 * `notification.requestPermission` sits on the system permission prompt until
 * it is answered, and taking a while to click it is not a fault.
 */
const UNBOUNDED_BRIDGE_METHODS = new Set([
  'notification.requestPermission',
  // Apple's own Add Accessory sheet: it returns when the person has finished
  // adding the home, or closed it, and that takes as long as it takes.
  'appleHome.addAccessory',
]);

/** The ceiling that applies to `method`, in milliseconds. */
function bridgeTimeoutFor(method: string): number {
  if (BRIDGE_CAMERA_METHODS.has(method)) return BRIDGE_CAMERA_TIMEOUT_MS;
  if (BRIDGE_BULK_WRITE_METHODS.has(method)) return BRIDGE_BULK_WRITE_TIMEOUT_MS;
  return BRIDGE_WRITE_METHODS.has(method) ? BRIDGE_WRITE_TIMEOUT_MS : BRIDGE_READ_TIMEOUT_MS;
}

/**
 * Reject if the native side has not answered within the ceiling.
 *
 * The underlying call is deliberately left in flight — it cannot be cancelled,
 * and it may still land. Bounding the *wait* is the point.
 */
function callWithTimeout<T>(
  bridge: NativeBridge,
  method: string,
  payload?: Record<string, unknown>,
): Promise<T> {
  if (UNBOUNDED_BRIDGE_METHODS.has(method)) return bridge.call<T>(method, payload);

  const ceilingMs = bridgeTimeoutFor(method);

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(Object.assign(
        new Error(`HomeKit bridge did not answer ${method} within ${ceilingMs / 1000}s`),
        { code: 'BRIDGE_TIMEOUT', method },
      ));
    }, ceilingMs);

    bridge.call<T>(method, payload).then(
      (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(result);
      },
      (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function instrument(bridge: NativeBridge): NativeBridge {
  return {
    onEvent: (handler) => bridge.onEvent(handler),
    call<T>(method: string, payload?: Record<string, unknown>): Promise<T> {
      const call = callWithTimeout<T>(bridge, method, payload);
      if (!hasLocalActivityListeners()) return call;

      const startedAt = activityNow();
      const id = `native-${startedAt}-${++nativeCallSeq}`;
      // Captured now: the call is about to go async, and by the time it settles
      // some other call will have set its own reason.
      const reason = callReason;
      emitLocalRelayActivity({
        lane: 'bridge', phase: 'sent', action: method, at: startedAt, id,
        request: payload, reason,
      });

      return call.then(
        (result) => {
          emitLocalRelayActivity({
            lane: 'bridge', phase: 'ok', action: method, id, at: startedAt,
            ms: Math.round((activityNow() - startedAt) * 1000),
            request: payload, response: result, reason,
          });
          return result;
        },
        (error) => {
          emitLocalRelayActivity({
            lane: 'bridge', phase: 'failed', action: method, id, at: startedAt,
            ms: Math.round((activityNow() - startedAt) * 1000),
            request: payload, error: describeError(error), reason,
          });
          throw error;
        },
      );
    },
  };
}

// Get the native bridge instance
function getNativeBridge(): NativeBridge | null {
  const win = window as Window & { homekit?: NativeBridge };
  if (win.homekit) {
    return instrument(win.homekit);
  }
  return null;
}

/**
 * HomeKit bridge API for the web app.
 * Wraps the native bridge with type-safe methods.
 */
export const HomeKit = {
  /**
   * Check if the bridge is available (running in Mac app WebView)
   */
  isAvailable(): boolean {
    return getNativeBridge() !== null;
  },

  /**
   * Whether HomeKit is usable on this device, and if not, why.
   *
   * Answers without waiting for HomeKit to load, because it is the call that
   * decides whether Local Mode is offerable at all — a probe that blocks on
   * the thing it is probing is no use when permission has been refused.
   *
   * Returns null on a build whose native side predates the method, which is
   * how a newer web bundle stays safe inside an older app shell.
   */
  async getStatus(): Promise<HomeKitStatus | null> {
    const bridge = getNativeBridge();
    if (!bridge) return null;
    try {
      return await bridge.call<HomeKitStatus>('homekit.status');
    } catch {
      return null;
    }
  },

  /**
   * List all homes
   */
  async listHomes(): Promise<HomeKitHome[]> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call<HomeKitHome[]>('homes.list');
  },

  /**
   * List rooms in a home
   */
  async listRooms(homeId: string): Promise<HomeKitRoom[]> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call<HomeKitRoom[]>('rooms.list', { homeId });
  },

  /** Create a room (no accessory needed) — used for the enrollment code
   *  challenge. Requires the 1.1.4+ native build. */
  async createRoom(homeId: string, name: string): Promise<{ id: string; name: string }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('room.create', { homeId, name });
  },

  async deleteRoom(homeId: string, roomId: string): Promise<{ success: boolean }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('room.delete', { homeId, roomId });
  },

  /**
   * List zones in a home
   */
  async listZones(homeId: string): Promise<HomeKitZone[]> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call<HomeKitZone[]>('zones.list', { homeId });
  },

  /**
   * List service groups in a home
   */
  async listServiceGroups(homeId: string): Promise<HomeKitServiceGroup[]> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call<HomeKitServiceGroup[]>('serviceGroups.list', { homeId });
  },

  /**
   * Set a characteristic on all services in a group
   */
  async setServiceGroupCharacteristic(
    groupId: string,
    characteristicType: string,
    value: unknown,
    homeId?: string
  ): Promise<{ success: boolean; groupId: string; successCount: number }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('serviceGroup.set', {
      groupId,
      characteristicType,
      value,
      ...(homeId && { homeId }),
    });
  },

  /**
   * List accessories, optionally filtered by home or room
   */
  async listAccessories(options?: {
    homeId?: string;
    roomId?: string;
    includeValues?: boolean;
  }): Promise<HomeKitAccessory[]> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return withUserNames(await bridge.call<HomeKitAccessory[]>('accessories.list', options || {}));
  },

  /**
   * Get a single accessory with full details
   */
  async getAccessory(accessoryId: string): Promise<HomeKitAccessory> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return withUserNames([await bridge.call<HomeKitAccessory>('accessory.get', { accessoryId })])[0];
  },

  /**
   * Refresh an accessory's cached values
   */
  async refreshAccessory(accessoryId: string): Promise<{ success: boolean; accessoryId: string }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('accessory.refresh', { accessoryId });
  },

  /**
   * Read a characteristic value
   */
  async getCharacteristic(
    accessoryId: string,
    characteristicType: string
  ): Promise<{ accessoryId: string; characteristicType: string; value: unknown }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('characteristic.get', { accessoryId, characteristicType });
  },

  /**
   * Set a characteristic value
   */
  async setCharacteristic(
    accessoryId: string,
    characteristicType: string,
    value: unknown,
    homeId?: string,
  ): Promise<{ success: boolean; accessoryId: string; characteristicType: string; value: string }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('characteristic.set', { accessoryId, characteristicType, value, ...(homeId && { homeId }) });
  },

  /**
   * Set many characteristics as one operation.
   *
   * Addressed by accessory id, so — unlike the bulk `state.set` — it can reach
   * an accessory with no room. Native resolves the whole batch in one pass and
   * dispatches it as one unbounded TaskGroup, which is what lets HomeKit's own
   * daemon coalesce the writes that share an accessory server.
   *
   * Reports per entry rather than throwing: the caller needs to know which
   * accessories moved, not merely that something did not.
   */
  async setCharacteristics(
    writes: Array<{ accessoryId: string; characteristicType: string; value: unknown }>,
  ): Promise<BulkWriteResponse> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call<BulkWriteResponse>('characteristics.set', { writes });
  },

  /**
   * List scenes in a home
   */
  async listScenes(homeId: string): Promise<HomeKitScene[]> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call<HomeKitScene[]>('scenes.list', { homeId });
  },

  /**
   * Execute a scene
   */
  async executeScene(sceneId: string): Promise<{ success: boolean; sceneId: string }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('scene.execute', { sceneId });
  },

  /**
   * Delete a scene (blocked natively for built-ins and automation-owned scenes)
   */
  async deleteScene(sceneId: string): Promise<{ success: boolean; sceneId: string }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('scene.delete', { sceneId });
  },

  /**
   * Create a scene (named snapshot of device states)
   */
  async createScene(homeId: string, name: string, actions: Array<{ accessoryId: string; characteristicType: string; targetValue: unknown }>): Promise<HomeKitScene> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call<HomeKitScene>('scene.create', { homeId, name, actions });
  },

  /**
   * Update a scene (rename and/or replace its actions; blocked natively for
   * built-ins and automation-owned scenes)
   */
  async updateScene(sceneId: string, params: { name?: string; actions?: Array<{ accessoryId: string; characteristicType: string; targetValue: unknown }> }): Promise<HomeKitScene> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call<HomeKitScene>('scene.update', { sceneId, ...params });
  },

  /**
   * List automations in a home
   */
  async listAutomations(homeId: string): Promise<HomeKitAutomation[]> {
    return (await HomeKit.listAutomationsResult(homeId)).automations;
  },

  /**
   * The whole automations.list answer. `conditionGroups` says this Mac's app
   * reads and writes condition groups — said even for a home with no
   * automations, where no trigger could say it.
   */
  async listAutomationsResult(homeId: string): Promise<{ automations: HomeKitAutomation[]; conditionGroups?: boolean }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call<{ automations: HomeKitAutomation[]; conditionGroups?: boolean }>('automations.list', { homeId });
  },

  /**
   * Create a new automation
   */
  async createAutomation(homeId: string, name: string, trigger: AutomationTrigger, actions: Array<{ accessoryId: string; characteristicType: string; targetValue: unknown }>): Promise<HomeKitAutomation> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call<HomeKitAutomation>('automation.create', { homeId, name, trigger, actions });
  },

  /**
   * Update an existing automation
   */
  async updateAutomation(automationId: string, params: { name?: string; trigger?: AutomationTrigger; actions?: Array<{ accessoryId: string; characteristicType: string; targetValue: unknown }>; enabled?: boolean }): Promise<HomeKitAutomation> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call<HomeKitAutomation>('automation.update', { automationId, ...params });
  },

  /**
   * Delete an automation
   */
  async deleteAutomation(automationId: string): Promise<{ success: boolean; automationId: string }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('automation.delete', { automationId });
  },

  /**
   * Enable or disable an automation
   */
  async setAutomationEnabled(automationId: string, enabled: boolean): Promise<HomeKitAutomation> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    const action = enabled ? 'automation.enable' : 'automation.disable';
    return bridge.call<HomeKitAutomation>(action, { automationId });
  },

  /**
   * Set state using simplified format: {room: {accessory: {prop: value}}}
   */
  async setState(
    state: Record<string, Record<string, Record<string, unknown>>>,
    homeId?: string
  ): Promise<{
    success: boolean;
    ok: number;
    failed: string[];
    /**
     * Every write that succeeded, with slugs resolved to UUIDs and service
     * groups expanded to the group plus each member. Native has always
     * returned this; it is what lets the automation engine hear about a bulk
     * write, which HomeKit itself will not report back.
     */
    changes?: { accessoryId: string; characteristicType: string; value: unknown }[];
  }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('state.set', { state, ...(homeId && { homeId }) });
  },

  /**
   * Start observing characteristic changes
   */
  async startObserving(): Promise<{ success: boolean; observing: boolean }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('observe.start');
  },

  /**
   * Stop observing characteristic changes
   */
  async stopObserving(): Promise<{ success: boolean; observing: boolean }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('observe.stop');
  },

  /**
   * Reset the observation timeout (called when server confirms listeners exist)
   */
  async resetObservationTimeout(): Promise<{ success: boolean }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('observe.reset');
  },

  /**
   * Subscribe to HomeKit events (characteristic updates, reachability changes)
   * Returns an unsubscribe function.
   */
  onEvent(handler: (event: HomeKitEvent) => void): () => void {
    const bridge = getNativeBridge();
    if (!bridge) {
      console.warn('[HomeKit] Bridge not available, event subscription ignored');
      return () => {};
    }
    return bridge.onEvent(handler);
  },

  // MARK: Apple Home (see lib/apple-home/types.ts, and AppleHomeManager.swift)
  //
  // Two unrelated jobs live behind these. Hosting a home's bridge is the
  // relay Mac's alone. Announcing where a bridge is, and opening Apple's Add
  // Accessory sheet, are for whichever device is inside the house: an iPhone,
  // an iPad or a Mac. Each resolves to "not supported" on an app too old to
  // know the method, so callers never have to catch.

  /** The bridges this Mac hosts, or one of them. Null on an app that hosts none. */
  async appleHomeStatus(homeId?: string): Promise<AppleHomeBridgeReport | { supported: boolean; bridges?: AppleHomeBridgeReport[] } | null> {
    const bridge = getNativeBridge();
    if (!bridge) return null;
    try {
      return await bridge.call('appleHome.status', homeId ? { homeId } : {});
    } catch {
      return null;
    }
  },

  /**
   * Host exactly these bridges and no others. It replaces, for the reason
   * `automation.sync_all` does: a Mac that is standing by must host none, or
   * two Macs claim to be the same accessory.
   */
  async appleHomeServeAll(bridges: unknown[], ownSerials: string[], forget: string[] = []): Promise<{ hosting: string[] }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    // A bridge left out of the list is stopped and kept: only one named in
    // `forget` (a home that has since been removed) has what it kept deleted.
    return bridge.call('appleHome.serveAll', { bridges, ownSerials, forget });
  },

  /**
   * The room Apple Home has each of a hosted bridge's things in, by thing id.
   * Read from HomeKit on the Mac that hosts the bridge; nothing is written.
   * Empty where this device hosts no bridge for the home, or is too old to know.
   */
  async appleHomeRooms(homeId: string): Promise<Array<{ id: string; room: string | null; roomId: string | null; default?: boolean; name?: string }>> {
    const bridge = getNativeBridge();
    if (!bridge) return [];
    try {
      const answer = await bridge.call<{ rooms?: Array<{ id: string; room: string | null; roomId: string | null; default?: boolean; name?: string }> }>(
        'appleHome.rooms', { homeId },
      );
      return Array.isArray(answer?.rooms) ? answer.rooms : [];
    } catch {
      return [];
    }
  },

  /** Host one home's bridge, or carry on hosting it with what is now given. */
  async appleHomeServe(serving: Record<string, unknown>): Promise<AppleHomeBridgeReport> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('appleHome.serve', serving);
  },

  async appleHomeStop(homeId: string): Promise<{ stopped: boolean }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('appleHome.stop', { homeId });
  },

  /** Everything a home's bridge should hold, replacing what it held. */
  async appleHomeSetThings(homeId: string, things: AppleHomeThing[]): Promise<{ shown?: string[]; error?: string }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('appleHome.setThings', { homeId, things });
  },

  async appleHomeSetValue(homeId: string, id: string, value: unknown): Promise<{ ok?: boolean }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('appleHome.setValue', { homeId, id, value });
  },

  /** A tile drawn again: a JPEG as base64, and optionally a second one drawn for the cropped strip. */
  async appleHomeSetPicture(homeId: string, id: string, picture: string, glance?: string): Promise<{ ok?: boolean; error?: string }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('appleHome.setPicture', { homeId, id, picture, glance });
  },

  /**
   * Which serial numbers are Homecast's own bridges, so their accessories are
   * left out of everything this device reads from a home. For a phone in
   * Local Mode as much as for a relay.
   */
  async appleHomeSetOwnSerials(serials: string[]): Promise<boolean> {
    const bridge = getNativeBridge();
    if (!bridge) return false;
    try {
      await bridge.call('appleHome.setOwnSerials', { serials });
      return true;
    } catch {
      return false;
    }
  },

  /**
   * Say, on the network this device is on, where a home's bridge is, for
   * `seconds`. Resolves with why not when it cannot (an app too old, or local
   * network access refused).
   */
  async appleHomeAnnounce(announcement: AppleHomeAnnouncement, seconds: number): Promise<{ announcing: boolean; error?: string }> {
    const bridge = getNativeBridge();
    if (!bridge) return { announcing: false, error: 'Not available on this device.' };
    try {
      return await bridge.call('appleHome.announce', {
        name: announcement.name, host: announcement.host, port: announcement.port, txt: announcement.txt, seconds,
      });
    } catch (error) {
      return { announcing: false, error: error instanceof Error ? error.message : 'Not available on this device.' };
    }
  },

  async appleHomeStopAnnouncing(): Promise<void> {
    const bridge = getNativeBridge();
    if (!bridge) return;
    try {
      await bridge.call('appleHome.stopAnnouncing', {});
    } catch {
      // An app too old to announce has nothing to stop.
    }
  },

  /**
   * Open Apple's own Add Accessory sheet over Homecast (iPhone and iPad).
   * Resolves when the person has finished or closed it. Apple does not let an
   * app hand it the setup code, so the person types that themselves.
   */
  async appleHomeAddAccessory(homeId?: string): Promise<{ added: boolean; cancelled?: boolean; error?: string }> {
    const bridge = getNativeBridge();
    if (!bridge) return { added: false, error: 'Not available on this device.' };
    try {
      return await bridge.call('appleHome.addAccessory', homeId ? { homeId } : {});
    } catch (error) {
      return { added: false, error: error instanceof Error ? error.message : 'Not available on this device.' };
    }
  },

  /**
   * Whether this home can be added to Apple Home from where this device is:
   * its hub, and whether this is the network that hub is on. Null where it
   * cannot be asked (an older app, a Mac, a browser), which is not a refusal.
   */
  async appleHomeReadiness(homeId?: string): Promise<AppleHomeReadiness | null> {
    const bridge = getNativeBridge();
    if (!bridge) return null;
    try {
      const said = await bridge.call<Partial<AppleHomeReadiness> & { supported?: boolean }>(
        'appleHome.readiness', homeId ? { homeId } : {},
      );
      if (!said || said.supported !== true) return null;
      return {
        hub: said.hub === 'connected' || said.hub === 'disconnected' || said.hub === 'none' ? said.hub : 'unknown',
        wifi: typeof said.wifi === 'boolean' ? said.wifi : null,
        here: Array.isArray(said.here) ? said.here.filter(d => d && typeof d.name === 'string') : [],
        matched: Array.isArray(said.matched) ? said.matched.filter(n => typeof n === 'string') : [],
      };
    } catch {
      return null;
    }
  },

  // MARK: Cameras (cloud-managed relay only — see CameraCaptureService.swift)

  /**
   * Tell the Mac whether it is a cloud-managed relay, and so should run the
   * camera engine window. The Swift side cannot know — the account is ours —
   * and remembers the answer across launches. Off closes the window and
   * refuses every other `camera.*` method. See `hooks/useCameraEngine.ts`.
   */
  async setCameraEngine(enabled: boolean): Promise<{ enabled: boolean; engineWindow: boolean }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('camera.engine.set', { enabled });
  },

  /** What the relay can do for cameras: engine window, Screen Recording, limits. */
  async cameraCapabilities(): Promise<CameraCapabilities> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call<CameraCapabilities>('camera.capabilities');
  },

  /** Ask macOS for Screen Recording; prompts once, then reports the state. */
  async cameraRequestScreenRecording(): Promise<{ screenRecording: 'granted' | 'denied' }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('camera.requestScreenRecording');
  },

  /** A still, served from the relay's cache when younger than `maxAgeSec`. */
  async cameraSnapshot(accessoryId: string, options: { maxWidth?: number; maxAgeSec?: number; allowStaleOnError?: boolean } = {}): Promise<CameraSnapshot> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call<CameraSnapshot>('camera.snapshot', { accessoryId, ...options });
  },

  /** Start (or touch) a live session; frames arrive as `camera_frame` events. */
  async cameraLiveStart(accessoryId: string, options: { fps?: number; maxWidth?: number; quality?: number; viewerId?: string; viewerInstance?: string } = {}): Promise<CameraLiveStatus> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call<CameraLiveStatus>('camera.live.start', { accessoryId, ...options });
  },

  async cameraLiveKeepalive(accessoryId: string, viewerId?: string): Promise<CameraLiveStatus> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call<CameraLiveStatus>('camera.live.keepalive', { accessoryId, viewerId });
  },

  /** Stop one session, or every session when no id is given. */
  async cameraLiveStop(accessoryId?: string, viewerId?: string): Promise<{ activeStreams: number }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('camera.live.stop', { ...(accessoryId ? { accessoryId } : {}), ...(viewerId ? { viewerId } : {}) });
  },

  // Debug methods

  /**
   * Get relay logs from the native bridge
   */
  async getRelayLogs(): Promise<RelayLogEntry[]> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call<RelayLogEntry[]>('debug.getRelayLogs');
  },

  /**
   * Get webview console logs from the native bridge
   */
  async getWebViewLogs(): Promise<WebViewLogEntry[]> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call<WebViewLogEntry[]>('debug.getWebViewLogs');
  },

  /**
   * Get HomeKit stats from the native bridge
   */
  async getStats(): Promise<HomeKitStats> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call<HomeKitStats>('debug.getStats');
  },

  /**
   * Clear relay logs
   */
  async clearRelayLogs(): Promise<{ success: boolean }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('debug.clearRelayLogs');
  },

  /**
   * Clear webview logs
   */
  async clearWebViewLogs(): Promise<{ success: boolean }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('debug.clearWebViewLogs');
  },

  /**
   * Get launch at login status (Mac app only, requires updated app)
   */
  async getLaunchAtLogin(): Promise<{ launchAtLogin: boolean }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('settings.getLaunchAtLogin');
  },

  /**
   * Set launch at login (Mac app only, requires updated app)
   */
  async setLaunchAtLogin(enabled: boolean): Promise<{ success: boolean; launchAtLogin: boolean }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('settings.setLaunchAtLogin', { enabled });
  },

  // ---- Notifications ----

  /**
   * Show a local notification on macOS
   */
  async showNotification(title: string | undefined, message: string, data?: Record<string, unknown>): Promise<{ success: boolean }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('notification.show', { title, message, data });
  },

  /**
   * Request notification permission
   */
  async requestNotificationPermission(): Promise<{ granted: boolean }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('notification.requestPermission');
  },

  // ---- Files ----

  /**
   * Whether the running app build can save a file natively. Older builds
   * answer with an error, which is the honest "no" — callers fall back.
   */
  async canSaveFile(): Promise<boolean> {
    const bridge = getNativeBridge();
    if (!bridge) return false;
    try {
      const result = await bridge.call('file.canSave') as { canSave?: boolean } | undefined;
      return Boolean(result?.canSave);
    } catch {
      return false;
    }
  },

  /** Save text through the native export sheet. */
  async saveFile(filename: string, contents: string, mimeType: string): Promise<{ success: boolean }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('file.save', { filename, contents, mimeType });
  },

  /**
   * Get the APNs device token (null if not registered)
   */
  async getAPNsToken(): Promise<{ token: string | null }> {
    const bridge = getNativeBridge();
    if (!bridge) throw new Error('HomeKit bridge not available');
    return bridge.call('notification.getAPNsToken');
  },
};

// Debug types
export interface RelayLogEntry {
  id: string;
  timestamp: string;
  method: string;
  direction: 'REQ' | 'RESP' | 'EVENT';
  payload?: string;
  result?: string;
  error?: string;
  durationMs?: number;
}

export interface WebViewLogEntry {
  id: string;
  timestamp: string;
  message: string;
  level: 'log' | 'info' | 'warn' | 'error' | 'debug';
  source?: string;
}

export interface HomeKitStats {
  homes: number;
  accessories: number;
  accessoriesOnline: number;
  accessoriesOffline: number;
  rooms: number;
  zones: number;
  scenes: number;
  serviceGroups: number;
}

export default HomeKit;
