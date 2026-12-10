/**
 * What an Apple Home scene sets, and whether the home is already there.
 *
 * Pure: no React, no Apollo, no network. Everything here is a function of a
 * scene and the accessory list, the same contract `actions/catalog.ts` keeps,
 * and for the same reason — it is what lets a tile say "On" without a fetch and
 * lets all of it be unit-tested.
 *
 * Apple Home never tells us a scene is "on". There is no such fact in HomeKit:
 * a scene is a list of writes. What it does show, and what this reproduces, is
 * a scene lit while every accessory it names is at the value it names.
 *
 * "At the value" means the accessory is there, not that it has been told to go.
 * A blind's `target_position` changes the instant a scene is pressed and the
 * blind takes half a minute to follow; matching the target lit the scene before
 * anything had moved. Where an accessory has a separate reading of where it is
 * (lib/transit's pairs), that reading is what is matched, and an accessory on
 * its way there is `arriving` — the one thing here read from outside the
 * arguments, from the shared account of moves in flight.
 */

import type { HomeKitAccessory, HomeKitScene, AutomationAction } from '@/lib/graphql/types';
import { getCharacteristic, getPrimaryServiceType, parseCharacteristicValue, getAccessoryDisplayName } from '@/components/widgets/types';
import { standardLogicOf, toOpenness } from '@/components/widgets/shared/coveringStatus';
import { TRANSIT_PAIRS, getTransit } from '@/lib/transit';
import {
  describeValue, findAccessoryById, getWritableCharacteristics, type WritableChar,
} from '@/components/automations/characteristics';
import { charLabel } from '@/components/automations/format';
import { canonicalCharacteristic } from '@/lib/characteristic-aliases';
import { NEUTRAL_SCENE_STYLE, type SceneStyle } from '@/lib/scene-style';
import type { HomeActionWrite } from '@/components/actions/catalog';

export interface SceneActionData {
  accessoryId: string;
  characteristicType: string;
  targetValue: unknown;
  /**
   * The accessory's name as the relay sent it with the action. The only thing
   * to show when the id does not resolve against the accessory list — the two
   * are separate responses and have disagreed on id space before. Never sent
   * back.
   */
  accessoryName?: string;
}

/** Cloud GraphQL serialises actions as a JSON string; Community returns the raw array. */
export function parseSceneActions(scene: HomeKitScene | null | undefined): SceneActionData[] {
  if (!scene?.actions) return [];
  let raw: unknown = scene.actions;
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw); } catch { return []; }
  }
  if (!Array.isArray(raw)) return [];
  return (raw as AutomationAction[])
    .filter(a => a && typeof a.accessoryId === 'string' && typeof a.characteristicType === 'string')
    .map(a => ({
      accessoryId: a.accessoryId,
      characteristicType: a.characteristicType,
      targetValue: parseCharacteristicValue(a.targetValue),
      accessoryName: a.accessoryName || undefined,
    }));
}

/**
 * Do we hold the whole scene?
 *
 * An older relay sends a count and no actions; a scene can also arrive with
 * fewer actions than it counts. Either way anything said about "what this scene
 * sets" would be about part of it, so every claim below is gated on this —
 * the same guard `inferSceneRoom` applies before calling a scene room-local.
 */
export function sceneActionsComplete(scene: HomeKitScene | null | undefined): boolean {
  const actions = parseSceneActions(scene);
  return actions.length > 0 && actions.length >= (scene?.actionCount ?? 0);
}

/** The accessory's own characteristic for an action, whichever name it reports it under. */
function charFor(accessory: HomeKitAccessory | undefined, characteristicType: string): WritableChar | undefined {
  if (!accessory) return undefined;
  const wanted = canonicalCharacteristic(characteristicType);
  return getWritableCharacteristics(accessory)
    .find(c => c.type === characteristicType || canonicalCharacteristic(c.type) === wanted);
}

const asBoolean = (value: unknown): boolean | null => {
  if (value === true || value === 1 || value === '1' || value === 'true') return true;
  if (value === false || value === 0 || value === '0' || value === 'false') return false;
  return null;
};

/**
 * Is the accessory at the value the scene asks for?
 *
 * `null` means it cannot be told — no reading at all — which is not the same
 * as "no". A ranged value gets a small tolerance: a bulb asked for 20% reports
 * 19 or 21 often enough, a hue of 30 comes back 30.1, and a scene that never
 * quite lit because of rounding would be worse than no state at all. One
 * percent of the range, never less than a step.
 */
