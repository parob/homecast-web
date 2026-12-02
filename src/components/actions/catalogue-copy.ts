/**
 * The words that explain Homecast scenes.
 *
 * Until now the only sentence in the product about them was one line beside a
 * switch in Settings. Nothing on the home screen said which scenes Homecast had
 * made, that they follow the home, or that there were more to choose from.
 * These are the words for the three places that now say it: the catalogue in
 * Add a scene, each scene's details sheet, and the row a home is missing.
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

/** One line for the catalogue: what this scene covers in *this* home. */
export function homeActionBlurb(id: HomeActionId, members: number): string {
  switch (id) {
    case 'lights': return `One switch for ${count(members, 'light', 'lights')}`;
    case 'fans': return `One switch for ${count(members, 'fan', 'fans')}`;
    case 'switches': return `One switch for ${count(members, 'switch or outlet', 'switches and outlets')}`;
    case 'blinds': return members === 1 ? 'Opens or closes the blind' : `Opens or closes all ${members} blinds`;
    case 'locks': return 'Locks every door that is unlocked';
    case 'climate-off': return 'Turns off heating and cooling that is running';
    case 'security': return 'Arms or disarms the alarm, and asks first';
    case 'everything-off': return 'Lights, fans, switches and outlets';
  }
}

/** Why a home does not have a scene: what it would need. */
export const HOME_ACTION_UNAVAILABLE: Record<HomeActionId, string> = {
  lights: 'Appears when this home has a light',
  blinds: 'Appears when this home has a blind or shade',
  locks: 'Appears when this home has a lock',
  fans: 'Appears when this home has a fan',
  switches: 'Appears when this home has a switch or outlet',
  'climate-off': 'Appears when this home has a thermostat',
  security: 'Appears when this home has an alarm',
  'everything-off': 'Appears when this home has something to switch off',
};

/** The paragraph at the top of a scene's details sheet. */
export const HOME_ACTION_ABOUT: Record<HomeActionId, string> = {
  lights: 'Homecast built this from the lights in this home. One switch turns them all on or off, and a light you add later joins by itself.',
  fans: 'Homecast built this from the fans in this home. One switch turns them all on or off, and a fan you add later joins by itself.',
  switches: 'Homecast built this from the switches and outlets in this home. One switch turns them all on or off, and one you add later joins by itself.',
  blinds: 'Homecast built this from the blinds and shades in this home. It opens them all, or closes them all if any are open, and one you add later joins by itself.',
  locks: 'Homecast built this from the locks in this home. It locks every door that is unlocked, and a lock you add later joins by itself. It never unlocks anything.',
  'climate-off': 'Homecast built this from the thermostats and heaters in this home. It turns off any that are running. It never turns one on.',
  security: 'Homecast built this from the security systems in this home. It arms them, or disarms them if any are armed, and always asks before it does.',
  'everything-off': 'Homecast built this from every light, fan, switch and outlet in this home. It turns off whatever is on. Blinds, locks and security are left alone.',
};

/** The heading over a scene's member list. */
export const HOME_ACTION_MEMBERS_HEADING: Record<HomeActionId, string> = {
  lights: 'Lights it includes',
  fans: 'Fans it includes',
  switches: 'Switches and outlets it includes',
  blinds: 'Blinds it includes',
  locks: 'Locks it includes',
  'climate-off': 'Heating and cooling it includes',
  security: 'Security systems it includes',
  'everything-off': 'Accessories it includes',
};
