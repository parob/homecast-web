// @vitest-environment jsdom
//
// Settings → Notifications is one page: one switch for this device, then each
// home and its automations, then what was sent — behind a row, since it is
// only wanted when something did not arrive. What is guarded here is that the
// tree loses nothing the per-home page had — every home and every automation
// that can notify has a switch that writes the same mute — that it only reads
// a home's automations once that home is opened, that the switches still say
// what they silence and what they leave alone, and that the two things that
// were rows of their own (the test, the history) are still one press away.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

// The mutes hook talks to the server and to a device fingerprint; this page is
// tested against what it returns.
const setMute = vi.fn(() => Promise.resolve());
const mutesState = {
  platform: 'macos' as string | null,
  fingerprint: 'macos-test' as string | null,
  deviceMuted: false,
  isSaving: false,
  muted: [] as string[],
};
vi.mock('@/hooks/useNotificationMutes', () => ({
  useNotificationMutes: () => ({
    platform: mutesState.platform,
    fingerprint: mutesState.fingerprint,
    myMutes: [],
    deviceMuted: mutesState.deviceMuted,
    isSaving: mutesState.isSaving,
    setMute,
    isMuted: (scope: string, id: string) => mutesState.muted.includes(`${scope}:${id}`),
  }),
}));

import { GET_NOTIFICATION_HISTORY, HC_AUTOMATIONS } from '@/lib/graphql/queries';
import { CLEAR_NOTIFICATION_HISTORY, SEND_TEST_NOTIFICATION } from '@/lib/graphql/mutations';
import { formatNotificationTime } from '@/lib/notification-settings';
import { NotificationsSection } from '../NotificationsSection';
import { SettingsLayoutProvider } from '../kit';

const stored = (homeId: string, automation: { id: string }) => ({
  __typename: 'StoredEntityInfo',
  id: `ent-${automation.id}`,
  entityType: 'hc_automation',
  entityId: automation.id,
  parentId: homeId,
  dataJson: JSON.stringify(automation),
  updatedAt: '2026-08-28T00:00:00Z',
});

const notify = (id: string, name: string) => ({ id, name, enabled: true, triggers: [], actions: [{ id: 'a1', type: 'notify', config: {} }] });

const automationsFor = vi.fn();

function mocks(history: unknown[] = [], extra: unknown[] = []) {
  const automations = (homeId: string, list: { id: string }[]) => ({
    request: { query: HC_AUTOMATIONS, variables: { homeId } },
    result: () => {
      automationsFor(homeId);
      return { data: { hcAutomations: list.map(a => stored(homeId, a)) } };
    },
  });
  return [
    automations('HOME-1', [
      notify('auto-door', 'Front door left open'),
      notify('auto-wash', 'Washing finished'),
      { id: 'auto-dusk', name: 'Lights at dusk', enabled: true, triggers: [], actions: [{ id: 'a1', type: 'delay' }] } as { id: string },
    ]),
    automations('HOME-2', []),
    {
      request: { query: GET_NOTIFICATION_HISTORY, variables: { limit: 10 } },
      result: { data: { notificationHistory: history } },
    },
    ...extra,
  ];
}

const log = (id: string, over: Record<string, unknown> = {}) => ({
  __typename: 'NotificationLogInfo', id, automationId: null, homeId: null,
  title: `Notification ${id}`, message: 'Something happened', channelsSent: 'push',
  channelsFailed: null, rateLimited: false, createdAt: '2026-11-30T07:15:00Z', ...over,
});

const HOMES = [
  { id: 'HOME-1', name: 'County Hall', role: 'owner' as const },
  { id: 'HOME-2', name: "Mum's Flat", role: 'view' as const },
];

function renderPage({ homes = HOMES, history = [] as unknown[], phone = false, extra = [] as unknown[] } = {}) {
  return render(
    <MockedProvider mocks={mocks(history, extra) as never}>
      <SettingsLayoutProvider value={{ phone, navigate: () => {} }}>
        <NotificationsSection homes={homes as never} />
      </SettingsLayoutProvider>
    </MockedProvider>,
  );
}

const group = (id: string) => document.querySelector(`[data-settings-group="${id}"]`) as HTMLElement | null;
const visibleText = () => (document.body.textContent ?? '').replace(/\s+/g, ' ');
/** What the Recent row says beside its name: the latest notification, or that there is none. */
const latest = () => screen.getByTestId('notifications-recent-latest').textContent;

beforeEach(() => {
  Object.assign(mutesState, { platform: 'macos', fingerprint: 'macos-test', deviceMuted: false, isSaving: false, muted: [] });
  (window as unknown as { isHomecastMacApp?: boolean }).isHomecastMacApp = true;
});

