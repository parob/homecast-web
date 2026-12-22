/**
 * The commands worth checking up on: an alarm, a lock, a garage door.
 *
 * Apple Home accepting one of these says only that a bridge took the message.
 * A plugin that has lost its connection goes on accepting them for weeks while
 * the accessory does nothing, and these are the three a household relies on
 * having really happened. Each has a separate reading of where it is, which is
 * what makes checking possible.
 *
 * No imports from the engine: the settings pages read this too.
 */
interface CheckedTarget {
  /** The reading that reaches the target when it has happened. */
  current: string;
  /** How long it may fairly take. */
  patienceMs(value: number): number;
  arrived(value: number, now: number): boolean;
  /** "arm", as in "didn't arm". */
  verb(value: number): string;
  /** What a reading says, in the app's words. */
  says: Record<number, string>;
}

const MINUTE = 60_000;

export const CHECKED_TARGETS: Record<string, CheckedTarget> = {
  security_system_target_state: {
    current: 'security_system_current_state',
    // Arming counts down an exit delay first, which some alarms allow to be
    // five minutes. Disarming does not.
    patienceMs: (value) => (value === 3 ? MINUTE : 5 * MINUTE + 15_000),
    // 4 is the alarm going off, which only an armed one does.
    arrived: (value, now) => now === value || (now === 4 && value !== 3),
    verb: (value) => (value === 3 ? 'disarm' : 'arm'),
    says: { 0: 'Home', 1: 'Away', 2: 'Night', 3: 'Disarmed', 4: 'Triggered' },
  },
  lock_target_state: {
    current: 'lock_current_state',
    patienceMs: () => MINUTE,
    arrived: (value, now) => now === value,
    verb: (value) => (value === 0 ? 'unlock' : 'lock'),
    says: { 0: 'Unlocked', 1: 'Locked', 2: 'Jammed', 3: 'Unknown' },
  },
  target_door_state: {
    current: 'current_door_state',
    patienceMs: () => 2 * MINUTE,
    arrived: (value, now) => now === value,
    verb: (value) => (value === 0 ? 'open' : 'close'),
    says: { 0: 'Open', 1: 'Closed', 2: 'Opening', 3: 'Closing', 4: 'Stopped' },
  },
};

/** What a command came to. */
export type Arrival =
  /** Still inside the time it may fairly take. */
  | 'waiting'
  | 'arrived'
  | 'not_arrived'
  /** Something else was asked of it before it got there. */
  | 'superseded'
  /** It has never said where it is, so there is no telling. */
  | 'unknown';

/** An accessory that took a command and did not act on it. */
export interface Unconfirmed {
  automationId: string;
  automationName: string;
  homeId?: string;
  accessoryId: string;
  targetType: string;
  value: number;
  /** What it says instead. */
  still: number;
}

export function readingLabel(targetType: string, reading: number): string {
  return CHECKED_TARGETS[targetType]?.says[reading] ?? String(reading);
}

/** For the run's record, where the accessory is already named beside it. */
export function unconfirmedReason(targetType: string, value: number, still: number): string {
  const verb = CHECKED_TARGETS[targetType]?.verb(value) ?? 'change';
  return `Didn't ${verb}. It accepted the command but still says ${readingLabel(targetType, still)}`;
}

/** For the notification, which has to say everything itself. */
export function unconfirmedNotice(
  what: Pick<Unconfirmed, 'automationName' | 'targetType' | 'value' | 'still'>,
  accessoryName: string,
  homeName?: string,
): { title: string; message: string } {
  const verb = CHECKED_TARGETS[what.targetType]?.verb(what.value) ?? 'change';
  const where = homeName ? ` at ${homeName}` : '';
  return {
    title: `${accessoryName} didn't ${verb}`,
    message: `"${what.automationName}" ran${where}, but ${accessoryName} still says `
      + `${readingLabel(what.targetType, what.still)}. Check it in its own app.`,
  };
}
