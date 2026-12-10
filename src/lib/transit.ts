/**
 * What an accessory has been asked to become and is not yet.
 *
 * A blind told to close spends half a minute getting there, a lock a second or
 * two. For that time there are two true things to say about it — where it is
 * and where it is going — and every surface that shows the accessory has to say
 * the same two things: its tile, its open panel, a group tile it belongs to, a
 * scene's sheet, a scene's card.
 *
 * They did not, because each kept its own account. The blind's widget held the
 * command in component state, and a tile and its open panel are two instances
 * of that component: pressing Open in the panel wrote "Opening…" there while
 * the tile behind it said something else. The lock's widget did the same with
 * its own flag. The scene surfaces read the current position alone and never
 * knew anything was moving.
 *
 * So the account lives here, once, keyed by accessory rather than by whoever
 * drew it. It is fed from the single place every characteristic value passes on
 * its way into the cache (`updateAccessoryCharacteristicInCache`), which means
 * it hears a move whoever asked for it: this screen, a scene, another person,
 * Apple Home.
 *
 * It deliberately holds very little. Where the accessory is and where it is
 * heading are already in the cache; this remembers only what the cache cannot —
 * that a move was asked for, where the accessory stood at that moment, and
 * whether it has been seen to act on it.
 *
 * React-free, like `pending-writes.ts`, so it tests with fake timers alone.
 * The binding is `hooks/useTransit.ts`.
 */

/** A target characteristic, and the readings that say how it is going. */
interface TransitPair {
  /** Where the accessory is: reaches the target when the move is done. */
  current: string;
  /** The accessory's own word on whether it is moving, when it has one. */
  activity?: { type: string; isMoving: (value: number) => boolean };
  /** How far apart two readings may be and still be the same place. */
  tolerance: number;
  /** How long a move that has begun may plausibly still be under way. */
  maxMs: number;
}

/**
 * The moves worth following: a target that takes real time to reach, with a
 * separate reading of where the accessory is.
 *
 * A light is not here. It has no target apart from its state, and "is the write
 * still travelling" is `pending-writes.ts`'s question.
 */
export const TRANSIT_PAIRS: Record<string, TransitPair> = {
  target_position: {
    current: 'current_position',
    // HomeKit position_state: 0 decreasing, 1 increasing, 2 stopped.
    activity: { type: 'position_state', isMoving: (v) => v !== 2 },
    // Blinds settle a percent off their target, and a bridge with 5% steps
    // answers a write of 37 with 35. Neither is still travelling.
    tolerance: 1,
    maxMs: 90_000,
  },
  lock_target_state: {
    current: 'lock_current_state',
    tolerance: 0,
    maxMs: 30_000,
  },
};

/** Every characteristic the pairs above read: targets, readings and activity. */
export const TRANSIT_CHARACTERISTICS: ReadonlySet<string> = new Set(
  Object.entries(TRANSIT_PAIRS).flatMap(([target, pair]) => [target, pair.current, ...(pair.activity ? [pair.activity.type] : [])]),
);

/**
 * How long an accessory may sit on an order without acting on it.
 *
 * Past this it is not about to. The write itself has long since succeeded or
 * failed and said so; a tile still promising movement would be the only thing
 * left claiming otherwise.
 */
export const START_TIMEOUT_MS = 20_000;

/**
 * How long after an accessory says it has stopped, with nothing further from
 * it, before the move is taken to be over.
 *
 * Not at once: plenty of bridges republish Stopped between position reports
 * for the whole journey, and ending the move on the first one would have a
 * tile drop out of "on its way" and back again every second. A blind that has
 * really stopped — settled short, or halted by hand — says nothing more.
 */
export const SETTLE_MS = 4000;

export interface Transit {
  /** The characteristic that was set: `target_position`. */
  targetType: string;
  /** What it was set to, as the accessory counts it. */
  target: number;
  /** The reading when the move was asked for; null when there was none. */
  from: number | null;
  /** The target before this one, so putting it back reads as a withdrawal. */
  previousTarget: number | null;
  startedAt: number;
  /** The accessory has been seen acting on it. */
  started: boolean;
}

/**
 * Why a move stopped being followed.
 *
 * `withdrawn` is the one a surface may want to react to: the target was put
 * back before the accessory acted on it, which is what a rejected write looks
 * like from here.
 */
