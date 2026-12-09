/**
 * What Settings contains, and where each thing is.
 *
 * One catalog read by three places: the desktop rail, the phone's index, and
 * search — so they cannot disagree about which pages exist or what they are
 * called. It is a leaf on purpose (no React, no `window`): every impure input
 * arrives as a flag, which is what makes the gates testable without a DOM.
 *
 * Settings is the homes, then four pages: Appearance, Notifications, Account
 * and Advanced. A few things are too big to be a group on one of those and
 * open as a page of their own *inside* one — Plan from Account; Integrations,
 * Agent and the relay page from Advanced. They keep the ids they have always
 * had, so every link that carried one still lands on it.
 */

/** The pages in the rail and on the phone's index. */
export type SettingsTopTab = 'homes' | 'appearance' | 'notifications' | 'account' | 'advanced';

/** Pages that open from inside another: Plan from Account, the rest from Advanced. */
export type SettingsSubTab = 'plan' | 'integrations' | 'agent' | 'self-hosted-relay';

/** Every page Settings can show. */
export type SettingsTab = SettingsTopTab | SettingsSubTab;

/**
 * Pages that existed before and were folded into others. Deep links still
 * carry these (`?settings=display`, an older app build's `openSettingsTo`, the
 * cloud package's links), so they resolve rather than land on nothing.
 */
export type LegacySettingsTab = 'display' | 'sharing' | 'app' | 'api-access' | 'webhooks' | 'local-mode';

export type AnySettingsTab = SettingsTab | LegacySettingsTab;

export type SettingsGroupId = 'homes' | 'pages';

export interface SettingsNavFlags {
  /** Community edition — everything is on the relay Mac, nothing is billed. */
  isCommunity: boolean;
  developerMode: boolean;
  /** The server has said Homecast Agent is on for this account, and its pane is built in. */
  agentAvailable: boolean;
  /**
   * This device has a relay page: a Mac that can relay to Homecast Cloud, or
   * anything in Community (the relay itself, or a client of one).
   */
  relayPage: boolean;
  /**
   * The Plan pane is built in. It lives in the cloud package, so a build
   * without that package has billing nowhere to show — and a page that could
   * only ever be blank is not offered.
   */
  planPage: boolean;
  /**
   * This device is the relay Mac. Its relay page is about itself ("This Mac");
   * on anything else in Community it is about the relay it is connected to.
   */
  relayMac?: boolean;
}

export interface SettingsNavItem {
  id: SettingsTopTab;
  label: string;
}

export interface SettingsNavGroup {
  id: SettingsGroupId;
  /** A heading, for a group that needs one. */
  label?: string;
  items: SettingsNavItem[];
}

export const DEFAULT_SETTINGS_TAB: SettingsTab = 'homes';

export const SETTINGS_PAGE_META: Record<SettingsTab, { label: string; description: string }> = {
  homes: {
    label: 'Homes',
    description: 'Every home you can use in Homecast, how it is connected, and who else has it.',
  },
  appearance: {
    label: 'Appearance',
    description: 'How Homecast looks on this device.',
  },
  notifications: {
    label: 'Notifications',
    description: 'What Homecast may send to this device. Every device keeps its own settings.',
  },
  account: {
    label: 'Account',
    description: 'Your Homecast sign-in and plan.',
  },
  advanced: {
    label: 'Advanced',
    description: 'Integrations, developer tools, and how Homecast runs on this device.',
  },
  plan: {
    label: 'Plan',
    description: 'What you are on, what it includes, and where its bills are.',
  },
  integrations: {
    label: 'Integrations',
    description: 'Apps and services that can reach your homes.',
  },
  agent: {
    label: 'Agent',
    description: 'What Homecast Agent may do, what it can reach, and how much of its allowance is left.',
  },
  'self-hosted-relay': {
    label: 'This Mac',
    description: 'How this Mac takes part in relaying your Apple Home.',
  },
};

/** The page each inner page opens from. */
export const SETTINGS_PARENT: Record<SettingsSubTab, SettingsTopTab> = {
  plan: 'account',
  integrations: 'advanced',
  agent: 'advanced',
  'self-hosted-relay': 'advanced',
};

export function isSubTab(tab: SettingsTab): tab is SettingsSubTab {
  return tab in SETTINGS_PARENT;
}

/** The rail entry a page belongs to: itself, or the page it opens from. */
export function topTabOf(tab: SettingsTab): SettingsTopTab {
  return isSubTab(tab) ? SETTINGS_PARENT[tab] : tab;
}

/**
 * What a page is called for this session. Only the relay page varies: a
 * Community phone's page is about the relay it is connected to, not a Mac it
 * is not.
 */
