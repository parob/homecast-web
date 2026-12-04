/**
 * The words that explain Homecast scenes.
 *
 * Until now the only sentence in the product about them was one line beside a
 * switch in Settings. Nothing on the home screen said which scenes Homecast had
 * made, that they follow the home, or that there were more to choose from.
 * These are the words for the places that say it: the catalogue in Add a
 * scene, and each scene's details sheet — where the explanation is behind ⓘ,
 * not on the page.
 *
 * Pure strings and one function, so they can be asserted on without rendering.
 */

import type { HomeActionId } from '@/lib/summary-sections';

/** What a scene is called wherever it is listed — stable, unlike a tile label. */
export const HOME_ACTION_TITLES: Record<HomeActionId, string> = {
  lights: 'All lights',
  blinds: 'Blinds & shades',
  locks: 'Lock up',
  fans: 'All fans',
  switches: 'All switches & outlets',
  'climate-off': 'Heating & cooling off',
  security: 'Security',
  'everything-off': 'Everything off',
};

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * One line for the catalogue: what this scene covers in *this* home, as a
 * count. What the scene *does* is behind ⓘ on its details sheet — a sentence
 * per row made the list a page of reading.
 */
export function homeActionBlurb(id: HomeActionId, members: number): string {
  switch (id) {
    case 'lights': return count(members, 'light', 'lights');
    case 'fans': return count(members, 'fan', 'fans');
    case 'switches': return count(members, 'switch or outlet', 'switches and outlets');
    case 'blinds': return count(members, 'blind', 'blinds');
    case 'locks': return count(members, 'lock', 'locks');
    case 'climate-off': return count(members, 'thermostat', 'thermostats');
    case 'security': return count(members, 'alarm', 'alarms');
    case 'everything-off': return count(members, 'accessory', 'accessories');
  }
}

/** Why a home does not have a scene: what it would need. */
export const HOME_ACTION_UNAVAILABLE: Record<HomeActionId, string> = {
  lights: 'Needs a light',
  blinds: 'Needs a blind or shade',
  locks: 'Needs a lock',
  fans: 'Needs a fan',
  switches: 'Needs a switch or outlet',
  'climate-off': 'Needs a thermostat',
  security: 'Needs an alarm',
  'everything-off': 'Needs something to switch off',
};

/**
 * What a scene does, behind ⓘ on its details sheet. Two short sentences at
 * most: what it does, and the one thing it never does where that matters.
 */
export const HOME_ACTION_ABOUT: Record<HomeActionId, string> = {
  lights: 'Turns every light on or off. New lights join by themselves.',
  fans: 'Turns every fan on or off. New fans join by themselves.',
  switches: 'Turns every switch and outlet on or off. New ones join by themselves.',
  blinds: 'Opens every blind, or closes them if any are open. New blinds join by themselves.',
  locks: 'Locks every unlocked door. It never unlocks anything.',
  'climate-off': 'Turns off any heating or cooling that is running. It never turns one on.',
  security: 'Arms the alarm, or disarms it if armed. It always asks first.',
  'everything-off': 'Turns off every light, fan, switch and outlet. Leaves blinds, locks and the alarm alone.',
};

/**
 * The words a one-way scene's sheet uses for what its next press does.
 *
 * The sheet splits the scene's accessories into the ones the press would
 * change and the ones already there, and says so in its own verb: "Will lock"
 * and "Already locked", not one "Includes" list with a switch on every row —
 * a switch beside "Off" read as the light's own switch, and nobody could tell
 * it meant "in this scene" (Rob, 2026-12-03).
 *
 * `turningOn` is the action's own direction, for the two that can go either
 * way (blinds, the alarm). A two-way scene (lights, fans, switches) has no
 * press direction and is one list instead: see `HOME_ACTION_TWO_WAY_HEADING`.
 */
