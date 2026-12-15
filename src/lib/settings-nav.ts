/**
 * What Settings contains, and where each thing is.
 *
 * One catalog read by three places: the desktop menu, the phone's index, and
 * search — so they cannot disagree about which pages exist or what they are
 * called. It is a leaf on purpose (no React, no `window`): every impure input
 * arrives as a flag, which is what makes the gates testable without a DOM.
 *
 * Settings is the homes, then every other page by name. For a while it was
 * the homes and four pages, with Plan inside Account and Agent, Integrations
 * and the relay page inside Advanced: a short menu, and four real
 * destinations that nothing in it mentioned. Nothing opens from inside
 * another page now. Advanced is gone; what was left of it once its pages
 * moved out is Help & About.
 *
 * A home's own pages (Overview, Sharing, Analytics…) are not here: they are
 * that home's, and `lib/home-settings-sections` decides them.
 */

import type { SettingsTone } from './settings-tones';
import type { HomePageId } from './home-settings-sections';

/** Every page Settings can show. All of them are in the menu. */
export type CrossHomeLinksTab = 'collection-links' | 'unmatched-links';
export type SettingsTab =
  | CrossHomeLinksTab
  | 'homes'
  | 'appearance'
  | 'notifications'
  | 'agent'
  | 'plan'
  | 'account'
  | 'integrations'
  | 'self-hosted-relay'
  | 'help';

/**
 * Pages that existed before and were folded into others. Deep links still
 * carry these (`?settings=display`, an older app build's `openSettingsTo`, the
 * cloud package's links), so they resolve rather than land on nothing.
 */
export type LegacySettingsTab = 'display' | 'sharing' | 'app' | 'api-access' | 'webhooks' | 'local-mode' | 'advanced';

export type AnySettingsTab = SettingsTab | LegacySettingsTab;

/** The menu's groups. Only the homes have a heading; a rule sets the rest apart. */
export type SettingsGroupId = 'homes' | 'everyday' | 'account' | 'more';

export interface SettingsNavFlags {
  /** Only surface the independent lists when the account has links in them. */
  collectionLinks?: boolean;
  unmatchedLinks?: boolean;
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
  id: SettingsTab;
  label: string;
}

export interface SettingsNavGroup {
  id: SettingsGroupId;
  /** A heading, for a group that needs one. */
  label?: string;
  items: SettingsNavItem[];
}

export const DEFAULT_SETTINGS_TAB: SettingsTab = 'homes';

/**
 * Each page's colour, for its icon tile on a phone. Homes are orange as the
 * Home app is; the rest follow what iOS gives the nearest thing of its own.
 */
export const SETTINGS_PAGE_TONE: Record<SettingsTab, SettingsTone> = {
  homes: 'orange',
  'collection-links': 'blue',
  'unmatched-links': 'grey',
  appearance: 'blue',
  notifications: 'red',
  agent: 'purple',
  plan: 'green',
  account: 'grey',
  integrations: 'mint',
  'self-hosted-relay': 'graphite',
  help: 'cyan',
};

export const SETTINGS_PAGE_META: Record<SettingsTab, { label: string; description: string }> = {
  'collection-links': {
    label: 'Collection links',
    description: 'Collections can include rooms and accessories from several homes.',
  },
  'unmatched-links': {
    label: 'Unmatched links',
    description: 'Homecast couldn’t match these links to a current home. You can still review or remove access here.',
  },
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
  agent: {
    label: 'Agent',
    description: 'What Homecast Agent may do, what it can reach, and how much of its allowance is left.',
  },
  plan: {
    label: 'Plan',
    description: 'What you are on, what it includes, and where its bills are.',
  },
  account: {
    label: 'Account',
    description: 'Your Homecast sign-in.',
  },
  integrations: {
    label: 'Connected apps',
    description: 'Apps you signed in to with your Homecast account, and other software that can reach your homes.',
  },
  'self-hosted-relay': {
    label: 'This Mac',
    description: 'How this Mac takes part in relaying your Apple Home.',
  },
  help: {
    label: 'Help & About',
    description: 'The tutorial, the version you are running, and developer tools.',
  },
};

/**
 * What a page is called for this session. Only the relay page varies: a
 * Community phone's page is about the relay it is connected to, not a Mac it
 * is not.
 */