export function settingsPageLabel(tab: SettingsTab, flags: Pick<SettingsNavFlags, 'isCommunity' | 'relayMac'>): string {
  if (tab === 'self-hosted-relay' && flags.isCommunity && !flags.relayMac) return 'Relay';
  return SETTINGS_PAGE_META[tab].label;
}

function item(id: SettingsTopTab): SettingsNavItem {
  return { id, label: SETTINGS_PAGE_META[id].label };
}

/**
 * The rail: the homes, then the four pages.
 *
 * Only the homes have a heading, because that group is a list of names that
 * say nothing about Settings on their own. The pages are named by their rows,
 * so a heading over them would only repeat that they are settings.
 *
 * Notifications is a cloud feature; Community has none. Every other page is
 * always there — what varies is what is inside Account and Advanced.
 */
export function settingsNav(flags: SettingsNavFlags): SettingsNavGroup[] {
  const pages: SettingsNavItem[] = [item('appearance')];
  if (!flags.isCommunity) pages.push(item('notifications'));
  pages.push(item('account'), item('advanced'));

  return [
    { id: 'homes', label: 'Homes', items: [item('homes')] },
    { id: 'pages', items: pages },
  ];
}

/**
 * The pages that open from inside another, in the order their rows are listed.
 *
 *  - Plan is billing; Community has none.
 *  - Integrations is always there, because the apps you have signed in to are
 *    not a developer feature. Tokens and webhooks inside it still are.
 *  - Agent appears once the server has said the account has it.
 *  - The relay page only where there is a relay to talk about.
 */
export function visibleSubTabs(flags: SettingsNavFlags): SettingsSubTab[] {
  const tabs: SettingsSubTab[] = [];
  if (!flags.isCommunity && flags.planPage) tabs.push('plan');
  tabs.push('integrations');
  if (!flags.isCommunity && flags.agentAvailable) tabs.push('agent');
  if (flags.relayPage) tabs.push('self-hosted-relay');
  return tabs;
}

/** Every page this session can reach: the rail's, then the ones inside them. */
export function visibleSettingsTabs(flags: SettingsNavFlags): SettingsTab[] {
  return [...settingsNav(flags).flatMap(g => g.items.map(i => i.id)), ...visibleSubTabs(flags)];
}

export interface ResolvedSettingsTarget {
  tab: SettingsTab;
  /** A group on that page to scroll to. */
  anchor?: string;
}

