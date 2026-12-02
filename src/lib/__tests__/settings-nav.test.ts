import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS_TAB, SETTINGS_PAGE_META, SETTINGS_SEARCH_ENTRIES, deviceGroupLabel,
  resolveSettingsTab, searchSettings, settingsNav, visibleSettingsTabs,
  type SettingsNavFlags,
} from '../settings-nav';

const cloud: SettingsNavFlags = { isCommunity: false, developerMode: false, agentAvailable: true, relayPage: true, planPage: true };
const community: SettingsNavFlags = { isCommunity: true, developerMode: false, agentAvailable: false, relayPage: true, planPage: false };

describe('settingsNav', () => {
  it('groups a cloud Mac as homes, preferences, access, account, device', () => {
    expect(settingsNav(cloud).map(g => [g.id, g.items.map(i => i.id)])).toEqual([
      ['homes', ['homes']],
      ['preferences', ['display', 'notifications', 'agent']],
      ['access', ['sharing', 'integrations']],
      ['account', ['plan', 'account']],
      ['device', ['self-hosted-relay', 'app']],
    ]);
  });

  it('opens on Homes', () => {
    expect(DEFAULT_SETTINGS_TAB).toBe('homes');
    expect(visibleSettingsTabs(cloud)[0]).toBe('homes');
  });

  it('leaves the device group for the host to name', () => {
    const device = settingsNav(cloud).find(g => g.id === 'device');
    expect(device?.label).toBeNull();
    expect(deviceGroupLabel('mac')).toBe('This Mac');
    expect(deviceGroupLabel('iphone')).toBe('This iPhone');
  });

  it('has no Notifications, Agent or Plan in Community', () => {
    const tabs = visibleSettingsTabs(community);
    expect(tabs).not.toContain('notifications');
    expect(tabs).not.toContain('agent');
    expect(tabs).not.toContain('plan');
    expect(tabs).toEqual(['homes', 'display', 'sharing', 'integrations', 'account', 'self-hosted-relay', 'app']);
  });

  it('shows Agent only when the account has it', () => {
    expect(visibleSettingsTabs({ ...cloud, agentAvailable: false })).not.toContain('agent');
  });

  it('shows Relay only on a device with a relay page', () => {
    expect(visibleSettingsTabs({ ...cloud, relayPage: false })).not.toContain('self-hosted-relay');
  });

  it('offers Plan only where its pane is built in', () => {
    expect(visibleSettingsTabs({ ...cloud, planPage: false })).not.toContain('plan');
    expect(resolveSettingsTab('plan', { ...cloud, planPage: false })).toEqual({ tab: 'homes' });
    // Community never has it, even in a build that carries the cloud package.
    expect(visibleSettingsTabs({ ...community, planPage: true })).not.toContain('plan');
  });

  it('keeps Integrations and App whatever Developer Mode says', () => {
    for (const developerMode of [true, false]) {
      const tabs = visibleSettingsTabs({ ...cloud, developerMode });
      expect(tabs).toContain('integrations');
      expect(tabs).toContain('app');
    }
  });

  it('describes every page', () => {
    for (const tab of visibleSettingsTabs({ ...cloud, developerMode: true })) {
      expect(SETTINGS_PAGE_META[tab].label).toBeTruthy();
      expect(SETTINGS_PAGE_META[tab].description).toBeTruthy();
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
    expect(resolveSettingsTab('plan', cloud)).toEqual({ tab: 'plan' });
    expect(resolveSettingsTab('sharing', community)).toEqual({ tab: 'sharing' });
  });

  it('sends the folded-in pages to where their contents went', () => {
    expect(resolveSettingsTab('api-access', cloud)).toEqual({ tab: 'integrations', anchor: 'access-tokens' });
    expect(resolveSettingsTab('webhooks', cloud)).toEqual({ tab: 'integrations', anchor: 'webhooks' });
    expect(resolveSettingsTab('local-mode', cloud)).toEqual({ tab: 'app', anchor: 'local-mode' });
  });

  it("sends Community's old Plan slot to App → About", () => {
    expect(resolveSettingsTab('plan', community)).toEqual({ tab: 'app', anchor: 'about' });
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
    expect(first).toMatchObject({ label: 'Text size', tab: 'display', anchor: 'text' });
  });

  it('puts names that begin with the query before names that contain it', () => {
    const labels = searchSettings('home', cloud, 50).map(e => e.label);
    expect(labels.indexOf('Home status')).toBeLessThan(labels.indexOf('Remove this home from the cloud relay'));
  });

  it('finds every setting on a page by the page name', () => {
    const results = searchSettings('display', cloud, 50);
    expect(results.length).toBeGreaterThan(5);
    expect(results.every(e => e.tab === 'display')).toBe(true);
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
