/**
 * What a summary part counts: the lights that are on, what is open, what is
 * unlocked, where there is motion, which batteries are low, what is not
 * responding.
 *
 * A summary names no accessories when it is made. It is worked out from the
 * home each time the tile is drawn, so a light added next month is counted
 * with no tile changed. Pure: the accessories are handed in.
 */

import type { HomeKitAccessory } from '@/native/homekit-bridge';
import type { TileSummaryOf } from './types';

/**
 * A characteristic's value as a value. The relay's own list carries numbers
 * and booleans; the list a dashboard holds carries them as JSON text ("true",
 * "20.5"), and read as text a light that is on drew as Off.
 */
export function readValue(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function valueOf(accessory: HomeKitAccessory, types: readonly string[], serviceType?: string): unknown {
  for (const service of accessory.services ?? []) {
    if (serviceType && service.serviceType?.toLowerCase() !== serviceType) continue;
    for (const characteristic of service.characteristics ?? []) {
      if (!types.includes(characteristic.characteristicType)) continue;
      if (characteristic.value === undefined || characteristic.value === null) continue;
      return readValue(characteristic.value);
    }
  }
  return undefined;
}

const truthy = (value: unknown) => value === true || value === 1;

/** Below this, a battery that does not say it is low is counted as low anyway. */
const LOW_BATTERY_PERCENT = 20;

/**
 * Whether an accessory is one this summary is about, and whether it counts
 * now. `null` means it is not one of them: a lamp is not a lock.
 */
function counts(of: TileSummaryOf, accessory: HomeKitAccessory): boolean | null {
  switch (of) {
    case 'lights_on': {
      const on = valueOf(accessory, ['power_state', 'on'], 'lightbulb');
      if (on === undefined) return null;
      return accessory.isReachable && truthy(on);
    }
    case 'open': {
      // A contact sensor says 1 when the contact is broken: the door is open.
      const contact = valueOf(accessory, ['contact_state', 'contact_sensor_state']);
      if (contact !== undefined) return truthy(contact);
      // A garage door says 0 when open and 1 when closed.
      const door = valueOf(accessory, ['current_door_state']);
      if (door !== undefined) return door === 0 || door === 2;
      return null;
    }
    case 'unlocked': {
      const lock = valueOf(accessory, ['lock_current_state']);
      if (lock === undefined) return null;
      // 1 is locked; unlocked, jammed and unknown all want looking at.
      return lock !== 1 && lock !== true;
    }
    case 'motion': {
      const motion = valueOf(accessory, ['motion_detected', 'occupancy_detected']);
      if (motion === undefined) return null;
      return accessory.isReachable && truthy(motion);
    }
    case 'low_battery': {
      const says = valueOf(accessory, ['status_low_battery']);
      const level = valueOf(accessory, ['battery_level']);
      if (says === undefined && level === undefined) return null;
      return truthy(says) || (typeof level === 'number' && level < LOW_BATTERY_PERCENT);
    }
    case 'no_response':
      return !accessory.isReachable;
  }
}

const sameId = (a: string | undefined, b: string | undefined) => !!a && !!b && a.toUpperCase() === b.toUpperCase();

export interface SummaryResult {
  /** How many accessories the summary is about: every light, not only the ones on. */
  total: number;
  /** The ones that count now, in the order the home lists them. */
  members: HomeKitAccessory[];
}

/** Work a summary out, for the whole home or for one room of it. */
export function summarise(of: TileSummaryOf, accessories: readonly HomeKitAccessory[], roomId?: string): SummaryResult {
  let total = 0;
  const members: HomeKitAccessory[] = [];
  for (const accessory of accessories) {
    if (roomId && !sameId(accessory.roomId, roomId)) continue;
    const counted = counts(of, accessory);
    if (counted === null) continue;
    total += 1;
    if (counted) members.push(accessory);
  }
  return { total, members };
}

interface SummaryWords {
  /** What the picker and a row call it. */
  name: string;
  /** Said beside the count when something counts: "3 · Lights on". */
  counted: string;
  /** What it is about, said beside the words below. */
  about: string;
  /** Said when nothing counts. */
  none: string;
  /** Said when the home, or the room, has nothing it could count. */
  nothing: string;
}

export const SUMMARY_WORDS: Record<TileSummaryOf, SummaryWords> = {
  lights_on: { name: 'Lights on', counted: 'Lights on', about: 'Lights', none: 'All off', nothing: 'No lights' },
  open: { name: 'Open doors and windows', counted: 'Open', about: 'Doors and windows', none: 'All closed', nothing: 'No sensors' },
  unlocked: { name: 'Unlocked locks', counted: 'Unlocked', about: 'Locks', none: 'All locked', nothing: 'No locks' },
  motion: { name: 'Motion', counted: 'Motion', about: 'Motion', none: 'No motion', nothing: 'No sensors' },
  low_battery: { name: 'Low batteries', counted: 'Low battery', about: 'Batteries', none: 'None low', nothing: 'No batteries' },
  no_response: { name: 'Not responding', counted: 'No Response', about: 'Accessories', none: 'All responding', nothing: 'No accessories' },
};

/** The first names, and how many more: "Kitchen, Hall +1". */
export function namesOf(members: readonly { name: string }[], most = 2): string {
  const named = members.slice(0, most).map((member) => member.name).join(', ');
  const more = members.length - most;
  return more > 0 ? `${named} +${more}` : named;
}
