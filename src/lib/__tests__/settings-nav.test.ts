import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS_TAB, SETTINGS_PAGE_META, SETTINGS_SEARCH_ENTRIES,
  SETTINGS_PAGE_TONE, resolveSettingsTab, searchSettings, settingsNav, settingsPageLabel, settingsPhoneIndex,
  startupOnRelayPage, visibleSettingsTabs,
  type SettingsNavFlags,
} from '../settings-nav';

const cloud: SettingsNavFlags = { isCommunity: false, developerMode: false, agentAvailable: true, relayPage: true, planPage: true, relayMac: true };
const community: SettingsNavFlags = { isCommunity: true, developerMode: false, agentAvailable: false, relayPage: true, planPage: false, relayMac: false };

describe('settingsNav', () => {
  it('is the homes under a heading, then every other page by name, in three groups under none', () => {
    expect(settingsNav(cloud).map(g => [g.id, g.label, g.items.map(i => i.id)])).toEqual([
      ['homes', 'Homes', ['homes']],
      ['everyday', undefined, ['appearance', 'notifications', 'agent']],
      ['account', undefined, ['plan', 'account']],
      ['more', undefined, ['integrations', 'self-hosted-relay', 'help']],
    ]);
    expect(settingsNav(cloud).slice(1).flatMap(g => g.items.map(i => i.label))).toEqual([
      'Appearance', 'Notifications', 'Agent', 'Plan', 'Account', 'Connected apps', 'This Mac', 'Help & About',
    ]);
  });

  it('opens on Homes', () => {
    expect(DEFAULT_SETTINGS_TAB).toBe('homes');
    expect(visibleSettingsTabs(cloud)[0]).toBe('homes');
  });

  it('has every page in the menu: nothing opens from inside another', () => {
    // Plan was inside Account, and Agent, Integrations and the relay page
    // inside Advanced: four destinations the menu did not mention.
    const inMenu = new Set(settingsNav({ ...cloud, collectionLinks: true, unmatchedLinks: true, developerMode: true }).flatMap(g => g.items.map(i => i.id)));
    expect(inMenu).toEqual(new Set(Object.keys(SETTINGS_PAGE_META)));
    expect(Object.keys(SETTINGS_PAGE_META)).not.toContain('advanced');
  });

  it('has no Notifications, Agent or Plan in Community, and nothing billed', () => {
    expect(settingsNav(community).slice(1).map(g => g.items.map(i => i.id))).toEqual([
      ['appearance'],
      ['account'],
      ['integrations', 'self-hosted-relay', 'help'],
    ]);
  });

  it('shows Agent only when the account has it', () => {
    expect(visibleSettingsTabs({ ...cloud, agentAvailable: false })).not.toContain('agent');
    expect(visibleSettingsTabs(cloud)).toContain('agent');
  });

  it('has a relay page only on a device with one', () => {
    expect(visibleSettingsTabs({ ...cloud, relayPage: false })).not.toContain('self-hosted-relay');
  });

  it('offers Plan only where its pane is built in', () => {
    expect(visibleSettingsTabs({ ...cloud, planPage: false })).not.toContain('plan');
    expect(resolveSettingsTab('plan', { ...cloud, planPage: false })).toEqual({ tab: 'homes' });
    // Community never has it, even in a build that carries the cloud package.
    expect(visibleSettingsTabs({ ...community, planPage: true })).not.toContain('plan');
  });

  it('keeps Connected apps and Help & About whatever Developer Mode says', () => {
    for (const developerMode of [true, false]) {
      const tabs = visibleSettingsTabs({ ...cloud, developerMode });
      expect(tabs).toContain('integrations');
      expect(tabs).toContain('help');
    }
  });

  it('calls the relay page This Mac on the Mac, and Relay on a Community phone', () => {
    expect(settingsPageLabel('self-hosted-relay', cloud)).toBe('This Mac');
    expect(settingsPageLabel('self-hosted-relay', { ...community, relayMac: true })).toBe('This Mac');
    expect(settingsPageLabel('self-hosted-relay', community)).toBe('Relay');
    expect(settingsPageLabel('help', community)).toBe('Help & About');
    // The menu's row is named the same way as the page it opens.
    const relayRow = (flags: SettingsNavFlags) => settingsNav(flags).flatMap(g => g.items).find(i => i.id === 'self-hosted-relay');
    expect(relayRow(community)?.label).toBe('Relay');
    expect(relayRow(cloud)?.label).toBe('This Mac');
  });

  it("puts Open at Login on the Mac's own page only where this device is the relay Mac", () => {
    expect(startupOnRelayPage(cloud)).toBe(true);
    expect(startupOnRelayPage({ ...cloud, relayPage: false })).toBe(false);
    // A Community client's relay page is about another machine.
    expect(startupOnRelayPage(community)).toBe(false);
  });

  it('describes every page', () => {
    for (const tab of visibleSettingsTabs({ ...cloud, developerMode: true })) {
      expect(SETTINGS_PAGE_META[tab].label).toBeTruthy();
      expect(SETTINGS_PAGE_META[tab].description).toBeTruthy();
    }
  });

  it('keeps every page the cloud package names', () => {
    // Plan, Agent and the relay page draw their own headers from this table.
    for (const tab of ['plan', 'agent', 'self-hosted-relay'] as const) {
      expect(SETTINGS_PAGE_META[tab].label).toBeTruthy();
    }
  });
});

