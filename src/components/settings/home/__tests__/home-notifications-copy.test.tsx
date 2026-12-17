// @vitest-environment jsdom
//
// What this home's notification switch actually does, said in words.
//
// The row is a name and a switch, which is the same shape as the Automations
// page next door, where a switch means something else entirely. So its
// description is the only thing telling the two apart, and the old screen's
// said "turn off individual automations that send notifications". A reporter
// read that the way it is written: as turning the automation off. It silences
// the notification; the automation carries on running.
//
// The automations' own switches have since moved to Settings → Notifications,
// listed under their home. What is guarded here is what stayed: the home's
// switch says what it silences and what it leaves alone, says it is this
// device's answer, and still tells you how many automations sit behind it and
// where to choose between them.
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';

// config.ts reads localStorage at module scope, which jsdom doesn't provide here.
vi.mock('@/lib/config', () => ({
  isCommunity: false,
  getCommunityMode: () => null,
  isRelayMode: () => false,
  isClientMode: () => false,
  isRelaySetupComplete: () => false,
  config: { isCommunity: false, apiBase: 'https://api.test', graphqlUrl: 'https://api.test/', wsUrl: 'wss://api.test/ws' },
}));

// The mutes hook talks to the server and to a device fingerprint; neither is
// what this test is about.
const mutes = vi.hoisted(() => ({
  deviceMuted: false,
  muted: new Set<string>(),
  setMute: vi.fn(),
}));
vi.mock('@/hooks/useNotificationMutes', () => ({
  useNotificationMutes: () => ({
    platform: 'ios',
    fingerprint: 'ios-test',
    deviceMuted: mutes.deviceMuted,
    isSaving: false,
    setMute: mutes.setMute,
    isMuted: (scope: string, id: string) => mutes.muted.has(`${scope}:${id}`),
  }),
}));

import { HC_AUTOMATIONS } from '@/lib/graphql/queries';
import { HomeNotificationsSection } from '../HomeNotificationsSection';
import { SettingsLayoutProvider } from '../../kit';

const automation = (id: string, name: string, type = 'notify') => ({
  __typename: 'StoredEntityInfo',
  id: `ent-${id}`,
  entityType: 'hc_automation',
  entityId: id,
  parentId: 'HOME-1',
  dataJson: JSON.stringify({ id, name, enabled: true, triggers: [], actions: [{ id: 'a1', type, config: {} }] }),
  updatedAt: '2026-08-28T00:00:00Z',
});

const mocks = (automations: unknown[]) => [{
  request: { query: HC_AUTOMATIONS, variables: { homeId: 'HOME-1' } },
  result: { data: { hcAutomations: automations } },
}];

const navigate = vi.fn();

function renderSection(automations: unknown[] = [automation('auto-1', 'Notify Annex Lights')]) {
  return render(
    <MockedProvider mocks={mocks(automations)}>
      <SettingsLayoutProvider value={{ phone: false, navigate }}>
        <HomeNotificationsSection home={{ id: 'HOME-1', name: 'George Street' }} />
      </SettingsLayoutProvider>
    </MockedProvider>,
  );
}

/** Everything the screen says, whitespace-normalised. */
const visibleText = () => (document.body.textContent ?? '').replace(/\s+/g, ' ');

beforeEach(() => { mutes.deviceMuted = false; mutes.muted.clear(); mutes.setMute.mockClear(); navigate.mockClear(); });
afterEach(cleanup);

describe('a home’s notification switch', () => {
  it('says the switch silences notifications, not the automations', async () => {
    renderSection();
    await screen.findByText(/1 automation in this home can notify/);
    fireEvent.click(screen.getByTestId('settings-info'));

    const text = visibleText();
    expect(text).toMatch(/silences this home's notifications/i);
    expect(text).toMatch(/its automations keep running/i);
  });

  it('never describes the switch as turning an automation off', async () => {
    renderSection();
    await screen.findByText(/1 automation in this home can notify/);

    // The exact phrasing that was reported as misleading.
    expect(visibleText()).not.toMatch(/turn off individual automations/i);
  });

  it('still says the mute is per-device', async () => {
    renderSection();
    fireEvent.click(screen.getByTestId('settings-info'));
    expect(visibleText()).toMatch(/applies to this device only/i);
  });

  it('counts the automations that can notify, and the ones silenced here', async () => {
    mutes.muted.add('automation:auto-2');
    renderSection([
      automation('auto-1', 'Notify Annex Lights'),
      automation('auto-2', 'Door left open'),
      automation('auto-3', 'Evening lights', 'set_characteristic'),
    ]);
    await screen.findByText(/2 automations in this home can notify/);
    expect(visibleText()).toMatch(/2 automations in this home can notify · 1 silenced/);
  });

  it('leaves choosing between automations to the Notifications page, and goes there', async () => {
    renderSection();
    await screen.findByText(/1 automation in this home can notify/);
    // The automations themselves are listed there, not here.
    expect(screen.queryByText('Notify Annex Lights')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Choose automations' }));
    expect(navigate).toHaveBeenCalledWith('notifications', { anchor: 'homes' });
  });

  it('says so when no automation in the home notifies', async () => {
    renderSection([automation('auto-3', 'Evening lights', 'set_characteristic')]);
    expect(await screen.findByText(/No automations in this home send notifications yet/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Choose automations' })).toBeNull();
  });

  it('mutes the home for this device when switched off', async () => {
    renderSection();
    fireEvent.click(screen.getByRole('switch'));
    expect(mutes.setMute).toHaveBeenCalledWith('home', 'HOME-1', true);
  });

  it('explains an inert switch when the whole device is muted, with the way back', async () => {
    mutes.deviceMuted = true;
    renderSection();
    expect((screen.getByRole('switch') as HTMLButtonElement).disabled).toBe(true);
    expect(visibleText()).toMatch(/turned off for this device entirely/i);
    fireEvent.click(screen.getByRole('button', { name: 'Turn them back on in Notifications' }));
    expect(navigate).toHaveBeenCalledWith('notifications', { anchor: 'this-device' });
  });
});
