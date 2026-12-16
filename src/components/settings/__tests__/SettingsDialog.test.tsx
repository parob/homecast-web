// @vitest-environment jsdom
//
// The shell: which page is showing, and how you get to another. The pages
// themselves are stood in — each has its own tests — so what is pinned here is
// the menu (every page by name, and the open home's pages under it), the
// phone's push stack, search, and where an old link lands.

import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const state = vi.hoisted(() => ({
  mobile: false, community: false, relayCapable: false, cloud: true, planSummary: false,
  enrollments: [] as { id: string; homeName: string; status: string; codeEntryAvailable?: boolean }[],
  collections: [] as unknown[],
  unmatched: [] as unknown[],
  homePages: ['overview', 'sharing', 'analytics', 'cameras', 'notifications'] as string[],
  userName: 'Alex Morgan' as string | null,
}));
const page = vi.hoisted(() => (name: string) => () => <div data-testid={`page-${name}`} />);

vi.mock('@apollo/client/react', () => ({
  useQuery: (_doc: unknown, options?: { skip?: boolean }) =>
    ({ data: options?.skip ? undefined : { myCloudManagedEnrollments: state.enrollments } }),
}));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => state.mobile }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', name: state.userName, email: 'alex@example.com' } }) }));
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
    (props: Record<string, unknown>) => (
      <div
        data-testid={`page-${name}`}
        data-smart-deals={props.smartDeals ? 'passed' : 'none'}
        data-summary-on-account={String(!!props.summaryOnAccount)}
      />
    ),
    kit ? { settingsKit: true } : {},
  );
  const panes = { PlanSection: pane('plan', false), AgentSection: pane('agent', true), SelfHostedRelaySection: pane('relay', true) };
  // A cloud package that states the plan on the Account page, and one from before it did.
  const summary = (props: Record<string, unknown>) => <div data-testid="plan-summary" data-account-type={String(props.accountType)} />;
  return { getCloud: () => (state.cloud ? (state.planSummary ? { ...panes, PlanSummary: summary } : panes) : null) };
});

