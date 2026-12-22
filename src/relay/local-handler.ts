/**
 * Local HomeKit request handler.
 * Executes HomeKit actions directly via the native bridge.
 * Used by:
 * - ServerWebSocket to handle incoming server requests (relay mode)
 * - Local requests in Mac app mode (bypassing WebSocket)
 */

import type { HomeLocationEntry } from '../automation/state/HomeLocations';
import { HomeKit } from '../native/homekit-bridge';
import { isHiddenBuiltInScene } from '@/lib/scenes';
import { announceRelayWrite, announceRelayGroupWrite, type RelayWriteChange } from './relay-write';
import {
  emitLocalRelayActivity, hasLocalActivityListeners, activityNow,
} from '../server/local-activity';
import { describeError } from '../lib/describe-error';
import { canonicalCharacteristic, nativeStateTree } from '../lib/characteristic-aliases';
import { isWebhookId, webhookEventType } from '../lib/automation-webhook';
import { bumpTelemetry } from '../server/local-telemetry';
import { assertInItsHome } from './home-guard';

/** Distinguishes requests started within the same millisecond. */
let activitySeq = 0;

/** Standard error codes matching the Cloud Edition */
export const ErrorCode = {
  INVALID_REQUEST: 'INVALID_REQUEST',
  UNKNOWN_ACTION: 'UNKNOWN_ACTION',
  HOME_NOT_FOUND: 'HOME_NOT_FOUND',
  ROOM_NOT_FOUND: 'ROOM_NOT_FOUND',
  ACCESSORY_NOT_FOUND: 'ACCESSORY_NOT_FOUND',
  SCENE_NOT_FOUND: 'SCENE_NOT_FOUND',
  CHARACTERISTIC_NOT_FOUND: 'CHARACTERISTIC_NOT_FOUND',
  CHARACTERISTIC_NOT_WRITABLE: 'CHARACTERISTIC_NOT_WRITABLE',
  ACCESSORY_UNREACHABLE: 'ACCESSORY_UNREACHABLE',
  INVALID_VALUE: 'INVALID_VALUE',
  HOMEKIT_ERROR: 'HOMEKIT_ERROR',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
} as const;

// Camera failures (CAMERA_NOT_SUPPORTED, CAMERA_UNAVAILABLE, CAMERA_BUSY,
// SCREEN_RECORDING_DENIED, SNAPSHOT_*, STREAM_*) are minted by the Swift
// relay's CameraError and passed through untouched; the web policy that reads
// them is lib/camera-snapshot.ts. They are deliberately not in ErrorCode,
// which is pinned to the Cloud Edition's shared set.

// Accessory limit enforcement state
let allowedAccessoryIds: Set<string> | null = null;
let accessoryLimit: number | null = null;

/**
 * Set the accessory limit and allowed IDs for free account enforcement.
 * Called when config message is received from server or when user saves selection.
 */
export function setAccessoryLimit(limit: number | null): void {
  accessoryLimit = limit;
  if (limit === null) {
    allowedAccessoryIds = null;
  }
}

/**
 * Set the allowed accessory IDs from user settings.
 */
export function setAllowedAccessoryIds(ids: string[] | null): void {
  if (ids && ids.length > 0) {
    allowedAccessoryIds = new Set(ids);
  } else {
    allowedAccessoryIds = null;
  }
}

/**
 * Get the current allowed accessory IDs set.
 */
export function getAllowedAccessoryIds(): Set<string> | null {
  return allowedAccessoryIds;
}

/**
 * Get the current accessory limit.
 */
export function getAccessoryLimit(): number | null {
  return accessoryLimit;
}

export function isAccessoryAllowed(accessoryId: string): boolean {
  if (accessoryLimit === null) return true; // Unlimited (standard)
  if (!allowedAccessoryIds) return false; // No selection yet — block all until user picks
  return allowedAccessoryIds.has(accessoryId);
}

function filterAccessories(accessories: any[]): any[] {
  if (accessoryLimit === null) return accessories;

  if (allowedAccessoryIds && allowedAccessoryIds.size > 0) {
    return accessories.filter((a: any) => allowedAccessoryIds!.has(a.id));
  }

  // No selection saved — return nothing
  return [];
}

// --- Relay probe (end-to-end uptime verification) ---
//
// The cloud server calls relay.probe periodically and uses the result to
// distinguish "we can reach the relay" (WS up, status=connected) from "we
// actually verified the relay → HomeKit → accessory pipeline" (status=
// verified). We pick one accessory in the home, read a characteristic, and
// return whatever HomeKit hands back. The cloud trusts the value itself as
// proof — we don't need to validate the range, the fact that HomeKit
// answered with *anything* means the framework is alive.

// Round-robin cursor per home so consecutive probes exercise different
// accessories. Reset on process restart (acceptable).
const _probeCursors = new Map<string, number>();

// How many DISTINCT accessories a single probe will try before giving up. A
// single unreachable accessory (e.g. a powered-off bulb HomeKit still lists as
// reachable) must not fail the whole probe and make a healthy home look
// "not fully verified" — we fall through to the next accessory until one reads.
const PROBE_MAX_ATTEMPTS = 5;

// Characteristics we prefer to read, best first. These are real device reads:
// HomeKit has to reach the accessory to answer one, which is the entire point
// of an end-to-end probe.
//
// These are the relay's canonical snake_case names (CharacteristicMapper.swift).
// They used to be HomeKit's PascalCase spellings — 'On', 'CurrentTemperature' —
// which match nothing that ever reaches this code, so `indexOf` was always -1,
// every candidate tied on priority, and the "highest-priority tier" was the
// whole list. The probe then read whatever happened to come first, in practice
// often `manufacturer` or `firmware_revision`. HomeKit answers those from its
// own cache without touching the accessory, so a home whose every device was
// unreachable still reported `verified`. Observed on 2026-09-04: live probes
// returning `manufacturer = "Signify Nether..."` while every real read failed.
const PREFERRED_CHARS = [
  'current_temperature',
  'relative_humidity',
  'battery_level',
  'current_position',
  'power_state',
  'current_door_state',
  'lock_current_state',
  'heating_cooling_current',
  'air_quality',
  'motion_detected',
  'contact_state',
  'status_active',
];