export function valuesMatch(target: unknown, current: unknown, char?: WritableChar): boolean | null {
  if (current === null || current === undefined) return null;
  if (target === null || target === undefined) return null;
  if (char?.kind === 'boolean' || typeof target === 'boolean' || typeof current === 'boolean') {
    const a = asBoolean(target);
    const b = asBoolean(current);
    return a === null || b === null ? null : a === b;
  }
  const a = Number(target);
  const b = Number(current);
  if (Number.isNaN(a) || Number.isNaN(b)) return String(target) === String(current);
  if (char?.kind === 'enum') return a === b;
  const span = (char?.max ?? 100) - (char?.min ?? 0);
  const tolerance = Math.max(char?.step ?? 0, span > 0 ? span / 100 : 0, 0.5);
  return Math.abs(a - b) <= tolerance;
}

export interface SceneTarget {
  accessoryId: string;
  /** Absent when the action names an accessory the list does not hold. */
  accessory?: HomeKitAccessory;
  name: string;
  roomName?: string | null;
  characteristicType: string;
  /** "Brightness", "Power". */
  label: string;
  targetValue: unknown;
  /** "20%", "Off", "Closed". */
  targetText: string;
  /** Already at the scene's value. `null` when it cannot be told. */
  matches: boolean | null;
  /** Told to go to the scene's value and on its way: a blind closing, a door locking. */
  arriving: boolean;
}

/**
 * Where an accessory stands against one of the scene's writes.
 *
 * For most characteristics the value written is the value read back. For one
 * with a separate reading of where the accessory is — a blind's position, a
 * lock's bolt — that reading decides `matches`, and holding the scene's value
 * as a target without being there yet is `arriving`.
 */
function standing(
  accessory: HomeKitAccessory | undefined,
  char: WritableChar | undefined,
  targetValue: unknown,
): { matches: boolean | null; arriving: boolean } {
  const told = valuesMatch(targetValue, char?.currentValue, char);
  const pair = char ? TRANSIT_PAIRS[canonicalCharacteristic(char.type)] ?? TRANSIT_PAIRS[char.type] : undefined;
  const reading = accessory && pair ? getCharacteristic(accessory, pair.current)?.value : undefined;
  if (!accessory || !pair || reading === null || reading === undefined) return { matches: told, arriving: false };

  const matches = valuesMatch(targetValue, reading, char);
  const activity = pair.activity ? getCharacteristic(accessory, pair.activity.type)?.value : undefined;
  const moving = getTransit(accessory.id, char!.type) !== null
    || (pair.activity !== undefined && activity !== null && activity !== undefined && pair.activity.isMoving(Number(activity)));
  return { matches, arriving: matches === false && told === true && moving };
}

/**
 * What a scene sets a blind to, in the blind's own words. HomeKit's 0–100
 * means openness on some blinds and coverage on others, so "100" alone is
 * "Open" for one and "Closed" for the next; the tile already undoes that, and
 * the scene's line about the same blind has to agree with it.
 */
function coveringTargetText(accessory: HomeKitAccessory, targetValue: unknown): string | null {
  const raw = Number(targetValue);
  if (targetValue === null || targetValue === undefined || Number.isNaN(raw)) return null;
  const openness = toOpenness(raw, standardLogicOf(accessory));
  if (openness >= 100) return 'Open';
  if (openness <= 0) return 'Closed';
  return `${Math.round(100 - openness)}% closed`;
}

/** One row per write the scene makes, resolved against the home as it is now. */
export function sceneTargets(scene: HomeKitScene | null | undefined, accessories: HomeKitAccessory[]): SceneTarget[] {
  return parseSceneActions(scene).map(action => {
    // Loose match: hc_ids arrive uppercase while plenty of stored references
    // are lowercase, and a UUID is case-insensitive.
    const accessory = findAccessoryById(accessories, action.accessoryId);
    const char = charFor(accessory, action.characteristicType);
    const reachable = accessory ? accessory.isReachable !== false : false;
    const { matches, arriving } = standing(accessory, char, action.targetValue);
    const coveringText = accessory && getPrimaryServiceType(accessory) === 'window_covering'
      && canonicalCharacteristic(action.characteristicType) === 'target_position'
      ? coveringTargetText(accessory, action.targetValue) : null;
    return {
      accessoryId: action.accessoryId,
      accessory,
      name: accessory ? getAccessoryDisplayName(accessory) : action.accessoryName ?? 'Unknown accessory',
      roomName: accessory?.roomName,
      characteristicType: action.characteristicType,
      label: char?.label ?? charLabel(action.characteristicType),
      targetValue: action.targetValue,
      targetText: coveringText ?? describeValue(char, action.targetValue, action.characteristicType),
      // An accessory that cannot answer is not "already there", whatever value
      // the cache last held for it.
      matches: reachable ? matches : null,
      arriving: reachable && arriving,
    };
  });
}

