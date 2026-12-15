// @vitest-environment jsdom
//
// One home's settings. It was a single page of ten groups; it is a few pages
// now — Overview, Sharing, and one per feature — and on a phone, a menu that
// lists them. Guarded here is the shape: what each page holds and no more, the
// way back to the home, that the phone's menu says how things stand, and that
// the Homecast scenes switch has not come back.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { HomeKitHome } from '@/lib/graphql/types';
import { homeSettingsPages, visibleHomeSettingsSections, type HomePageId } from '@/lib/home-settings-sections';

const state = vi.hoisted(() => ({
  enrollments: [] as unknown[],
  refetch: vi.fn(() => Promise.resolve()),
  homes: [] as unknown[],
  shares: [] as unknown[],
  appleHome: null as unknown,
  tiles: [] as unknown[],
  virtualAccessories: [] as unknown[],
  accessories: [] as unknown[],
}));

vi.mock('@/lib/config', () => ({ isCommunity: false, config: { apiBase: 'https://api.test', graphqlUrl: 'https://api.test/' } }));
vi.mock('@/server/connection', () => ({ serverConnection: { request: vi.fn() } }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ quality: 'good' }) }));
vi.mock('@/hooks/useLocalMode', () => ({ useLocalMode: () => ({ active: false, reason: null, identityState: 'mapped' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { accountType: 'standard', email: 'alex@example.com' } }) }));
vi.mock('@/hooks/useHasCloudRelayHome', () => ({ useHasCloudRelayHome: () => true }));
vi.mock('@/lib/browser-logger', () => ({ browserLogger: { logInfo: vi.fn() } }));
vi.mock('@/hooks/useHomeKitData', () => ({
  useHomes: () => ({ data: state.homes, refetch: state.refetch }),
  useAccessories: (_homeId: string, options?: { skip?: boolean }) => ({ data: options?.skip ? undefined : state.accessories }),
}));
vi.mock('@/hooks/useNotificationMutes', () => ({
  useNotificationMutes: () => ({ fingerprint: 'macos-1', deviceMuted: false, isSaving: false, setMute: vi.fn(), isMuted: () => false }),
}));
// One stand-in for every query on the page: each reads its own field.
vi.mock('@apollo/client/react', () => ({
  useQuery: (_doc: unknown, options?: { skip?: boolean }) => (options?.skip
    ? { data: undefined, loading: false, refetch: state.refetch, startPolling: vi.fn(), stopPolling: vi.fn() }
    : {
        startPolling: vi.fn(), stopPolling: vi.fn(),
        data: {
          myCloudManagedEnrollments: state.enrollments,
          homeMembers: [{ email: 'sam@example.com', name: 'Sam Carter', role: 'control', status: 'active', isPending: false }],
          historyStorageStats: { enabled: true, sharedAnalyticsEnabled: false, seriesCount: 128, sampleRows: 1204331, estBytes: 40055603 },
          homeCamerasEnabled: true, homeMqttEnabled: false, homeMqttBrokers: [], hcAutomations: [],
          mySharedEntities: state.shares,
          appleHome: state.appleHome, tiles: state.tiles, virtualAccessories: state.virtualAccessories,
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
const onOpenPage = vi.fn();
const onOpenShare = vi.fn();

function renderHome({ page = 'overview', over = {}, developerMode = false, phone = false }: {
  /** Which of the home's pages; null is the home's menu, the phone's first stop. */
  page?: HomePageId | null;
  over?: Partial<HomeKitHome>;
  developerMode?: boolean;
  phone?: boolean;
} = {}) {
  const h = { ...home, ...over };
  const role = h.role;
  const sections = visibleHomeSettingsSections({
    isCommunity: false, developerMode, mqttBridgeAvailable: false,
    canManageMembers: !role || role === 'owner' || role === 'admin',
  });
  return render(
    <SettingsLayoutProvider value={{ phone, navigate }}>
      <HomeDetailView
        home={h}
        developerMode={developerMode}
        sections={sections}
        // As the menu works it out: `useHomePages`, from the same two answers.
        pages={homeSettingsPages(sections, { appleHomeOffered: !!state.appleHome, hasShareLinks: state.shares.length > 0 })}
        page={page}
        onOpenPage={onOpenPage}
        cloudManaged
        onOpenShare={onOpenShare}
      />
    </SettingsLayoutProvider>,
  );
}

const groupIds = () => [...document.querySelectorAll('[data-settings-group]')].map(el => el.getAttribute('data-settings-group'));
const group = (id: string) => document.querySelector(`[data-settings-group="${id}"]`) as HTMLElement;
const pageShown = () => screen.getByTestId('home-settings').getAttribute('data-home-page');
const header = () => within(screen.getByTestId('settings-page-header'));
const section = (id: string) => document.querySelector(`[data-home-section="${id}"]`) as HTMLElement;
const KITCHEN = {
  id: 'a1', entityType: 'room', entityId: 'ROOM-1', entityName: 'Kitchen', homeId: 'HOME-A',
  accessType: 'public', role: 'view', name: null, accessSchedule: null,
};
const CONNECTED = {
  available: true, state: 'connected', hosted: 'front_door', canManage: true, since: '2026-12-09T23:03:00Z',
  events: [
    { kind: 'connected', at: '2026-12-09T23:03:00Z' },
    { kind: 'woke_announcer', at: '2026-12-09T23:03:00Z' },
    { kind: 'disconnected', at: '2026-12-09T23:02:00Z' },
    { kind: 'connected', at: '2026-12-09T23:01:00Z' },
  ],
};
const stored = (id: string, data: Record<string, unknown>) => ({ entityId: id, dataJson: JSON.stringify({ id, ...data }) });

beforeEach(() => {
  Object.assign(state, { enrollments: [], homes: [], shares: [], appleHome: null, tiles: [], virtualAccessories: [], accessories: [] });
  navigate.mockClear(); onOpenPage.mockClear(); onOpenShare.mockClear();
});
afterEach(cleanup);

describe('a home: Overview', () => {
  it('is the connection, and the way out, and nothing else', () => {
    state.enrollments = [ACTIVE];
    renderHome();
    expect(pageShown()).toBe('overview');
    expect(groupIds()).toEqual(['connection', 'remove']);
    // None of the pages that used to be stacked under it.
    for (const id of ['members', 'analytics', 'cameras', 'notifications', 'mqtt']) expect(section(id), id).toBeNull();
  });

  it('has no Remove group for a home whose enrolment is not yours', () => {
    renderHome();
    expect(groupIds()).toEqual(['connection']);
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });

  it("is titled with the home's name, with no breadcrumb: it is where the home starts", () => {
    renderHome();
    expect(header().getByRole('heading', { name: /County Hall/ })).toBeTruthy();
    expect(header().getByText('Primary')).toBeTruthy();
    expect(header().queryByRole('button')).toBeNull();
    // The chips that jumped down a long page are gone with the long page.
    expect(screen.queryByRole('navigation', { name: 'On this page' })).toBeNull();
  });

  it('keeps the owner and access details in Connection rather than beside the home name', () => {
    renderHome({ over: { role: 'control', ownerEmail: 'mum@example.com' } });
    expect(header().queryByText('Shared')).toBeNull();
    expect(within(group('connection')).getByText('mum@example.com')).toBeTruthy();
    expect(within(group('connection')).getByText('Control')).toBeTruthy();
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

  it('offers removal with what it stops, and asks first', () => {
    state.enrollments = [ACTIVE];
    renderHome();
    const remove = within(group('remove'));
    expect(remove.getByText('Remove from Homecast Cloud')).toBeTruthy();
    fireEvent.click(remove.getByRole('button', { name: 'Remove…' }));
    expect(screen.getByText('Remove "County Hall" from Homecast Cloud?')).toBeTruthy();
    expect(screen.getByText('relay-eu-3@homecast.example')).toBeTruthy();
  });

  it('is what a page the home does not have falls back to', () => {
    // Apple Home is not offered for this home; the link came from a search.
    renderHome({ page: 'appleHome' });
    expect(pageShown()).toBe('overview');
    expect(group('connection')).toBeTruthy();
  });
});

describe('a home: Sharing', () => {
  it("is the home's people, then the links handed out to it", () => {
    state.shares = [KITCHEN];
    renderHome({ page: 'sharing' });
    expect(pageShown()).toBe('sharing');
    expect(groupIds()).toEqual(['people', 'links']);
    const people = within(group('people'));
    expect(people.getByText('Sam Carter')).toBeTruthy();
    expect(people.getByText('sam@example.com')).toBeTruthy();
    expect(people.getByRole('button', { name: /Invite/ })).toBeTruthy();
    expect(people.getByRole('button', { name: 'Remove Sam Carter' })).toBeTruthy();
  });

  it('keeps invitations, cross-home collections and unmatched links out of this home’s links', () => {
    state.shares = [
      { ...KITCHEN, entityType: 'home', accessType: 'member', entityId: 'stable' },
      { ...KITCHEN, entityType: 'collection', entityId: 'collection' },
      { ...KITCHEN, homeId: 'unknown' },
    ];
    renderHome({ page: 'sharing' });
    expect(groupIds()).toEqual(['people']);
  });

  it('opens a link as its own page', () => {
    state.shares = [KITCHEN];
    renderHome({ page: 'sharing' });
    const links = within(group('links'));
    expect(links.getByText('Share links')).toBeTruthy();
    fireEvent.click(links.getByText('Kitchen'));
    expect(onOpenShare).toHaveBeenCalledWith('room-ROOM-1', 'Kitchen');
  });

  it("is under a breadcrumb back to the home's Overview", () => {
    renderHome({ page: 'sharing' });
    expect(header().getByRole('heading', { name: 'Sharing' })).toBeTruthy();
    fireEvent.click(header().getByRole('button', { name: 'County Hall' }));
    expect(onOpenPage).toHaveBeenCalledWith('overview');
  });

  it('is only the links for someone who cannot manage the home', () => {
    state.shares = [KITCHEN];
    renderHome({ page: 'sharing', over: { role: 'control', ownerEmail: 'mum@example.com' } });
    expect(groupIds()).toEqual(['links']);
  });

  it('is not a page at all for them when there are no links: it would be empty', () => {
    renderHome({ page: 'sharing', over: { role: 'control', ownerEmail: 'mum@example.com' } });
    expect(pageShown()).toBe('overview');
  });
});

describe("a home: a feature's page", () => {
  it('is Analytics: the switch, its two dependents, and nothing from another feature', () => {
    renderHome({ page: 'analytics' });
    expect(header().getByRole('heading', { name: 'Analytics' })).toBeTruthy();
    const analytics = within(section('analytics'));
    expect(analytics.getByRole('switch', { name: 'Analytics' })).toBeTruthy();
    expect(analytics.getByText(/128 characteristics · 1,204,331 readings · ~38\.2 MB/)).toBeTruthy();
    expect(analytics.getByRole('switch', { name: 'Analytics on shared links' })).toBeTruthy();
    expect(analytics.getByRole('button', { name: /Export CSV/ })).toBeTruthy();
    expect(analytics.getByRole('button', { name: 'Delete…' })).toBeTruthy();
    // One card under the title, with no heading saying "Analytics" again.
    expect(screen.getByTestId('home-settings').querySelectorAll('.rounded-2xl.bg-card')).toHaveLength(1);
    expect(screen.getByTestId('home-settings').querySelector('h3')).toBeNull();
    expect(section('cameras')).toBeNull();
    expect(group('connection')).toBeNull();
  });

  it('asks before deleting recorded data', () => {
    renderHome({ page: 'analytics' });
    const analytics = within(section('analytics'));
    fireEvent.click(analytics.getByRole('button', { name: 'Delete…' }));
    expect(analytics.getByRole('button', { name: 'Delete all data' })).toBeTruthy();
    fireEvent.click(analytics.getByRole('button', { name: 'Cancel' }));
    expect(analytics.getByRole('button', { name: 'Delete…' })).toBeTruthy();
  });

  it('is Cameras: one switch', () => {
    renderHome({ page: 'cameras' });
    expect(header().getByRole('heading', { name: 'Cameras' })).toBeTruthy();
    expect(within(section('cameras')).getByRole('switch', { name: 'Cameras' })).toBeTruthy();
    expect(section('analytics')).toBeNull();
  });

  it("is Notifications: this device's switch for this home", () => {
    renderHome({ page: 'notifications' });
    expect(header().getByRole('heading', { name: 'Notifications' })).toBeTruthy();
    expect(within(section('notifications')).getByRole('switch', { name: /^Notifications from County Hall/ })).toBeTruthy();
  });

  it('is MQTT with Developer Mode, marked as such', () => {
    renderHome({ page: 'mqtt', developerMode: true });
    expect(header().getByRole('heading', { name: /MQTT/ })).toBeTruthy();
    expect(header().getByText('Dev')).toBeTruthy();
    const mqtt = within(section('mqtt'));
    expect(mqtt.getByText('Homecast broker')).toBeTruthy();
    expect(mqtt.getByRole('switch', { name: 'Homecast MQTT broker' })).toBeTruthy();
    expect(mqtt.getByText('Open MQTT Browser')).toBeTruthy();
    // Nothing yet, and the way to add one, in a single row.
    expect(mqtt.getByText('Your own brokers')).toBeTruthy();
    expect(mqtt.getByText('None yet')).toBeTruthy();
    expect(mqtt.getByRole('button', { name: 'Add a custom MQTT broker' })).toBeTruthy();
  });

  it('is not MQTT without Developer Mode', () => {
    renderHome({ page: 'mqtt' });
    expect(pageShown()).toBe('overview');
  });

  it('calls what MQTT publishes accessory state', () => {
    // "This device" is the phone or Mac in your hand and stays; what a home
    // has in it is accessories.
    renderHome({ page: 'mqtt', developerMode: true });
    // What it publishes is behind the row's ⓘ.
    fireEvent.click(within(section('mqtt')).getAllByTestId('settings-info')[0]);
    expect(document.body.textContent).toMatch(/accessory state/);
    expect(document.body.textContent).not.toMatch(/device state/i);
  });

  it('carries no Homecast scenes switch on any page', () => {
    for (const page of ['overview', 'sharing', 'analytics', 'cameras', 'notifications', 'mqtt'] as const) {
      renderHome({ page, developerMode: true });
      expect(screen.queryByText('Homecast scenes'), page).toBeNull();
      expect(section('home-screen'), page).toBeNull();
      cleanup();
    }
  });
});

describe('a home: Apple Home', () => {
  const TILE = stored('t1', {
    name: 'Bedroom 2 · Wardrobe Motion Senso · Temperature Temperature', homeId: 'HOME-A', kind: 'reading',
    accessoryId: 'ACC-1', characteristicType: 'current_temperature', appleHome: true,
  });
  const SWITCH = stored('v1', { name: 'Test', type: 'input_boolean', appleHome: true });
  const shown = () => screen.getAllByTestId('apple-home-shown').map(row => row.textContent);

  beforeEach(() => {
    state.appleHome = CONNECTED;
    state.tiles = [TILE];
    state.virtualAccessories = [SWITCH];
    state.accessories = [{ id: 'acc-1', name: 'Wardrobe Motion Sensor', roomName: 'Bedroom 2' }];
  });

  it('says Connected in a word beside the title, not in a card of its own', () => {
    renderHome({ page: 'appleHome' });
    expect(pageShown()).toBe('appleHome');
    expect(header().getByRole('heading', { name: 'Apple Home' })).toBeTruthy();
    expect(header().getByTestId('apple-home-state').textContent).toBe('Connected');
    expect(screen.getAllByTestId('apple-home-state')).toHaveLength(1);
    // The way back, and the menu that removes it.
    fireEvent.click(header().getByRole('button', { name: 'County Hall' }));
    expect(onOpenPage).toHaveBeenCalledWith('overview');
    expect(header().getByRole('button', { name: 'More for Apple Home' })).toBeTruthy();
  });

  it('names what is shown by the accessory, with its room and kind beneath', () => {
    renderHome({ page: 'appleHome' });
    // Not the name the tile was saved under, over the word "Tile".
    expect(shown()).toEqual(['Wardrobe Motion SensorBedroom 2 · Current Temperature reading', 'TestVirtual switch']);
    expect(screen.queryByText(/Wardrobe Motion Senso ·/)).toBeNull();
    expect(screen.queryByText('Tile')).toBeNull();
  });

  it('shows the saved name whole when the accessory cannot be found', () => {
    state.accessories = [];
    renderHome({ page: 'appleHome' });
    expect(shown()[0]).toBe('Bedroom 2 · Wardrobe Motion Senso · Temperature TemperatureCurrent Temperature reading');
  });

  it('keeps the log behind one row, which says the latest thing and opens the rest', () => {
    renderHome({ page: 'appleHome' });
    const history = screen.getByTestId('apple-home-history');
    expect(history.textContent).toContain('Connection history');
    expect(history.textContent).toContain('Through your home hub');
    expect(screen.getByTestId('apple-home-latest').textContent).toMatch(/^Connected · /);
    expect(screen.queryAllByTestId('apple-home-event')).toHaveLength(0);
    expect(screen.queryByText('Recently')).toBeNull();
    fireEvent.click(history);
    // Each row's title is its own element: the time beside it is written the
    // way the reader's locale writes it, so it is not part of what is compared.
    const titles = ['Connected', 'Asked your devices at home to reconnect it', 'Disconnected', 'Connected'];
    const rows = screen.getAllByTestId('apple-home-event');
    expect(rows).toHaveLength(titles.length);
    titles.forEach((title, index) => expect(within(rows[index]).getByText(title)).toBeTruthy());
    fireEvent.click(history);
    expect(screen.queryAllByTestId('apple-home-event')).toHaveLength(0);
  });

  it('says a state there is something to do about in a row, with the button on it', () => {
    state.appleHome = { available: true, state: 'not_added', canManage: true, events: [] };
    state.tiles = [];
    state.virtualAccessories = [];
    renderHome({ page: 'appleHome' });
    const row = screen.getByTestId('apple-home-state');
    expect(row.textContent).toContain('Tiles, switches and sensors in the Home app');
    expect(within(row).getByRole('button', { name: 'Add to Apple Home' })).toBeTruthy();
    // Nothing to list or to look back on until it has been added.
    expect(screen.queryByText('Shown in Apple Home')).toBeNull();
    expect(screen.queryByTestId('apple-home-history')).toBeNull();
  });

  it('says so when nothing is shown yet, with the way to choose', () => {
    state.tiles = [];
    state.virtualAccessories = [];
    renderHome({ page: 'appleHome' });
    expect(screen.getByText('Nothing yet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose' })).toBeTruthy();
  });
});

describe("a home's menu, on a phone", () => {
  const row = (page: string) => screen.getByTestId(`home-menu-${page}`);
  const value = (page: string) => screen.getByTestId(`home-menu-${page}-value`).textContent;

  it("lists the home's pages, each saying how things stand", () => {
    state.shares = [KITCHEN];
    state.appleHome = CONNECTED;
    state.virtualAccessories = [stored('v1', { name: 'Test', type: 'input_boolean', appleHome: true })];
    renderHome({ page: null, phone: true });
    expect(pageShown()).toBe('overview');
    const menu = within(screen.getByTestId('home-menu'));
    expect(menu.getAllByRole('button').map(b => b.getAttribute('data-testid'))).toEqual([
      'home-menu-sharing', 'home-menu-analytics', 'home-menu-cameras',
      'home-menu-appleHome', 'home-menu-notifications',
    ]);
    // Sam, and Alex whose home it is; one link.
    expect(value('sharing')).toBe('2 people · 1 link');
    expect(value('analytics')).toBe('Recording');
    expect(value('cameras')).toBe('On');
    expect(value('appleHome')).toBe('Connected · 1 shown');
    expect(value('notifications')).toMatch(/^On for this /);
    expect(screen.queryByTestId('home-menu-overview')).toBeNull();
    expect(groupIds()).toContain('connection');
  });

  it('opens a page from its row', () => {
    renderHome({ page: null, phone: true });
    fireEvent.click(row('analytics'));
    expect(onOpenPage).toHaveBeenCalledWith('analytics');
  });

  it('is headed by the home: its mark, its name, and whether it is working and through what', () => {
    renderHome({ page: null, phone: true });
    const verdict = screen.getByTestId('home-menu-verdict');
    expect(within(verdict).getByTestId('home-menu-name').textContent).toBe(home.name);
    expect(verdict.querySelector('[data-tone]')?.getAttribute('data-tone')).toBe('orange');
    const facts = within(verdict).getByTestId('home-menu-facts').textContent ?? '';
    expect(facts).toContain('Homecast Cloud');
    expect(facts).toContain('42 accessories');
    // The status word, not a sentence that says the name a second time.
    expect(facts).not.toContain(home.name);
  });

  it('gives each of its pages a tile of its own colour', () => {
    renderHome({ page: null, phone: true });
    const tone = (page: string) => row(page).querySelector('[data-tone]')?.getAttribute('data-tone');
    expect(['sharing', 'analytics', 'cameras', 'notifications'].map(tone))
      .toEqual(['blue', 'indigo', 'graphite', 'red']);
  });

  it('has no row for a page the home does not have', () => {
    renderHome({ page: null, phone: true });
    expect(screen.queryByTestId('home-menu-appleHome')).toBeNull();
    expect(screen.queryByTestId('home-menu-mqtt')).toBeNull();
  });

  it('shows the connection and one removal action for either overview entry point', () => {
    state.enrollments = [ACTIVE];
    renderHome({ page: null, phone: true });
    expect(groupIds()).toEqual(['connection', 'remove']);
    // One row, in red, that asks before it does anything.
    const remove = screen.getByTestId('remove-from-cloud-row');
    expect(remove.textContent).toBe('Remove from Homecast Cloud');
    expect(remove.className).toContain('text-destructive');
    fireEvent.click(remove);
    expect(screen.getByText('Remove "County Hall" from Homecast Cloud?')).toBeTruthy();
    cleanup();
    renderHome({ page: 'overview', phone: true });
    expect(groupIds()).toEqual(['connection', 'remove']);
  });

  it("leaves a page's name and the way back to the dialog's own bar", () => {
    renderHome({ page: 'sharing', phone: true });
    expect(screen.queryByRole('heading', { name: 'Sharing' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'County Hall' })).toBeNull();
    expect(groupIds()).toEqual(['people']);
  });
});
