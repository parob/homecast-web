// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const state = vi.hoisted(() => ({
  data: new Map<unknown, unknown>(),
  mutate: vi.fn(),
  navigate: vi.fn(),
  isCommunity: false,
}));

vi.mock('@apollo/client/react', () => ({
  useQuery: (doc: unknown, options?: { skip?: boolean }) => ({
    data: options?.skip ? undefined : state.data.get(doc), loading: false, refetch: vi.fn(),
  }),
  useMutation: () => [state.mutate, { loading: false }],
}));
vi.mock('@/lib/config', () => ({
  get isCommunity() { return state.isCommunity; },
  config: { apiUrl: 'https://api.test' },
}));
// The create/edit form pulls in the accessory picker; nothing here opens it.
vi.mock('@/components/webhooks/WebhookDialog', () => ({ WebhookDialog: () => null }));

import { IntegrationsSection } from '../IntegrationsSection';
import { SettingsLayoutProvider } from '../kit';
import { GET_ACCESS_TOKENS, GET_AUTHORIZED_APPS, GET_CACHED_HOMES, GET_WEBHOOKS } from '@/lib/graphql/queries';
import type { HomeKitHome } from '@/lib/graphql/types';

/**
 * Connected apps (the page was called Integrations) gathers the apps you
 * signed in to (once a tab of Sharing), the API's addresses and tokens (once
 * API Access) and webhooks (once their own pane). Nothing any of them showed
 * may go missing in the move, and the two developer halves stay behind
 * Developer Mode — which is on Help & About now that Advanced is gone.
 */

const HOMES = [
  { id: 'HALL', name: 'County Hall' },
  { id: 'BEACH', name: 'Beach House' },
] as HomeKitHome[];

const copy = vi.fn(() => true);

const show = (developerMode: boolean, accountType = 'standard') => render(
  <SettingsLayoutProvider value={{ phone: false, navigate: state.navigate }}>
    <IntegrationsSection homes={HOMES} copyToClipboard={copy} accountType={accountType} developerMode={developerMode} />
  </SettingsLayoutProvider>,
);

const group = (id: string) => document.querySelector(`[data-settings-group="${id}"]`) as HTMLElement | null;

beforeEach(() => {
  state.data.clear();
  state.isCommunity = false;
  state.navigate.mockClear();
  state.mutate.mockReset();
  copy.mockClear();
  state.data.set(GET_CACHED_HOMES, { cachedHomes: HOMES });
  state.data.set(GET_AUTHORIZED_APPS, { authorizedApps: [{
    clientId: 'c1', clientName: 'Claude', clientUri: null, logoUri: null, redirectDomain: 'claude.ai',
    scope: 'mcp', homePermissions: JSON.stringify({ HALL: 'control', BEACH: 'view' }),
    createdAt: '2026-11-12T00:00:00Z', lastUsedAt: '2026-12-01T00:00:00Z',
  }] });
  state.data.set(GET_ACCESS_TOKENS, { accessTokens: [{
    id: 't1', name: 'Shortcuts', tokenPrefix: 'hc_8f2k…', homePermissions: JSON.stringify({ HALL: 'control' }),
    expiresAt: null, lastUsedAt: '2026-12-01T00:00:00Z',
  }] });
  state.data.set(GET_WEBHOOKS, { webhooks: [{
    id: 'w1', name: 'Door events', url: 'https://example.com/hooks/doors', status: 'active',
    eventTypes: ['state.changed'], consecutiveFailures: 5, lastTriggeredAt: null,
  }] });
});
afterEach(cleanup);

