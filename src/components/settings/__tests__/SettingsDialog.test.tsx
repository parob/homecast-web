// @vitest-environment jsdom
//
// The shell: which page is showing, and how you get to another. The pages
// themselves are stood in — each has its own tests — so what is pinned here is
// the rail, the phone's push stack, search, and where an old link lands.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const state = vi.hoisted(() => ({
  mobile: false, community: false, relayCapable: false, cloud: true,
  enrollments: [] as { id: string; homeName: string; status: string; codeEntryAvailable?: boolean }[],
}));
const page = vi.hoisted(() => (name: string) => () => <div data-testid={`page-${name}`} />);

vi.mock('@apollo/client/react', () => ({
  useQuery: (_doc: unknown, options?: { skip?: boolean }) =>
    ({ data: options?.skip ? undefined : { myCloudManagedEnrollments: state.enrollments } }),
}));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => state.mobile }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { name: 'Alex Morgan', email: 'alex@example.com' } }) }));
vi.mock('@/hooks/useNotificationMutes', () => ({
  useNotificationMutes: () => ({ fingerprint: 'macos-1', deviceMuted: false, myMutes: [{ scope: 'home', scopeId: 'h2' }] }),
}));
vi.mock('@/hooks/useHomeKitData', () => ({ invalidateHomeKitCache: vi.fn() }));
vi.mock('@/lib/config', () => ({
  get isCommunity() { return state.community; },
  config: { version: 'abc1234' },
}));
vi.mock('@/lib/mqtt-bridge', () => ({ isMQTTAvailable: () => false }));
vi.mock('@/lib/camera-snapshot', () => ({ isCloudManagedHome: () => false }));
vi.mock('@/native/homekit-bridge', () => ({ isLocalCapable: () => false, isRelayCapable: () => state.relayCapable }));
vi.mock('@/components/layout/status/HomeConnectionSummary', () => ({
  HomeStatusDot: ({ home, withLabel }: { home: { name: string }; withLabel?: boolean }) =>
    <span data-testid="home-status-dot">{withLabel ? `${home.name} is online` : null}</span>,
}));
vi.mock('@/components/icons/AgentIcon', () => ({ AgentIcon: () => null }));
vi.mock('@/lib/cloud', () => {
  const pane = (name: string, kit: boolean) => Object.assign(
    (props: Record<string, unknown>) => <div data-testid={`page-${name}`} data-smart-deals={props.smartDeals ? 'passed' : 'none'} />,
    kit ? { settingsKit: true } : {},
  );
  const panes = { PlanSection: pane('plan', false), AgentSection: pane('agent', true), SelfHostedRelaySection: pane('relay', true) };
  return { getCloud: () => (state.cloud ? panes : null) };
});

vi.mock('../AccountSection', () => ({ AccountSection: page('account') }));
vi.mock('../AppSection', () => ({
  AppSection: ({ showLocalMode }: { showLocalMode: boolean }) => (
    <div data-testid="page-app"><section data-settings-group="about" data-local-mode={String(showLocalMode)} /></div>
  ),
}));
vi.mock('../CommunityRelaySection', () => ({ CommunityRelaySection: page('community-relay') }));
vi.mock('../DisplaySection', () => ({ DisplaySection: page('display') }));
vi.mock('../HomesSection', () => ({
  HomesSection: ({ onSelectHome }: { onSelectHome: (id: string) => void }) => (
    <div data-testid="page-homes"><button onClick={() => onSelectHome('h2')}>open beach house</button></div>
  ),
}));
vi.mock('../HomeDetailView', () => ({
  HomeDetailView: ({ home, onBack }: { home: { name: string }; onBack: () => void }) => (
    <div data-testid="page-home">{home.name}<button onClick={onBack}>back to homes</button></div>
  ),
}));
vi.mock('../IntegrationsSection', () => ({
  IntegrationsSection: () => <div data-testid="page-integrations"><section data-settings-group="access-tokens" /></div>,
}));
vi.mock('../NotificationsSection', () => ({ NotificationsSection: page('notifications') }));
vi.mock('../SharedItemsSection', () => ({
  SharedItemsSection: ({ openKey, onOpen }: { openKey?: string | null; onOpen?: (key: string | null, title?: string) => void }) => (
    <div data-testid="page-sharing" data-open={openKey ?? ''}>
      <button type="button" onClick={() => onOpen?.('item:room-KITCHEN', 'Kitchen')}>open kitchen</button>
    </div>
  ),
}));

