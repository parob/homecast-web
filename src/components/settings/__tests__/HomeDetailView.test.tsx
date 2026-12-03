// @vitest-environment jsdom
//
// One home's page. It is four parts in a fixed order — is it working, who has
// it (and the links into it), what it does, and the one way out — built from
// the same rows as every other Settings page. Guarded here is the shape: which
// groups a home gets, that the chips and the breadcrumb go where they say, and
// that the Homecast scenes switch has not come back.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { HomeKitHome } from '@/lib/graphql/types';
import { visibleHomeSettingsSections } from '@/lib/home-settings-sections';

const state = vi.hoisted(() => ({
  enrollments: [] as unknown[],
  refetch: vi.fn(() => Promise.resolve()),
  homes: [] as unknown[],
  shares: [] as unknown[],
}));

vi.mock('@/lib/config', () => ({ isCommunity: false, config: { apiBase: 'https://api.test', graphqlUrl: 'https://api.test/' } }));
vi.mock('@/server/connection', () => ({ serverConnection: { request: vi.fn() } }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ quality: 'good' }) }));
vi.mock('@/hooks/useLocalMode', () => ({ useLocalMode: () => ({ active: false, reason: null, identityState: 'mapped' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { accountType: 'standard', email: 'alex@example.com' } }) }));
vi.mock('@/hooks/useHasCloudRelayHome', () => ({ useHasCloudRelayHome: () => true }));
vi.mock('@/lib/browser-logger', () => ({ browserLogger: { logInfo: vi.fn() } }));
vi.mock('@/hooks/useHomeKitData', () => ({ useHomes: () => ({ data: state.homes, refetch: state.refetch }) }));
vi.mock('@/hooks/useNotificationMutes', () => ({
  useNotificationMutes: () => ({ deviceMuted: false, isSaving: false, setMute: vi.fn(), isMuted: () => false }),
}));
// One stand-in for every query on the page: each reads its own field.
vi.mock('@apollo/client/react', () => ({
  useQuery: (_doc: unknown, options?: { skip?: boolean }) => (options?.skip
    ? { data: undefined, loading: false, refetch: state.refetch }
    : {
        data: {
          myCloudManagedEnrollments: state.enrollments,
          homeMembers: [{ email: 'sam@example.com', name: 'Sam Carter', role: 'control', status: 'active', isPending: false }],
          historyStorageStats: { enabled: true, sharedAnalyticsEnabled: false, seriesCount: 128, sampleRows: 1204331, estBytes: 40055603 },
          homeCamerasEnabled: true, homeMqttEnabled: false, homeMqttBrokers: [], hcAutomations: [],
          mySharedEntities: state.shares,
          cachedHomes: [{ id: 'HOME-A', name: 'County Hall', role: 'owner' }],
        },
        loading: false,
        refetch: state.refetch,
      }),
  useLazyQuery: () => [vi.fn(), { loading: false }],
  useMutation: () => [vi.fn(() => Promise.resolve({ data: {} })), { loading: false }],
}));

import { HomeDetailView } from '../HomeDetailView';
import { SettingsLayoutProvider } from '../kit';

const home: HomeKitHome = {
  id: 'HOME-A', name: 'County Hall', isPrimary: true, roomCount: 9, accessoryCount: 42,
  relayConnected: true, isAdmin: true, isCloudManaged: true,
};
const ACTIVE = {
  id: 'e1', homeName: 'County Hall', status: 'active', inviteEmail: 'relay-eu-3@homecast.example',
  matchedHomeId: 'home-a', matchedHomeName: 'County Hall',
};

const navigate = vi.fn();
const onBack = vi.fn();
const onOpenShare = vi.fn();

function renderHome({ over = {}, developerMode = false, phone = false }: { over?: Partial<HomeKitHome>; developerMode?: boolean; phone?: boolean } = {}) {
  const h = { ...home, ...over };
  const role = h.role;
  return render(
    <SettingsLayoutProvider value={{ phone, navigate }}>
      <HomeDetailView
        home={h}
        developerMode={developerMode}
        sections={visibleHomeSettingsSections({
          isCommunity: false, developerMode, mqttBridgeAvailable: false,
          canManageMembers: !role || role === 'owner' || role === 'admin',
        })}
        cloudManaged
        onBack={onBack}
        onOpenShare={onOpenShare}
      />
    </SettingsLayoutProvider>,
  );
}

