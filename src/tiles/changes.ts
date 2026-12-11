/**
 * When each state in a home last changed.
 *
 * HomeKit says what an accessory reads now, not since when. A tile that says
 * "open 12 min" needs the second, so the seam keeps it: each time a home is
 * turned into a snapshot, the states in it are compared with the last time,
 * and one that differs is stamped with now.
 *
 * Only states are kept (on, open, locked, a mode), not amounts: a temperature
 * changes all day and "since" means nothing for it. What was already so when
 * this device first looked has no time, and a tile must do without one. The
 * relay looks every half minute, all day, so the pictures it hands Apple Home
 * have the times; a phone knows only what changed while it was looking. Kept
 * in the browser's storage so a reload does not forget.
 */
import type { HomeSnapshot } from '@/tile-engine';

type Seen = Record<string, { v: string | boolean; t?: number }>;

const KEY = 'homecast-tile-changes:';
/** A home's worth of states is small; this is a guard against one that is not. */
const MOST = 4000;
const memory = new Map<string, Seen>();

function load(home: string): Seen {
  const held = memory.get(home);
  if (held) return held;
  let seen: Seen = {};
  try {
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY + home) : null;
    if (stored) seen = JSON.parse(stored) as Seen;
  } catch {
    seen = {};
  }
  memory.set(home, seen);
  return seen;
}

function save(home: string, seen: Seen): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY + home, JSON.stringify(seen));
  } catch {
    // Storage that is full or refused only costs the times across a reload.
  }
}

/**
 * Stamp a snapshot's accessories with when their states last changed, and
 * remember what was seen. `home` is whatever names the home on this device.
 */
export function withChanges(home: string, snapshot: HomeSnapshot, now: number = Date.now()): HomeSnapshot {
  if (!home) return snapshot;
  const seen = load(home.toUpperCase());
  let dirty = false;
  const live = new Set<string>();
  const accessories = snapshot.accessories.map((accessory) => {
    const changed: Record<string, number> = {};
    for (const [name, value] of Object.entries(accessory.readings)) {
      if (typeof value !== 'boolean' && typeof value !== 'string') continue;
      const key = `${accessory.id}|${name}`;
      live.add(key);
      const was = seen[key];
      if (!was) {
        // First sight: it is so, and nobody here knows since when.
        seen[key] = { v: value };
        dirty = true;
      } else if (was.v !== value) {
        seen[key] = { v: value, t: now };
        dirty = true;
      }
      const at = seen[key].t;
      if (at !== undefined) changed[name] = at;
    }
    return Object.keys(changed).length ? { ...accessory, changed } : accessory;
  });
  const keys = Object.keys(seen);
  if (keys.length > MOST) {
    for (const key of keys) if (!live.has(key)) delete seen[key];
    dirty = true;
  }
  if (dirty) save(home.toUpperCase(), seen);
  return { ...snapshot, accessories };
}

/** Forget what was seen. For tests. */
export function forgetChanges(): void {
  memory.clear();
}