// Metadata HomeKit serves from its own cache. Reading one proves the framework
// is alive and nothing else, so it ranks BELOW an unrecognised characteristic —
// an unknown name is at least probably a real device read. Kept as a last
// resort rather than excluded, so a home offering only these still gets probed
// instead of reporting `no_readable_accessory`.
const CACHED_CHARS = new Set([
  'name', 'configured_name', 'model', 'manufacturer',
  'serial_number', 'firmware_revision', 'hardware_revision',
]);

interface ProbeCandidate {
  accessoryId: string;
  accessoryName: string;
  characteristicType: string;
  priority: number; // lower = preferred
}

function collectProbeCandidates(accessories: any[]): ProbeCandidate[] {
  const out: ProbeCandidate[] = [];
  for (const acc of accessories) {
    if (!acc || acc.isReachable === false) continue;
    const services = Array.isArray(acc.services) ? acc.services : [];
    for (const svc of services) {
      const chars = Array.isArray(svc.characteristics) ? svc.characteristics : [];
      for (const ch of chars) {
        if (!ch?.isReadable) continue;
        const idx = PREFERRED_CHARS.indexOf(ch.characteristicType);
        const priority =
          idx >= 0
            ? idx
            : CACHED_CHARS.has(ch.characteristicType)
              ? PREFERRED_CHARS.length + 1
              : PREFERRED_CHARS.length;
        out.push({
          accessoryId: acc.id,
          accessoryName: acc.name,
          characteristicType: ch.characteristicType,
          priority,
        });
      }
    }
  }
  out.sort((a, b) => a.priority - b.priority);
  return out;
}

async function runRelayProbe(homeId: string): Promise<Record<string, unknown>> {
  let accessories: any[];
  try {
    accessories = await HomeKit.listAccessories({ homeId, includeValues: false }) as any[];
  } catch (err: any) {
    // HomeKit framework didn't answer — explicit signal the cloud uses to
    // record a connected-but-not-verified sample, not a probe-target-missing
    // sample. The error code travels back so we can surface it.
    return {
      error: 'homekit_error',
      message: err?.message ? String(err.message).slice(0, 200) : String(err),
    };
  }

  const candidates = collectProbeCandidates(accessories);
  if (candidates.length === 0) {
    const reason = accessories.length === 0 ? 'no_accessories'
      : accessories.every(acc => acc?.isReachable === false) ? 'all_reported_unreachable'
      : 'no_readable_characteristics';
    return { noProbeTarget: true, reason };
  }

  // One candidate per accessory — its best characteristic — so every attempt
  // exercises a different physical device. `candidates` is already sorted
  // best-first, so the first entry seen for an accessory is the one to keep.
  const bestPerAccessory = new Map<string, ProbeCandidate>();
  for (const c of candidates) {
    if (!bestPerAccessory.has(c.accessoryId)) bestPerAccessory.set(c.accessoryId, c);
  }
  const ranked = [...bestPerAccessory.values()];

  // Round-robin within the highest-priority tier so we exercise different
  // accessories over time but always prefer a real sensor read over a cached
  // string. The cursor sets the STARTING point inside that tier.
  //
  // The tier is rotated, then the REST of the accessories follow as fallback.
  // Restricting attempts to the tier alone would mean a home with a single
  // thermometer probes that one accessory forever, and reports the whole home
  // unverified whenever it is unplugged — which is exactly what
  // PROBE_MAX_ATTEMPTS exists to prevent.
  // A cached string is only ever a last resort for a home with nothing live
  // to read. Once a live characteristic exists, falling through to a cached
  // one after it fails turns a power cut into a verified home: HomeKit
  // answers manufacturer and model from its cache with the house dark
  // (George Street, 4 Sep 2026, six hours). So the fallback pool is the live
  // candidates, and the cached ones are used only when they are all there is.
  const live = ranked.filter((c) => !CACHED_CHARS.has(c.characteristicType));
  const pool = live.length ? live : ranked;

  const topPriority = pool[0].priority;
  const topTier = pool.filter((c) => c.priority === topPriority);
  const rest = pool.filter((c) => c.priority !== topPriority);
  const cursor = _probeCursors.get(homeId) ?? 0;
  _probeCursors.set(homeId, cursor + 1);

  const attempts: ProbeCandidate[] = [
    ...topTier.map((_, i) => topTier[(cursor + i) % topTier.length]),
    ...rest,
  ].slice(0, PROBE_MAX_ATTEMPTS);

  // Try each in turn; return on the FIRST successful read. Only if every
  // attempt fails do we report the (last) error as connected-not-verified.
  let lastError: Record<string, unknown> | null = null;
  for (const pick of attempts) {
    const readAt = new Date().toISOString();
    try {
      const result = await HomeKit.getCharacteristic(pick.accessoryId, pick.characteristicType);
      return {
        accessoryId: pick.accessoryId,
        accessoryName: pick.accessoryName,
        characteristicType: pick.characteristicType,
        value: result?.value ?? null,
        readAt,
        source: 'homekit',
      };
    } catch (err: any) {
      // Distinguish "accessory unreachable" (HomeKit responded; this accessory
      // is offline) from "HomeKit hung" (the cloud sees a timeout and treats it
      // differently — that path doesn't hit this handler). Keep the latest
      // failure and fall through to the next accessory.
      const code = err?.code ?? '';
      const message = err?.message ? String(err.message).slice(0, 200) : 'unknown';
      lastError = {
        accessoryId: pick.accessoryId,
        accessoryName: pick.accessoryName,
        characteristicType: pick.characteristicType,
        error: code === 'ACCESSORY_UNREACHABLE' ? 'unreachable' : 'read_error',
        message,
        readAt,
      };
    }
  }
  // Every attempted accessory failed to read — genuinely connected-not-verified.
  return lastError ?? { error: 'read_error', message: 'no accessory could be read' };
}

