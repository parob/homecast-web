/**
 * What a single home has in Settings.
 *
 * Settings → Homes → a home is one page of four groups: Connection, People,
 * Features for this home, and Remove. Connection is always there and Remove
 * depends on something only the server knows (whether the signed-in user holds
 * the home's cloud relay enrolment), so what is decided here is the rest: who
 * sees People, and which features the Features group lists.
 *
 * The ids are the features and `members`, in the order the page shows them.
 * "Home Screen" used to be one of them — a single switch for Homecast scenes —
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