vi.mock('../AccountSection', async () => {
  const { useSettingsLayout } = await import('../kit');
  return {
    // The row on a phone that opens the Plan page.
    AccountSection: ({ plan, planSummary }: { plan?: string | null; planSummary?: ReactNode }) => {
      const { navigate } = useSettingsLayout();
      return (
        <div data-testid="page-account" data-plan={plan ?? ''}>
          {planSummary}
          <button onClick={() => navigate('plan')}>open plan</button>
        </div>
      );
    },
  };
});
vi.mock('../HelpSection', () => ({
  HelpSection: ({ showLocalMode, showLaunchAtLogin }: { showLocalMode: boolean; showLaunchAtLogin: boolean }) => (
    <div data-testid="page-help" data-startup={String(showLaunchAtLogin)}>
      <section data-settings-group="about" data-local-mode={String(showLocalMode)} />
    </div>
  ),
  StartupGroup: () => <div data-testid="startup-group" />,
}));
vi.mock('../CommunityRelaySection', () => ({ CommunityRelaySection: page('community-relay') }));
vi.mock('../AppearanceSection', () => ({ AppearanceSection: page('appearance') }));
vi.mock('../HomesSection', () => ({
  HomesSection: ({ onSelectHome, openChooser, dialogsOnly }: { onSelectHome: (id: string) => void; openChooser?: number; dialogsOnly?: boolean }) => (
    dialogsOnly
      // The pop-ups alone, over whatever page is showing.
      ? <div data-testid="add-home-popups" data-opened={String(openChooser ?? 0)} />
      : (
        <div data-testid="page-homes" data-adding={openChooser ? 'yes' : 'no'}>
          <button onClick={() => onSelectHome('h2')}>open beach house</button>
        </div>
      )
  ),
}));
// The home's pages are the server's answer for that home; here they are given.
vi.mock('../home/useHomePages', () => ({ useHomePages: (home: unknown) => (home ? state.homePages : ['overview']) }));
vi.mock('../HomeDetailView', () => ({
  HomeDetailView: ({ home, page: showingPage, onOpenPage, onOpenShare }: {
    home: { name: string };
    page: string | null;
    onOpenPage: (page: string) => void;
    onOpenShare?: (key: string, title: string) => void;
  }) => (
    <div data-testid="page-home" data-page={showingPage ?? 'menu'}>
      {home.name}
      <button onClick={() => onOpenPage('analytics')}>open analytics</button>
      <button onClick={() => onOpenShare?.('room-KITCHEN', 'Kitchen')}>open kitchen</button>
    </div>
  ),
}));
vi.mock('../IntegrationsSection', () => ({
  IntegrationsSection: () => <div data-testid="page-integrations"><section data-settings-group="access-tokens" /></div>,
}));
vi.mock('../NotificationsSection', () => ({ NotificationsSection: page('notifications') }));
vi.mock('../ShareLinks', () => ({
  useShareLinks: () => ({ groups: [], collections: state.collections, unmatched: state.unmatched }),
  CrossHomeShareLinks: ({ tab, onOpen }: { tab: string; onOpen: (key: string, title: string) => void }) => (
    <button data-testid={tab} onClick={() => onOpen('collection-C1', 'Evening Lights')}>open evening lights</button>
  ),
  ShareLinkPage: ({ linkKey, home }: { linkKey: string; home: { name: string } | null }) => (
    <div data-testid="page-link" data-key={linkKey} data-home={home?.name ?? ''} />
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
const homePage = () => screen.getByTestId('page-home').getAttribute('data-page');
const homeRow = (name: RegExp) => within(rail()).getByRole('button', { name });
const pageRow = (page: string) => within(rail()).getByTestId(`settings-home-page-${page}`);
const DEFAULT_HOME_PAGES = ['overview', 'sharing', 'analytics', 'cameras', 'notifications'];

beforeEach(() => {
  Object.assign(state, {
    mobile: false, community: false, relayCapable: false, cloud: true, planSummary: false, enrollments: [], homePages: DEFAULT_HOME_PAGES,
    userName: 'Alex Morgan', collections: [], unmatched: [],
  });
});
afterEach(cleanup);

describe('SettingsDialog on a desktop', () => {
  it("shares the phone icons and highlights the selected destination", () => {
    open();
    expect(screen.getByRole('dialog').className).toContain('settings-grouped');
    const icon = (name: string) => rail().querySelector(`[data-settings-icon="${name}"]`)?.parentElement;
    for (const name of ['homes', 'appearance', 'notifications', 'account', 'integrations', 'help']) {
      expect(icon(name), name).toBeTruthy();
    }
    fireEvent.click(within(rail()).getByRole('button', { name: 'Appearance' }));
    expect(icon('appearance')?.className).toContain('text-[#1369ea]');
    expect(icon('notifications')?.className).toContain('text-[#425064]');
    fireEvent.click(within(rail()).getByRole('button', { name: 'Notifications' }));
    expect(icon('appearance')?.className).toContain('text-[#425064]');
    expect(icon('notifications')?.className).toContain('text-[#1369ea]');
    // Connection and access remain in the home overview.
    expect(within(rail()).queryByTestId('home-status-dot')).toBeNull();
  });

  it('shows the shared home name without a status dot or Shared label', () => {
    open();
    const shared = within(homeRow(/Mum's Flat/));
    expect(shared.queryByTestId('home-status-dot')).toBeNull();
    expect(shared.queryByText('Shared')).toBeNull();
  });

  it("names the plan beside Plan, as the phone's card does", () => {
    open();
    expect(within(rail()).getByTestId('settings-rail-plan').textContent).toBe('Standard');
  });

  it("opens on the first home's Overview, with that home's pages under its name", () => {
    // The menu lists the homes; a page that listed them again was a second copy.
    open();
    expect(screen.getByTestId('page-home').textContent).toContain('County Hall');
    expect(homePage()).toBe('overview');
    expect(within(rail()).queryByRole('button', { name: 'All homes' })).toBeNull();
    expect(homeRow(/County Hall/).getAttribute('aria-expanded')).toBe('true');
    const pages = within(screen.getByTestId('settings-home-pages')).getAllByRole('button').map(b => b.textContent);
    expect(pages).toEqual(['Sharing', 'Analytics', 'Cameras', 'Notifications']);
    expect(within(rail()).queryByText('Overview')).toBeNull();
    expect(homeRow(/County Hall/).getAttribute('aria-current')).toBe('page');
  });

  it('toggles the list under a home and always opens its overview', () => {
    open();
    fireEvent.click(pageRow('analytics'));
    fireEvent.click(homeRow(/County Hall/));
    expect(homePage()).toBe('overview');
    expect(homeRow(/County Hall/).getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByTestId('settings-home-pages')).toBeNull();
    fireEvent.click(homeRow(/County Hall/));
    expect(homeRow(/County Hall/).getAttribute('aria-expanded')).toBe('true');
    expect(pageRow('analytics')).toBeTruthy();
  });

  it("lists only the open home's pages: every home's at once is the long list this replaced", () => {
    open();
    expect(screen.getAllByTestId('settings-home-pages')).toHaveLength(1);
    expect(homeRow(/Beach House/).getAttribute('aria-expanded')).toBe('false');
  });

  it("opens one of a home's pages from under its name", () => {
    open();
    fireEvent.click(pageRow('analytics'));
    expect(homePage()).toBe('analytics');
    expect(pageRow('analytics').getAttribute('aria-current')).toBe('page');
    expect(homeRow(/County Hall/).getAttribute('aria-current')).toBeNull();
  });

  it('opens another home on its Overview, and closes the one that was open', () => {
    open();
    fireEvent.click(pageRow('analytics'));
    fireEvent.click(within(rail()).getByText('Beach House'));
    expect(screen.getByTestId('page-home').textContent).toContain('Beach House');
    expect(homePage()).toBe('overview');
    expect(homeRow(/Beach House/).getAttribute('aria-expanded')).toBe('true');
    expect(homeRow(/County Hall/).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getAllByTestId('settings-home-pages')).toHaveLength(1);
  });

  it("goes to a page from the page itself, as a home's own breadcrumb does", () => {
    open();
    fireEvent.click(screen.getByText('open analytics'));
    expect(homePage()).toBe('analytics');
    expect(pageRow('analytics').getAttribute('aria-current')).toBe('page');
  });

  it('shows the Overview for a page the home does not have', () => {
    // A search result is about "a home"; this one has no Apple Home page.
    open();
    fireEvent.focus(screen.getByRole('combobox', { name: 'Search settings' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Search settings' }), { target: { value: 'apple home' } });
    fireEvent.mouseDown(within(screen.getByTestId('settings-search-results')).getByText('Apple Home'));
    expect(homePage()).toBe('overview');
    expect(within(rail()).queryByTestId('settings-home-page-appleHome')).toBeNull();
  });

  it('adds a home from the menu, under the homes, as a pop-up over the page that is showing', () => {
    open();
    const add = within(rail()).getByRole('button', { name: 'Add a home' });
    // Last in the Homes group: after every home and the open home's pages,
    // before the other pages.
    const buttons = Array.from(rail().querySelectorAll('button')).map(b => b.textContent ?? '');
    expect(buttons.indexOf('Add a home')).toBe(HOMES.length + DEFAULT_HOME_PAGES.filter(page => page !== 'overview').length);
    expect(buttons[buttons.indexOf('Add a home') + 1]).toBe('Appearance');
    // Nothing is asked of the server about adding until it is pressed.
    expect(screen.queryByTestId('add-home-popups')).toBeNull();
    fireEvent.click(add);
    // No page of its own in between: the home that was open still is.
    expect(screen.getByTestId('add-home-popups').getAttribute('data-opened')).toBe('1');
    expect(showing('homes')).toBe(false);
    expect(screen.getByTestId('page-home').textContent).toContain('County Hall');
    expect(homePage()).toBe('overview');
    expect(add.getAttribute('aria-current')).toBeNull();
    // Pressed again after closing them, they open again.
    fireEvent.click(add);
    expect(screen.getByTestId('add-home-popups').getAttribute('data-opened')).toBe('2');
  });

  it('opens them over any other page too, and leaves that page showing', () => {
    open();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Appearance' }));
    fireEvent.click(within(rail()).getByRole('button', { name: 'Add a home' }));
    expect(screen.getByTestId('add-home-popups')).toBeTruthy();
    expect(showing('appearance')).toBe(true);
  });

  it('opens straight onto a home, whatever case its id arrives in', () => {
    open({ initialTab: 'homes', initialHomeId: 'h2'.toUpperCase() });
    expect(screen.getByTestId('page-home').textContent).toContain('Beach House');
    expect(homePage()).toBe('overview');
  });

  it("opens one of a home's links as a page, with Sharing still lit, which is the way back", () => {
    open();
    fireEvent.click(within(rail()).getByText('Beach House'));
    fireEvent.click(screen.getByText('open kitchen'));
    const link = screen.getByTestId('page-link');
    expect(link.getAttribute('data-key')).toBe('room-KITCHEN');
    expect(link.getAttribute('data-home')).toBe('Beach House');
    // A link is opened from the home's Sharing page, and is still there.
    expect(homeRow(/Beach House/).getAttribute('aria-expanded')).toBe('true');
    expect(pageRow('sharing').getAttribute('aria-current')).toBe('page');
    fireEvent.click(pageRow('sharing'));
    expect(screen.getByTestId('page-home').textContent).toContain('Beach House');
    expect(homePage()).toBe('sharing');
  });

  it('opens collection links independently of any home', () => {
    state.collections = [{}];
    open();
    const collectionLinks = within(rail()).getByRole('button', { name: 'Collection links' });
    fireEvent.click(collectionLinks);
    fireEvent.click(screen.getByText('open evening lights'));
    expect(screen.getByTestId('page-link').dataset.home).toBe('');
    expect(collectionLinks.getAttribute('aria-current')).toBe('page');
    expect(screen.queryByTestId('settings-home-pages')).toBeNull();
    expect(within(rail()).queryByText('Unmatched links')).toBeNull();
    fireEvent.click(collectionLinks);
    expect(screen.getByTestId('collection-links')).toBeTruthy();
  });

  it('does not carry an open link to another page', () => {
    open();
    fireEvent.click(pageRow('sharing'));
    fireEvent.click(screen.getByText('open kitchen'));
    fireEvent.click(within(rail()).getByRole('button', { name: 'Appearance' }));
    fireEvent.click(within(rail()).getByText('Beach House'));
    expect(screen.getByTestId('page-home').textContent).toContain('Beach House');
    expect(showing('link')).toBe(false);
  });

  it('moves between pages from the menu, each lit when it is showing', () => {
    open();
    for (const [name, id] of [
      ['Appearance', 'appearance'], ['Agent', 'agent'], ['Plan', 'plan'], ['Connected apps', 'integrations'], ['Help & About', 'help'],
    ] as const) {
      const row = within(rail()).getByRole('button', { name: new RegExp(`^${name}`) });
      fireEvent.click(row);
      expect(showing(id)).toBe(true);
      expect(row.getAttribute('aria-current')).toBe('page');
    }
    // Leaving the homes closes the open home's pages.
    expect(screen.queryByTestId('settings-home-pages')).toBeNull();
  });

  it('opens Plan as a page of its own, with no way "back" to Account on it', () => {
    open({ initialTab: 'plan' });
    expect(showing('plan')).toBe(true);
    expect(within(rail()).getByRole('button', { name: /^Plan/ }).getAttribute('aria-current')).toBe('page');
    expect(within(rail()).getByRole('button', { name: 'Account' }).getAttribute('aria-current')).toBeNull();
    expect(within(screen.getByTestId('settings-page')).queryByRole('button', { name: 'Account' })).toBeNull();
  });

  it('names the relay page This Mac, and has one only on a relay-capable Mac', () => {
    open();
    expect(within(rail()).queryByRole('button', { name: 'This Mac' })).toBeNull();
    cleanup();
    state.relayCapable = true;
    open({ isInMacApp: true });
    fireEvent.click(within(rail()).getByRole('button', { name: 'This Mac' }));
    expect(showing('relay')).toBe(true);
  });

  it('hides Agent until the account has it', () => {
    open({ agentAvailable: false });
    expect(within(rail()).queryByRole('button', { name: 'Agent' })).toBeNull();
  });

  it('has no Plan without the cloud package, which is where the page is', () => {
    state.cloud = false;
    open();
    expect(within(rail()).queryByRole('button', { name: /^Plan/ })).toBeNull();
  });

  it("puts Open at Login on the Mac's own page", () => {
    state.relayCapable = true;
    open({ isInMacApp: true, launchAtLoginSupported: true, initialTab: 'self-hosted-relay' });
    expect(screen.getByTestId('startup-group')).toBeTruthy();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Help & About' }));
    expect(screen.getByTestId('page-help').getAttribute('data-startup')).toBe('false');
  });

  it('puts Open at Login on Help & About for a Mac app with no page of its own', () => {
    open({ isInMacApp: true, launchAtLoginSupported: true, initialTab: 'help' });
    expect(screen.getByTestId('page-help').getAttribute('data-startup')).toBe('true');
    expect(screen.queryByTestId('startup-group')).toBeNull();
  });

  it('lands an old Display link on Appearance', () => {
    open({ initialTab: 'display' });
    expect(showing('appearance')).toBe(true);
  });

  it('lands an old Sharing link on a home, which holds its people and links', () => {
    open({ initialTab: 'sharing' });
    expect(screen.getByTestId('page-home').textContent).toContain('County Hall');
  });

  it('opens Sharing for the home of the shared accessory', () => {
    open({ initialTab: 'sharing', initialHomeId: 'h2' });
    expect(screen.getByTestId('page-home').textContent).toContain('Beach House');
    expect(homePage()).toBe('sharing');
  });

  it('lands the old App and Advanced links on Help & About, where what was left of them is', () => {
    open({ initialTab: 'app' });
    expect(showing('help')).toBe(true);
    cleanup();
    open({ initialTab: 'advanced' });
    expect(showing('help')).toBe(true);
  });

  it('lands an old API Access link on Connected apps', () => {
    open({ initialTab: 'api-access' });
    expect(showing('integrations')).toBe(true);
  });

  it('lands an old Local Mode link on Help & About', () => {
    open({ initialTab: 'local-mode' });
    expect(showing('help')).toBe(true);
  });

  it('lands the relay link the status badge opens on the relay page', () => {
    state.relayCapable = true;
    open({ isInMacApp: true, initialTab: 'self-hosted-relay' });
    expect(showing('relay')).toBe(true);
  });

  it('goes to a page a link asked for once it appears, as Agent does after the server answers', () => {
    const view = open({ initialTab: 'agent', agentAvailable: false });
    expect(showing('home')).toBe(true);
    view.rerender(<SettingsDialog {...(lastProps as SettingsDialogProps)} agentAvailable />);
    expect(showing('agent')).toBe(true);
  });

  it('does not pull you back to a late page once you have gone somewhere yourself', () => {
    const view = open({ initialTab: 'agent', agentAvailable: false });
    fireEvent.click(within(rail()).getByRole('button', { name: 'Appearance' }));
    view.rerender(<SettingsDialog {...(lastProps as SettingsDialogProps)} agentAvailable />);
    expect(showing('appearance')).toBe(true);
  });

  it('lands an unknown page on a home rather than on nothing', () => {
    open({ initialTab: 'nonsense' as SettingsDialogProps['initialTab'] });
    expect(showing('home')).toBe(true);
  });

  it('with no homes yet, opens on the page that says so and offers to add one', () => {
    open({ homes: [] });
    expect(showing('homes')).toBe(true);
  });

  it('finds a setting by name and goes to its page', () => {
    open();
    fireEvent.focus(screen.getByRole('combobox', { name: 'Search settings' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Search settings' }), { target: { value: 'compact' } });
    const results = screen.getByTestId('settings-search-results');
    fireEvent.mouseDown(within(results).getByText('Compact tiles'));
    expect(showing('appearance')).toBe(true);
    expect(screen.queryByTestId('settings-search-results')).toBeNull();
  });

  it('finds a setting that was in Advanced, on Help & About', () => {
    open();
    fireEvent.focus(screen.getByRole('combobox', { name: 'Search settings' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Search settings' }), { target: { value: 'developer' } });
    fireEvent.mouseDown(within(screen.getByTestId('settings-search-results')).getByText('Developer Mode'));
    expect(showing('help')).toBe(true);
  });

  it("finds something a home has, and opens the first home on that page", () => {
    open();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Appearance' }));
    fireEvent.focus(screen.getByRole('combobox', { name: 'Search settings' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Search settings' }), { target: { value: 'analytics' } });
    fireEvent.mouseDown(within(screen.getByTestId('settings-search-results')).getByText('Analytics'));
    expect(screen.getByTestId('page-home').textContent).toContain('County Hall');
    expect(homePage()).toBe('analytics');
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
  // A Community home has no Notifications page of its own either: push is a cloud feature.
  beforeEach(() => { state.community = true; state.cloud = false; state.homePages = ['overview', 'analytics']; });

  it('has no Notifications, Plan or Agent, and the rest', () => {
    open();
    for (const name of ['Notifications', 'Plan', 'Agent']) {
      expect(within(rail()).queryByRole('button', { name: new RegExp(`^${name}`) })).toBeNull();
    }
    for (const name of ['Appearance', 'Account', 'Connected apps', 'Help & About']) {
      expect(within(rail()).getByRole('button', { name })).toBeTruthy();
    }
  });

  it('always has the relay page, called Relay off the relay Mac', () => {
    open();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Relay' }));
    expect(showing('community-relay')).toBe(true);
  });

  it('calls it This Mac on the relay Mac', () => {
    state.relayCapable = true;
    open();
    fireEvent.click(within(rail()).getByRole('button', { name: 'This Mac' }));
    expect(showing('community-relay')).toBe(true);
  });

  it("lands the old Community page's link on Help & About", () => {
    open({ initialTab: 'plan' });
    expect(showing('help')).toBe(true);
  });
});

describe('SettingsDialog on a phone', () => {
  beforeEach(() => { state.mobile = true; });
  const index = () => within(screen.getByTestId('settings-index'));
  const back = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

  it('opens on the index, with a row per home and no status beside its name', () => {
    open();
    expect(index().queryByTestId('home-status-dot')).toBeNull();
    expect(index().getByText('County Hall')).toBeTruthy();
    expect(index().getByText("Mum's Flat")).toBeTruthy();
    expect(showing('homes')).toBe(false);
  });

  it('is headed by who is signed in, and that card is the way to Account', () => {
    open();
    const card = index().getByTestId('settings-index-account');
    expect(within(card).getByTestId('settings-index-account-name').textContent).toBe('Alex Morgan');
    const detail = within(card).getByTestId('settings-index-account-detail');
    expect(within(detail).getByText('alex@example.com').className).not.toContain('truncate');
    expect(within(detail).getByText('Standard plan').className).toContain('block');
    expect(card.textContent).toContain('AM');
    // So Account is not also a row.
    expect(index().queryByTestId('settings-index-account-row')).toBeNull();
    expect(index().queryByText('Account')).toBeNull();
    fireEvent.click(card);
    expect(showing('account')).toBe(true);
    back('Settings');
    expect(screen.getByTestId('settings-index')).toBeTruthy();
  });

  it('names the account by its address until it has a name', () => {
    state.userName = null;
    open();
    expect(index().getByTestId('settings-index-account-name').textContent).toBe('alex@example.com');
    // The address is said once.
    expect(index().getByTestId('settings-index-account-detail').textContent).toBe('Standard plan');
  });

  it('keeps Account as a row when there is nobody to name', () => {
    state.userName = null;
    open({ userEmail: undefined });
    expect(index().queryByTestId('settings-index-account')).toBeNull();
    expect(index().getByTestId('settings-index-account-row')).toBeTruthy();
  });

  it('lists every other page with its name and outline', () => {
    open();
    expect(index().queryByText('You')).toBeNull();
    const rows = ['appearance', 'notifications', 'agent', 'integrations', 'help'];
    expect(rows.map(id => index().getByTestId(`settings-index-${id}`).textContent?.replace(/(Medium text|On · 1 silenced|abc1234)$/, '')))
      .toEqual(['Appearance', 'Notifications', 'Agent', 'Connected apps', 'Help & About']);
    const icon = (id: string) => index().getByTestId(`settings-index-${id}`).querySelector('[data-settings-icon]')?.getAttribute('data-settings-icon');
    expect(rows.map(icon)).toEqual(rows);
  });

  it('leaves Plan to the account card, which names it, and to Account, which lists it', () => {
    open();
    expect(index().queryByTestId('settings-index-plan')).toBeNull();
    fireEvent.click(index().getByTestId('settings-index-account'));
    // The Account page is given the plan to list.
    expect(screen.getByTestId('page-account').getAttribute('data-plan')).toBe('Standard');
    fireEvent.click(screen.getByText('open plan'));
    expect(screen.getByRole('heading', { name: 'Plan' })).toBeTruthy();
    // And Plan steps back to Account, where it was opened from.
    back('Account');
    expect(showing('account')).toBe(true);
    back('Settings');
    expect(screen.getByTestId('settings-index')).toBeTruthy();
  });

  it('gives Account the plan itself to show, where the cloud package states it, and pares the Plan page back', () => {
    state.planSummary = true;
    open();
    fireEvent.click(index().getByTestId('settings-index-account'));
    expect(screen.getByTestId('plan-summary').getAttribute('data-account-type')).toBe('standard');
    fireEvent.click(screen.getByText('open plan'));
    expect(screen.getByTestId('page-plan').getAttribute('data-summary-on-account')).toBe('true');
    back('Account');
    expect(showing('account')).toBe(true);
  });

  it('keeps the Plan page whole for a cloud package from before the summary', () => {
    open();
    fireEvent.click(index().getByTestId('settings-index-account'));
    expect(screen.queryByTestId('plan-summary')).toBeNull();
    fireEvent.click(screen.getByText('open plan'));
    expect(screen.getByTestId('page-plan').getAttribute('data-summary-on-account')).toBe('false');
  });

  it('keeps Plan a row of the index when there is no card to lead to it', () => {
    state.userName = null;
    open({ userEmail: undefined });
    fireEvent.click(index().getByTestId('settings-index-plan'));
    back('Settings');
    expect(screen.getByTestId('settings-index')).toBeTruthy();
  });

  it('writes Add a home as an action: no page icon, no arrow', () => {
    open();
    const add = index().getByTestId('settings-index-add-home');
    expect(add.querySelector('[data-settings-icon]')).toBeNull();
    expect(index().getAllByTestId('settings-index-home')[0].querySelector('[data-settings-icon]')?.getAttribute('data-settings-icon')).toBe('homes');
    fireEvent.click(add);
    expect(screen.getByTestId('add-home-popups')).toBeTruthy();
    expect(screen.getByTestId('settings-index')).toBeTruthy();
  });

  it('leaves the bar unnamed on a home\'s menu, which the home itself heads', () => {
    open();
    fireEvent.click(index().getByText('Beach House'));
    // Still the dialog's title for a screen reader; not drawn in the bar.
    expect(screen.getByRole('heading', { name: 'Beach House' }).className).toContain('sr-only');
    fireEvent.click(screen.getByText('open analytics'));
    expect(screen.getByRole('heading', { name: 'Analytics' }).className).not.toContain('sr-only');
  });

  it('summarises a page on its row', () => {
    open();
    expect(index().getByText('Medium text')).toBeTruthy();
    expect(index().getByText('On · 1 silenced')).toBeTruthy();
    expect(index().getByText('abc1234')).toBeTruthy();
  });

  it('lists a home that is still being set up, with the step it is waiting on', () => {
    state.enrollments = [
      { id: 'e1', homeName: 'New home', status: 'invite_sent' },
      { id: 'e2', homeName: 'County Hall', status: 'active' },
    ];
    open();
    expect(index().getByText('New cloud home')).toBeTruthy();
    fireEvent.click(index().getByText('Step 2 of 3 · Relay accepts'));
    expect(showing('homes')).toBe(true);
  });

  it('asks for no enrolments on a plan that cannot have one', () => {
    state.enrollments = [{ id: 'e1', homeName: 'New home', status: 'invite_sent' }];
    open({ accountType: 'free' });
    expect(index().queryByText('New cloud home')).toBeNull();
  });

  it('pushes a page and pops back to the index', () => {
    open();
    fireEvent.click(index().getByText('Appearance'));
    expect(showing('appearance')).toBe(true);
    expect(screen.queryByTestId('settings-index')).toBeNull();
    back('Settings');
    expect(screen.getByTestId('settings-index')).toBeTruthy();
  });

  it('pops Connected apps straight back to the index', () => {
    open();
    fireEvent.click(index().getByText('Connected apps'));
    expect(screen.getByRole('heading', { name: 'Connected apps' })).toBeTruthy();
    back('Settings');
    expect(screen.getByTestId('settings-index')).toBeTruthy();
  });

  it("opens a home on its overview, then steps back through it", () => {
    open();
    fireEvent.click(index().getByText('Beach House'));
    // No side menu on a phone, so the home's pages are a page of their own.
    expect(homePage()).toBe('overview');
    expect(screen.getByRole('heading', { name: 'Beach House' })).toBeTruthy();
    fireEvent.click(screen.getByText('open analytics'));
    expect(homePage()).toBe('analytics');
    // The bar names the page, and the way back is the home.
    expect(screen.getByRole('heading', { name: 'Analytics' })).toBeTruthy();
    back('Beach House');
    expect(homePage()).toBe('overview');
    back('Settings');
    expect(screen.getByTestId('settings-index')).toBeTruthy();
  });

  it('steps back from a collection to its own list and then the Settings index', () => {
    state.collections = [{}];
    open();
    fireEvent.click(index().getByText('Collection links'));
    fireEvent.click(screen.getByText('open evening lights'));
    expect(screen.getByTestId('page-link').dataset.home).toBe('');
    back('Collection links');
    expect(screen.getByTestId('collection-links')).toBeTruthy();
    back('Settings');
    expect(screen.getByTestId('settings-index')).toBeTruthy();
  });

  it("names an open link in the bar and steps back to the home's Sharing page, then its menu", () => {
    open();
    fireEvent.click(index().getByText('Beach House'));
    fireEvent.click(screen.getByText('open kitchen'));
    expect(screen.getByTestId('page-link').getAttribute('data-key')).toBe('room-KITCHEN');
    expect(screen.getByRole('heading', { name: 'Kitchen' })).toBeTruthy();
    back('Sharing');
    expect(screen.getByTestId('page-home').textContent).toContain('Beach House');
    expect(homePage()).toBe('sharing');
    back('Beach House');
    expect(homePage()).toBe('overview');
  });

  it("opens a named home on its overview, one step from Settings", () => {
    // The connection popover's "Details": the question is whether it is working.
    open({ initialTab: 'homes', initialHomeId: 'h2' });
    expect(homePage()).toBe('overview');
    back('Settings');
    expect(screen.getByTestId('settings-index')).toBeTruthy();
  });

  it('offers Add a home in the index, and opens it over the index', () => {
    open();
    expect(index().queryByText('All homes')).toBeNull();
    fireEvent.click(index().getByText('Add a home'));
    expect(screen.getByTestId('add-home-popups').getAttribute('data-opened')).toBe('1');
    expect(screen.getByTestId('settings-index')).toBeTruthy();
    expect(screen.queryByTestId('page-homes')).toBeNull();
  });

  it('opens a deep link on its page, not on the index', () => {
    open({ initialTab: 'display' });
    expect(showing('appearance')).toBe(true);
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
    fireEvent.change(screen.getByRole('combobox', { name: 'Search settings' }), { target: { value: 'text size' } });
    fireEvent.mouseDown(within(screen.getByTestId('settings-search-results')).getByText('Text size'));
    expect(showing('appearance')).toBe(true);
  });

  it("opens the first home on a page of it that was searched for", () => {
    open();
    fireEvent.change(screen.getByRole('combobox', { name: 'Search settings' }), { target: { value: 'cameras' } });
    fireEvent.mouseDown(within(screen.getByTestId('settings-search-results')).getByText('Cameras'));
    expect(screen.getByTestId('page-home').textContent).toContain('County Hall');
    expect(homePage()).toBe('cameras');
  });
});