export interface SceneMatch {
  /** Writes the scene makes. */
  total: number;
  /** Of those, how many are already at their value. */
  matching: number;
  /** Whether anything can be said at all. False ⇒ draw no state. */
  known: boolean;
  /** Every write already holds: the scene is "on". */
  active: boolean;
  /**
   * Every write holds or is on its way to holding, and at least one is still on
   * its way: the scene has been asked for and the home is getting there.
   */
  arriving: boolean;
}

export function sceneMatch(scene: HomeKitScene | null | undefined, accessories: HomeKitAccessory[]): SceneMatch {
  const targets = sceneTargets(scene, accessories);
  const known = sceneActionsComplete(scene) && targets.every(t => !!t.accessory);
  const matching = targets.filter(t => t.matches === true).length;
  const arriving = targets.filter(t => t.arriving).length;
  return {
    total: targets.length,
    matching,
    known,
    active: known && targets.length > 0 && matching === targets.length,
    arriving: known && arriving > 0 && matching + arriving === targets.length,
  };
}

/** Singular and plural for the kinds a scene summary names. */
const KIND_NOUNS: Record<string, [string, string]> = {
  lightbulb: ['light', 'lights'],
  window_covering: ['blind', 'blinds'],
  lock: ['lock', 'locks'],
  fan: ['fan', 'fans'],
  switch: ['switch', 'switches'],
  outlet: ['outlet', 'outlets'],
  thermostat: ['thermostat', 'thermostats'],
  heater_cooler: ['thermostat', 'thermostats'],
  security_system: ['alarm', 'alarms'],
  garage_door: ['garage door', 'garage doors'],
  speaker: ['speaker', 'speakers'],
  smart_speaker: ['speaker', 'speakers'],
  air_purifier: ['purifier', 'purifiers'],
};

const plural = (n: number, [one, many]: [string, string]) => `${n} ${n === 1 ? one : many}`;

/** The distinct accessories a scene touches, grouped by what they are. */
function accessoryKinds(scene: HomeKitScene | null | undefined, accessories: HomeKitAccessory[]) {
  const seen = new Map<string, HomeKitAccessory | undefined>();
  for (const action of parseSceneActions(scene)) {
    const key = action.accessoryId.toLowerCase();
    if (!seen.has(key)) seen.set(key, findAccessoryById(accessories, action.accessoryId));
  }
  const kinds = new Map<string, number>();
  for (const accessory of seen.values()) {
    const type = accessory ? getPrimaryServiceType(accessory) : null;
    const kind = type && KIND_NOUNS[type] ? type : 'other';
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  }
  return { count: seen.size, kinds };
}

/**
 * One short line saying what a scene sets: "3 lights, 1 blind".
 *
 * Two kinds at most. A tile's subtitle is one line about 150px wide, and past
 * two the list stops being a description and becomes an inventory — "6
 * accessories" says as much in a third of the space. Falls back to the count
 * the relay always sends when the actions themselves are not held.
 */
export function sceneSummary(scene: HomeKitScene | null | undefined, accessories: HomeKitAccessory[]): string {
  if (!scene) return '';
  if (!sceneActionsComplete(scene)) {
    const n = scene.actionCount ?? 0;
    return n > 0 ? `${n} action${n === 1 ? '' : 's'}` : '';
  }
  const { count, kinds } = accessoryKinds(scene, accessories);
  if (kinds.size <= 2 && !kinds.has('other')) {
    return [...kinds.entries()]
      .sort((a, b) => b[1] - a[1])
      // Two types can share a noun (thermostat and heater_cooler); merged by
      // the time they are printed because the key is the noun's own type.
      .map(([type, n]) => plural(n, KIND_NOUNS[type]))
      .join(', ');
  }
  return plural(count, ['accessory', 'accessories']);
}

/**
 * The icon and colour a scene gets before anyone has picked.
 *
 * Decided from structure only — the built-in type Apple Home assigns, and what
 * kind of accessory the scene controls. Never from the scene's name: a name is
 * what a person typed, in whatever language, and guessing a moon from the word
 * "night" is the kind of word matching this codebase does not do.
 */
