/**
 * Garage doors, as every API reads and sets them. Mirrors the cloud server's
 * `garage.py`: keep the two in step, error wording included.
 *
 * HomeKit counts a garage door the other way round from a blind: 0 is OPEN and
 * 1 is closed. So the APIs take the two words and nothing else, and every
 * surface converts them here.
 */

type DoorName = 'door_state' | 'door_target';

/** current_door_state and target_door_state, by the names the API gives them. */
export const DOOR_WORDS: Record<DoorName, Record<number, string>> = {
  door_state: { 0: 'open', 1: 'closed', 2: 'opening', 3: 'closing', 4: 'stopped' },
  door_target: { 0: 'open', 1: 'closed' },
};

export function isDoorName(name: string): name is DoorName {
  return name === 'door_state' || name === 'door_target';
}

/** HomeKit's number for a door, in words. Undefined when it is not one. */
export function doorWord(name: DoorName, value: unknown): string | undefined {
  return typeof value === 'number' ? DOOR_WORDS[name][value] : undefined;
}

/**
 * The number HomeKit wants for a word, or an error that says what is accepted.
 *
 * A door that is only being compared (`door_state`, in a trigger or a
 * condition) may be given as HomeKit's number too. One that is being set may
 * not: `false`, 0 and "off" are all things a caller could mean either way.
 */
export function doorNumber(name: DoorName, value: unknown): number {
  const words = Object.values(DOOR_WORDS[name]);
  if (typeof value === 'string') {
    const at = words.indexOf(value.trim().toLowerCase());
    if (at >= 0) return at;
  }
  if (name === 'door_state' && doorWord(name, value) !== undefined) return value as number;
  throw new Error(`Invalid ${name} value: "${value}" (use ${words.join('/')})`);
}
