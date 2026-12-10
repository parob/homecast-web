import type { SettingsTone } from './settings-tones';

/**
 * What a single home has in Settings.
 *
 * A home is a small menu of pages: Overview (is it working, and the way out),
 * Sharing (its people, and the links handed out to it), then one page per
 * feature. It used to be all of that on one page, ten groups long: about two
 * and a half screens on a desktop and five on a phone, with nothing in the
 * menu to say what a home had until you scrolled.
 *
 * Two layers, because two different things decide what is offered:
 *
 *  - `visibleHomeSettingsSections` — what the *build and the person's role*
 *    allow: who sees People, and which features exist at all.
 *  - `homeSettingsPages` — the pages, from that list plus two things only the
 *    server knows about the particular home (whether Apple Home is offered for
 *    it, and whether it has any share links).
 *
 * "Home Screen" used to be a section — a single switch for Homecast scenes —
 * and is not any more: Settings no longer carries that switch at all.
 *
 * It is a leaf on purpose — no React, no Apollo, no `window`. The one impure
 * input it needs (`isMQTTAvailable()`, which pokes at `window.webkit`) is
 * passed in as a flag rather than imported, which is what makes the gate
 * testable without a DOM.
 */

export type HomeSettingsSectionId =
  | 'members'
  | 'analytics'
  | 'cameras'
  | 'appleHome'
  | 'notifications'
  | 'mqtt';

/** The rows of the Features group — everything a home offers except its people. */
export type HomeFeatureId = Exclude<HomeSettingsSectionId, 'members'>;

/**
 * Page order, top to bottom. Who can use the home comes straight after what
 * the home is (Connection), then what the home does, with plumbing last.
 */
export const HOME_SETTINGS_SECTION_ORDER: HomeSettingsSectionId[] = [
  'members',
  'analytics',
  'cameras',
  'appleHome',
  'notifications',
  'mqtt',
];

export interface HomeSettingsSectionFlags {
  /** Community edition — no cloud backend, so no push and no uptime samples. */
  isCommunity: boolean;
  developerMode: boolean;
  /** `isMQTTAvailable()` — whether this build has the native MQTT bridge. */
  mqttBridgeAvailable: boolean;
  /**
   * `canManageHome(role)` for the home being shown. The server gives the member
   * list to owners and admins only, so for anyone else the group would be a
   * heading over a refusal.
   */
  canManageMembers: boolean;
}

/** Owner or admin. A home with no role is the signed-in user's own. */
export function canManageHome(role?: string | null): boolean {
  return !role || role === 'owner' || role === 'admin';
}

/**
 * What this home's page shows, in order.
 *
 * The gates mirror what each section already did inline, with one deliberate
 * tightening: a Community build with developer mode on but no native bridge
 * used to render a bare "MQTT" heading with nothing beneath it, so it is hidden.
 */
export function visibleHomeSettingsSections(flags: HomeSettingsSectionFlags): HomeSettingsSectionId[] {
  const { isCommunity, developerMode, mqttBridgeAvailable, canManageMembers } = flags;

  return HOME_SETTINGS_SECTION_ORDER.filter(id => {
    switch (id) {
      case 'members':
        // Membership is a cloud concept — Community has one set of logins for
        // the whole relay, not per-home roles.
        return !isCommunity && canManageMembers;
      case 'notifications':
        // Push is a cloud feature; the whole Notifications surface is hidden in CE.
        return !isCommunity;
      case 'cameras':
        // Captured by the Cloud Relay's engine window, so CE has nothing to
        // offer. Every cloud home gets the row: one that is not cloud-managed
        // sees the switch off and why, rather than no feature at all.
        return !isCommunity;
      case 'appleHome':
        // Homecast's own things shown in the Apple Home app. Whether a
        // particular home is offered it is the server's answer, which the
        // section asks for itself: it renders nothing, heading included, where
        // the answer is no. So it is listed for every cloud home and is simply
        // absent on most of them until the feature is switched on.
        return !isCommunity;
      case 'mqtt':
        return developerMode && (!isCommunity || mqttBridgeAvailable);
      default:
        return true;
    }
  });
}

export interface HomeSettingsGroups {
  /** The People group is shown. */
  people: boolean;
  /** The rows of "Features for this home", in order. Never empty: Analytics is on every home. */
  features: HomeFeatureId[];
}

/**
 * The same answer, cut the way the page is laid out.
 *
 * Takes the list rather than the flags so a caller holding only the list — the
 * page is handed it as a prop — arrives at the same grouping, and tolerates an
 * id it does not know (an older caller still passing `home-screen`).
 */
export function homeSettingsGroups(sections: readonly string[]): HomeSettingsGroups {
  const known = new Set<string>(HOME_SETTINGS_SECTION_ORDER);
  return {
    people: sections.includes('members'),
    features: sections.filter((id): id is HomeFeatureId => id !== 'members' && known.has(id)),
  };
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

/** One of a home's pages: the two every home is about, then a page per feature. */
export type HomePageId = 'overview' | 'sharing' | HomeFeatureId;

/** Where a home opens, and where a page that is not offered falls back to. */
export const DEFAULT_HOME_PAGE: HomePageId = 'overview';

export const HOME_PAGE_LABEL: Record<HomePageId, string> = {
  overview: 'Overview',
  sharing: 'Sharing',
  analytics: 'Analytics',
  cameras: 'Cameras',
  appleHome: 'Apple Home',
  notifications: 'Notifications',
  mqtt: 'MQTT',
};

/** Each page's colour, for its icon tile in the home's menu on a phone. */
export const HOME_PAGE_TONE: Record<HomePageId, SettingsTone> = {
  overview: 'green',
  sharing: 'blue',
  analytics: 'indigo',
  cameras: 'graphite',
  appleHome: 'orange',
  notifications: 'red',
  mqtt: 'mint',
};

/** What only the server knows about one home, and the menu needs. */
export interface HomePageFacts {
  /**
   * Apple Home is offered for this home. The page draws nothing where it is
   * not, so a row that led to it would lead to a blank page. Unknown is no.
   */
  appleHomeOffered: boolean;
  /** The home has share links. With no People group either, Sharing would be empty. */
  hasShareLinks: boolean;
}

/**
 * The home's pages, in the order the menu lists them.
 *
 * Overview is always there. Sharing is there when it has something on it:
 * the People group (owners and admins) or at least one link. Then the
 * features, in their own order; Apple Home only where it is offered.
 *
 * Takes the section list rather than the flags, as `homeSettingsGroups` does,
 * and tolerates an id it does not know.
 */
export function homeSettingsPages(sections: readonly string[], facts: HomePageFacts): HomePageId[] {
  const groups = homeSettingsGroups(sections);
  const pages: HomePageId[] = [DEFAULT_HOME_PAGE];
  if (groups.people || facts.hasShareLinks) pages.push('sharing');
  for (const feature of groups.features) {
    if (feature === 'appleHome' && !facts.appleHomeOffered) continue;
    pages.push(feature);
  }
  return pages;
}

/**
 * The page to show for what was asked for: itself when the home has it,
 * Overview otherwise. A link can ask for a page this home does not offer (a
 * search result is about "a home", not this one), and a page can stop being
 * offered while it is open.
 */
export function resolveHomePage(requested: string | null | undefined, pages: readonly HomePageId[]): HomePageId {
  return pages.find(page => page === requested) ?? DEFAULT_HOME_PAGE;
}