export function defaultSceneStyle(scene: HomeKitScene | null | undefined, accessories: HomeKitAccessory[]): SceneStyle {
  switch (scene?.actionSetType) {
    case 'HMActionSetTypeWakeUp': return { icon: 'sunrise', color: 'amber' };
    case 'HMActionSetTypeSleep': return { icon: 'moon', color: 'indigo' };
    case 'HMActionSetTypeHomeArrival': return { icon: 'home', color: 'green' };
    case 'HMActionSetTypeHomeDeparture': return { icon: 'leave', color: 'blue' };
  }
  if (!sceneActionsComplete(scene)) return NEUTRAL_SCENE_STYLE;
  const { kinds } = accessoryKinds(scene, accessories);
  if (kinds.size === 1) {
    if (kinds.has('lightbulb')) return { icon: 'lightbulb', color: 'yellow' };
    if (kinds.has('window_covering')) return { icon: 'blinds', color: 'violet' };
    if (kinds.has('lock')) return { icon: 'lock', color: 'zinc' };
  }
  return NEUTRAL_SCENE_STYLE;
}

const POWER_TYPES = ['on', 'power_state', 'active'];

/**
 * Whether an Apple Home scene can hold this accessory at all.
 *
 * A scene is saved in Apple Home, as writes to Apple Home characteristics. A
 * virtual accessory is Homecast's own — it has no characteristic there to write
 * to — so offering one in the editor, or sweeping one up in a snapshot, builds
 * a scene the relay can only refuse. Read from the flag the accessory carries,
 * never from its name or type.
 */
export function canJoinScene(accessory: HomeKitAccessory): boolean {
  return !(accessory as { isVirtual?: boolean }).isVirtual;
}

/**
 * A starting point for a new scene: everything that is on right now.
 *
 * "From how the home is now" has to mean something small enough to be useful.
 * Every writable value of every accessory would be a scene of several hundred
 * writes, most of them restating things nobody cares about. What someone means
 * when they say "save this" is the set of things they switched on — so that,
 * with each one's brightness when it has one, and nothing that is off.
 */
export function snapshotActions(accessories: HomeKitAccessory[]): SceneActionData[] {
  const out: SceneActionData[] = [];
  for (const accessory of accessories) {
    if (accessory.isReachable === false || !canJoinScene(accessory)) continue;
    const chars = getWritableCharacteristics(accessory);
    const power = chars.find(c => POWER_TYPES.includes(c.type));
    if (!power || asBoolean(power.currentValue) !== true) continue;
    out.push({ accessoryId: accessory.id, characteristicType: power.type, targetValue: true });
    const brightness = chars.find(c => c.type === 'brightness');
    if (brightness && typeof brightness.currentValue === 'number') {
      out.push({ accessoryId: accessory.id, characteristicType: 'brightness', targetValue: brightness.currentValue });
    }
  }
  return out;
}

/**
 * The same actions, reset to what each accessory is doing now.
 *
 * "Use what is on now" inside the editor: set the room how you like it by
 * hand, then press once instead of copying each value across. An action whose
 * accessory has no reading keeps the value it had.
 */
export function withCurrentValues(actions: SceneActionData[], accessories: HomeKitAccessory[]): SceneActionData[] {
  return actions.map(action => {
    const char = charFor(findAccessoryById(accessories, action.accessoryId), action.characteristicType);
    const current = char?.currentValue;
    if (current === null || current === undefined) return action;
    return { ...action, targetValue: char?.kind === 'boolean' ? asBoolean(current) ?? current : current };
  });
}

/**
 * A scene's actions as direct writes, for Test.
 *
 * Test runs a scene that has not been saved — possibly one that does not exist
 * yet — so there is no scene id to execute. The writes go out the way a
 * Homecast scene's do, which also buys its failure reporting: which accessory
 * did not answer, and a retry for just that one.
 */
export function sceneWrites(actions: SceneActionData[], accessories: HomeKitAccessory[]): HomeActionWrite[] {
  const writes: HomeActionWrite[] = [];
  for (const action of actions) {
    const accessory = findAccessoryById(accessories, action.accessoryId);
    const char = charFor(accessory, action.characteristicType);
    if (!accessory || !char) continue;
    const value = action.targetValue;
    if (typeof value !== 'boolean' && typeof value !== 'number') continue;
    writes.push({
      accessoryId: accessory.id,
      characteristicType: canonicalCharacteristic(char.type),
      reportedCharacteristicType: char.type,
      value,
      previousValue: char.currentValue,
      reachable: accessory.isReachable !== false
        && char.currentValue !== undefined && char.currentValue !== null,
      name: getAccessoryDisplayName(accessory),
    });
  }
  return writes;
}