export async function executeHomeKitAction(
  action: string,
  payload: Record<string, unknown> = {},
  /**
   * Who asked. Defaults to local because most callers are this Mac's own UI;
   * the cloud path says so explicitly. Without it a command pushed from the
   * server and one from the dashboard next to you look identical, and "is
   * anything reaching me from the cloud?" is exactly the question worth asking
   * of a relay that has gone quiet.
   */
  origin: 'local' | 'cloud' = 'local',
): Promise<unknown> {
  // Same funnel, same reasoning: counted here rather than in the switch so a
  // new write action cannot be added without being counted. Counts only — the
  // accessory, the value and the scene never leave this line.
  if (action === 'characteristic.set' || action === 'state.set' || action === 'characteristics.set') {
    bumpTelemetry('characteristicWrites');
  } else if (action === 'scene.execute') {
    bumpTelemetry('sceneRuns');
  }

  // Every relay action funnels through here, so this is the one place the
  // socket lane needs tapping. Wrapped rather than sprinkled through the switch:
  // a new action gets its timing for free, and cannot be added without it.
  const run = async () => {
    if (origin === 'cloud') await assertInItsHome(action, payload);
    return executeHomeKitActionInner(action, payload);
  };
  if (!hasLocalActivityListeners()) return run();

  const startedAt = activityNow();
  // One request is one row: the outcome carries the same id and replaces the
  // pending entry, so a row still reading "waiting" is genuinely outstanding
  // rather than the residue of a request that finished long ago.
  const id = `${startedAt}-${++activitySeq}`;
  emitLocalRelayActivity({
    lane: 'socket', phase: 'sent', action, at: startedAt, id, origin,
    request: payload,
  });
  try {
    const result = await run();
    emitLocalRelayActivity({
      lane: 'socket', phase: 'ok', action, id, at: startedAt, origin,
      ms: Math.round((activityNow() - startedAt) * 1000),
      request: payload,
      response: result,
    });
    return result;
  } catch (e) {
    emitLocalRelayActivity({
      lane: 'socket', phase: 'failed', action, id, at: startedAt, origin,
      ms: Math.round((activityNow() - startedAt) * 1000),
      error: describeError(e),
    });
    throw e;
  }
}

