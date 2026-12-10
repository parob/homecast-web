// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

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

  it('shows connected apps to everyone, with what each may reach and when it was used', () => {
    show(false);
    const apps = within(group('connected-apps') as HTMLElement);
    const row = apps.getByTestId('connected-app');
    expect(row.textContent).toContain('Claude');
    expect(row.textContent).toContain('mcp');
    expect(row.textContent).toContain('County Hall (control), Beach House (view)');
    expect(row.textContent).toContain('Authorized');
    expect(row.textContent).toContain('Last used');
  });

  it('keeps permission editing and revoking on the app', () => {
    show(false);
    fireEvent.click(screen.getByTestId('connected-app'));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('Edit App Permissions')).toBeTruthy();
    expect(dialog.getByLabelText('County Hall')).toBeTruthy();
    expect(dialog.getAllByRole('button', { name: /Full control/ })).toHaveLength(2);
    expect(dialog.getByRole('button', { name: 'Revoke App' })).toBeTruthy();

    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    expect(state.mutate).toHaveBeenCalledWith({ variables: {
      clientId: 'c1', homePermissions: JSON.stringify({ HALL: 'control', BEACH: 'view' }),
    } });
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

  it('lists every endpoint with its address and a way to copy it', () => {
    show(true);
    const rows = within(group('endpoints') as HTMLElement).getAllByTestId('api-endpoint');
    expect(rows.map(r => r.firstChild?.textContent)).toEqual(['MCP', 'GraphQL', 'REST', 'MQTT', 'Home Assistant']);
    expect(rows[0].textContent).toContain('https://api.test/mcp');
    expect(rows[3].textContent).toContain('mqtt.homecast.cloud:8883');
    expect(rows[3].textContent).toContain('Open MQTT Browser');
    expect(rows[4].textContent).toContain('Setup guide');

    fireEvent.click(within(rows[1]).getByRole('button', { name: 'Copy GraphQL URL' }));
    expect(copy).toHaveBeenCalledWith('https://api.test/graphql');
  });

  it('tells a Basic account what the MQTT broker needs instead of offering the browser', () => {
    show(true, 'free');
    const mqtt = within(group('endpoints') as HTMLElement).getAllByTestId('api-endpoint')[3];
    expect(mqtt.textContent).toContain('Available on the Standard plan');
    expect(mqtt.textContent).not.toContain('Open MQTT Browser');
  });

  it('has no Homecast MQTT broker to point at in Community', () => {
    state.isCommunity = true;
    show(true);
    const labels = within(group('endpoints') as HTMLElement).getAllByTestId('api-endpoint').map(r => r.firstChild?.textContent);
    expect(labels).toEqual(['MCP', 'GraphQL', 'REST', 'Home Assistant']);
  });

  it('lists tokens with what they reach, and can make and revoke them', () => {
    show(true);
    const tokens = within(group('access-tokens') as HTMLElement);
    const row = tokens.getByTestId('access-token');
    expect(row.textContent).toContain('Shortcuts');
    expect(row.textContent).toContain('hc_8f2k…');
    expect(row.textContent).toContain('County Hall (control)');
    expect(row.textContent).toContain('Expires: Never');
    expect(row.textContent).toContain('Last used:');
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
