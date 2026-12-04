import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS_TAB, SETTINGS_PAGE_META, SETTINGS_PARENT, SETTINGS_SEARCH_ENTRIES,
  resolveSettingsTab, searchSettings, settingsNav, settingsPageLabel, topTabOf, visibleSettingsTabs, visibleSubTabs,
  type SettingsNavFlags,
} from '../settings-nav';

const cloud: SettingsNavFlags = { isCommunity: false, developerMode: false, agentAvailable: true, relayPage: true, planPage: true, relayMac: true };
const community: SettingsNavFlags = { isCommunity: true, developerMode: false, agentAvailable: false, relayPage: true, planPage: false, relayMac: false };

describe('settingsNav', () => {
  it('is the homes under a heading, then four pages under none', () => {
    expect(settingsNav(cloud).map(g => [g.id, g.label, g.items.map(i => i.id)])).toEqual([
      ['homes', 'Homes', ['homes']],
      ['pages', undefined, ['appearance', 'notifications', 'account', 'advanced']],
    ]);
    expect(settingsNav(cloud)[1].items.map(i => i.label)).toEqual(['Appearance', 'Notifications', 'Account', 'Advanced']);
  });

  it('opens on Homes', () => {
    expect(DEFAULT_SETTINGS_TAB).toBe('homes');
    expect(visibleSettingsTabs(cloud)[0]).toBe('homes');
  });

  it('opens Plan from Account, and Integrations, Agent and the relay page from Advanced', () => {
    expect(SETTINGS_PARENT).toEqual({
      plan: 'account', integrations: 'advanced', agent: 'advanced', 'self-hosted-relay': 'advanced',
    });
    expect(topTabOf('plan')).toBe('account');
    expect(topTabOf('integrations')).toBe('advanced');
    expect(topTabOf('appearance')).toBe('appearance');
  });

  it('has no Notifications in Community, and nothing billed', () => {
    expect(settingsNav(community)[1].items.map(i => i.id)).toEqual(['appearance', 'account', 'advanced']);
    expect(visibleSubTabs(community)).toEqual(['integrations', 'self-hosted-relay']);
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

  it('keeps Integrations and Advanced whatever Developer Mode says', () => {
    for (const developerMode of [true, false]) {
      const tabs = visibleSettingsTabs({ ...cloud, developerMode });
      expect(tabs).toContain('integrations');
      expect(tabs).toContain('advanced');
    }
  });

  it('calls the relay page This Mac on the Mac, and Relay on a Community phone', () => {
    expect(settingsPageLabel('self-hosted-relay', cloud)).toBe('This Mac');
    expect(settingsPageLabel('self-hosted-relay', { ...community, relayMac: true })).toBe('This Mac');
    expect(settingsPageLabel('self-hosted-relay', community)).toBe('Relay');
    expect(settingsPageLabel('advanced', community)).toBe('Advanced');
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

  it('passes a visible page through, including one inside another', () => {
    expect(resolveSettingsTab('appearance', cloud)).toEqual({ tab: 'appearance' });
    expect(resolveSettingsTab('plan', cloud)).toEqual({ tab: 'plan' });
    expect(resolveSettingsTab('integrations', community)).toEqual({ tab: 'integrations' });
    expect(resolveSettingsTab('self-hosted-relay', cloud)).toEqual({ tab: 'self-hosted-relay' });
  });

  it('sends the pages that went to where their contents are now', () => {
    expect(resolveSettingsTab('display', cloud)).toEqual({ tab: 'appearance' });
    expect(resolveSettingsTab('sharing', cloud)).toEqual({ tab: 'homes' });
    expect(resolveSettingsTab('sharing', community)).toEqual({ tab: 'homes' });
    expect(resolveSettingsTab('app', cloud)).toEqual({ tab: 'advanced' });
    expect(resolveSettingsTab('api-access', cloud)).toEqual({ tab: 'integrations', anchor: 'access-tokens' });
    expect(resolveSettingsTab('webhooks', cloud)).toEqual({ tab: 'integrations', anchor: 'webhooks' });
    expect(resolveSettingsTab('local-mode', cloud)).toEqual({ tab: 'advanced', anchor: 'local-mode' });
  });

  it("sends Community's old Plan slot to Advanced → About", () => {
    expect(resolveSettingsTab('plan', community)).toEqual({ tab: 'advanced', anchor: 'about' });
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
    expect(searchSettings('developer mode', cloud)[0]).toMatchObject({ tab: 'advanced', anchor: 'developer' });
    expect(searchSettings('app tutorial', cloud)[0]).toMatchObject({ tab: 'advanced', anchor: 'help' });
    expect(searchSettings('your plan', cloud)[0]).toMatchObject({ tab: 'plan' });
    expect(searchSettings('share links', cloud)[0]).toMatchObject({ tab: 'homes' });
    expect(searchSettings('collection links', cloud)[0]).toMatchObject({ tab: 'homes', anchor: 'collection-links' });
  });

  it('no longer offers the display switches that were fixed at their defaults', () => {
    for (const gone of ['tab bar', 'group by room', 'show counts', 'home status', 'info-only', 'full width', 'homecast scenes']) {
      expect(searchSettings(gone, cloud), gone).toEqual([]);
    }
  });

  it('puts names that begin with the query before names that contain it', () => {
    const labels = searchSettings('a', cloud, 80).map(e => e.label);
    expect(labels.indexOf('Analytics')).toBeLessThan(labels.indexOf('Text size'));
  });

  it('finds every setting on a page by the page name', () => {
    const results = searchSettings('appearance', cloud, 50);
    expect(results.map(e => e.label)).toEqual(['Text size', 'Compact tiles', 'Automatic backgrounds']);
  });

  it('finds the pages inside Advanced by its name too', () => {
    const tabs = new Set(searchSettings('advanced', dev, 80).map(e => e.tab));
    expect(tabs).toEqual(new Set(['advanced', 'integrations', 'agent', 'self-hosted-relay']));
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

  it('gives every anchored entry the name of the group it scrolls to', () => {
    for (const entry of SETTINGS_SEARCH_ENTRIES) {
      if (entry.anchor) expect(entry.group, entry.label).toBeTruthy();
    }
  });

  it('has no two entries a result list could not tell apart', () => {
    const keys = SETTINGS_SEARCH_ENTRIES.map(e => `${e.tab}:${e.label}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