export function settingsPageLabel(tab: SettingsTab, flags: Pick<SettingsNavFlags, 'isCommunity' | 'relayMac'>): string {
  if (tab === 'self-hosted-relay' && flags.isCommunity && !flags.relayMac) return 'Relay';
  return SETTINGS_PAGE_META[tab].label;
}

function item(id: SettingsTab): SettingsNavItem {
  return { id, label: SETTINGS_PAGE_META[id].label };
}

/**
 * The menu: the homes, then every other page, in three small groups.
 *
 * Only the homes have a heading, because that group is a list of names that
 * say nothing about Settings on their own. The pages are named by their rows,
 * so a heading over them would only repeat that they are settings.
 *
 *  - What you change day to day: Appearance, Notifications, Agent.
 *    Notifications is a cloud feature and Community has none; Agent appears
 *    once the server has said the account has it.
 *  - What is yours: Plan (billing — Community has none, and neither does a
 *    build without the cloud package) and Account.
 *  - The rest: Connected apps — always there, because the apps you have
 *    signed in to are not a developer feature — the relay page where there is
 *    a relay to talk about, and Help & About.
 */
export function settingsNav(flags: SettingsNavFlags): SettingsNavGroup[] {
  const homes = [item('homes')];
  if (flags.collectionLinks) homes.push(item('collection-links'));
  if (flags.unmatchedLinks) homes.push(item('unmatched-links'));
  const everyday: SettingsNavItem[] = [item('appearance')];
  if (!flags.isCommunity) everyday.push(item('notifications'));
  if (!flags.isCommunity && flags.agentAvailable) everyday.push(item('agent'));

  const account: SettingsNavItem[] = [];
  if (!flags.isCommunity && flags.planPage) account.push(item('plan'));
  account.push(item('account'));

  const more: SettingsNavItem[] = [item('integrations')];
  if (flags.relayPage) more.push({ id: 'self-hosted-relay', label: settingsPageLabel('self-hosted-relay', flags) });
  more.push(item('help'));

  return [
    { id: 'homes', label: 'Homes', items: homes },
    { id: 'everyday', items: everyday },
    { id: 'account', items: account },
    { id: 'more', items: more },
  ];
}

/**
 * The menu as a phone's index lists it.
 *
 * With `accountCard`, who is signed in is a card at the head of the index, as
 * on iOS. It names the plan and opens the Account page, and Plan is a row
 * there — so neither Account nor Plan is also a row of the index.
 *
 * Without it (nobody to name: a relay's own owner, a browser on the LAN with
 * no login) the index is the menu as it stands.
 */
export function settingsPhoneIndex(groups: SettingsNavGroup[], accountCard: boolean): SettingsNavGroup[] {
  if (!accountCard) return groups;
  return groups
    .map(group => (group.id === 'account'
      ? { ...group, items: group.items.filter(entry => entry.id !== 'account' && entry.id !== 'plan') }
      : group))
    .filter(group => group.items.length > 0);
}

/** On a phone with the account card, Plan opens from Account and steps back to it. */
export const PHONE_PLAN_PARENT: SettingsTab = 'account';

/** Every page this session can reach, in the menu's order. */
export function visibleSettingsTabs(flags: SettingsNavFlags): SettingsTab[] {
  return settingsNav(flags).flatMap(g => g.items.map(i => i.id));
}

export interface ResolvedSettingsTarget {
  tab: SettingsTab;
  /** A group on that page to scroll to. */
  anchor?: string;
}

const LEGACY_TARGETS: Record<LegacySettingsTab, ResolvedSettingsTarget> = {
  display: { tab: 'appearance' },
  // Sharing listed every home's people and links; each home's Sharing page
  // holds its own now. Cross-home links have their own entries in Homes.
  sharing: { tab: 'homes' },
  app: { tab: 'help' },
  // Advanced held the developer tools, startup, help and the version. Its
  // pages are in the menu now and the rest is Help & About.
  advanced: { tab: 'help' },
  'api-access': { tab: 'integrations', anchor: 'access-tokens' },
  webhooks: { tab: 'integrations', anchor: 'webhooks' },
  'local-mode': { tab: 'help', anchor: 'local-mode' },
};

const KNOWN_TABS = new Set<string>(Object.keys(SETTINGS_PAGE_META));