export type TransitEnd = 'arrived' | 'stopped' | 'withdrawn' | 'expired' | 'replaced';

interface Entry {
  transit: Transit;
  timer: ReturnType<typeof setTimeout>;
  /** Armed by a Stopped report; cancelled by any further sign of movement. */
  settle: ReturnType<typeof setTimeout> | null;
  /** The last reading heard, so a repeat is not mistaken for progress. */
  lastCurrent: number | null;
}

const entries = new Map<string, Entry>();
const lastEnds = new Map<string, { reason: TransitEnd; at: number }>();
const listeners = new Map<string, Set<() => void>>();
const allListeners = new Set<() => void>();
let version = 0;

// HomeKit ids are UUIDs and their case differs by source (see CLAUDE.md).
const accessoryOf = (accessoryId: string) => accessoryId.toLowerCase();
const keyOf = (accessoryId: string, targetType: string) => `${accessoryOf(accessoryId)}:${targetType}`;

/**
 * Every wire encoding of a reading as one number. The stack has sent booleans,
 * numbers and both as strings; a lock's target is `true` from one writer and
 * `1` from another.
 */
function num(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (value === true || value === 'true') return 1;
  if (value === false || value === 'false') return 0;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    // Cached values are JSON-encoded: "60", "true", "\"x\"".
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === 'boolean') return parsed ? 1 : 0;
      if (typeof parsed === 'number') return Number.isFinite(parsed) ? parsed : null;
    } catch { /* not JSON: fall through to a plain number */ }
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const same = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance;

function emit(accessoryId: string): void {
  version++;
  const set = listeners.get(accessoryOf(accessoryId));
  if (set) for (const listener of [...set]) listener();
  for (const listener of [...allListeners]) listener();
}

function arm(key: string, accessoryId: string, ms: number): ReturnType<typeof setTimeout> {
  return setTimeout(() => finish(key, accessoryId, 'expired'), ms);
}

function finish(key: string, accessoryId: string, reason: TransitEnd): void {
  const entry = entries.get(key);
  if (!entry) return;
  clearTimeout(entry.timer);
  if (entry.settle) clearTimeout(entry.settle);
  entries.delete(key);
  lastEnds.set(key, { reason, at: Date.now() });
  emit(accessoryId);
}

function cancelSettle(entry: Entry): void {
  if (entry.settle) { clearTimeout(entry.settle); entry.settle = null; }
}

function begin(key: string, accessoryId: string, transit: Transit, pair: TransitPair): void {
  const existing = entries.get(key);
  if (existing) {
    clearTimeout(existing.timer);
    cancelSettle(existing);
    lastEnds.set(key, { reason: 'replaced', at: Date.now() });
  }
  entries.set(key, {
    transit,
    timer: arm(key, accessoryId, transit.started ? pair.maxMs : START_TIMEOUT_MS),
    settle: null,
    lastCurrent: transit.from,
  });
  emit(accessoryId);
}

function markStarted(key: string, accessoryId: string, pair: TransitPair): void {
  const entry = entries.get(key);
  if (!entry || entry.transit.started) return;
  clearTimeout(entry.timer);
  // A new object: subscribers compare snapshots by identity.
  entry.transit = { ...entry.transit, started: true };
  entry.timer = arm(key, accessoryId, pair.maxMs);
  emit(accessoryId);
}

/**
 * Hear one characteristic value on its way into the cache.
 *
 * Call it BEFORE the value is applied: `read` must still answer with what the
 * accessory held a moment ago, because a move is measured from where the
 * accessory stood when it was asked.
 *
 * @param read  the accessory's value for another characteristic, or undefined
 *              when it has no such characteristic
 */