import { SettingsDialog, type SettingsDialogProps } from '../SettingsDialog';

const HOMES = [
  { id: 'H1', name: 'County Hall', isPrimary: true, roomCount: 4, accessoryCount: 20, role: 'owner' },
  { id: 'h2', name: 'Beach House', isPrimary: false, roomCount: 2, accessoryCount: 6, role: 'owner' },
  { id: 'h3', name: "Mum's Flat", isPrimary: false, roomCount: 3, accessoryCount: 9, role: 'view' },
] as SettingsDialogProps['homes'];

let lastProps: SettingsDialogProps | null = null;

function open(over: Partial<SettingsDialogProps> = {}) {
  const noop = vi.fn();
  const props = {
    open: true,
    onOpenChange: noop,
    agentAvailable: true,
    accountType: 'standard',
    usedAccessorySlots: 0,
    accessoryLimit: null,
    userEmail: 'alex@example.com',
    isInMacApp: false,
    isInMobileApp: false,
    pricing: { standard: { formatted: '£7.99' } },
    handleUpgrade: async () => {},
    handleUpgradeForCloudRelay: async () => {},
    handleManageSubscription: async () => {},
    hasSubscription: true,
    cloudSignupsAvailable: true,
    isRelayCapable: () => state.relayCapable,
    setAccessorySelectionOpen: noop,
    showSmartDeals: true,
    settingsData: undefined,
    saveSettings: async () => true,
    hideInfoDevices: false, toggleHideInfoDevices: noop,
    hideAccessoryCounts: false, toggleHideAccessoryCounts: noop,
    groupByRoom: true, toggleGroupByRoom: noop,
    showHomeStatus: true, toggleShowHomeStatus: noop,
    layoutMode: 'masonry', changeLayoutMode: noop,
    fullWidth: false, toggleFullWidth: noop,
    compactMode: false, toggleCompactMode: noop,
    tabBarMode: 'regular', changeTabBarMode: noop,
    fontSize: 'medium', changeFontSize: noop,
    iconStyle: 'colourful', changeIconStyle: noop,
    autoBackgrounds: true, toggleAutoBackgrounds: noop,
    settingSaveError: null,
    developerMode: false, sendActivityLogs: false, toggleDeveloperMode: noop, toggleSendActivityLogs: noop,
    logout: noop,
    serverVersion: 'eeb9f75',
    homes: HOMES,
    copyToClipboard: () => true,
    launchAtLogin: false, setLaunchAtLogin: noop, launchAtLoginSupported: false,
    ...over,
  } as SettingsDialogProps;
  lastProps = props;
  return render(<SettingsDialog {...props} />);
}

const rail = () => screen.getByTestId('settings-rail');
const showing = (name: string) => screen.queryByTestId(`page-${name}`) !== null;

beforeEach(() => { Object.assign(state, { mobile: false, community: false, relayCapable: false, cloud: true, enrollments: [] }); });
afterEach(cleanup);

