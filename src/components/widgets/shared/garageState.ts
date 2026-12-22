import type { HomeKitAccessory } from '@/lib/graphql/types';
import { getTransit } from '@/lib/transit';
import { getCharacteristic } from '../types';
import { coveringState } from './coveringStatus';

/**
 * What a garage door is doing, and how to ask it for something else.
 *
 * HomeKit gives a garage door states, not a position: current_door_state is
 * 0 open, 1 closed, 2 opening, 3 closing, 4 stopped, and target_door_state is
 * 0 open, 1 closed. This used to read a blind's current_position, which a
 * garage door does not have, and count the missing number as 0: every garage
 * door said "Closed", open or not.
 *
 * A few accessories do sit in this tile with a real position. They keep it,
 * and only where there is no door state to go by.
 */
export type GarageDoorState = 'open' | 'closed' | 'opening' | 'closing' | 'stopped' | 'unknown';

export interface GarageState {
  state: GarageDoorState;
  /** How far open, 0 to 100, for a door that says so. */
  openness: number | null;
  /** The writes that open and close it. Null when it can only be read. */
  control: { type: 'target_door_state' | 'target_position'; open: number; close: number } | null;
}

const DOOR_STATES: Record<number, GarageDoorState> = {
  0: 'open', 1: 'closed', 2: 'opening', 3: 'closing', 4: 'stopped',
};

/** A reading as a number; null for one that is absent or empty, never 0. */
function reading(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Reads the move in flight from the registry, so re-render on it: `useTransit`. */
export function garageStateOf(accessory: HomeKitAccessory): GarageState {
  const doorChar = getCharacteristic(accessory, 'current_door_state');
  const positionChar = getCharacteristic(accessory, 'current_position');
  const position = reading(positionChar?.value);

  const control: GarageState['control'] = getCharacteristic(accessory, 'target_door_state')?.isWritable
    ? { type: 'target_door_state', open: 0, close: 1 }
    : getCharacteristic(accessory, 'target_position')?.isWritable
      ? { type: 'target_position', open: 100, close: 0 }
      : null;

  if (!doorChar && position !== null) {
    const transit = getTransit(accessory.id, 'target_position');
    const motion = coveringState({
      openness: position,
      target: reading(getCharacteristic(accessory, 'target_position')?.value) ?? position,
      usesStandardLogic: true,
      transit,
    });
    const state = motion.moving ? (motion.opening ? 'opening' : 'closing') : position <= 0 ? 'closed' : 'open';
    return { state, openness: position, control };
  }

  const now = reading(doorChar?.value);
  const state = (now === null ? undefined : DOOR_STATES[now]) ?? 'unknown';
  // Asked to go the other way and not yet seen to start. Once it has started,
  // its own word is better: "stopped" part-way is not still on its way.
  const transit = getTransit(accessory.id, 'target_door_state');
  if (transit && !transit.started && (state === 'open' || state === 'closed' || state === 'stopped')) {
    const wanted = transit.target === 0 ? 'open' : 'closed';
    if (wanted !== state) return { state: wanted === 'open' ? 'opening' : 'closing', openness: null, control };
  }
  return { state, openness: null, control };
}

/** The state in words. */
export const GARAGE_WORDS: Record<GarageDoorState, string> = {
  open: 'Open', closed: 'Closed', opening: 'Opening', closing: 'Closing', stopped: 'Stopped', unknown: 'Unknown',
};