const groupIds = () => [...document.querySelectorAll('[data-settings-group]')].map(el => el.getAttribute('data-settings-group'));
const group = (id: string) => document.querySelector(`[data-settings-group="${id}"]`) as HTMLElement;

beforeEach(() => { state.enrollments = []; state.homes = []; state.shares = []; navigate.mockClear(); onBack.mockClear(); onOpenShare.mockClear(); });
afterEach(cleanup);

describe('Settings → Homes → a home', () => {
  it('is Connection, People, Features and Remove, in that order', () => {
    state.enrollments = [ACTIVE];
    renderHome();
    expect(groupIds()).toEqual(['connection', 'people', 'features', 'remove']);
  });

  it('has no Remove group for a home whose enrolment is not yours', () => {
    renderHome();
    expect(groupIds()).toEqual(['connection', 'people', 'features']);
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });

  it('has no People group for someone who cannot manage the home', () => {
    renderHome({ over: { role: 'control', ownerEmail: 'mum@example.com' } });
    expect(groupIds()).toEqual(['connection', 'features']);
    // A shared home says so, and whose it is.
    expect(within(screen.getByTestId('settings-page-header')).getByText('Shared')).toBeTruthy();
    expect(within(group('connection')).getByText('mum@example.com')).toBeTruthy();
    expect(within(group('connection')).getByText('Control')).toBeTruthy();
  });

  it('names the home, and goes back to the list from the breadcrumb', () => {
    renderHome();
    const header = screen.getByTestId('settings-page-header');
    expect(within(header).getByRole('heading', { name: /County Hall/ })).toBeTruthy();
    expect(within(header).getByText('Primary')).toBeTruthy();
    fireEvent.click(within(header).getByRole('button', { name: 'Homes' }));
    expect(onBack).toHaveBeenCalled();
  });

  it('offers a chip for each group that is there, and jumps to it', () => {
    state.enrollments = [ACTIVE];
    renderHome();
    const chips = within(screen.getByRole('navigation', { name: 'On this page' }));
    expect(chips.getAllByRole('button').map(b => b.textContent)).toEqual(['Connection', 'People', 'Features', 'Remove']);
    const scrolled = vi.fn();
    group('features').scrollIntoView = scrolled;
    fireEvent.click(chips.getByRole('button', { name: 'Features' }));
    expect(scrolled).toHaveBeenCalled();
  });

  it('keeps the facts about the home in Connection, in plain words', () => {
    renderHome({ developerMode: true });
    const connection = within(group('connection'));
    expect(connection.getByText('Connected through')).toBeTruthy();
    expect(connection.getByTestId('home-connected-through').textContent).toBe('Homecast Cloud');
    expect(connection.getByText('Can add and edit accessories')).toBeTruthy();
    expect(connection.getByTestId('home-can-edit').textContent).toBe('Yes');
    expect(connection.getByText('42')).toBeTruthy();
    expect(connection.getByText('9')).toBeTruthy();
    expect(connection.getByText('HOME-A')).toBeTruthy();
  });

  it('hides the Home ID without Developer Mode', () => {
    renderHome();
    expect(within(group('connection')).queryByText('HOME-A')).toBeNull();
  });

  it('lists the home’s people, with no way on to a Sharing page that is gone', () => {
    renderHome();
    const people = within(group('people'));
    expect(people.getByText('Sam Carter')).toBeTruthy();
    expect(people.getByText('sam@example.com')).toBeTruthy();
    expect(people.getByRole('button', { name: /Invite/ })).toBeTruthy();
    expect(people.getByRole('button', { name: 'Remove Sam Carter' })).toBeTruthy();
    expect(screen.queryByText(/Sharing/)).toBeNull();
  });

  it('lists the home’s share links under its people, each opening its own page', () => {
    state.shares = [{
      id: 'a1', entityType: 'room', entityId: 'ROOM-1', entityName: 'Kitchen', homeId: 'HOME-A',
      accessType: 'public', role: 'view', name: null, accessSchedule: null,
    }];
    renderHome();
    expect(groupIds()).toEqual(['connection', 'people', 'links', 'features']);
    const links = within(group('links'));
    expect(links.getByText('Share links')).toBeTruthy();
    fireEvent.click(links.getByText('Kitchen'));
    expect(onOpenShare).toHaveBeenCalledWith('room-ROOM-1', 'Kitchen');
  });

  it('gives each feature a group of its own: analytics and its two dependents, cameras, notifications', () => {
    renderHome();
    const features = within(group('features'));
    expect([...group('features').querySelectorAll('h3')].map(h => h.textContent)).toEqual(['Analytics', 'Cameras', 'Notifications']);
    expect(features.getByRole('switch', { name: 'Analytics' })).toBeTruthy();
    expect(features.getByText(/128 characteristics · 1,204,331 readings · ~38\.2 MB/)).toBeTruthy();
    expect(features.getByRole('switch', { name: 'Analytics on shared links' })).toBeTruthy();
    expect(features.getByRole('button', { name: /Export CSV/ })).toBeTruthy();
    expect(features.getByRole('button', { name: 'Delete…' })).toBeTruthy();
    expect(features.getByRole('switch', { name: 'Cameras' })).toBeTruthy();
    expect(features.getByRole('switch', { name: /^Notifications from County Hall/ })).toBeTruthy();
    // MQTT is a Developer Mode feature.
    expect(features.queryByText(/MQTT/)).toBeNull();
    expect(group('features').querySelectorAll('.rounded-xl.border')).toHaveLength(3);
  });

  it('asks before deleting recorded data', () => {
    renderHome();
    const features = within(group('features'));
    fireEvent.click(features.getByRole('button', { name: 'Delete…' }));
    expect(features.getByRole('button', { name: 'Delete all data' })).toBeTruthy();
    fireEvent.click(features.getByRole('button', { name: 'Cancel' }));
    expect(features.getByRole('button', { name: 'Delete…' })).toBeTruthy();
  });

  it('adds MQTT with Developer Mode, marked as such', () => {
    renderHome({ developerMode: true });
    const section = document.querySelector('[data-home-section="mqtt"]') as HTMLElement;
    const mqtt = within(section);
    // Its own group, headed MQTT and marked as a Developer Mode feature.
    const heading = section.closest('section')!.querySelector('h3')!;
    expect(heading.textContent).toBe('MQTT');
    expect(within(section.closest('section')!).getByText('Dev')).toBeTruthy();
    expect(mqtt.getByText('Homecast broker')).toBeTruthy();
    expect(mqtt.getByRole('switch', { name: 'Homecast MQTT broker' })).toBeTruthy();
    expect(mqtt.getByText('Open MQTT Browser')).toBeTruthy();
    // Nothing yet, and the way to add one, in a single row.
    expect(mqtt.getByText('Your own brokers')).toBeTruthy();
    expect(mqtt.getByText('None yet')).toBeTruthy();
    expect(mqtt.getByRole('button', { name: 'Add a custom MQTT broker' })).toBeTruthy();
  });

  it('carries no Homecast scenes switch', () => {
    renderHome({ developerMode: true });
    expect(screen.queryByText('Homecast scenes')).toBeNull();
    expect(document.querySelector('[data-home-section="home-screen"]')).toBeNull();
  });

  it('offers removal with what it stops, and asks first', () => {
    state.enrollments = [ACTIVE];
    renderHome();
    const remove = within(group('remove'));
    expect(remove.getByText('Remove from Homecast Cloud')).toBeTruthy();
    fireEvent.click(remove.getByRole('button', { name: 'Remove…' }));
    expect(screen.getByText('Remove "County Hall" from Homecast Cloud?')).toBeTruthy();
    expect(screen.getByText('relay-eu-3@homecast.example')).toBeTruthy();
  });

  it('on a phone, leaves the name and the way back to the dialog’s own bar', () => {
    renderHome({ phone: true });
    expect(screen.queryByRole('navigation', { name: 'On this page' })).toBeNull();
    expect(screen.queryByRole('heading', { name: /County Hall/ })).toBeNull();
    // The groups are all still there.
    expect(groupIds()).toEqual(['connection', 'people', 'features']);
  });

  it('calls what MQTT publishes accessory state', () => {
    // "This device" is the phone or Mac in your hand and stays; what a home
    // has in it is accessories.
    renderHome({ developerMode: true });
    const mqtt = document.querySelector('[data-home-section="mqtt"]') as HTMLElement;
    // What it publishes is behind the row's ⓘ.
    fireEvent.click(within(mqtt).getAllByTestId('settings-info')[0]);
    expect(document.body.textContent).toMatch(/accessory state/);
    expect(document.body.textContent).not.toMatch(/device state/i);
  });
});
