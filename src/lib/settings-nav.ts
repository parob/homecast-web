/**
 * What Settings contains, and where each thing is.
 *
 * One catalog read by three places: the desktop rail, the phone's index, and
 * search — so they cannot disagree about which pages exist or what they are
 * called. It is a leaf on purpose (no React, no `window`): every impure input
 * arrives as a flag, which is what makes the gates testable without a DOM.
 */

export type SettingsTab =
  | 'homes'
  | 'display'
  | 'notifications'
  | 'agent'
  | 'sharing'
  | 'integrations'
  | 'plan'
  | 'account'
  | 'self-hosted-relay'
  | 'app';

/**
 * Pages that existed before the redesign and were folded into others. Deep
 * links still carry these (`?settings=api-access`, an older app build's
 * `openSettingsTo`), so they resolve rather than land on nothing.
 */
export type LegacySettingsTab = 'api-access' | 'webhooks' | 'local-mode';

export type AnySettingsTab = SettingsTab | LegacySettingsTab;

export type SettingsGroupId = 'homes' | 'preferences' | 'access' | 'account' | 'device';

export interface SettingsNavFlags {
  /** Community edition — everything is on the relay Mac, nothing is billed. */
  isCommunity: boolean;
  developerMode: boolean;
  /** The server has said Homecast Agent is on for this account, and its pane is built in. */
  agentAvailable: boolean;
  /**
   * This device has a Relay page: a Mac that can relay to Homecast Cloud, or
   * anything in Community (the relay itself, or a client of one).
   */
  relayPage: boolean;
  /**
   * The Plan pane is built in. It lives in the cloud package, so a build
   * without that package has billing nowhere to show — and a page that could
   * only ever be blank is not offered.
   */
  planPage: boolean;
}

export interface SettingsNavItem {
  id: SettingsTab;
  label: string;
}

export interface SettingsNavGroup {
  id: SettingsGroupId;
  /** Null for the device group, whose heading names the device ("This Mac"). */
  label: string | null;
  items: SettingsNavItem[];
}

export const DEFAULT_SETTINGS_TAB: SettingsTab = 'homes';

export const SETTINGS_PAGE_META: Record<SettingsTab, { label: string; description: string }> = {
  homes: {
    label: 'Homes',
    description: 'Every home you can use in Homecast, how it is connected, and who else has it.',
  },
  display: {
    label: 'Display',
    description: 'How Homecast looks. These follow your account to every device.',
  },
  notifications: {
    label: 'Notifications',
    description: 'What Homecast may send to this device. Every device keeps its own settings.',
  },
  agent: {
    label: 'Agent',
    description: 'What Homecast Agent may do, what it can reach, and how much of its allowance is left.',
  },
  sharing: {
    label: 'Sharing',
    description: 'Who can get into your homes, and every link you have handed out. To share something new, use Share on any home, room, collection or accessory.',
  },
  integrations: {
    label: 'Integrations',
    description: 'Apps and services that can reach your homes.',
  },
  plan: {
    label: 'Plan',
    description: 'What you are on, what it includes, and where its bills are.',
  },
  account: {
    label: 'Account',
    description: 'Your Homecast sign-in.',
  },
  'self-hosted-relay': {
    label: 'Relay',
    description: 'How this device takes part in relaying your Apple Home.',
  },
  app: {
    label: 'App',
    description: 'How Homecast runs on this device: startup, help, developer tools and version.',
  },
};

const GROUP_LABELS: Record<SettingsGroupId, string | null> = {
  homes: 'Homes',
  preferences: 'Preferences',
  access: 'Access',
  account: 'Account',
  device: null,
};

function item(id: SettingsTab): SettingsNavItem {
  return { id, label: SETTINGS_PAGE_META[id].label };
}

/**
 * The pages this session shows, grouped and in order.
 *
 * The gates carry over what each pane already did:
 *  - Notifications and Agent are cloud features; Community has neither.
 *  - Plan is billing; Community has none, and what its "Community" pane held
 *    now lives under Relay (the relay's own details) and App (everything else).
 *  - Integrations is always there, because the apps you have signed in to are
 *    not a developer feature. Tokens and webhooks inside it still are.
 */