/**
 * Turn whatever a caller or a URL asked for into a page this session has.
 *
 * Anything unknown, hidden or missing lands on the default rather than a blank
 * pane — a `?settings=` value is typed by people and survives across versions.
 * An anchor asked for on an old page comes along to the page it became
 * (`advanced` + `developer` is Help & About's Developer group).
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
    // the edition is under Help & About → About.
    if (tab === 'plan' && flags.isCommunity) return { tab: 'help', anchor: 'about' };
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
  /** For something a home has: which of the home's pages it is on. */
  homePage?: HomePageId;
  /** On Homes: open the ways to add one. */
  add?: boolean;
  /** Entry is only offered when this holds. */
  when?: (flags: SettingsNavFlags) => boolean;
}

const cloudOnly = (f: SettingsNavFlags) => !f.isCommunity;
const communityOnly = (f: SettingsNavFlags) => f.isCommunity;
const devOnly = (f: SettingsNavFlags) => f.developerMode;

/**
 * Whether Open at Login is on the relay page. It is the Mac's own switch, so
 * it sits on "This Mac" — which exists only where this device is the relay Mac.
 */
export function startupOnRelayPage(flags: Pick<SettingsNavFlags, 'relayPage' | 'relayMac'>): boolean {
  return flags.relayPage && !!flags.relayMac;
}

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
  { label: 'Add a home', tab: 'homes', add: true },
  { label: 'Move to cloud', tab: 'homes', add: true, when: cloudOnly },
  { label: 'Finish setting up', tab: 'homes', anchor: 'setup', group: 'Finish setting up', when: cloudOnly },
  { label: 'Homes shared with you', tab: 'homes', anchor: 'shared-homes', group: 'Shared with you', when: cloudOnly },

  // A home's own pages
  { label: 'Connection and reliability', tab: 'homes', group: 'A home', homePage: 'overview' },
  { label: 'Remove from Homecast Cloud', tab: 'homes', group: 'A home', homePage: 'overview', when: cloudOnly },
  { label: 'Collection links', tab: 'collection-links' },
  { label: 'Unmatched links', tab: 'unmatched-links' },
  { label: 'People', tab: 'homes', group: 'A home', homePage: 'sharing', when: cloudOnly },
  { label: 'Share links and passcodes', tab: 'homes', group: 'A home', homePage: 'sharing' },
  { label: 'Analytics', tab: 'homes', group: 'A home', homePage: 'analytics' },
  { label: 'Cameras', tab: 'homes', group: 'A home', homePage: 'cameras', when: cloudOnly },
  { label: 'Apple Home', tab: 'homes', group: 'A home', homePage: 'appleHome', when: cloudOnly },
  { label: 'Notifications from a home', tab: 'homes', group: 'A home', homePage: 'notifications', when: cloudOnly },
  { label: 'MQTT broker', tab: 'homes', group: 'A home', homePage: 'mqtt', when: devOnly },

  // Appearance
  { label: 'Text size', tab: 'appearance' },
  { label: 'Compact tiles', tab: 'appearance' },
  // Tab bar (a phone's) and Full width (a browser window's) are not listed:
  // each is on the page only where it does something, and a result that
  // opens a page without its row is worse than none.
  { label: 'Group by room', tab: 'appearance', anchor: 'home-screen', group: 'Home screen' },
  { label: 'Show counts', tab: 'appearance', anchor: 'home-screen', group: 'Home screen' },
  { label: 'Home status', tab: 'appearance', anchor: 'home-screen', group: 'Home screen' },
  { label: 'Hide info-only accessories', tab: 'appearance', anchor: 'home-screen', group: 'Home screen' },
  { label: 'Room pictures', tab: 'appearance', anchor: 'home-screen', group: 'Home screen' },

  // Notifications
  { label: 'Notifications on this device', tab: 'notifications', anchor: 'this-device', when: cloudOnly },
  { label: 'Send a test', tab: 'notifications', when: cloudOnly },
  { label: 'Homes and their automations', tab: 'notifications', anchor: 'homes', group: 'Homes', when: cloudOnly },
  { label: 'Recent notifications', tab: 'notifications', anchor: 'recent', when: cloudOnly },

  // Agent
  { label: 'Agent allowance', tab: 'agent', when: f => !f.isCommunity && f.agentAvailable },
  { label: 'What Agent can reach', tab: 'agent', when: f => !f.isCommunity && f.agentAvailable },
  { label: 'What Agent remembers', tab: 'agent', when: f => !f.isCommunity && f.agentAvailable },

  // Plan
  { label: 'Your plan', tab: 'plan', when: cloudOnly },
  { label: 'Manage subscription', tab: 'plan', when: cloudOnly },
  { label: 'Change accessories', tab: 'plan', when: cloudOnly },
  { label: 'Smart Deals', tab: 'plan', anchor: 'included', group: 'What your plan gives you', when: cloudOnly },
  { label: 'Compare plans', tab: 'plan', anchor: 'compare', group: 'Compare plans', when: cloudOnly },

  // Account
  { label: 'Name', tab: 'account', anchor: 'profile', when: cloudOnly },
  { label: 'Password', tab: 'account', anchor: 'profile', when: cloudOnly },
  { label: 'Sign out', tab: 'account', when: cloudOnly },
  { label: 'Delete account', tab: 'account', anchor: 'delete', when: cloudOnly },
  { label: 'Require Authentication', tab: 'account', anchor: 'relay-sign-in', group: 'Sign-in for this relay', when: communityOnly },
  { label: 'Users', tab: 'account', anchor: 'users', group: 'Users', when: communityOnly },
  { label: 'Reset and uninstall', tab: 'account', anchor: 'reset', group: 'Reset', when: communityOnly },

  // Connected apps
  { label: 'Connected apps', tab: 'integrations', anchor: 'connected-apps' },
  { label: 'Endpoints', tab: 'integrations', anchor: 'endpoints', group: 'Endpoints', when: devOnly },
  { label: 'Access tokens', tab: 'integrations', anchor: 'access-tokens', group: 'Access tokens', when: devOnly },
  { label: 'Webhooks', tab: 'integrations', anchor: 'webhooks', group: 'Webhooks', when: devOnly },

  // The relay page
  { label: 'Self-hosted relay', tab: 'self-hosted-relay', when: f => !f.isCommunity && f.relayPage },
  { label: 'Relay name', tab: 'self-hosted-relay', when: communityOnly },
  { label: 'Local portal', tab: 'self-hosted-relay', when: communityOnly },
  // Open at Login is the Mac's, so it is on the Mac's own page where there is
  // one, and with the rest of the app's switches where there is not.
  { label: 'Open at Login', tab: 'self-hosted-relay', anchor: 'startup', group: 'Startup', when: startupOnRelayPage },
  { label: 'Open at Login', tab: 'help', anchor: 'startup', group: 'Startup', when: f => !startupOnRelayPage(f) },

  // Help & About
  { label: 'App Tutorial', tab: 'help', anchor: 'help', group: 'Help' },
  { label: 'Connection Setup', tab: 'help', anchor: 'help', group: 'Help' },
  { label: 'Version', tab: 'help', anchor: 'about', group: 'About' },
  { label: 'Legal', tab: 'help', anchor: 'about', group: 'About' },
  { label: 'Switch to Homecast Cloud', tab: 'help', anchor: 'about', group: 'About', when: communityOnly },
  { label: 'Developer Mode', tab: 'help', anchor: 'developer', group: 'Developer' },
  { label: 'Send activity logs', tab: 'help', anchor: 'developer', group: 'Developer', when: devOnly },
  { label: 'Request Log', tab: 'help', anchor: 'developer', group: 'Developer', when: devOnly },
  { label: 'Local Mode', tab: 'help', anchor: 'local-mode', group: 'Local Mode', when: f => f.developerMode && !f.isCommunity },
];

/**
 * The entries a query finds, best first.
 *
 * A filter over the names that are on screen, and nothing more: the query is
 * matched as typed against each setting's own name, its group and its page. There is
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
    const page = settingsPageLabel(entry.tab, flags).toLocaleLowerCase();
    let score = -1;
    if (label.startsWith(needle)) score = 0;
    else if (label.includes(needle)) score = 1;
    else if (page.includes(needle) || entry.group?.toLocaleLowerCase().includes(needle)) score = 2;
    if (score >= 0) scored.push({ entry, score, order });
  });
  scored.sort((a, b) => a.score - b.score || a.order - b.order);
  return scored.slice(0, limit).map(s => s.entry);
}