describe('resolveSettingsTab', () => {
  it('lands on the default when nothing, or nothing known, is asked for', () => {
    expect(resolveSettingsTab(undefined, cloud)).toEqual({ tab: 'homes' });
    expect(resolveSettingsTab(null, cloud)).toEqual({ tab: 'homes' });
    expect(resolveSettingsTab('no-such-page', cloud)).toEqual({ tab: 'homes' });
  });

  it('passes a visible page through', () => {
    expect(resolveSettingsTab('appearance', cloud)).toEqual({ tab: 'appearance' });
    expect(resolveSettingsTab('plan', cloud)).toEqual({ tab: 'plan' });
    expect(resolveSettingsTab('integrations', community)).toEqual({ tab: 'integrations' });
    expect(resolveSettingsTab('self-hosted-relay', cloud)).toEqual({ tab: 'self-hosted-relay' });
  });

  it('sends the pages that went to where their contents are now', () => {
    expect(resolveSettingsTab('display', cloud)).toEqual({ tab: 'appearance' });
    expect(resolveSettingsTab('sharing', cloud)).toEqual({ tab: 'homes' });
    expect(resolveSettingsTab('sharing', community)).toEqual({ tab: 'homes' });
    expect(resolveSettingsTab('app', cloud)).toEqual({ tab: 'help' });
    // Advanced itself: its pages are in the menu and the rest is Help & About.
    expect(resolveSettingsTab('advanced', cloud)).toEqual({ tab: 'help' });
    expect(resolveSettingsTab('advanced', community)).toEqual({ tab: 'help' });
    expect(resolveSettingsTab('api-access', cloud)).toEqual({ tab: 'integrations', anchor: 'access-tokens' });
    expect(resolveSettingsTab('webhooks', cloud)).toEqual({ tab: 'integrations', anchor: 'webhooks' });
    expect(resolveSettingsTab('local-mode', cloud)).toEqual({ tab: 'help', anchor: 'local-mode' });
  });

  it("sends Community's old Plan slot to Help & About → About", () => {
    expect(resolveSettingsTab('plan', community)).toEqual({ tab: 'help', anchor: 'about' });
  });

  it('falls back when the page is hidden for this session', () => {
    expect(resolveSettingsTab('agent', { ...cloud, agentAvailable: false })).toEqual({ tab: 'homes' });
    expect(resolveSettingsTab('notifications', community)).toEqual({ tab: 'homes' });
    expect(resolveSettingsTab('self-hosted-relay', { ...cloud, relayPage: false })).toEqual({ tab: 'homes' });
  });
});