export function settingsNav(flags: SettingsNavFlags): SettingsNavGroup[] {
  const { isCommunity, agentAvailable, relayPage, planPage } = flags;

  const preferences: SettingsNavItem[] = [item('display')];
  if (!isCommunity) preferences.push(item('notifications'));
  if (!isCommunity && agentAvailable) preferences.push(item('agent'));

  const account: SettingsNavItem[] = [];
  if (!isCommunity && planPage) account.push(item('plan'));
  account.push(item('account'));

  const device: SettingsNavItem[] = [];
  if (relayPage) device.push(item('self-hosted-relay'));
  device.push(item('app'));

  const groups: { id: SettingsGroupId; items: SettingsNavItem[] }[] = [
    { id: 'homes', items: [item('homes')] },
    { id: 'preferences', items: preferences },
    { id: 'access', items: [item('sharing'), item('integrations')] },
    { id: 'account', items: account },
    { id: 'device', items: device },
  ];
  return groups.map(g => ({ ...g, label: GROUP_LABELS[g.id] }));
}

export function visibleSettingsTabs(flags: SettingsNavFlags): SettingsTab[] {
  return settingsNav(flags).flatMap(g => g.items.map(i => i.id));
}

export interface ResolvedSettingsTarget {
  tab: SettingsTab;
  /** A group on that page to scroll to. */
  anchor?: string;
}

const LEGACY_TARGETS: Record<LegacySettingsTab, ResolvedSettingsTarget> = {
  'api-access': { tab: 'integrations', anchor: 'access-tokens' },
  webhooks: { tab: 'integrations', anchor: 'webhooks' },
  'local-mode': { tab: 'app', anchor: 'local-mode' },
};

const KNOWN_TABS = new Set<string>(Object.keys(SETTINGS_PAGE_META));

/**
 * Turn whatever a caller or a URL asked for into a page this session has.
 *
 * Anything unknown, hidden or missing lands on the default rather than a blank
 * pane — a `?settings=` value is typed by people and survives across versions.
 */