export function noteCharacteristic(
  accessoryId: string,
  characteristicType: string,
  value: unknown,
  read: (characteristicType: string) => unknown,
): void {
  const asTarget = TRANSIT_PAIRS[characteristicType];
  if (asTarget) {
    const target = num(value);
    if (target === null) return;
    const key = keyOf(accessoryId, characteristicType);
    const existing = entries.get(key)?.transit ?? null;
    const current = num(read(asTarget.current));

    // Already there: nothing to follow, and anything being followed is over.
    if (current !== null && same(current, target, asTarget.tolerance)) {
      if (existing) finish(key, accessoryId, existing.started ? 'arrived' : 'withdrawn');
      return;
    }
    // The same order, said again — an echo of our own write, a second report.
    if (existing && same(existing.target, target, asTarget.tolerance)) return;
    // Put back to what it was before the accessory acted on the new one. That
    // is a rejected write being reverted; it is not an order to go there.
    if (existing && !existing.started && existing.previousTarget !== null
      && same(existing.previousTarget, target, asTarget.tolerance)) {
      finish(key, accessoryId, 'withdrawn');
      return;
    }

    const activity = asTarget.activity ? num(read(asTarget.activity.type)) : null;
    begin(key, accessoryId, {
      targetType: characteristicType,
      target,
      from: current,
      previousTarget: num(read(characteristicType)),
      startedAt: Date.now(),
      // Retargeted mid-journey: it is already moving, there is no start to wait for.
      started: activity !== null && !!asTarget.activity?.isMoving(activity),
    }, asTarget);
    return;
  }

  for (const [targetType, pair] of Object.entries(TRANSIT_PAIRS)) {
    const key = keyOf(accessoryId, targetType);
    const entry = entries.get(key);
    if (!entry) continue;
    const transit = entry.transit;

    if (pair.current === characteristicType) {
      const current = num(value);
      if (current === null) continue;
      if (same(current, transit.target, pair.tolerance)) { finish(key, accessoryId, 'arrived'); continue; }
      // A new reading is the accessory still going, whatever it last said.
      if (current !== entry.lastCurrent) cancelSettle(entry);
      entry.lastCurrent = current;
      if (transit.from === null || !same(current, transit.from, pair.tolerance)) markStarted(key, accessoryId, pair);
    } else if (pair.activity?.type === characteristicType) {
      const activity = num(value);
      if (activity === null) continue;
      if (pair.activity.isMoving(activity)) {
        cancelSettle(entry);
        markStarted(key, accessoryId, pair);
      } else if (transit.started && !entry.settle) {
        // Stopped having started: settled short, halted by hand — or a bridge
        // that says Stopped between reports. Silence tells them apart.
        // Stopped without having started says nothing: that is how it was.
        entry.settle = setTimeout(() => finish(key, accessoryId, 'stopped'), SETTLE_MS);
      }
    }
  }
}

/** Stop following a move — the person halted it, say. No-op when there is none. */
export function endTransit(accessoryId: string, targetType: string, reason: TransitEnd = 'stopped'): void {
  finish(keyOf(accessoryId, targetType), accessoryId, reason);
}

/** The move this accessory is making, or null. Stable identity until it changes. */
export function getTransit(accessoryId: string, targetType: string): Transit | null {
  return entries.get(keyOf(accessoryId, targetType))?.transit ?? null;
}

/** How this accessory's last move ended. Stable identity until the next one ends. */
export function getLastTransitEnd(accessoryId: string, targetType: string): { reason: TransitEnd; at: number } | null {
  return lastEnds.get(keyOf(accessoryId, targetType)) ?? null;
}

/** Subscribe to one accessory's moves. Returns the unsubscribe. */
export function subscribeToTransit(accessoryId: string, listener: () => void): () => void {
  const id = accessoryOf(accessoryId);
  let set = listeners.get(id);
  if (!set) { set = new Set(); listeners.set(id, set); }
  set.add(listener);
  return () => {
    set!.delete(listener);
    if (set!.size === 0 && listeners.get(id) === set) listeners.delete(id);
  };
}

/** Subscribe to every move, for a surface that draws many accessories at once. */
export function subscribeToTransits(listener: () => void): () => void {
  allListeners.add(listener);
  return () => { allListeners.delete(listener); };
}

/** Changes whenever any move begins, starts or ends. */
export function getTransitsVersion(): number {
  return version;
}

/** Forget everything. Tests only — this is module state. */
export function __resetTransits(): void {
  for (const entry of entries.values()) {
    clearTimeout(entry.timer);
    if (entry.settle) clearTimeout(entry.settle);
  }
  entries.clear();
  lastEnds.clear();
  listeners.clear();
  allListeners.clear();
  version = 0;
}
