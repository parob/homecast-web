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
  /**
   * The accessory's own word on whether it is moving, when it has one.
   *
   * Believed only as it arrives, never as it is found. An Eve MotionBlinds
   * halted with `hold_position` goes on reporting "closing" for as long as it
   * stands there — County Hall's Living Room blind, 2026-12-10, minutes after
   * it stopped — so a stored value saying "moving" says nothing about now.
   */
  activity?: { type: string; isMoving: (value: number) => boolean };
  /** A write that stops it where it stands, wherever it was going. */
  halt?: string;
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
    halt: 'hold_position',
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
  // A garage door says itself whether it is opening or closing; what this adds
  // is the moment between being told and starting to.
  target_door_state: {
    current: 'current_door_state',
    tolerance: 0,
    maxMs: 90_000,
  },
  // An alarm told to arm counts down an exit delay before it does, and one
  // that will not arm (a door left open) never does. Its target goes on
  // holding the order either way, so the target alone says nothing about now.
  security_system_target_state: {
    current: 'security_system_current_state',
    tolerance: 0,
    maxMs: 90_000,
  },
};

/** Every characteristic the pairs above read: targets, readings and activity. */
export const TRANSIT_CHARACTERISTICS: ReadonlySet<string> = new Set(
  Object.entries(TRANSIT_PAIRS).flatMap(([target, pair]) => [
    target, pair.current, ...(pair.activity ? [pair.activity.type] : []), ...(pair.halt ? [pair.halt] : []),
  ]),
);

/**
 * How long after an accessory says it has stopped, with nothing further from
 * it, before the move is taken to be over.
 *
 * Not at once: plenty of bridges republish Stopped between position reports
 * for the whole journey, and ending the move on the first one would have a
 * tile drop out of "on its way" and back again every second. A blind that has
 * really stopped — settled short, or halted by hand — says nothing more.
 */
export const SETTLE_MS = 3000;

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
  /**
   * What the accessory has said about moving since this move began — HomeKit's
   * position_state for a blind — or null when it has said nothing. The one
   * account of direction worth having: see `TransitPair.activity`.
   */
  activity: number | null;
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
    // One limit, started or not. A shorter one for a move that has not been
    // seen to start looked right and was wrong for a blind that reports
    // nothing on the way: it was called off with the blind half-way down.
    timer: arm(key, accessoryId, pair.maxMs),
    settle: null,
    lastCurrent: transit.from,
  });
  emit(accessoryId);
}

/** Record what has been seen of the move. A new object only when something changed. */
function update(key: string, accessoryId: string, change: Partial<Pick<Transit, 'started' | 'activity'>>): void {
  const entry = entries.get(key);
  if (!entry) return;
  const next = { ...entry.transit, ...change };
  if (next.started === entry.transit.started && next.activity === entry.transit.activity) return;
  // A new object: subscribers compare snapshots by identity.
  entry.transit = next;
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
  localCommand = false,
): void {
  const asTarget = TRANSIT_PAIRS[characteristicType];
  if (asTarget) {
    const target = num(value);
    if (target === null) return;
    const key = keyOf(accessoryId, characteristicType);
    const existing = entries.get(key)?.transit ?? null;
    const current = num(read(asTarget.current));

    // A stopped blind can keep announcing its previous destination. A real
    // local repeat has intent. An external move can still start from fresh
    // activity below, even if the destination has not changed.
    if (!localCommand && !existing && asTarget.halt && lastEnds.get(key)?.reason === 'stopped'
      && num(read(characteristicType)) === target) return;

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

    // Turned round mid-journey: it is already moving, there is no start to
    // wait for. Known from the move being replaced — not from the stored
    // activity, which may be left over from a journey that ended long ago.
    const turned = !!existing?.started && existing.activity !== null && !!asTarget.activity?.isMoving(existing.activity);
    begin(key, accessoryId, {
      targetType: characteristicType,
      target,
      from: current,
      previousTarget: num(read(characteristicType)),
      startedAt: Date.now(),
      started: turned,
      // Which way it was going says nothing about which way it will go.
      activity: null,
    }, asTarget);
    return;
  }

  for (const [targetType, pair] of Object.entries(TRANSIT_PAIRS)) {
    const key = keyOf(accessoryId, targetType);
    const entry = entries.get(key);

    if (pair.halt === characteristicType) {
      // Told to stop where it stands, by this screen or any other. Nothing the
      // accessory says afterwards is needed to know the move is over — and an
      // Eve says nothing afterwards at all.
      if (entry && num(value) === 1) finish(key, accessoryId, 'stopped');
      continue;
    }

    if (pair.activity?.type === characteristicType) {
      const activity = num(value);
      if (activity === null) continue;
      const moving = pair.activity.isMoving(activity);
      if (!entry) {
        // It has just said it is moving and nobody here asked: Apple Home, a
        // remote, a scene run through the relay. A change is what counts — the
        // same value said again is the stored one, and that is not news.
        const target = num(read(targetType));
        if (moving && activity !== num(read(characteristicType)) && target !== null) {
          begin(key, accessoryId, {
            targetType,
            target,
            from: num(read(pair.current)),
            previousTarget: null,
            startedAt: Date.now(),
            started: true,
            activity,
          }, pair);
        }
        continue;
      }
      if (moving) {
        cancelSettle(entry);
        update(key, accessoryId, { started: true, activity });
      } else {
        update(key, accessoryId, { activity });
        // Stopped having started: settled short, halted by hand — or a bridge
        // that says Stopped between reports. Silence tells them apart.
        // Stopped without having started says nothing: that is how it was.
        if (entry.transit.started && !entry.settle) {
          entry.settle = setTimeout(() => finish(key, accessoryId, 'stopped'), SETTLE_MS);
        }
      }
      continue;
    }

    if (!entry || pair.current !== characteristicType) continue;
    const current = num(value);
    if (current === null) continue;
    if (same(current, entry.transit.target, pair.tolerance)) { finish(key, accessoryId, 'arrived'); continue; }
    // A new reading is the accessory still going, whatever it last said.
    if (current !== entry.lastCurrent) cancelSettle(entry);
    entry.lastCurrent = current;
    if (entry.transit.from === null || !same(current, entry.transit.from, pair.tolerance)) {
      update(key, accessoryId, { started: true });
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