describe('SettingsDialog on a desktop', () => {
  it('opens on Homes', () => {
    open();
    expect(showing('homes')).toBe(true);
    expect(within(rail()).getByRole('button', { name: 'All homes' }).getAttribute('aria-current')).toBe('page');
  });

  it('lists every home in the rail, with its status and who it belongs to', () => {
    open();
    for (const home of HOMES) expect(within(rail()).getByText(home.name)).toBeTruthy();
    expect(within(rail()).getAllByTestId('home-status-dot')).toHaveLength(HOMES.length);
    expect(within(rail()).getAllByText('Shared')).toHaveLength(1);
  });

  it('opens a home from the rail and comes back to the list', () => {
    open();
    fireEvent.click(within(rail()).getByText('Beach House'));
    expect(screen.getByTestId('page-home').textContent).toContain('Beach House');
    fireEvent.click(screen.getByText('back to homes'));
    expect(showing('homes')).toBe(true);
  });

  it('opens a home from the list', () => {
    open();
    fireEvent.click(screen.getByText('open beach house'));
    expect(screen.getByTestId('page-home').textContent).toContain('Beach House');
  });

  it('opens straight onto a home, whatever case its id arrives in', () => {
    open({ initialTab: 'homes', initialHomeId: 'h1' });
    expect(screen.getByTestId('page-home').textContent).toContain('County Hall');
  });

  it('groups the rail and names the device group after the device', () => {
    open();
    for (const heading of ['Homes', 'Preferences', 'Access', 'Account', 'This browser']) {
      expect(within(rail()).getByText(heading, { selector: 'p' })).toBeTruthy();
    }
  });

  it('shows the plan beside Plan', () => {
    open();
    expect(within(within(rail()).getByRole('button', { name: /^Plan/ })).getByText('Standard')).toBeTruthy();
    cleanup();
    open({ accountType: 'free' });
    expect(within(within(rail()).getByRole('button', { name: /^Plan/ })).getByText('Basic')).toBeTruthy();
  });

  it('goes back to the Sharing list from the rail when a share is open', () => {
    open({ initialTab: 'sharing' });
    fireEvent.click(screen.getByText('open kitchen'));
    expect(screen.getByTestId('page-sharing').getAttribute('data-open')).toBe('item:room-KITCHEN');
    fireEvent.click(within(rail()).getByRole('button', { name: 'Sharing' }));
    expect(screen.getByTestId('page-sharing').getAttribute('data-open')).toBe('');
  });

  it('does not carry an open share to another page', () => {
    open({ initialTab: 'sharing' });
    fireEvent.click(screen.getByText('open kitchen'));
    fireEvent.click(within(rail()).getByRole('button', { name: 'Display' }));
    fireEvent.click(within(rail()).getByRole('button', { name: 'Sharing' }));
    expect(screen.getByTestId('page-sharing').getAttribute('data-open')).toBe('');
  });

  it('moves between pages from the rail', () => {
    open();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Sharing' }));
    expect(showing('sharing')).toBe(true);
    fireEvent.click(within(rail()).getByRole('button', { name: 'Integrations' }));
    expect(showing('integrations')).toBe(true);
  });

  it('has no Relay page off a relay-capable Mac, and one on it', () => {
    open();
    expect(within(rail()).queryByRole('button', { name: 'Relay' })).toBeNull();
    cleanup();
    state.relayCapable = true;
    open({ isInMacApp: true });
    fireEvent.click(within(rail()).getByRole('button', { name: 'Relay' }));
    expect(showing('relay')).toBe(true);
  });

  it('hides Agent until the account has it', () => {
    open({ agentAvailable: false });
    expect(within(rail()).queryByRole('button', { name: 'Agent' })).toBeNull();
  });

  it('lands an old API Access link on Integrations', () => {
    open({ initialTab: 'api-access' });
    expect(showing('integrations')).toBe(true);
  });

  it('lands an old Local Mode link on App', () => {
    open({ initialTab: 'local-mode' });
    expect(showing('app')).toBe(true);
  });

  it('goes to a page a link asked for once it appears, as Agent does after the server answers', () => {
    const view = open({ initialTab: 'agent', agentAvailable: false });
    expect(showing('homes')).toBe(true);
    view.rerender(<SettingsDialog {...(lastProps as SettingsDialogProps)} agentAvailable />);
    expect(showing('agent')).toBe(true);
  });

  it('does not pull you back to a late page once you have gone somewhere yourself', () => {
    const view = open({ initialTab: 'agent', agentAvailable: false });
    fireEvent.click(within(rail()).getByRole('button', { name: 'Display' }));
    view.rerender(<SettingsDialog {...(lastProps as SettingsDialogProps)} agentAvailable />);
    expect(showing('display')).toBe(true);
  });

  it('lands an unknown page on Homes rather than on nothing', () => {
    open({ initialTab: 'nonsense' as SettingsDialogProps['initialTab'] });
    expect(showing('homes')).toBe(true);
  });

  it('finds a setting by name and goes to its page', () => {
    open();
    fireEvent.focus(screen.getByRole('combobox', { name: 'Search settings' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Search settings' }), { target: { value: 'compact' } });
    const results = screen.getByTestId('settings-search-results');
    fireEvent.mouseDown(within(results).getByText('Compact view'));
    expect(showing('display')).toBe(true);
    expect(screen.queryByTestId('settings-search-results')).toBeNull();
  });

  it('says when nothing matches', () => {
    open();
    fireEvent.focus(screen.getByRole('combobox', { name: 'Search settings' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Search settings' }), { target: { value: 'zzzz' } });
    expect(screen.getByTestId('settings-search-results').textContent).toContain('No settings match');
  });

  it('hands Smart Deals to Plan, and draws the switch itself for a cloud package that has no row for it', () => {
    open({ initialTab: 'plan', accountType: 'free' });
    expect(screen.getByTestId('page-plan').getAttribute('data-smart-deals')).toBe('passed');
    expect(screen.getByText('Smart Deals')).toBeTruthy();
    expect(screen.getByText('Upgrade to turn off')).toBeTruthy();
    expect((screen.getByRole('switch', { name: 'Smart Deals' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('SettingsDialog in Community', () => {
  beforeEach(() => { state.community = true; state.cloud = false; });

  it('has no Plan, Notifications or Agent, and always has Relay', () => {
    open();
    for (const name of ['Plan', 'Notifications', 'Agent']) {
      expect(within(rail()).queryByRole('button', { name: new RegExp(`^${name}`) })).toBeNull();
    }
    fireEvent.click(within(rail()).getByRole('button', { name: 'Relay' }));
    expect(showing('community-relay')).toBe(true);
  });

  it("lands the old Community page's link on App", () => {
    open({ initialTab: 'plan' });
    expect(showing('app')).toBe(true);
  });
});

describe('SettingsDialog on a phone', () => {
  beforeEach(() => { state.mobile = true; });

  it('opens on the index, with a row per home carrying its status', () => {
    open();
    const index = screen.getByTestId('settings-index');
    expect(within(index).getByText('County Hall is online')).toBeTruthy();
    expect(within(index).getByText("Mum's Flat")).toBeTruthy();
    expect(showing('homes')).toBe(false);
  });

  it('shows who is signed in, and on which plan', () => {
    open();
    const card = screen.getByTestId('settings-profile-card');
    expect(card.textContent).toContain('Alex Morgan');
    expect(card.textContent).toContain('alex@example.com · Standard');
    fireEvent.click(card);
    expect(showing('account')).toBe(true);
  });

  it('summarises a page on its row', () => {
    open();
    const index = screen.getByTestId('settings-index');
    expect(within(index).getByText('Medium text')).toBeTruthy();
    expect(within(index).getByText('On · 1 silenced')).toBeTruthy();
  });

  it('lists a home that is still being set up, with the step it is waiting on', () => {
    state.enrollments = [
      { id: 'e1', homeName: 'New home', status: 'invite_sent' },
      { id: 'e2', homeName: 'County Hall', status: 'active' },
    ];
    open();
    const index = screen.getByTestId('settings-index');
    expect(within(index).getByText('New cloud home')).toBeTruthy();
    fireEvent.click(within(index).getByText('Step 2 of 3 · Relay accepts'));
    expect(showing('homes')).toBe(true);
  });

  it('asks for no enrolments on a plan that cannot have one', () => {
    state.enrollments = [{ id: 'e1', homeName: 'New home', status: 'invite_sent' }];
    open({ accountType: 'free' });
    expect(within(screen.getByTestId('settings-index')).queryByText('New cloud home')).toBeNull();
  });

  it('pushes a page and pops back to the index', () => {
    open();
    fireEvent.click(within(screen.getByTestId('settings-index')).getByText('Display'));
    expect(showing('display')).toBe(true);
    expect(screen.queryByTestId('settings-index')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByTestId('settings-index')).toBeTruthy();
  });

  it('names an open share in the bar and steps back to Sharing, not to the index', () => {
    open({ initialTab: 'sharing' });
    fireEvent.click(screen.getByText('open kitchen'));
    expect(screen.getByTestId('page-sharing').getAttribute('data-open')).toBe('item:room-KITCHEN');
    expect(screen.getByRole('heading', { name: 'Kitchen' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sharing' }));
    expect(screen.getByTestId('page-sharing').getAttribute('data-open')).toBe('');
    // One more step up is the index.
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByTestId('settings-index')).toBeTruthy();
  });

  it('pops a home back to the homes list, not to the index', () => {
    open();
    fireEvent.click(within(screen.getByTestId('settings-index')).getByText('Beach House'));
    expect(screen.getByTestId('page-home')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Homes' }));
    expect(showing('homes')).toBe(true);
  });

  it('opens a deep link on its page, not on the index', () => {
    open({ initialTab: 'sharing' });
    expect(showing('sharing')).toBe(true);
    expect(screen.queryByTestId('settings-index')).toBeNull();
  });

  it('closes from Done', () => {
    const onOpenChange = vi.fn();
    open({ onOpenChange });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('searches from the index', () => {
    open();
    fireEvent.change(screen.getByRole('combobox', { name: 'Search settings' }), { target: { value: 'tab bar' } });
    fireEvent.mouseDown(within(screen.getByTestId('settings-search-results')).getByText('Tab bar'));
    expect(showing('display')).toBe(true);
  });
});