const LEGACY_TARGETS: Record<LegacySettingsTab, ResolvedSettingsTarget> = {
  display: { tab: 'appearance' },
  // Sharing listed every home's people and links; each home's page holds its
  // own now, and the links that are no one home's are on Account.
  sharing: { tab: 'homes' },
  app: { tab: 'advanced' },
  'api-access': { tab: 'integrations', anchor: 'access-tokens' },
  webhooks: { tab: 'integrations', anchor: 'webhooks' },
  'local-mode': { tab: 'advanced', anchor: 'local-mode' },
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
    // Community's old "Community" pane was the Plan slot; what it said about
    // the edition is under Advanced → About.
    if (tab === 'plan' && flags.isCommunity) return { tab: 'advanced', anchor: 'about' };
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
  { label: 'Collection links', tab: 'homes', anchor: 'collection-links', group: 'Collection links' },
  { label: 'Connection and reliability', tab: 'homes', group: 'A home' },
  { label: 'People', tab: 'homes', group: 'A home', when: cloudOnly },
  { label: 'Share links and passcodes', tab: 'homes', group: 'A home' },
  { label: 'Analytics', tab: 'homes', group: 'A home' },
  { label: 'Cameras', tab: 'homes', group: 'A home', when: cloudOnly },
  { label: 'MQTT broker', tab: 'homes', group: 'A home', when: devOnly },
  { label: 'Remove from Homecast Cloud', tab: 'homes', group: 'A home', when: cloudOnly },

  // Appearance
  { label: 'Text size', tab: 'appearance' },
  { label: 'Compact tiles', tab: 'appearance' },
  { label: 'Automatic backgrounds', tab: 'appearance' },

  // Notifications
  { label: 'Allow notifications on this device', tab: 'notifications', anchor: 'this-device', group: 'This device', when: cloudOnly },
  { label: 'Send a test notification', tab: 'notifications', anchor: 'this-device', group: 'This device', when: cloudOnly },
  { label: 'Homes and automations', tab: 'notifications', anchor: 'homes', group: 'Homes and automations', when: cloudOnly },
  { label: 'Recent notifications', tab: 'notifications', anchor: 'recent', group: 'Recent notifications', when: cloudOnly },

  // Account
  { label: 'Name', tab: 'account', anchor: 'profile', group: 'Profile', when: cloudOnly },
  { label: 'Password', tab: 'account', anchor: 'profile', group: 'Profile', when: cloudOnly },
  { label: 'Sign out', tab: 'account', when: cloudOnly },
  { label: 'Delete account', tab: 'account', anchor: 'delete', group: 'Delete', when: cloudOnly },
  { label: 'Require Authentication', tab: 'account', anchor: 'relay-sign-in', group: 'Sign-in for this relay', when: communityOnly },
  { label: 'Users', tab: 'account', anchor: 'users', group: 'Users', when: communityOnly },
  { label: 'Reset and uninstall', tab: 'account', anchor: 'reset', group: 'Reset', when: communityOnly },

  // Account → Plan
  { label: 'Your plan', tab: 'plan', when: cloudOnly },
  { label: 'Manage subscription', tab: 'plan', when: cloudOnly },
  { label: 'Change accessories', tab: 'plan', when: cloudOnly },
  { label: 'Smart Deals', tab: 'plan', anchor: 'included', group: 'What your plan gives you', when: cloudOnly },
  { label: 'Compare plans', tab: 'plan', anchor: 'compare', group: 'Compare plans', when: cloudOnly },

  // Advanced
  { label: 'Developer Mode', tab: 'advanced', anchor: 'developer', group: 'Developer' },
  { label: 'Send activity logs', tab: 'advanced', anchor: 'developer', group: 'Developer', when: devOnly },
  { label: 'Request Log', tab: 'advanced', anchor: 'developer', group: 'Developer', when: devOnly },
  { label: 'Local Mode', tab: 'advanced', anchor: 'local-mode', group: 'Local Mode', when: f => f.developerMode && !f.isCommunity },
  { label: 'Open at Login', tab: 'advanced', anchor: 'startup', group: 'Startup' },
  { label: 'App Tutorial', tab: 'advanced', anchor: 'help', group: 'Help' },
  { label: 'Connection Setup', tab: 'advanced', anchor: 'help', group: 'Help' },
  { label: 'Version', tab: 'advanced', anchor: 'about', group: 'About' },
  { label: 'Switch to Homecast Cloud', tab: 'advanced', anchor: 'about', group: 'About', when: communityOnly },

  // Advanced → Integrations
  { label: 'Connected apps', tab: 'integrations', anchor: 'connected-apps', group: 'Connected apps' },
  { label: 'Endpoints', tab: 'integrations', anchor: 'endpoints', group: 'Endpoints', when: devOnly },
  { label: 'Access tokens', tab: 'integrations', anchor: 'access-tokens', group: 'Access tokens', when: devOnly },
  { label: 'Webhooks', tab: 'integrations', anchor: 'webhooks', group: 'Webhooks', when: devOnly },

  // Advanced → Agent
  { label: 'Agent allowance', tab: 'agent', when: f => !f.isCommunity && f.agentAvailable },
  { label: 'What Agent can reach', tab: 'agent', when: f => !f.isCommunity && f.agentAvailable },
  { label: 'What Agent remembers', tab: 'agent', when: f => !f.isCommunity && f.agentAvailable },

  // Advanced → the relay page
  { label: 'Self-hosted relay', tab: 'self-hosted-relay', when: f => !f.isCommunity && f.relayPage },
  { label: 'Relay name', tab: 'self-hosted-relay', when: communityOnly },
  { label: 'Local portal', tab: 'self-hosted-relay', when: communityOnly },
];

/**
 * The entries a query finds, best first.
 *
 * A filter over the names that are on screen, and nothing more: the query is
 * matched as typed against each setting's own name, its group and its page
 * (and, for a page inside another, the page it opens from). There is
 * deliberately no list of synonyms — guessing what someone meant from their
 * words is not this function's job, and a list of English aliases would be
 * exactly the phrase-matching the product avoids everywhere else. Names that
 * begin with the query come before names that merely contain it.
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
    const pages = [settingsPageLabel(entry.tab, flags), ...(isSubTab(entry.tab) ? [SETTINGS_PAGE_META[topTabOf(entry.tab)].label] : [])]
      .map(p => p.toLocaleLowerCase());
    let score = -1;
    if (label.startsWith(needle)) score = 0;
    else if (label.includes(needle)) score = 1;
    else if (pages.some(p => p.includes(needle)) || entry.group?.toLocaleLowerCase().includes(needle)) score = 2;
    if (score >= 0) scored.push({ entry, score, order });
  });
  scored.sort((a, b) => a.score - b.score || a.order - b.order);
  return scored.slice(0, limit).map(s => s.entry);
}