export function resolveSettingsTab(
  requested: string | null | undefined,
  flags: SettingsNavFlags,
): ResolvedSettingsTarget {
  if (!requested) return { tab: DEFAULT_SETTINGS_TAB };
  const visible = new Set(visibleSettingsTabs(flags));

  const legacy = LEGACY_TARGETS[requested as LegacySettingsTab];
  if (legacy) return visible.has(legacy.tab) ? legacy : { tab: DEFAULT_SETTINGS_TAB };

  if (KNOWN_TABS.has(requested)) {
    const tab = requested as SettingsTab;
    if (visible.has(tab)) return { tab };
    // Community's old "Community" pane was the Plan slot; its contents are
    // split between Relay and App, and App is the part every device has.
    if (tab === 'plan' && flags.isCommunity) return { tab: 'app', anchor: 'about' };
  }
  return { tab: DEFAULT_SETTINGS_TAB };
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export interface SettingsSearchEntry {
  /** What the setting is called on its page. */
  label: string;
  tab: SettingsTab;
  /** The group it sits in, shown beside the result and scrolled to on open. */
  group?: string;
  anchor?: string;
  /** Entry is only offered when this holds. */
  when?: (flags: SettingsNavFlags) => boolean;
}

const cloudOnly = (f: SettingsNavFlags) => !f.isCommunity;
const communityOnly = (f: SettingsNavFlags) => f.isCommunity;
const devOnly = (f: SettingsNavFlags) => f.developerMode;

/**
 * Every setting by the name it has on screen.
 *
 * Hand-written rather than scraped from the pages: the pages mount lazily and
 * several fetch before they have anything to show, so there is no rendered
 * tree to read names from until the person has already found the page.
 * `settings-nav.test.ts` holds each entry to a page and group that exist.
 */
export const SETTINGS_SEARCH_ENTRIES: SettingsSearchEntry[] = [
  // Homes
  { label: 'Add a home', tab: 'homes' },
  { label: 'Move to cloud', tab: 'homes', when: cloudOnly },
  { label: 'Finish setting up', tab: 'homes', anchor: 'setup', group: 'Finish setting up', when: cloudOnly },
  { label: 'Homes shared with you', tab: 'homes', anchor: 'shared-homes', group: 'Shared with you', when: cloudOnly },
  { label: 'Connection and reliability', tab: 'homes', group: 'A home' },
  { label: 'People', tab: 'homes', group: 'A home', when: cloudOnly },
  { label: 'Analytics', tab: 'homes', group: 'A home' },
  { label: 'Cameras', tab: 'homes', group: 'A home', when: cloudOnly },
  { label: 'MQTT broker', tab: 'homes', group: 'A home', when: devOnly },
  { label: 'Remove this home from the cloud relay', tab: 'homes', group: 'A home', when: cloudOnly },

  // Display
  { label: 'Text size', tab: 'display', anchor: 'text', group: 'Text and density' },
  { label: 'Compact view', tab: 'display', anchor: 'text', group: 'Text and density' },
  { label: 'Tab bar', tab: 'display', anchor: 'text', group: 'Text and density' },
  { label: 'Group by room', tab: 'display', anchor: 'home-screen', group: 'Home screen' },
  { label: 'Show counts', tab: 'display', anchor: 'home-screen', group: 'Home screen' },
  { label: 'Home status', tab: 'display', anchor: 'home-screen', group: 'Home screen' },
  { label: 'Homecast scenes', tab: 'display', anchor: 'home-screen', group: 'Home screen' },
  { label: 'Hide info-only accessories', tab: 'display', anchor: 'home-screen', group: 'Home screen' },
  { label: 'Auto backgrounds', tab: 'display', anchor: 'home-screen', group: 'Home screen' },
  { label: 'Full width', tab: 'display', anchor: 'window', group: 'Browser window' },

  // Notifications
  { label: 'Allow notifications on this device', tab: 'notifications', anchor: 'this-device', group: 'This device', when: cloudOnly },
  { label: 'Send a test notification', tab: 'notifications', anchor: 'this-device', group: 'This device', when: cloudOnly },
  { label: 'Homes and automations', tab: 'notifications', anchor: 'homes', group: 'Homes and automations', when: cloudOnly },
  { label: 'Recent notifications', tab: 'notifications', anchor: 'recent', group: 'Recent notifications', when: cloudOnly },

  // Agent
  { label: 'Agent allowance', tab: 'agent', when: f => !f.isCommunity && f.agentAvailable },
  { label: 'What Agent can reach', tab: 'agent', when: f => !f.isCommunity && f.agentAvailable },
  { label: 'What Agent remembers', tab: 'agent', when: f => !f.isCommunity && f.agentAvailable },

  // Sharing
  { label: 'Share links and passcodes', tab: 'sharing' },
  { label: 'People in each home', tab: 'sharing', when: cloudOnly },

  // Integrations
  { label: 'Connected apps', tab: 'integrations', anchor: 'connected-apps', group: 'Connected apps' },
  { label: 'Endpoints', tab: 'integrations', anchor: 'endpoints', group: 'Endpoints', when: devOnly },
  { label: 'Access tokens', tab: 'integrations', anchor: 'access-tokens', group: 'Access tokens', when: devOnly },
  { label: 'Webhooks', tab: 'integrations', anchor: 'webhooks', group: 'Webhooks', when: devOnly },

  // Plan
  { label: 'Your plan', tab: 'plan', when: cloudOnly },
  { label: 'Manage subscription', tab: 'plan', when: cloudOnly },
  { label: 'Change accessories', tab: 'plan', when: cloudOnly },
  { label: 'Smart Deals', tab: 'plan', anchor: 'included', group: 'What your plan gives you', when: cloudOnly },
  { label: 'Compare plans', tab: 'plan', anchor: 'compare', group: 'Compare plans', when: cloudOnly },

  // Account
  { label: 'Name', tab: 'account', anchor: 'profile', group: 'Profile', when: cloudOnly },
  { label: 'Password', tab: 'account', anchor: 'profile', group: 'Profile', when: cloudOnly },
  { label: 'Sign out', tab: 'account', when: cloudOnly },
  { label: 'Delete account', tab: 'account', anchor: 'delete', group: 'Delete', when: cloudOnly },
  { label: 'Require Authentication', tab: 'account', anchor: 'relay-sign-in', group: 'Sign-in for this relay', when: communityOnly },
  { label: 'Users', tab: 'account', anchor: 'users', group: 'Users', when: communityOnly },
  { label: 'Reset and uninstall', tab: 'account', anchor: 'reset', group: 'Reset', when: communityOnly },

  // Relay
  { label: 'Self-hosted relay', tab: 'self-hosted-relay', when: f => !f.isCommunity && f.relayPage },
  { label: 'Relay name', tab: 'self-hosted-relay', when: communityOnly },
  { label: 'Local portal', tab: 'self-hosted-relay', when: communityOnly },

  // App
  { label: 'Open at Login', tab: 'app', anchor: 'startup', group: 'Startup' },
  { label: 'App Tutorial', tab: 'app', anchor: 'help', group: 'Help' },
  { label: 'Connection Setup', tab: 'app', anchor: 'help', group: 'Help' },
  { label: 'Developer Mode', tab: 'app', anchor: 'developer', group: 'Developer' },
  { label: 'Send activity logs', tab: 'app', anchor: 'developer', group: 'Developer', when: devOnly },
  { label: 'Request Log', tab: 'app', anchor: 'developer', group: 'Developer', when: devOnly },
  { label: 'Local Mode', tab: 'app', anchor: 'local-mode', group: 'Local Mode', when: f => f.developerMode && !f.isCommunity },
  { label: 'Version', tab: 'app', anchor: 'about', group: 'About' },
  { label: 'Switch to Homecast Cloud', tab: 'app', anchor: 'about', group: 'About', when: communityOnly },
];

/**
 * The entries a query finds, best first.
 *
 * A filter over the names that are on screen, and nothing more: the query is
 * matched as typed against each setting's own name, its group and its page.
 * There is deliberately no list of synonyms — guessing what someone meant from
 * their words is not this function's job, and a list of English aliases would
 * be exactly the phrase-matching the product avoids everywhere else. Names
 * that begin with the query come before names that merely contain it.
 */
export function searchSettings(query: string, flags: SettingsNavFlags, limit = 8): SettingsSearchEntry[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return [];
  const visible = new Set(visibleSettingsTabs(flags));

  const scored: { entry: SettingsSearchEntry; score: number; order: number }[] = [];
  SETTINGS_SEARCH_ENTRIES.forEach((entry, order) => {
    if (!visible.has(entry.tab)) return;
    if (entry.when && !entry.when(flags)) return;
    const label = entry.label.toLocaleLowerCase();
    const page = SETTINGS_PAGE_META[entry.tab].label.toLocaleLowerCase();
    let score = -1;
    if (label.startsWith(needle)) score = 0;
    else if (label.includes(needle)) score = 1;
    else if (page.includes(needle) || entry.group?.toLocaleLowerCase().includes(needle)) score = 2;
    if (score >= 0) scored.push({ entry, score, order });
  });
  scored.sort((a, b) => a.score - b.score || a.order - b.order);
  return scored.slice(0, limit).map(s => s.entry);
}

/** What the device group is called: the device, so nobody wonders whose setting it is. */
export function deviceGroupLabel(device: 'mac' | 'iphone' | 'ipad' | 'android' | 'browser' | 'other'): string {
  switch (device) {
    case 'mac': return 'This Mac';
    case 'iphone': return 'This iPhone';
    case 'ipad': return 'This iPad';
    case 'android': return 'This phone';
    case 'browser': return 'This browser';
    default: return 'This device';
  }
}