export interface HomeActionSheetWords {
  /** Heading over what the next press changes: "Will turn off". */
  will: string;
  /** Heading over the rest: "Already off". */
  already: string;
  /** The verb on the button: "Turn off". */
  verb: string;
  /** Said instead of a button when there is nothing to do. */
  done: string;
}

export function homeActionSheetWords(id: HomeActionId, turningOn?: boolean): HomeActionSheetWords {
  switch (id) {
    case 'locks':
      return { will: 'Will lock', already: 'Already locked', verb: 'Lock', done: 'Everything is already locked' };
    case 'blinds':
      return turningOn
        ? { will: 'Will open', already: 'Already open', verb: 'Open', done: 'Every blind is already open' }
        : { will: 'Will close', already: 'Already closed', verb: 'Close', done: 'Every blind is already closed' };
    case 'security':
      return turningOn
        ? { will: 'Will arm', already: 'Already armed', verb: 'Arm', done: 'Already armed' }
        : { will: 'Will disarm', already: 'Already disarmed', verb: 'Disarm', done: 'Already disarmed' };
    case 'climate-off':
      return { will: 'Will turn off', already: 'Already off', verb: 'Turn off', done: 'Heating and cooling are already off' };
    default:
      return { will: 'Will turn off', already: 'Already off', verb: 'Turn off', done: 'Everything is already off' };
  }
}

/**
 * A two-way scene's one list. It was split into On and Off, but every row now
 * carries the accessory's own switch, which says that — and a row that jumped
 * between the halves under the finger that had just switched it was worse.
 */
export const HOME_ACTION_TWO_WAY_HEADING = 'In this scene';

/**
 * An on/off scene's state, short enough for a phone's Scenes-row button:
 * "4/5 on", where a tile has room for "4 of 5 on". The ends follow the
 * toggle's own state, which already forgives members that cannot answer.
 */
export function homeActionCountShort(state: 'on' | 'off' | 'mixed', onCount: number, total: number): string {
  if (state === 'off') return 'All off';
  if (state === 'on') return 'All on';
  return `${onCount}/${total} on`;
}

const NOUNS: Record<string, [string, string]> = {
  lightbulb: ['light', 'lights'],
  fan: ['fan', 'fans'],
  switch: ['switch', 'switches'],
  outlet: ['outlet', 'outlets'],
  window_covering: ['blind', 'blinds'],
  lock: ['door', 'doors'],
  thermostat: ['thermostat', 'thermostats'],
  heater_cooler: ['heater', 'heaters'],
  security_system: ['alarm', 'alarms'],
};

/**
 * The button: the verb, how many, and what they are — "Turn off 3 lights",
 * "Lock 1 door", "Close 2 blinds". The noun is the accessories' own kind when
 * they share one, and "accessories" when they do not (Everything off over a
 * light and a fan). Read from service types, never from names.
 */
export function homeActionPressLabel(
  id: HomeActionId,
  turningOn: boolean | undefined,
  changing: ReadonlyArray<{ serviceType: string | null }>,
): string {
  const { verb, what } = homeActionPressParts(id, turningOn, changing);
  return `${verb} ${what}`;
}

/**
 * The press label in its two parts — "Close" and "1 blind" — for a button
 * that sets the verb large and what it covers small.
 */
export function homeActionPressParts(
  id: HomeActionId,
  turningOn: boolean | undefined,
  changing: ReadonlyArray<{ serviceType: string | null }>,
): { verb: string; what: string } {
  const { verb } = homeActionSheetWords(id, turningOn);
  const n = changing.length;
  const kinds = new Set(changing.map(m => m.serviceType ?? ''));
  const [one, many] = kinds.size === 1 && NOUNS[[...kinds][0]] ? NOUNS[[...kinds][0]] : ['accessory', 'accessories'];
  if (id === 'security' && n === 1) return { verb, what: 'the alarm' };
  return { verb, what: `${n} ${n === 1 ? one : many}` };
}
