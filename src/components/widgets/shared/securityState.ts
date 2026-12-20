/**
 * HomeKit security-system state, shared between the widget and the Actions
 * catalog. Extracted rather than copied — the boolean fallback below is the
 * kind of mapping that silently drifts when it exists twice.
 */

import type { HomeKitAccessory } from '@/lib/graphql/types';
import { getTransit } from '@/lib/transit';
import { getCharacteristic } from '../types';

/** HomeKit `security_system_current_state` / `security_system_target_state`. */
export const SECURITY_STATE = {
  STAY_ARM: 0,
  AWAY_ARM: 1,
  NIGHT_ARM: 2,
  DISARMED: 3,
  TRIGGERED: 4,
} as const;

export const SECURITY_STATE_NAMES = ['Stay Arm', 'Away Arm', 'Night Arm', 'Disarmed', 'Triggered'];

/**
 * Normalize a reported state to a HomeKit numeric value.
 *
 * Some devices report boolean-like values instead of the enum, where true
 * means armed — hence the second pair of checks. Ambiguity is resolved in
 * favour of the boolean reading, which is why `'0'` lands on Disarmed rather
 * than Stay Arm; don't "fix" that without a device that proves otherwise.
 */
export function normalizeSecurityState(value: unknown): number {
  if (typeof value === 'number') {
    return value >= 0 && value <= 4 ? value : SECURITY_STATE.DISARMED;
  }
  if (value === true || value === 'true' || value === 1 || value === '1') return SECURITY_STATE.AWAY_ARM;
  if (value === false || value === 'false' || value === 0 || value === '0') return SECURITY_STATE.DISARMED;
  return SECURITY_STATE.DISARMED;
}

/**
 * Armed for the purpose of "should the toggle offer Disarm?".
 *
 * Deliberately broader than the widget's badge logic (`state < 3`, which reads
 * Triggered as not-armed so it can show its own alert styling): a system that
 * is going off is emphatically something you want to be able to disarm.
 */
export function isSecurityArmed(state: number): boolean {
  return state !== SECURITY_STATE.DISARMED;
}

/**
 * Everything there is to say about an alarm right now, worked out once for
 * every surface that shows it — its tile, its open panel, the Security scene's
 * card and sheet.
 *
 * An alarm has two readings: what it is (current) and what it was last told to
 * be (target). They were each believed by a different surface. The tile's big
 * word came from the first and its chosen button from the second; the scene
 * took its direction from the first and its writes from the second. So an
 * alarm told to arm that never did — seen 2026-12-20, target Away and state
 * Disarmed for days — read "Disarmed" with Away chosen and not
 * pressable on its tile, and "Already armed" over a row saying "Disarmed" on
 * the scene's sheet, with nothing anywhere left to press to arm it.
 *
 * What it is comes from the alarm. What it has been told counts only while
 * that order is in flight (lib/transit), which is the lock's rule too.
 */
export interface SecurityReading {
  /** What the alarm is: 0 home, 1 away, 2 night, 3 disarmed, 4 triggered. */
  state: number;
  /** Armed for the purpose of offering Disarm: triggered counts. */
  armed: boolean;
  triggered: boolean;
  /** What it has been asked to do and has not yet done. */
  changing: 'arming' | 'disarming' | null;
  /**
   * The mode to draw as chosen, 0–3: where it is heading while it is on its
   * way, where it is otherwise. A triggered alarm keeps the mode it was set
   * in — and has none when all it holds is an order to disarm that it did not
   * act on, so that Disarmed is still there to press.
   */
  mode: number | null;
}

/**
 * An alarm's state from the accessory itself.
 *
 * Reads the change in flight from the registry, so a caller needs only the
 * accessory — and must re-render when the registry changes (`useTransit` for
 * one accessory, `useTransitsVersion` for a surface that draws many).
 */
export function securityStateOf(accessory: HomeKitAccessory): SecurityReading {
  const targetValue = getCharacteristic(accessory, 'security_system_target_state')?.value;
  const currentValue = getCharacteristic(accessory, 'security_system_current_state')?.value;
  const told = Math.min(
    targetValue === null || targetValue === undefined ? SECURITY_STATE.DISARMED : normalizeSecurityState(targetValue),
    SECURITY_STATE.DISARMED,
  );
  // An alarm with no reading of its own is taken at its word.
  const state = currentValue === null || currentValue === undefined ? told : normalizeSecurityState(currentValue);
  const triggered = state === SECURITY_STATE.TRIGGERED;
  // The order in flight is the target the cache holds: the registry only says
  // that there is one. Asked to be what it already is — the report that ends
  // the change has not been heard by the registry yet.
  const moving = getTransit(accessory.id, 'security_system_target_state') !== null && told !== state;
  return {
    state,
    armed: isSecurityArmed(state),
    triggered,
    changing: !moving ? null : told === SECURITY_STATE.DISARMED ? 'disarming' : 'arming',
    mode: moving ? told : !triggered ? state : told === SECURITY_STATE.DISARMED ? null : told,
  };
}

/** An alarm in one word: "Armed", "Disarmed", "Arming…", "Disarming…", "Triggered". */
export function securityText(reading: SecurityReading): string {
  // Going off is the news even while it is being told to stop.
  if (reading.triggered) return 'Triggered';
  if (reading.changing) return reading.changing === 'arming' ? 'Arming…' : 'Disarming…';
  return reading.armed ? 'Armed' : 'Disarmed';
}
