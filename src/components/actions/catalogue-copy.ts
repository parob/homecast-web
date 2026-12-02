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