afterEach(() => {
  cleanup();
  setMute.mockClear();
  automationsFor.mockClear();
  delete (window as unknown as { isHomecastMacApp?: boolean }).isHomecastMacApp;
});

describe('Settings → Notifications', () => {
  it('names the page and lays it out as this device, homes, recent', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 2, name: 'Notifications' })).toBeTruthy();
    expect(within(group('this-device')!).getByText('Notifications on this Mac')).toBeTruthy();
    expect(within(group('homes')!).getByRole('heading', { name: 'Homes' })).toBeTruthy();
    expect(within(group('homes')!).getByText('County Hall')).toBeTruthy();
    expect(within(group('recent')!).getByText('Recent')).toBeTruthy();
    // In that order, down the page.
    const order = Array.from(document.querySelectorAll('[data-settings-group]')).map(g => g.getAttribute('data-settings-group'));
    expect(order).toEqual(['this-device', 'homes', 'recent']);
  });

  it('is one switch for the device, named in full, under no heading of its own', () => {
    renderPage();
    const device = within(group('this-device')!);
    // The row says which device; a "This Mac" heading over it said it twice.
    expect(device.queryByRole('heading')).toBeNull();
    expect(screen.queryByText('This Mac')).toBeNull();
    expect(screen.queryByText('Allow notifications')).toBeNull();
    expect(device.getAllByRole('switch')).toHaveLength(1);
    expect(within(screen.getByTestId('notifications-device-switch')).getByRole('switch', { name: 'Notifications on this Mac' })).toBeTruthy();
  });

  it('names the device the page is open on', () => {
    mutesState.platform = 'ios';
    renderPage();
    expect(screen.getByRole('switch', { name: 'Notifications on this iPhone' })).toBeTruthy();
    cleanup();
    mutesState.platform = 'android';
    renderPage();
    expect(screen.getByRole('switch', { name: 'Notifications on this phone' })).toBeTruthy();
  });

  it('mutes and unmutes the device', () => {
    renderPage();
    fireEvent.click(screen.getByRole('switch', { name: 'Notifications on this Mac' }));
    expect(setMute).toHaveBeenCalledWith('device', null, true);
    cleanup();
    setMute.mockClear();
    mutesState.deviceMuted = true;
    renderPage();
    fireEvent.click(screen.getByRole('switch', { name: 'Notifications on this Mac' }));
    expect(setMute).toHaveBeenCalledWith('device', null, false);
  });

  it('sends a test from a link beside the title, not from a row of its own', async () => {
    const sent = vi.fn();
    renderPage({
      extra: [{
        request: { query: SEND_TEST_NOTIFICATION, variables: { deviceFingerprint: 'macos-test' } },
        result: () => { sent(); return { data: { sendTestNotification: true } }; },
      }],
    });
    expect(screen.queryByText('Test notification')).toBeNull();
    expect(within(group('this-device')!).queryByRole('button', { name: /send/i })).toBeNull();
    const link = screen.getByTestId('notifications-send-test');
    // Beside the page's title, in its header.
    expect(screen.getByTestId('settings-page-header').contains(link)).toBe(true);
    expect(link.textContent).toBe('Send a test');
    fireEvent.click(link);
    // For this device, by its fingerprint — and it says so while it is going.
    expect(link.textContent).toBe('Sending…');
    expect((link as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(link.textContent).toBe('Send a test'));
  });

  it('makes the test the last row on a phone, where the page header carries no title', () => {
    renderPage({ phone: true });
    expect(screen.queryByRole('heading', { level: 2, name: 'Notifications' })).toBeNull();
    const row = screen.getByTestId('notifications-send-test');
    expect(row.textContent).toBe('Send a test');
    // A row of its own at the foot, in the accent colour, and not in the header.
    expect(screen.queryByTestId('settings-page-header')?.contains(row) ?? false).toBe(false);
    expect(row.className).toContain('text-primary');
    const page = screen.getByTestId('notifications-settings');
    expect(page.lastElementChild?.contains(row)).toBe(true);
  });

  it('gives every home a switch, and marks one that is shared with you', () => {
    renderPage();
    const rows = screen.getAllByTestId('notifications-home-row');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).queryByText('Shared')).toBeNull();
    expect(within(rows[1]).getByText('Shared')).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: "Notifications from Mum's Flat" }));
    expect(setMute).toHaveBeenCalledWith('home', 'HOME-2', true);
  });

  it('reads a home’s automations only once that home is opened', async () => {
    renderPage();
    await waitFor(() => expect(latest()).toBe('None yet'));
    expect(automationsFor).not.toHaveBeenCalled();
    expect(screen.queryByText('Front door left open')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Show automations in County Hall' }));
    await screen.findByText('Front door left open');
    expect(automationsFor).toHaveBeenCalledTimes(1);
    expect(automationsFor).toHaveBeenCalledWith('HOME-1');
  });

  it('lists only the automations that can notify, each with its own switch', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Show automations in County Hall' }));
    await screen.findByText('Washing finished');
    expect(screen.queryByText('Lights at dusk')).toBeNull();
    expect(screen.getAllByTestId('notifications-automation-row')).toHaveLength(2);
    expect(screen.getByText('2 automations can notify')).toBeTruthy();

    fireEvent.click(screen.getByRole('switch', { name: 'Notifications from Washing finished' }));
    expect(setMute).toHaveBeenCalledWith('automation', 'auto-wash', true);
  });

  it('counts the silenced ones under the home', async () => {
    mutesState.muted = ['automation:auto-wash'];
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Show automations in County Hall' }));
    await screen.findByText('2 automations can notify · 1 silenced');
    expect((screen.getByRole('switch', { name: 'Notifications from Washing finished' }) as HTMLButtonElement).getAttribute('aria-checked')).toBe('false');
  });

  it('says so when a home has nothing that notifies, and stops offering to open it', async () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: "Show automations in Mum's Flat" }));
    await screen.findByText('No automations in this home send notifications yet.');
    expect(screen.queryByRole('button', { name: /automations in Mum's Flat/ })).toBeNull();
  });

  it('opens the only home there is', async () => {
    renderPage({ homes: [HOMES[0]] });
    await screen.findByText('Front door left open');
    expect(screen.getByRole('button', { name: 'Hide automations in County Hall' })).toBeTruthy();
  });

  it('holds a home’s automations off while the home is silenced', async () => {
    mutesState.muted = ['home:HOME-1'];
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Show automations in County Hall' }));
    await screen.findByText('Washing finished');
    expect(screen.getByText('Silenced on this Mac.')).toBeTruthy();
    expect((screen.getByRole('switch', { name: 'Notifications from Washing finished' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('explains the inert switches while the device is off', () => {
    mutesState.deviceMuted = true;
    renderPage();
    expect(visibleText()).toMatch(/Notifications are off for this Mac, so nothing above is delivered/);
    expect((screen.getByRole('switch', { name: 'Notifications from County Hall' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('says the switch silences notifications, not the automation', () => {
    renderPage();
    // Behind the group's ⓘ rather than a sentence above the switches.
    fireEvent.click(screen.getByRole('button', { name: 'About Homes' }));
    const text = visibleText();
    expect(text).toMatch(/silences it on this Mac/i);
    expect(text).toMatch(/the automation keeps running/i);
    expect(text).not.toMatch(/turn off individual automations/i);
  });

  it('no longer points at another page for the narrower switches', () => {
    renderPage();
    expect(visibleText()).not.toMatch(/Settings\s*(→|->)\s*Homes/);
  });

  const DOOR = log('n1', {
    automationId: 'auto-door', homeId: 'HOME-1', title: 'Front door left open', message: 'Open for 5 minutes',
    channelsFailed: 'delivery_failed',
  });
  const TEST = log('n2', {
    title: null, message: 'Test notification', channelsSent: 'none',
    channelsFailed: 'push_rate_limited', rateLimited: true, createdAt: '2026-11-29T07:15:00Z',
  });

  it('keeps what was sent behind one row, which says the latest', async () => {
    renderPage({ history: [DOOR, TEST] });
    await waitFor(() => expect(latest()).toBe(`Front door left open · ${formatNotificationTime(DOOR.createdAt)}`));
    // Closed: the history was the longest thing on the page, and is wanted
    // only when something did not arrive.
    expect(screen.queryByTestId('notification-history-table')).toBeNull();
    expect(screen.queryAllByTestId('notification-log')).toHaveLength(0);
    expect(screen.queryByText('Sent to any of your devices.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    // No heading over a single row.
    expect(within(group('recent')!).queryByRole('heading')).toBeNull();
  });

  it('names a notification that has no title by its message', async () => {
    renderPage({ history: [TEST] });
    await waitFor(() => expect(latest()).toBe(`Test notification · ${formatNotificationTime(TEST.createdAt)}`));
  });

  it('says there are none yet, and then has nothing to open', async () => {
    renderPage();
    expect(latest()).toBe('Loading…');
    await waitFor(() => expect(latest()).toBe('None yet'));
    const row = screen.getByTestId('notifications-recent-row');
    expect(row.tagName).not.toBe('BUTTON');
    fireEvent.click(row);
    expect(screen.queryByTestId('notification-history-table')).toBeNull();
  });

  it('shows what was sent, when, and how it was delivered', async () => {
    renderPage({ history: [DOOR, TEST] });
    await waitFor(() => expect(latest()).toContain('Front door left open'));
    fireEvent.click(screen.getByTestId('notifications-recent-row'));
    const table = screen.getByTestId('notification-history-table');
    for (const heading of ['When', 'Notification', 'Delivery']) expect(within(table).getByText(heading)).toBeTruthy();
    const rows = screen.getAllByTestId('notification-log');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText('Front door left open')).toBeTruthy();
    expect(rows[0].textContent).toContain('Open for 5 minutes');
    expect(within(rows[0]).getByText('push')).toBeTruthy();
    expect(within(rows[0]).getByText('push failed')).toBeTruthy();
    expect(within(rows[1]).getByText('Test notification')).toBeTruthy();
    expect(within(rows[1]).getByText('rate limited')).toBeTruthy();
    // Whose notifications these are, and the way to clear them, at the foot.
    expect(within(group('recent')!).getByText('Sent to any of your devices.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clear' })).toBeTruthy();
    // Fewer than a page of them, so there is no more to load.
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();

    // And the row closes it again.
    fireEvent.click(screen.getByTestId('notifications-recent-row'));
    expect(screen.queryByTestId('notification-history-table')).toBeNull();
  });

  it('stacks the history on a phone instead of drawing a table', async () => {
    const SMOKE = log('n1', { title: 'Smoke alarm', message: 'Hallway detector triggered' });
    renderPage({ phone: true, history: [SMOKE] });
    await waitFor(() => expect(latest()).toContain('Smoke alarm'));
    expect(screen.queryAllByTestId('notification-log')).toHaveLength(0);
    fireEvent.click(screen.getByTestId('notifications-recent-row'));
    expect(screen.queryByTestId('notification-history-table')).toBeNull();
    const rows = screen.getAllByTestId('notification-log');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('Hallway detector triggered');
  });

  it('loads more once a whole page has been shown', async () => {
    const page = Array.from({ length: 10 }, (_, n) => log(`p${n}`));
    const more = [...page, ...Array.from({ length: 3 }, (_, n) => log(`q${n}`))];
    renderPage({
      history: page,
      extra: [{
        request: { query: GET_NOTIFICATION_HISTORY, variables: { limit: 30 } },
        result: { data: { notificationHistory: more } },
      }],
    });
    await waitFor(() => expect(latest()).toContain('Notification p0'));
    fireEvent.click(screen.getByTestId('notifications-recent-row'));
    expect(screen.getAllByTestId('notification-log')).toHaveLength(10);
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(screen.getAllByTestId('notification-log')).toHaveLength(13));
    // Thirteen of a possible thirty: that is all of them.
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('clears the history, and closes on nothing', async () => {
    const cleared = vi.fn();
    renderPage({
      history: [DOOR],
      extra: [
        {
          request: { query: CLEAR_NOTIFICATION_HISTORY },
          result: () => { cleared(); return { data: { clearNotificationHistory: true } }; },
        },
        {
          request: { query: GET_NOTIFICATION_HISTORY, variables: { limit: 10 } },
          result: { data: { notificationHistory: [] } },
        },
      ],
    });
    await waitFor(() => expect(latest()).toContain('Front door left open'));
    fireEvent.click(screen.getByTestId('notifications-recent-row'));
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(cleared).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(latest()).toBe('None yet'));
    expect(screen.queryByTestId('notification-history-table')).toBeNull();
    expect(screen.queryByText('Sent to any of your devices.')).toBeNull();
  });

  it('offers the apps in a browser, where push cannot arrive', async () => {
    delete (window as unknown as { isHomecastMacApp?: boolean }).isHomecastMacApp;
    Object.assign(mutesState, { platform: null, fingerprint: null });
    renderPage();
    const here = group('this-device')!;
    expect(within(here).getByText('This browser')).toBeTruthy();
    expect(within(here).getByText('Get push notifications')).toBeTruthy();
    expect(within(here).getByRole('link', { name: /Mac and iOS/ })).toBeTruthy();
    expect(within(here).getByRole('link', { name: /Android/ })).toBeTruthy();
    // No device to mute for, so no switches that could not write anything.
    expect(screen.queryByRole('switch')).toBeNull();
    expect(group('homes')).toBeNull();
    // Nor a test to send: there is no device here for it to arrive on.
    expect(screen.queryByTestId('notifications-send-test')).toBeNull();
    await waitFor(() => expect(group('recent')).toBeTruthy());
  });

  it('says push is not available in an app that has no push path', () => {
    Object.assign(mutesState, { platform: null, fingerprint: null });
    renderPage();
    expect(visibleText()).toMatch(/Push isn’t available here\. Notifications go to your other Homecast apps\./);
    expect(screen.queryByText('Get push notifications')).toBeNull();
  });
});
