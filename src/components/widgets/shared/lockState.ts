import type { HomeKitAccessory } from '@/lib/graphql/types';
import { getTransit } from '@/lib/transit';
import { getCharacteristic } from '../types';

/**
 * Everything there is to say about a lock right now, worked out once for every
 * surface that shows it — its tile, its open panel, a scene's sheet and card.
 *
 * "Locking…" used to be a flag inside the lock's widget, and a tile and its
 * open panel are two of those: the panel you slid said "Locking…" while the
 * tile behind it went on saying "Unlocked", and a lock told to lock by a scene
 * said nothing anywhere. The change in flight now comes from the one shared
 * account (lib/transit), so it is the same answer whoever asked.
 */
export interface LockState {
  locked: boolean;
  /** The bolt did not make it. A state of its own, never a change in progress. */
  jammed: boolean;
  /** What it has been asked to do and has not yet done. */
  changing: 'locking' | 'unlocking' | null;
}

/**
 * HomeKit: 0 unsecured, 1 secured, 2 jammed, 3 unknown. Some bridges send
 * booleans, or either as a string, where true is locked.
 */
export function normalizeLockState(value: unknown): number {
  if (typeof value === 'number') return value;
  if (value === true || value === 'true' || value === 1 || value === '1') return 1;
  if (value === false || value === 'false' || value === 0 || value === '0') return 0;
  return 3;
}

/**
 * A lock's state from the accessory itself.
 *
 * Reads the change in flight from the registry, so a caller needs only the
 * accessory — and must re-render when the registry changes (`useTransit` for
 * one accessory, `useTransitsVersion` for a surface that draws many).
 */
export function lockStateOf(accessory: HomeKitAccessory): LockState {
  const current = normalizeLockState(getCharacteristic(accessory, 'lock_current_state')?.value ?? 3);
  const locked = current === 1;
  const jammed = current === 2;
  const transit = getTransit(accessory.id, 'lock_target_state');
  // Asked to be what it already is — the report that ends the change has not
  // been heard by the registry yet (a full refresh does not pass through it).
  const wantsLocked = transit ? transit.target === 1 : locked;
  return {
    locked,
    jammed,
    changing: !transit || jammed || wantsLocked === locked ? null : wantsLocked ? 'locking' : 'unlocking',
  };
}

/** A lock in one phrase: "Locked", "Unlocked", "Locking…", "Unlocking…", "Jammed". */
export function lockText(state: LockState): string {
  if (state.jammed) return 'Jammed';
  if (state.changing) return state.changing === 'locking' ? 'Locking…' : 'Unlocking…';
  return state.locked ? 'Locked' : 'Unlocked';
}
