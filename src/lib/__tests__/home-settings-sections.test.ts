/**
 * The home section catalog decides what a home's settings page shows: who gets
 * the People group, and which rows the Features group lists, in what order.
 * The gates are pinned here rather than left to the page.
 */

import { describe, it, expect } from 'vitest';
import {
  HOME_SETTINGS_SECTION_ORDER,
  canManageHome,
  homeSettingsGroups,
  visibleHomeSettingsSections,
  type HomeSettingsSectionFlags,
} from '@/lib/home-settings-sections';

const CLOUD: HomeSettingsSectionFlags = {
  isCommunity: false,
  developerMode: false,
  mqttBridgeAvailable: false,
  canManageMembers: true,
};

const flags = (overrides: Partial<HomeSettingsSectionFlags> = {}): HomeSettingsSectionFlags => ({
  ...CLOUD,
  ...overrides,
});

describe('visibleHomeSettingsSections', () => {
  it('shows the always-on sections for a plain cloud home', () => {
    expect(visibleHomeSettingsSections(flags())).toEqual([
      'members',
      'analytics',
      'cameras',
      'appleHome',
      'notifications',
    ]);
  });

  it('no longer has a Home Screen section — Settings has no Homecast scenes switch', () => {
    expect(HOME_SETTINGS_SECTION_ORDER).not.toContain('home-screen');
  });

  it('shows Members only to someone who can manage the home', () => {
    // The server refuses the list to control and view members.
    expect(visibleHomeSettingsSections(flags({ canManageMembers: false }))).not.toContain('members');
    expect(visibleHomeSettingsSections(flags({ canManageMembers: true }))[0]).toBe('members');
  });

  it('hides Members in Community mode — logins there are relay-wide, not per home', () => {
    expect(visibleHomeSettingsSections(flags({ isCommunity: true }))).not.toContain('members');
  });

  it('shows Cameras to every cloud home and none in Community — the row explains when it is unavailable', () => {
    expect(visibleHomeSettingsSections(flags())).toContain('cameras');
    expect(visibleHomeSettingsSections(flags({ isCommunity: true }))).not.toContain('cameras');
  });

  it('hides Notifications in Community mode — push has no backend there', () => {
    const visible = visibleHomeSettingsSections(flags({ isCommunity: true }));
    expect(visible).not.toContain('notifications');
    expect(visible).toEqual(['analytics']);
  });

  it('hides MQTT unless developer mode is on', () => {
    expect(visibleHomeSettingsSections(flags())).not.toContain('mqtt');
    expect(visibleHomeSettingsSections(flags({ developerMode: true }))).toContain('mqtt');
  });

  it('hides MQTT in Community mode when there is no native bridge to talk to', () => {
    // Cloud serves brokers over GraphQL, so the bridge is irrelevant there...
    expect(
      visibleHomeSettingsSections(flags({ developerMode: true, mqttBridgeAvailable: false })),
    ).toContain('mqtt');
    // ...but in CE the bridge is the only source, and a row with nothing behind
    // it is a dead end rather than the empty heading it used to be.
    expect(
      visibleHomeSettingsSections(flags({ isCommunity: true, developerMode: true, mqttBridgeAvailable: false })),
    ).not.toContain('mqtt');
    expect(
      visibleHomeSettingsSections(flags({ isCommunity: true, developerMode: true, mqttBridgeAvailable: true })),
    ).toContain('mqtt');
  });

  it('always returns sections in the canonical order, never the flag order', () => {
    const visible = visibleHomeSettingsSections(flags({ developerMode: true, mqttBridgeAvailable: true }));
    const canonical = HOME_SETTINGS_SECTION_ORDER.filter(id => visible.includes(id));
    expect(visible).toEqual(canonical);
  });
});

describe('homeSettingsGroups', () => {
  it('cuts the list into the People group and the Features rows', () => {
    const groups = homeSettingsGroups(visibleHomeSettingsSections(flags({ developerMode: true })));
    expect(groups).toEqual({ people: true, features: ['analytics', 'cameras', 'appleHome', 'notifications', 'mqtt'] });
  });

  it('has no People group for someone who cannot manage the home', () => {
    expect(homeSettingsGroups(visibleHomeSettingsSections(flags({ canManageMembers: false }))).people).toBe(false);
  });

  it('always has a feature to list, even in Community', () => {
    expect(homeSettingsGroups(visibleHomeSettingsSections(flags({ isCommunity: true }))).features).toEqual(['analytics']);
  });

  it('keeps the order it is given and drops an id it does not know', () => {
    // An older caller may still pass the section that moved to Display.
    expect(homeSettingsGroups(['mqtt', 'home-screen', 'cameras'])).toEqual({ people: false, features: ['mqtt', 'cameras'] });
  });
});

describe('canManageHome', () => {
  it('treats a home with no role as your own', () => {
    expect(canManageHome(undefined)).toBe(true);
    expect(canManageHome(null)).toBe(true);
  });

  it('allows owners and admins, and nobody else', () => {
    expect(canManageHome('owner')).toBe(true);
    expect(canManageHome('admin')).toBe(true);
    expect(canManageHome('control')).toBe(false);
    expect(canManageHome('view')).toBe(false);
  });
});