async function executeHomeKitActionInner(
  action: string,
  payload: Record<string, unknown> = {}
): Promise<unknown> {
  switch (action) {
    case 'homes.list':
      return { homes: await HomeKit.listHomes() };

    case 'rooms.list': {
      const { homeId } = payload as { homeId: string };
      return { homeId, rooms: await HomeKit.listRooms(homeId) };
    }

    case 'room.create': {
      const { homeId, name } = payload as { homeId: string; name: string };
      return await HomeKit.createRoom(homeId, name);
    }

    case 'room.delete': {
      const { homeId, roomId } = payload as { homeId: string; roomId: string };
      return await HomeKit.deleteRoom(homeId, roomId);
    }

    case 'zones.list': {
      const { homeId } = payload as { homeId: string };
      return { homeId, zones: await HomeKit.listZones(homeId) };
    }

    case 'serviceGroups.list': {
      const { homeId } = payload as { homeId: string };
      return { homeId, serviceGroups: await HomeKit.listServiceGroups(homeId) };
    }

    case 'serviceGroup.set': {
      const { groupId, characteristicType: requestedGroupChar, value, homeId } = payload as {
        groupId: string;
        characteristicType: string;
        value: unknown;
        homeId?: string;
      };
      // Same reason as characteristic.set: one name past this point.
      const characteristicType = canonicalCharacteristic(requestedGroupChar);
      const groupResult = await HomeKit.setServiceGroupCharacteristic(groupId, characteristicType, value, homeId);
      announceRelayGroupWrite(
        groupId, characteristicType, value, 'client', homeId,
        (groupResult as { affectedCount?: number } | undefined)?.affectedCount ?? 0,
      );
      return groupResult;
    }

    case 'accessories.list': {
      const { homeId, roomId, includeValues, includeAll } = payload as {
        homeId?: string;
        roomId?: string;
        includeValues?: boolean;
        includeAll?: boolean;
      };
      // Both HomeKit reads are issued together. They are independent, and
      // awaiting the room list after the accessory list made every
      // accessories.list two serialized bridge round trips — N homes on a cold
      // load paid that 2N times.
      const accessoriesPromise = HomeKit.listAccessories({ homeId, roomId, includeValues });
      const roomsPromise = homeId
        ? HomeKit.listRooms(homeId).catch(() => null)  // naming is cosmetic
        : Promise.resolve(null);
      const result = await accessoriesPromise;
      const roomsForNames = await roomsPromise;
      const { listVirtualAccessories } = await import('./virtual-accessories');
      // Helper accessories are published here, not alongside here. Everything
      // downstream — the dashboard, sharing, collections, search, REST, MQTT,
      // MCP — reads this one list, so this is the only place that has to know
      // they exist. They are deliberately NOT run through filterAccessories:
      // that enforces the plan's HomeKit accessory limit, and a value the
      // engine owns is not a device anyone is being sold.
      // Room names, so a helper accessory groups by room like everything else.
      const roomNames: Map<string, string> | undefined = roomsForNames
        ? new Map(roomsForNames.map(r => [r.id, r.name] as [string, string]))
        : undefined;
      const helpers = listVirtualAccessories({ homeId, roomId, roomNames });
      const accessories = includeAll ? result : filterAccessories(result);
      return { accessories: [...accessories, ...helpers] };
    }

    case 'accessory.get': {
      const { accessoryId } = payload as { accessoryId: string };
      const { getVirtualAccessoryDefinition, toVirtualAccessory, readVirtualValue } = await import('./virtual-accessories');
      const helperForGet = getVirtualAccessoryDefinition(accessoryId);
      if (helperForGet) {
        // The countdown has to come too. `accessories.list` passes it and this
        // did not, so a timer fetched singly reported only that it was running
        // — which is the exact shape of the one question a caller asks about a
        // running timer.
        const { getAutomationEngine } = await import('../automation');
        return {
          accessory: toVirtualAccessory(
            helperForGet,
            readVirtualValue(accessoryId)?.value,
            getAutomationEngine()?.virtualManager.getTimerInfo(accessoryId),
          ),
        };
      }
      if (!isAccessoryAllowed(accessoryId)) {
        throw Object.assign(new Error('Accessory not included in your plan'), { code: ErrorCode.ACCESSORY_NOT_FOUND });
      }
      return { accessory: await HomeKit.getAccessory(accessoryId) };
    }

    case 'accessory.refresh': {
      const { accessoryId } = payload as { accessoryId: string };
      if (!isAccessoryAllowed(accessoryId)) {
        throw Object.assign(new Error('Accessory not included in your plan'), { code: ErrorCode.ACCESSORY_NOT_FOUND });
      }
      return await HomeKit.refreshAccessory(accessoryId);
    }

    case 'characteristic.get': {
      const { accessoryId, characteristicType } = payload as {
        accessoryId: string;
        characteristicType: string;
      };
      const { readVirtualValue } = await import('./virtual-accessories');
      const helperRead = readVirtualValue(accessoryId);
      if (helperRead) return { accessoryId, characteristicType, value: helperRead.value };
      if (!isAccessoryAllowed(accessoryId)) {
        throw Object.assign(new Error('Accessory not included in your plan'), { code: ErrorCode.ACCESSORY_NOT_FOUND });
      }
      return await HomeKit.getCharacteristic(accessoryId, characteristicType);
    }

    case 'characteristic.set': {
      const { accessoryId, characteristicType: requested, value, homeId } = payload as {
        accessoryId: string;
        characteristicType: string;
        value: unknown;
        homeId?: string;
      };
      if (!isAccessoryAllowed(accessoryId)) {
        throw Object.assign(new Error('Accessory not included in your plan'), { code: ErrorCode.ACCESSORY_NOT_FOUND });
      }
      // Canonicalised at the door. The bridge accepts `on` and `power_state`
      // but only ever reports `power_state`, so a write named `on` would be
      // echoed to clients, MQTT and the engine under a name nothing else uses.
      const characteristicType = canonicalCharacteristic(requested);

      // A helper accessory's write is serviced by the engine rather than by
      // HomeKit — which is the ONLY thing about it that differs from any other
      // accessory. It arrives here as an ordinary characteristic write, it is
      // announced like one, and every client, script and integration that can
      // set a characteristic can set this. Nothing upstream needs to know.
      const { applyVirtualWrite } = await import('./virtual-accessories');
      const helperWrite = applyVirtualWrite(accessoryId, value);
      if (helperWrite) {
        announceRelayWrite([{ accessoryId, characteristicType, value: helperWrite.value, homeId }], 'client');
        return { success: true, accessoryId, characteristicType, value: helperWrite.value };
      }

      const setResult = await HomeKit.setCharacteristic(accessoryId, characteristicType, value);
      // Announce the CONFIRMED value when the bridge reports one — HomeKit may
      // cap a requested value (brightness clamps etc.), and every client would
      // otherwise display the value we asked for, not the one that stuck.
      const confirmed = (setResult as { value?: unknown } | undefined)?.value ?? value;
      announceRelayWrite([{ accessoryId, characteristicType, value: confirmed, homeId }], 'client');
      return setResult;
    }

    case 'characteristics.set': {
      const { writes, homeId } = payload as {
        writes: Array<{ accessoryId: string; characteristicType: string; value: unknown }>;
        homeId?: string;
      };
      if (!Array.isArray(writes) || writes.length === 0) {
        return { success: true, ok: 0, total: 0, changes: [] };
      }

      // Canonicalised at the door, for the same reason as characteristic.set:
      // the bridge accepts `on` and `power_state` but only ever reports
      // `power_state`, and a write announced under a name nothing else uses is
      // a write nothing else sees.
      const requested = writes.map(w => ({
        accessoryId: w.accessoryId,
        characteristicType: canonicalCharacteristic(w.characteristicType),
        value: w.value,
      }));

      // Helper accessories are serviced by the engine rather than by HomeKit.
      // They are peeled off here rather than inside the batch because they are
      // not HomeKit writes at all — the same split state.set makes.
      const { applyVirtualWrite } = await import('./virtual-accessories');
      const changes: Array<{ accessoryId: string; characteristicType: string; value?: unknown; success: boolean; error?: string }> = [];
      const announce: RelayWriteChange[] = [];
      const forHomeKit: typeof requested = [];

      for (const write of requested) {
        if (!isAccessoryAllowed(write.accessoryId)) {
          changes.push({ ...write, success: false, error: 'Accessory not included in your plan' });
          continue;
        }
        const helperWrite = applyVirtualWrite(write.accessoryId, write.value);
        if (helperWrite) {
          changes.push({ ...write, value: helperWrite.value, success: true });
          announce.push({ ...write, value: helperWrite.value, homeId });
          continue;
        }
        forHomeKit.push(write);
      }

      if (forHomeKit.length > 0) {
        const result = await HomeKit.setCharacteristics(forHomeKit);
        for (const change of result.changes) {
          changes.push(change);
          // Announce only what landed. Telling every client a light came on
          // when it did not leaves the whole house displaying a state it is
          // not in, and nothing later corrects it.
          if (change.success) {
            announce.push({
              accessoryId: change.accessoryId,
              characteristicType: change.characteristicType,
              value: change.value,
              homeId,
            });
          }
        }
      }

      // One announcement for the batch. relay-write.ts has always taken an
      // array; this is the shape it was built for.
      announceRelayWrite(announce, 'client');

      const ok = changes.filter(c => c.success).length;
      return { success: ok === changes.length, ok, total: changes.length, changes };
    }

    case 'scenes.list': {
      const { homeId } = payload as { homeId: string };
      const scenes = await HomeKit.listScenes(homeId);
      // Apple Home hides never-configured built-in scenes (Good Morning, …)
      return { homeId, scenes: scenes.filter(s => !isHiddenBuiltInScene(s)) };
    }

    case 'scene.execute': {
      const { sceneId } = payload as { sceneId: string };
      // ANNOUNCE-EXEMPT: native executeScene returns only {success, sceneId} —
      // it does not report which accessories the scene changed, and this side
      // cannot know. Announcing would mean guessing. Closing this needs the
      // Swift bridge to return the applied changes the way setState already
      // does, which needs an App Store release. Listed in relay-write.test.ts
      // so the gap stays deliberate rather than becoming another silent one.
      return await HomeKit.executeScene(sceneId);
    }

    case 'scene.delete': {
      const { sceneId } = payload as { sceneId: string };
      return await HomeKit.deleteScene(sceneId);
    }

    case 'scene.create': {
      const { homeId, name, actions } = payload as {
        homeId: string;
        name: string;
        actions: Array<{ accessoryId: string; characteristicType: string; targetValue: unknown }>;
      };
      return await HomeKit.createScene(homeId, name, actions);
    }

    case 'scene.update': {
      const { sceneId, ...rest } = payload as { sceneId: string; [key: string]: unknown };
      return await HomeKit.updateScene(sceneId, rest as Parameters<typeof HomeKit.updateScene>[1]);
    }

    case 'automations.list': {
      const { homeId } = payload as { homeId: string };
      const { automations, conditionGroups } = await HomeKit.listAutomationsResult(homeId);
      // conditionGroups is what tells the cloud this Mac can be sent condition
      // groups; re-wrapping the answer used to drop anything but the list.
      return conditionGroups === true ? { automations, conditionGroups } : { automations };
    }

    case 'automation.get': {
      const { automationId, homeId } = payload as { automationId: string; homeId?: string };
      // The bridge has no automation.get — list and filter, scoped to the
      // caller's home when given, otherwise across all homes. (The previous
      // code called a getNativeBridge() that never existed, so this action
      // threw at runtime since the day it shipped.)
      const homeIds = homeId
        ? [homeId]
        : ((await HomeKit.listHomes()) as Array<{ id: string }>).map((h) => h.id);
      for (const hid of homeIds) {
        const automations = await HomeKit.listAutomations(hid);
        const found = automations.find((a) => (a as { id?: string })?.id === automationId);
        if (found) return { automation: found };
      }
      throw Object.assign(new Error('Automation not found'), { code: ErrorCode.INVALID_REQUEST });
    }

    case 'automation.create': {
      const { homeId, name, trigger, actions } = payload as { homeId: string; name: string; trigger: unknown; actions: unknown[] };
      return await HomeKit.createAutomation(homeId, name, trigger as Parameters<typeof HomeKit.createAutomation>[2], actions as Parameters<typeof HomeKit.createAutomation>[3]);
    }

    case 'automation.update': {
      const { automationId, ...rest } = payload as { automationId: string; [key: string]: unknown };
      return await HomeKit.updateAutomation(automationId, rest as Parameters<typeof HomeKit.updateAutomation>[1]);
    }

    case 'automation.delete': {
      const { automationId } = payload as { automationId: string };
      return await HomeKit.deleteAutomation(automationId);
    }

    case 'automation.enable': {
      const { automationId } = payload as { automationId: string };
      return await HomeKit.setAutomationEnabled(automationId, true);
    }

    case 'automation.disable': {
      const { automationId } = payload as { automationId: string };
      return await HomeKit.setAutomationEnabled(automationId, false);
    }

    case 'automation.test': {
      const { automationId, triggerData, skipConditions } = payload as { automationId: string; triggerData?: Record<string, unknown>; skipConditions?: boolean };
      const { getAutomationEngine } = await import('../automation');
      const engine = getAutomationEngine();
      if (!engine) {
        throw Object.assign(new Error('Automation engine not running'), { code: ErrorCode.UNKNOWN_ACTION });
      }
      const trace = await engine.manualTrigger(automationId, {
        triggerData: triggerData as any,
        skipConditions,
      });
      if (!trace) {
        throw Object.assign(new Error('Automation not found'), { code: ErrorCode.UNKNOWN_ACTION });
      }
      return { trace };
    }

    // A webhook trigger's address was called. The cloud sends this as a
    // request, not the one-way `automation.webhook_trigger` message, because a
    // request crosses pods and is acknowledged — a one-way message only ever
    // reached a relay on the pod that received the call.
    case 'automation.webhook_trigger': {
      const { webhookId, method, query, body } = payload as {
        webhookId?: string; method?: string; query?: Record<string, unknown>; body?: unknown;
      };
      if (!isWebhookId(webhookId)) {
        throw Object.assign(new Error('Invalid webhook id'), { code: ErrorCode.INVALID_REQUEST });
      }
      const { getAutomationEngine } = await import('../automation');
      const engine = getAutomationEngine();
      if (!engine) {
        throw Object.assign(new Error('Automation engine not running'), { code: ErrorCode.UNKNOWN_ACTION });
      }
      engine.fireEvent(webhookEventType(webhookId), { webhookId, method, query, body });
      return { fired: true };
    }

    // Automation config sync.
    //
    // These are requests rather than fire-and-forget events so they travel the
    // same DirectRouter path as every other relay action — which means they
    // cross pods, and the server learns whether the relay actually applied the
    // change instead of assuming it. The event-based path is kept on the sync
    // manager for older servers.
    case 'automation.sync_all': {
      const { automations, virtualAccessories, tiles, locations, relayAtHome } = payload as {
        automations?: unknown[]; virtualAccessories?: unknown[]; tiles?: unknown[];
        locations?: HomeLocationEntry[]; relayAtHome?: boolean;
      };
      const virtuals = virtualAccessories;
      const { getAutomationEngine } = await import('../automation');
      const engine = getAutomationEngine();
      if (!engine) {
        throw Object.assign(new Error('Automation engine not running'), { code: ErrorCode.UNKNOWN_ACTION });
      }
      // Helpers first: an automation's trigger or condition may reference one,
      // and registering the automation against a helper the store doesn't know
      // yet reads as "no such value" rather than as an error.
      //
      // `helpers` is optional so an older server that only sends automations
      // still works — but absent is NOT the same as empty. Treating a missing
      // key as "delete every helper" would let one old pod wipe them all.
      let syncedHelpers: number | undefined;
      if (Array.isArray(virtuals)) {
        // `currentState` is the value, not part of the definition, so it is
        // split off here: leaving it on would make every value change look
        // like a definition change and rebuild the helper — cancelling its
        // timers — each time it was set.
        const raw = virtuals as Array<Record<string, unknown>>;
        const persistedStates: Record<string, unknown> = {};
        const list = raw.map(({ currentState, ...definition }) => {
          if (currentState !== undefined && typeof definition.id === 'string') {
            persistedStates[definition.id] = currentState;
          }
          return definition;
        }) as unknown as Parameters<typeof engine.syncVirtualAccessories>[0];
        engine.syncVirtualAccessories(list, persistedStates);
        syncedHelpers = list.length;
      }
      // Before the automations, whose sunsets are scheduled as they load.
      if (Array.isArray(locations)) engine.setHomeLocations(locations, relayAtHome);
      const list = (automations ?? []) as Parameters<typeof engine.loadAutomations>[0];
      engine.loadAutomations(list);
      // Tiles ride the same push, and Apple Home shows whatever of all this is
      // switched on to show there. Absent is not empty, as for helpers: an
      // older server sends no tiles, and that must not clear them.
      const appleHome = await import('./apple-home-host');
      if (Array.isArray(tiles)) appleHome.syncTiles(tiles as Parameters<typeof appleHome.syncTiles>[0]);
      appleHome.definitionsChanged();
      return { loaded: list.length, helpers: syncedHelpers };
    }

    // Apple Home. The server says which bridges this relay hosts; the Mac
    // hosts them; `apple-home-host.ts` keeps them holding the right things.
    case 'appleHome.serveAll': {
      const { bridges, ownSerials, forget } = payload as { bridges?: unknown[]; ownSerials?: string[]; forget?: string[] };
      const appleHome = await import('./apple-home-host');
      return appleHome.serveAll((bridges ?? []) as Parameters<typeof appleHome.serveAll>[0], ownSerials ?? [], forget ?? []);
    }

    case 'appleHome.serve': {
      const appleHome = await import('./apple-home-host');
      return appleHome.serve(payload as Parameters<typeof appleHome.serve>[0]);
    }

    case 'appleHome.stop': {
      const { homeId } = payload as { homeId?: string };
      if (!homeId) throw Object.assign(new Error('homeId required'), { code: ErrorCode.INVALID_REQUEST });
      const appleHome = await import('./apple-home-host');
      return appleHome.stop(homeId);
    }

    // Run a tile's program against a home and say what it drew and what was
    // wrong, saving and showing nothing. Asked before a program tile is kept.
    case 'tile.try': {
      const { homeId, source, settings, appearance, readyMade } = payload as
        { homeId?: string; source?: unknown; settings?: unknown } & import('@/tiles/try').TrialStyle;
      if (!homeId) throw Object.assign(new Error('homeId required'), { code: ErrorCode.INVALID_REQUEST });
      const appleHome = await import('./apple-home-host');
      return appleHome.tryTile(homeId, source, settings, { appearance, readyMade });
    }

    case 'automation.tile_sync': {
      const { tile } = payload as { tile?: { id?: string } };
      if (!tile?.id) throw Object.assign(new Error('tile.id required'), { code: ErrorCode.INVALID_REQUEST });
      const appleHome = await import('./apple-home-host');
      appleHome.upsertTile(tile as Parameters<typeof appleHome.upsertTile>[0]);
      return { synced: tile.id };
    }

    case 'automation.tile_unload': {
      const { tileId } = payload as { tileId?: string };
      if (!tileId) throw Object.assign(new Error('tileId required'), { code: ErrorCode.INVALID_REQUEST });
      const appleHome = await import('./apple-home-host');
      appleHome.removeTile(tileId);
      return { deleted: tileId };
    }

    case 'automation.virtual_sync': {
      const { virtualAccessory } = payload as { virtualAccessory?: { id?: string } };
      const { getAutomationEngine } = await import('../automation');
      const engine = getAutomationEngine();
      if (!engine) {
        throw Object.assign(new Error('Automation engine not running'), { code: ErrorCode.UNKNOWN_ACTION });
      }
      if (!virtualAccessory?.id) {
        throw Object.assign(new Error('virtualAccessory.id required'), { code: ErrorCode.INVALID_REQUEST });
      }
      engine.upsertVirtualAccessory(virtualAccessory as Parameters<typeof engine.upsertVirtualAccessory>[0]);
      // It may have just been switched on, or off, to show in Apple Home.
      (await import('./apple-home-host')).definitionsChanged();
      return { synced: virtualAccessory.id };
    }

    // Current value of every helper the engine has registered.
    //
    // Read from the engine, not from the database, deliberately: the database
    // holds definitions and a persisted copy of past values, while the engine
    // holds what is true right now. A Helpers list fed from storage would show
    // a mode that an automation changed a second ago as still being the old
    // one, and the manual control beside it would then act on a stale reading.
    case 'automation.virtual_states': {
      const { getAutomationEngine } = await import('../automation');
      const engine = getAutomationEngine();
      if (!engine) {
        throw Object.assign(new Error('Automation engine not running'), { code: ErrorCode.UNKNOWN_ACTION });
      }
      // Timer info travels with the values, because it changes at the same
      // moments and for the same reasons. It is accessory-level rather than a
      // characteristic, so it does NOT ride the value channel — a tile polling
      // states alone saw a timer go idle and had nothing to say when it ran
      // out, which reads as though it never ran.
      const timers: Record<string, unknown> = {};
      for (const helper of engine.virtualManager.getAllVirtualAccessories()) {
        if (helper.type !== 'timer') continue;
        const info = engine.virtualManager.getTimerInfo(helper.id);
        if (info) timers[helper.id] = info;
      }
      return { states: engine.getVirtualStates(), timers };
    }

    // A person operating a helper by hand. Same vocabulary as the `helper`
    // automation action, and the same dispatch underneath.
    case 'automation.virtual_operate': {
      const { accessoryId, operation, value, step, duration } = payload as {
        accessoryId?: string; operation?: string; value?: unknown; step?: number;
        duration?: { hours?: number; minutes?: number; seconds?: number };
      };
      const { getAutomationEngine } = await import('../automation');
      const engine = getAutomationEngine();
      if (!engine) {
        throw Object.assign(new Error('Automation engine not running'), { code: ErrorCode.UNKNOWN_ACTION });
      }
      if (!accessoryId || !operation) {
        throw Object.assign(new Error('accessoryId and operation required'), { code: ErrorCode.INVALID_REQUEST });
      }
      if (!engine.getVirtualAccessory(accessoryId)) {
        throw Object.assign(new Error(`No such helper: ${accessoryId}`), { code: ErrorCode.INVALID_REQUEST });
      }
      try {
        engine.operateVirtualAccessory(
          accessoryId,
          operation as Parameters<typeof engine.operateVirtualAccessory>[1],
          { value, step, duration },
        );
      } catch (e) {
        throw Object.assign(new Error(e instanceof Error ? e.message : String(e)), { code: ErrorCode.INVALID_REQUEST });
      }
      return { accessoryId, operation, state: engine.getVirtualStates()[accessoryId] };
    }

    // Named to match automation.unload: the row is already gone from the
    // database, this only unloads it from the running engine.
    case 'automation.virtual_unload': {
      const { accessoryId } = payload as { accessoryId?: string };
      const { getAutomationEngine } = await import('../automation');
      const engine = getAutomationEngine();
      if (!engine) {
        throw Object.assign(new Error('Automation engine not running'), { code: ErrorCode.UNKNOWN_ACTION });
      }
      if (!accessoryId) {
        throw Object.assign(new Error('accessoryId required'), { code: ErrorCode.INVALID_REQUEST });
      }
      engine.removeVirtualAccessory(accessoryId);
      (await import('./apple-home-host')).definitionsChanged();
      return { deleted: accessoryId };
    }

    case 'automation.sync': {
      const { automation } = payload as { automation?: { id?: string } };
      const { getAutomationEngine } = await import('../automation');
      const engine = getAutomationEngine();
      if (!engine) {
        throw Object.assign(new Error('Automation engine not running'), { code: ErrorCode.UNKNOWN_ACTION });
      }
      if (!automation?.id) {
        throw Object.assign(new Error('automation.id required'), { code: ErrorCode.INVALID_REQUEST });
      }
      engine.updateAutomation(automation as Parameters<typeof engine.updateAutomation>[0]);
      return { synced: automation.id };
    }

    // A home's owner said where it is, or took that back.
    case 'automation.locations': {
      const { locations } = payload as { locations?: HomeLocationEntry[] };
      const { getAutomationEngine } = await import('../automation');
      const engine = getAutomationEngine();
      if (!engine) {
        throw Object.assign(new Error('Automation engine not running'), { code: ErrorCode.UNKNOWN_ACTION });
      }
      engine.setHomeLocations(Array.isArray(locations) ? locations : []);
      return { success: true };
    }

    // Deliberately NOT 'automation.delete' — that name is already taken by the
    // HomeKit-native automation delete above, and a duplicate case would be
    // silently shadowed by it. This one only unloads a Homecast automation from
    // the running engine; the row is already gone from the database.
    case 'automation.unload': {
      const { automationId } = payload as { automationId?: string };
      const { getAutomationEngine } = await import('../automation');
      const engine = getAutomationEngine();
      if (!engine) {
        throw Object.assign(new Error('Automation engine not running'), { code: ErrorCode.UNKNOWN_ACTION });
      }
      if (!automationId) {
        throw Object.assign(new Error('automationId required'), { code: ErrorCode.INVALID_REQUEST });
      }
      engine.removeAutomation(automationId);
      return { deleted: automationId };
    }

    case 'state.set': {
      const { state, homeId } = payload as {
        state: Record<string, Record<string, Record<string, unknown>>>;
        homeId?: string;
      };
      // Note: free-tier filtering is NOT applied here because state.set uses
      // slug keys (room/accessory), not HomeKit UUIDs. The Swift setState()
      // resolves slug keys internally. Limit enforcement happens at the
      // characteristic.set level for individual accessory control.
      console.log('[state.set] state:', JSON.stringify(state), 'homeId:', homeId);
      // Helper accessories are serviced by the engine; the native side resolves
      // keys against HomeKit and has never heard of them, so a write to one
      // arriving here used to vanish — while `_settable` advertised it. Peel
      // them off, then let native have the rest.
      const { applyVirtualStateWrites } = await import('./virtual-accessories');
      // Named for native first: that refuses what it cannot read (a garage
      // door asked for in anything but words) before any of it is carried out.
      const virtualWrites = applyVirtualStateWrites(nativeStateTree(state), homeId);
      const hasHomeKitWork = Object.keys(virtualWrites.remaining).length > 0;
      const result = hasHomeKitWork
        ? await HomeKit.setState(virtualWrites.remaining, homeId)
        : { ok: 0, failed: [] as string[], changes: [] as Array<{ accessoryId: string; characteristicType: string; value: unknown }> };
      console.log('[state.set] result:', JSON.stringify(result));
      const changes = [...(result.changes ?? []), ...virtualWrites.changes];
      // As for characteristic.set: HomeKit stays silent about writes we made
      // ourselves. This is the path REST, MCP and Home Assistant all take, so
      // without it a device changed by an assistant or a script never triggered
      // a Homecast automation. Native resolves the slug keys and expands
      // service groups to their members, so these are ready to feed straight in.
      announceRelayWrite(
        changes.map((c) => ({ ...c, homeId })),
        'client',
      );
      return {
        ...result,
        ok: (result.ok ?? 0) + virtualWrites.changes.length,
        failed: [...(result.failed ?? []), ...virtualWrites.failed],
        changes,
      };
    }

    case 'observe.start':
      return await HomeKit.startObserving();

    case 'observe.stop':
      return await HomeKit.stopObserving();

    case 'observe.reset':
      return await HomeKit.resetObservationTimeout();

    case 'ping':
      return { pong: true, timestamp: Date.now() };

    /**
     * Reload the relay's web bundle.
     *
     * In cloud mode the relay runs JavaScript fetched from homecast.cloud at
     * startup and never refetches it, so a deployed relay-side fix stays
     * inert until someone physically restarts the Mac app. For a managed
     * relay the operator doesn't have hands on, that makes "deployed" and
     * "live" different states with no way to reconcile them remotely.
     *
     * Deliberately JS-only: no Swift change, so it needs no App Store
     * release. The reload is deferred a moment so this response reaches the
     * server before the WebSocket goes down with the page — otherwise every
     * reload looks like a failed request.
     */
    case 'app.reload': {
      const { delayMs } = payload as { delayMs?: number };
      const wait = Math.min(Math.max(delayMs ?? 500, 100), 10_000);
      setTimeout(() => {
        try {
          window.location.reload();
        } catch (e) {
          console.error('[Relay] Reload failed', e);
        }
      }, wait);
      return { reloading: true, inMs: wait };
    }

    case 'debug.getActivity': {
      // Remote read of the relay's own activity buffer. The stream is
      // in-process by design, which makes it invisible from the outside — this
      // is the seam that lets it be inspected without the relay having to push
      // anything, and without the panel being open.
      const { limit, before, lane, faultsOnly } = payload as {
        limit?: number; before?: number; faultsOnly?: boolean;
        lane?: 'socket' | 'bridge' | 'homekit' | 'automation' | 'cloud';
      };
      const { getActivityDump } = await import('../server/local-activity');
      return getActivityDump({ limit, before, lane, faultsOnly });
    }

    case 'relay.probe': {
      const { homeId } = payload as { homeId: string };
      return await runRelayProbe(homeId);
    }

    // Cameras. Reads only — nothing here changes HomeKit state, so none of
    // it goes through the relay-write fan-out. Errors carry the Swift codes
    // (CAMERA_BUSY, SCREEN_RECORDING_DENIED, …) straight through.
    case 'camera.capabilities':
      // Native support alone is insufficient: an older web relay adapter
      // discards viewer ids. The cloud requires BOTH halves before acquiring.
      return { ...await HomeKit.cameraCapabilities(), liveViewerRouting: true };

    case 'camera.requestScreenRecording':
      return await HomeKit.cameraRequestScreenRecording();

    case 'camera.snapshot': {
      const { accessoryId, maxWidth, maxAgeSec, allowStaleOnError } = payload as { accessoryId: string; maxWidth?: number; maxAgeSec?: number; allowStaleOnError?: boolean };
      if (!accessoryId) throw Object.assign(new Error('accessoryId required'), { code: ErrorCode.INVALID_REQUEST });
      if (!isAccessoryAllowed(accessoryId)) throw Object.assign(new Error('Accessory not in plan'), { code: ErrorCode.PERMISSION_DENIED });
      return await HomeKit.cameraSnapshot(accessoryId, { maxWidth, maxAgeSec, allowStaleOnError: allowStaleOnError === true });
    }

    case 'camera.live.start': {
      const { accessoryId, fps, maxWidth, quality, viewerId, viewerInstance } = payload as { accessoryId: string; fps?: number; maxWidth?: number; quality?: number; viewerId?: string; viewerInstance?: string };
      if (!accessoryId) throw Object.assign(new Error('accessoryId required'), { code: ErrorCode.INVALID_REQUEST });
      if (!isAccessoryAllowed(accessoryId)) throw Object.assign(new Error('Accessory not in plan'), { code: ErrorCode.PERMISSION_DENIED });
      return await HomeKit.cameraLiveStart(accessoryId, { fps, maxWidth, quality, viewerId, viewerInstance });
    }

    case 'camera.live.keepalive': {
      const { accessoryId, viewerId } = payload as { accessoryId: string; viewerId?: string };
      return await HomeKit.cameraLiveKeepalive(accessoryId, viewerId);
    }

    case 'camera.live.stop': {
      const { accessoryId, viewerId } = payload as { accessoryId?: string; viewerId?: string };
      return await HomeKit.cameraLiveStop(accessoryId, viewerId);
    }

    default:
      throw Object.assign(new Error(`Unknown action: ${action}`), { code: ErrorCode.UNKNOWN_ACTION });
  }
}