describe('searchSettings', () => {
  const dev = { ...cloud, developerMode: true };

  it('finds nothing for an empty query', () => {
    expect(searchSettings('', cloud)).toEqual([]);
    expect(searchSettings('   ', cloud)).toEqual([]);
  });

  it('finds a setting by its on-screen name, whatever the case', () => {
    const [first] = searchSettings('TEXT SIZE', cloud);
    expect(first).toMatchObject({ label: 'Text size', tab: 'appearance' });
  });

  it('finds the settings that moved, where they went', () => {
    expect(searchSettings('compact', cloud)[0]).toMatchObject({ label: 'Compact tiles', tab: 'appearance' });
    expect(searchSettings('developer mode', cloud)[0]).toMatchObject({ tab: 'help', anchor: 'developer' });
    expect(searchSettings('app tutorial', cloud)[0]).toMatchObject({ tab: 'help', anchor: 'help' });
    expect(searchSettings('your plan', cloud)[0]).toMatchObject({ tab: 'plan' });
    expect(searchSettings('collection links', cloud)).toEqual([]);
    expect(searchSettings('unmatched links', cloud)).toEqual([]);
    expect(searchSettings('collection links', { ...cloud, collectionLinks: true })[0].tab).toBe('collection-links');
    expect(searchSettings('unmatched links', { ...cloud, unmatchedLinks: true })[0].tab).toBe('unmatched-links');
    expect(searchSettings('room pictures', cloud)[0]).toMatchObject({ tab: 'appearance' });
  });

  it("says which of a home's pages a thing is on", () => {
    expect(searchSettings('share links', cloud)[0]).toMatchObject({ tab: 'homes', homePage: 'sharing' });
    expect(searchSettings('people', cloud)[0]).toMatchObject({ tab: 'homes', homePage: 'sharing' });
    expect(searchSettings('analytics', cloud)[0]).toMatchObject({ tab: 'homes', homePage: 'analytics' });
    expect(searchSettings('connection and', cloud)[0]).toMatchObject({ tab: 'homes', homePage: 'overview' });
    expect(searchSettings('mqtt', dev)[0]).toMatchObject({ tab: 'homes', homePage: 'mqtt' });
  });

  it('finds Add a home, and opens the ways to add one', () => {
    expect(searchSettings('add a home', cloud)[0]).toMatchObject({ tab: 'homes', add: true });
  });

  it('finds Open at Login on whichever page has it', () => {
    expect(searchSettings('open at login', cloud).map(e => e.tab)).toEqual(['self-hosted-relay']);
    expect(searchSettings('open at login', { ...cloud, relayPage: false }).map(e => e.tab)).toEqual(['help']);
  });

  it('finds the home screen switches on Appearance, under their group', () => {
    for (const back of ['group by room', 'show counts', 'home status', 'info-only']) {
      expect(searchSettings(back, cloud)[0], back).toMatchObject({ tab: 'appearance', anchor: 'home-screen' });
    }
  });

  it('does not list a row that is only on some devices, or a switch that left Settings', () => {
    for (const gone of ['tab bar', 'full width', 'homecast scenes']) {
      expect(searchSettings(gone, cloud), gone).toEqual([]);
    }
  });

  it('puts names that begin with the query before names that contain it', () => {
    const labels = searchSettings('a', cloud, 80).map(e => e.label);
    expect(labels.indexOf('Analytics')).toBeLessThan(labels.indexOf('Text size'));
  });

  it('finds every setting on a page by the page name', () => {
    const results = searchSettings('appearance', cloud, 50);
    expect(results.map(e => e.label)).toEqual([
      'Text size', 'Compact tiles', 'Group by room', 'Show counts', 'Home status', 'Hide info-only accessories', 'Room pictures',
    ]);
  });

  it('has nothing called Advanced to find any more', () => {
    expect(searchSettings('advanced', dev, 80)).toEqual([]);
  });

  it('never offers a setting this session cannot reach', () => {
    expect(searchSettings('webhooks', cloud)).toEqual([]);
    expect(searchSettings('webhooks', dev).map(e => e.tab)).toEqual(['integrations']);
    expect(searchSettings('smart deals', community)).toEqual([]);
    expect(searchSettings('require authentication', cloud)).toEqual([]);
    expect(searchSettings('require authentication', community)).toHaveLength(1);
  });

  it('caps the list', () => {
    expect(searchSettings('a', dev, 3)).toHaveLength(3);
  });

  it('matches on names only — there is no list of other words for a setting', () => {
    // "font" is not what any setting is called; Text size is.
    expect(searchSettings('font', cloud)).toEqual([]);
  });
});

describe('the search catalog', () => {
  it('points every entry at a page that exists', () => {
    for (const entry of SETTINGS_SEARCH_ENTRIES) {
      expect(SETTINGS_PAGE_META[entry.tab], entry.label).toBeTruthy();
    }
  });

  it('says where every named group is: a place on the page, or one of a home\'s pages', () => {
    // A group's name is shown beside the result. Not every anchor has one —
    // a page's only card has no heading to name.
    for (const entry of SETTINGS_SEARCH_ENTRIES) {
      if (entry.group) expect(entry.anchor ?? entry.homePage, entry.label).toBeTruthy();
    }
  });

  it("keeps a home's pages to the home", () => {
    for (const entry of SETTINGS_SEARCH_ENTRIES) {
      if (entry.homePage || entry.add) expect(entry.tab, entry.label).toBe('homes');
    }
  });

  it('has no two entries a result list could not tell apart', () => {
    const keys = SETTINGS_SEARCH_ENTRIES.map(e => `${e.tab}:${e.label}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('settingsPhoneIndex', () => {
  const ids = (flags: SettingsNavFlags, accountCard: boolean) =>
    settingsPhoneIndex(settingsNav(flags), accountCard).map(g => g.items.map(i => i.id));

  it('is the menu as it stands when there is nobody to head it', () => {
    expect(settingsPhoneIndex(settingsNav(cloud), false)).toEqual(settingsNav(cloud));
  });

  it('drops Account and Plan: the card stands for one and Account lists the other', () => {
    expect(ids(cloud, true)).toEqual([
      ['homes'],
      ['appearance', 'notifications', 'agent'],
      ['integrations', 'self-hosted-relay', 'help'],
    ]);
  });

  it('is the same without a Plan page', () => {
    expect(ids(community, true)).toEqual([
      ['homes'],
      ['appearance'],
      ['integrations', 'self-hosted-relay', 'help'],
    ]);
  });

  it('never lists a page twice, and loses only Account and Plan', () => {
    for (const flags of [cloud, community, { ...cloud, relayPage: false, planPage: false }]) {
      const before = settingsNav(flags).flatMap(g => g.items.map(i => i.id)).filter(id => id !== 'account' && id !== 'plan').sort();
      const after = ids(flags, true).flat().sort();
      expect(after).toEqual(before);
    }
  });
});

describe('SETTINGS_PAGE_TONE', () => {
  it('gives every page a colour, and no two pages in the menu the same one', () => {
    const pages = settingsNav(cloud).flatMap(g => g.items.map(i => i.id));
    const tones = pages.map(id => SETTINGS_PAGE_TONE[id]);
    expect(tones.every(Boolean)).toBe(true);
    expect(new Set(tones).size).toBe(tones.length);
  });
});