describe('IntegrationsSection', () => {
  it('is called Connected apps, and lists them under the title with no second heading', () => {
    show(false);
    expect(screen.getByRole('heading', { level: 2, name: 'Connected apps' })).toBeTruthy();
    expect(screen.queryByText('Integrations')).toBeNull();
    // The page is named for its first group, so the group says nothing: a
    // heading there would be the title again, one line down.
    const apps = group('connected-apps') as HTMLElement;
    expect(within(apps).queryByRole('heading')).toBeNull();
    expect(screen.getAllByText('Connected apps')).toHaveLength(1);
    expect(within(apps).getByTestId('connected-app')).toBeTruthy();
  });

  it('keeps a heading on each developer group, which the page title does not name', () => {
    show(true);
    for (const id of ['endpoints', 'access-tokens', 'webhooks']) {
      expect(within(group(id) as HTMLElement).getAllByRole('heading').length).toBeGreaterThan(0);
    }
  });

  it('shows connected apps to everyone: the app, what it may reach in two words, and when it was last used', () => {
    show(false);
    const apps = within(group('connected-apps') as HTMLElement);
    const row = apps.getByTestId('connected-app');
    expect(row.textContent).toContain('Claude');
    // Both homes, one of them to look at only.
    expect(within(row).getByTestId('connected-app-summary').textContent).toMatch(/^All homes · used /);
    // The scope tags every app is granted alike are gone from the row.
    expect(row.textContent).not.toContain('mcp');
    expect(row.textContent).not.toContain('Authorized');
  });

  it("opens an app on its own page: what it can do, each home's choice, and the way out", async () => {
    show(true);
    fireEvent.click(screen.getByTestId('connected-app'));
    const page = within(screen.getByTestId('connected-app-page'));
    // A page about that app: the list and the developer groups step aside.
    expect(group('connected-apps')).toBeNull();
    expect(group('endpoints')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(page.getByRole('heading', { level: 2, name: 'Claude' })).toBeTruthy();
    expect(page.getByTestId('connected-app-facts').textContent).toMatch(/^Connected .* · last used /);
    expect(within(page.getByTestId('app-can-see')).getByLabelText('Yes')).toBeTruthy();
    expect(within(page.getByTestId('app-can-control')).getByLabelText('Yes')).toBeTruthy();

    const homes = () => page.getAllByTestId('app-home');
    expect(homes().map(row => row.textContent?.replace(/OffViewControl$/, ''))).toEqual(['County Hall', 'Beach House']);
    const chosen = (row: HTMLElement) => within(row).getByRole('radio', { checked: true }).textContent;
    expect(homes().map(chosen)).toEqual(['Control', 'View']);

    // Saving signs the app out, so nothing is saved by a tap: a choice is
    // made, and then saved, once.
    expect(page.queryByTestId('app-homes-save')).toBeNull();
    fireEvent.click(within(homes()[1]).getByRole('radio', { name: 'Off' }));
    expect(chosen(homes()[1])).toBe('Off');
    expect(page.getByTestId('app-current-access').textContent).toBe('Can control County Hall. Can view Beach House.');
    expect(state.mutate).not.toHaveBeenCalled();
    state.mutate.mockResolvedValue({ data: { updateAuthorizedApp: { success: true } } });
    fireEvent.click(page.getByTestId('app-homes-save'));
    await waitFor(() => expect(state.mutate).toHaveBeenCalledWith({ variables: {
      clientId: 'c1', homePermissions: JSON.stringify({ HALL: 'control' }),
    } }));

    // The way back, and the way out.
    fireEvent.click(page.getByTestId('app-remove'));
    expect(screen.getByText("Remove Claude's access?")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(page.getByRole('button', { name: 'Connected apps' }));
    expect(group('connected-apps')).toBeTruthy();
    expect(group('endpoints')).toBeTruthy();
  });

  it('does not turn the last home off: an app with no homes is removed instead', () => {
    show(false);
    fireEvent.click(screen.getByTestId('connected-app'));
    for (const row of screen.getAllByTestId('app-home')) fireEvent.click(within(row).getByRole('radio', { name: 'Off' }));
    expect((screen.getByTestId('app-homes-save') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('app-homes-none').textContent).toContain('remove its access');
    fireEvent.click(screen.getByTestId('app-homes-save'));
    expect(state.mutate).not.toHaveBeenCalled();
  });

  it('says so when a save is refused, and keeps the choice to try again', async () => {
    show(false);
    fireEvent.click(screen.getByTestId('connected-app'));
    state.mutate.mockRejectedValue(new Error('offline'));
    fireEvent.click(within(screen.getAllByTestId('app-home')[1]).getByRole('radio', { name: 'Control' }));
    fireEvent.click(screen.getByTestId('app-homes-save'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('could not be saved'));
    expect(screen.getByTestId('app-homes-save')).toBeTruthy();
  });

  describe('an app whose homes are kept under ids this list of homes does not carry', () => {
    // As production stores them: under each home's stable id.
    beforeEach(() => {
      state.data.set(GET_AUTHORIZED_APPS, { authorizedApps: [{
        clientId: 'c1', clientName: 'Claude', clientUri: null, logoUri: null, redirectDomain: 'claude.ai',
        scope: 'mcp', createdAt: '2026-08-10T00:00:00Z', lastUsedAt: '2026-12-02T00:00:00Z',
        homePermissions: JSON.stringify({
          '9F7051E7-7C70-53A6-BCC6-A2878761DC3E': 'control',
          'F9D98C0D-55F1-51A0-9B0C-000000000001': 'control',
        }),
      }] });
    });

    it('is not called an app with no homes', () => {
      show(false);
      const summary = screen.getByTestId('connected-app-summary').textContent ?? '';
      expect(summary).toMatch(/^Can control · used /);
      expect(summary).not.toContain('No homes');
    });

    it('says it can see and control, and offers no choices that would overwrite homes it cannot see', () => {
      show(false);
      fireEvent.click(screen.getByTestId('connected-app'));
      const page = within(screen.getByTestId('connected-app-page'));
      expect(within(page.getByTestId('app-can-see')).getByLabelText('Yes')).toBeTruthy();
      expect(within(page.getByTestId('app-can-control')).getByLabelText('Yes')).toBeTruthy();
      expect(page.queryAllByTestId('app-home')).toHaveLength(0);
      expect(page.queryByRole('radio')).toBeNull();
      expect(page.getByRole('button', { name: 'Retry' })).toBeTruthy();
      expect(page.getByTestId('app-homes-fixed').textContent).toContain('Chosen when connected');
      // Removing it is still there.
      expect(page.getByTestId('app-remove')).toBeTruthy();
    });
  });

  describe('with the homes resolved by the server', () => {
    // Stored under stable ids, and named by the server in the ids the list of homes uses.
    beforeEach(() => {
      state.data.set(GET_AUTHORIZED_APPS, { authorizedApps: [{
        clientId: 'c1', clientName: 'Claude', clientUri: null, logoUri: null, redirectDomain: 'claude.ai',
        scope: 'mcp', createdAt: '2026-08-10T00:00:00Z', lastUsedAt: '2026-12-02T00:00:00Z',
        homePermissions: JSON.stringify({
          '9F7051E7-7C70-53A6-BCC6-A2878761DC3E': 'control',
          'F9D98C0D-55F1-51A0-9B0C-000000000001': 'control',
        }),
        homes: [{ id: 'HALL', name: 'County Hall', role: 'control' }, { id: 'BEACH', name: 'Beach House', role: 'control' }],
      }] });
    });

    it('says what it really reaches', () => {
      show(false);
      expect(screen.getByTestId('connected-app-summary').textContent).toMatch(/^Full access · used /);
    });

    it("lists each home on what it has, and saves a change by the ids the homes are listed by", async () => {
      show(false);
      fireEvent.click(screen.getByTestId('connected-app'));
      const homes = () => screen.getAllByTestId('app-home');
      const chosen = (row: HTMLElement) => within(row).getByRole('radio', { checked: true }).textContent;
      expect(homes().map(chosen)).toEqual(['Control', 'Control']);
      expect(screen.queryByTestId('app-homes-fixed')).toBeNull();

      fireEvent.click(within(homes()[1]).getByRole('radio', { name: 'View' }));
      state.mutate.mockResolvedValue({ data: { updateAuthorizedApp: { success: true } } });
      fireEvent.click(screen.getByTestId('app-homes-save'));
      await waitFor(() => expect(state.mutate).toHaveBeenCalledWith({ variables: {
        clientId: 'c1', homePermissions: JSON.stringify({ HALL: 'control', BEACH: 'view' }),
      } }));
    });
  });

  it('keeps the saved roles of two homes with the same name separate', () => {
    state.data.set(GET_CACHED_HOMES, { cachedHomes: HOMES.map(home => ({ ...home, name: 'House' })) });
    show(false);
    fireEvent.click(screen.getByTestId('connected-app'));
    expect(screen.getByTestId('app-current-access').textContent).toBe(
      'Can control House (…HALL). Can view House (…BEACH).',
    );
  });

  it('reads an app with no list at all as reaching no homes', () => {
    // An app's sign-in carries its list or nothing; only a person's own
    // session is unrestricted.
    state.data.set(GET_AUTHORIZED_APPS, { authorizedApps: [{
      clientId: 'c1', clientName: 'Claude', clientUri: null, logoUri: null, redirectDomain: 'claude.ai',
      scope: 'mcp', homePermissions: null, createdAt: '2026-08-10T00:00:00Z', lastUsedAt: null,
    }] });
    show(false);
    expect(screen.getByTestId('connected-app-summary').textContent).toBe('No homes · never used');
    fireEvent.click(screen.getByTestId('connected-app'));
    const page = within(screen.getByTestId('connected-app-page'));
    expect(within(page.getByTestId('app-can-see')).getByLabelText('No')).toBeTruthy();
    const chosen = page.getAllByTestId('app-home').map(row => within(row).getByRole('radio', { checked: true }).textContent);
    expect(chosen).toEqual(['Off', 'Off']);
  });

  it('holds the developer groups back until Developer Mode, and says where that is', () => {
    show(false);
    expect(group('endpoints')).toBeNull();
    expect(group('access-tokens')).toBeNull();
    expect(group('webhooks')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Turn it on' }));
    // Developer Mode is at the foot of Help & About; Advanced no longer exists.
    expect(state.navigate).toHaveBeenCalledWith('help', { anchor: 'developer' });
  });

  it('lists every endpoint: its name, its address on one line, and a button that copies the whole of it', () => {
    show(true);
    const rows = within(group('endpoints') as HTMLElement).getAllByTestId('api-endpoint');
    const address = (row: HTMLElement) => within(row).getByTestId('api-endpoint-address').textContent;
    expect(rows.map(r => r.textContent?.replace(address(r) ?? '', ''))).toEqual(['MCP', 'GraphQL', 'REST', 'MQTT', 'Home Assistant']);
    // Shown without the scheme, which they all share.
    expect(rows.map(address)).toEqual([
      'api.test/mcp', 'api.test/graphql', 'api.test/rest', 'mqtt.homecast.cloud:8883', 'github.com/parob/homecast-hass',
    ]);
    // How to use one is behind ⓘ, with its links, not a sentence under the address.
    expect(rows[3].textContent).not.toContain('Open MQTT Browser');
    fireEvent.click(within(rows[3]).getByRole('button', { name: 'About MQTT' }));
    expect(screen.getByText('Open MQTT Browser')).toBeTruthy();
    expect(within(rows[1]).queryByRole('button', { name: 'About GraphQL' })).toBeNull();

    fireEvent.click(within(rows[1]).getByRole('button', { name: 'Copy GraphQL URL' }));
    expect(copy).toHaveBeenCalledWith('https://api.test/graphql');
  });

  it('tells a Basic account what the MQTT broker needs instead of offering the browser', () => {
    show(true, 'free');
    const mqtt = within(group('endpoints') as HTMLElement).getAllByTestId('api-endpoint')[3];
    fireEvent.click(within(mqtt).getByRole('button', { name: 'About MQTT' }));
    expect(screen.getByText(/Available on the Standard plan/)).toBeTruthy();
    expect(screen.queryByText('Open MQTT Browser')).toBeNull();
  });

  it('has no Homecast MQTT broker to point at in Community', () => {
    state.isCommunity = true;
    show(true);
    const rows = within(group('endpoints') as HTMLElement).getAllByTestId('api-endpoint');
    expect(rows.map(r => r.textContent?.replace(within(r).getByTestId('api-endpoint-address').textContent ?? '', '')))
      .toEqual(['MCP', 'GraphQL', 'REST', 'Home Assistant']);
  });

  it('lists tokens with what they reach, and can make and revoke them', () => {
    show(true);
    const tokens = within(group('access-tokens') as HTMLElement);
    const row = tokens.getByTestId('access-token');
    expect(row.textContent).toContain('Shortcuts');
    expect(row.textContent).toContain('hc_8f2k…');
    // What it reaches in two words, when it was last used, and when it lapses.
    expect(within(row).getByTestId('access-token-summary').textContent).toMatch(/^1 of 2 homes · used .* · never expires$/);
    expect(tokens.getByRole('button', { name: 'Revoke' })).toBeTruthy();

    fireEvent.click(tokens.getByRole('button', { name: 'Create Token' }));
    const form = within(screen.getByRole('dialog'));
    expect(form.getByLabelText('Token name')).toBeTruthy();
    expect(form.getByText('Home permissions')).toBeTruthy();
    expect(form.getByText('Expiration')).toBeTruthy();
  });

  it('lists webhooks with their health, and a way to create one', () => {
    show(true);
    const hooks = within(group('webhooks') as HTMLElement);
    expect(hooks.getByText('Door events')).toBeTruthy();
    expect(hooks.getByText('https://example.com/hooks/doors')).toBeTruthy();
    expect(hooks.getByText('· 1 event')).toBeTruthy();
    expect(hooks.getByText('Deliveries paused — endpoint unreachable')).toBeTruthy();
    expect(hooks.getByText('50%')).toBeTruthy();
    expect(hooks.getByRole('button', { name: 'Create' })).toBeTruthy();
    expect(hooks.getByRole('button', { name: 'Actions for Door events' })).toBeTruthy();
  });

  it('calls an accessory an accessory', () => {
    show(true);
    expect(document.body.textContent).not.toMatch(/\bdevices?\b/i);
  });
});
