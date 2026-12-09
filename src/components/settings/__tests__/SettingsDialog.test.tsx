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

vi.mock('../AccountSection', async () => {
  const { useSettingsLayout } = await import('../kit');
  return {
    // The links that are no one home's are listed here, as on the real page.
    AccountSection: ({ plan }: { plan?: { name: string | null } | null }) => {
      const { navigate } = useSettingsLayout();
      return (
        <div data-testid="page-account" data-plan={plan ? plan.name ?? '' : 'none'}>
          <button onClick={() => navigate('homes', { item: { key: 'collection-C1', title: 'Evening Lights' } })}>open evening lights</button>
        </div>
      );
    },
  };
});
vi.mock('../AdvancedSection', () => ({
  AdvancedSection: ({ pages, showLocalMode }: { pages: { id: string; label: string; onOpen: () => void }[]; showLocalMode: boolean }) => (
    <div data-testid="page-advanced">
      {pages.map(p => <button key={p.id} type="button" onClick={p.onOpen}>{`open ${p.label}`}</button>)}
      <section data-settings-group="about" data-local-mode={String(showLocalMode)} />
    </div>
  ),
}));
vi.mock('../CommunityRelaySection', () => ({ CommunityRelaySection: page('community-relay') }));
vi.mock('../AppearanceSection', () => ({ AppearanceSection: page('appearance') }));
vi.mock('../HomesSection', () => ({
  HomesSection: ({ onSelectHome, openChooser }: { onSelectHome: (id: string) => void; openChooser?: number }) => (
    <div data-testid="page-homes" data-adding={openChooser ? 'yes' : 'no'}>
      <button onClick={() => onSelectHome('h2')}>open beach house</button>
    </div>
  ),
}));
vi.mock('../HomeDetailView', () => ({
  HomeDetailView: ({ home, onBack, onOpenShare }: { home: { name: string }; onBack: () => void; onOpenShare?: (key: string, title: string) => void }) => (
    <div data-testid="page-home">
      {home.name}
      <button onClick={onBack}>back to homes</button>
      <button onClick={() => onOpenShare?.('room-KITCHEN', 'Kitchen')}>open kitchen</button>
    </div>
  ),
}));
vi.mock('../IntegrationsSection', () => ({
  IntegrationsSection: () => <div data-testid="page-integrations"><section data-settings-group="access-tokens" /></div>,
}));
vi.mock('../NotificationsSection', () => ({ NotificationsSection: page('notifications') }));
vi.mock('../ShareLinks', () => ({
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

beforeEach(() => { Object.assign(state, { mobile: false, community: false, relayCapable: false, cloud: true, enrollments: [] }); });
afterEach(cleanup);

describe('SettingsDialog on a desktop', () => {
  it('opens on the first home, with no row for all of them', () => {
    // The menu lists the homes; a page that listed them again was a second copy.
    open();
    expect(screen.getByTestId('page-home').textContent).toContain('County Hall');
    expect(within(rail()).queryByRole('button', { name: 'All homes' })).toBeNull();
    expect(within(rail()).getByRole('button', { name: /County Hall/ }).getAttribute('aria-current')).toBe('page');
  });

  it('adds a home from the menu, under the homes', () => {
    open();
    const add = within(rail()).getByRole('button', { name: 'Add a home' });
    // Last in the Homes group: after every home, before the pages.
    const buttons = Array.from(rail().querySelectorAll('button')).map(b => b.textContent ?? '');
    expect(buttons.indexOf('Add a home')).toBe(HOMES.length);
    fireEvent.click(add);
    expect(showing('homes')).toBe(true);
    // The page opens showing how, not waiting for a second tap.
    expect(screen.getByTestId('page-homes').getAttribute('data-adding')).toBe('yes');
    expect(add.getAttribute('aria-current')).toBe('page');
  });

  it('lists every home in the rail, with its status and who it belongs to', () => {
    open();
    for (const home of HOMES) expect(within(rail()).getByText(home.name)).toBeTruthy();
    expect(within(rail()).getAllByTestId('home-status-dot')).toHaveLength(HOMES.length);
    expect(within(rail()).getAllByText('Shared')).toHaveLength(1);
  });

  it('is the homes under their heading, then four pages under none', () => {
    open();
    const headings = Array.from(rail().querySelectorAll('p')).map(p => p.textContent);
    expect(headings).toEqual(['Homes']);
    const pages = Array.from(rail().querySelectorAll('button'))
      .map(b => b.textContent)
      .filter(t => !HOMES.some(h => t?.startsWith(h.name)) && t !== 'Add a home');
    expect(pages).toEqual(['Appearance', 'Notifications', 'Account', 'Advanced']);
  });

  it('opens a home from the rail', () => {
    open();
    fireEvent.click(within(rail()).getByText('Beach House'));
    expect(screen.getByTestId('page-home').textContent).toContain('Beach House');
    expect(within(rail()).getByRole('button', { name: /Beach House/ }).getAttribute('aria-current')).toBe('page');
  });

  it('opens a home from the page behind Add a home', () => {
    open();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Add a home' }));
    fireEvent.click(screen.getByText('open beach house'));
    expect(screen.getByTestId('page-home').textContent).toContain('Beach House');
  });

  it('opens straight onto a home, whatever case its id arrives in', () => {
    open({ initialTab: 'homes', initialHomeId: 'h1' });
    expect(screen.getByTestId('page-home').textContent).toContain('County Hall');
  });

  it("opens one of a home's links as a page, and the rail goes back to the home", () => {
    open();
    fireEvent.click(within(rail()).getByText('Beach House'));
    fireEvent.click(screen.getByText('open kitchen'));
    const link = screen.getByTestId('page-link');
    expect(link.getAttribute('data-key')).toBe('room-KITCHEN');
    expect(link.getAttribute('data-home')).toBe('Beach House');
    // The home stays lit in the rail while one of its links is open.
    expect(within(rail()).getByRole('button', { name: /Beach House/ }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(within(rail()).getByText('Beach House'));
    expect(screen.getByTestId('page-home').textContent).toContain('Beach House');
  });

  it('opens a collection link from Account, where the links of no one home are', () => {
    open();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Account' }));
    fireEvent.click(screen.getByText('open evening lights'));
    expect(screen.getByTestId('page-link').getAttribute('data-home')).toBe('');
    fireEvent.click(within(rail()).getByRole('button', { name: 'Account' }));
    expect(showing('account')).toBe(true);
  });

  it('does not carry an open link to another page', () => {
    open();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Account' }));
    fireEvent.click(screen.getByText('open evening lights'));
    fireEvent.click(within(rail()).getByRole('button', { name: 'Appearance' }));
    fireEvent.click(within(rail()).getByText('Beach House'));
    expect(screen.getByTestId('page-home').textContent).toContain('Beach House');
    expect(showing('link')).toBe(false);
  });

  it('moves between pages from the rail', () => {
    open();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Appearance' }));
    expect(showing('appearance')).toBe(true);
    fireEvent.click(within(rail()).getByRole('button', { name: 'Advanced' }));
    expect(showing('advanced')).toBe(true);
  });

  it('opens Integrations and Agent from Advanced, keeping Advanced lit, and a breadcrumb back', () => {
    open();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Advanced' }));
    fireEvent.click(screen.getByText('open Integrations'));
    expect(showing('integrations')).toBe(true);
    expect(within(rail()).getByRole('button', { name: 'Advanced' }).getAttribute('aria-current')).toBe('page');
    fireEvent.click(within(rail()).getByRole('button', { name: 'Advanced' }));
    fireEvent.click(screen.getByText('open Agent'));
    expect(showing('agent')).toBe(true);
  });

  it('names the relay page This Mac, and has one only on a relay-capable Mac', () => {
    open();
    fireEvent.click(within(rail()).getByRole('button', { name: 'Advanced' }));
    expect(screen.queryByText('open This Mac')).toBeNull();
    cleanup();
    state.relayCapable = true;
    open({ isInMacApp: true, initialTab: 'advanced' });
    fireEvent.click(screen.getByText('open This Mac'));
    expect(showing('relay')).toBe(true);
  });

  it('hides Agent until the account has it', () => {
    open({ agentAvailable: false, initialTab: 'advanced' });
    expect(screen.queryByText('open Agent')).toBeNull();
  });

  it('gives Account the plan, which opens as a page inside it', () => {
    open({ initialTab: 'account' });
    expect(screen.getByTestId('page-account').getAttribute('data-plan')).toBe('Standard');
    cleanup();
    open({ initialTab: 'plan' });
    expect(showing('plan')).toBe(true);
    expect(within(rail()).getByRole('button', { name: 'Account' }).getAttribute('aria-current')).toBe('page');
  });

  it('gives Account no plan without the cloud package', () => {
    state.cloud = false;
    open({ initialTab: 'account' });
    expect(screen.getByTestId('page-account').getAttribute('data-plan')).toBe('none');
  });

  it('lands an old Display link on Appearance', () => {
    open({ initialTab: 'display' });
    expect(showing('appearance')).toBe(true);
  });

  it('lands an old Sharing link on a home, whose page holds its people and links', () => {
    open({ initialTab: 'sharing' });
    expect(screen.getByTestId('page-home').textContent).toContain('County Hall');
  });

  it('lands an old App link on Advanced', () => {
    open({ initialTab: 'app' });
    expect(showing('advanced')).toBe(true);
  });

  it('lands an old API Access link on Integrations', () => {
    open({ initialTab: 'api-access' });
    expect(showing('integrations')).toBe(true);
  });

  it('lands an old Local Mode link on Advanced', () => {
    open({ initialTab: 'local-mode' });
    expect(showing('advanced')).toBe(true);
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

  it('finds a setting that moved into Advanced', () => {
    open();
    fireEvent.focus(screen.getByRole('combobox', { name: 'Search settings' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Search settings' }), { target: { value: 'developer' } });
    fireEvent.mouseDown(within(screen.getByTestId('settings-search-results')).getByText('Developer Mode'));
    expect(showing('advanced')).toBe(true);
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

  it("draws a breadcrumb back to Account above an older Plan pane's header", () => {
    open({ initialTab: 'plan' });
    fireEvent.click(within(screen.getByTestId('settings-page')).getByRole('button', { name: 'Account' }));
    expect(showing('account')).toBe(true);
  });
});

describe('SettingsDialog in Community', () => {
  beforeEach(() => { state.community = true; state.cloud = false; });

  it('has no Notifications, and Appearance, Account and Advanced', () => {
    open();
    for (const name of ['Notifications', 'Plan', 'Agent']) {
      expect(within(rail()).queryByRole('button', { name: new RegExp(`^${name}`) })).toBeNull();
    }
    for (const name of ['Appearance', 'Account', 'Advanced']) {
      expect(within(rail()).getByRole('button', { name })).toBeTruthy();
    }
  });

  it('always has the relay page, under Advanced, called Relay off the relay Mac', () => {
    open({ initialTab: 'advanced' });
    fireEvent.click(screen.getByText('open Relay'));
    expect(showing('community-relay')).toBe(true);
  });

  it('calls it This Mac on the relay Mac', () => {
    state.relayCapable = true;
    open({ initialTab: 'advanced' });
    fireEvent.click(screen.getByText('open This Mac'));
    expect(showing('community-relay')).toBe(true);
  });

  it("lands the old Community page's link on Advanced", () => {
    open({ initialTab: 'plan' });
    expect(showing('advanced')).toBe(true);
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

  it('lists the four pages in a group of their own, with no heading', () => {
    open();
    const index = screen.getByTestId('settings-index');
    expect(within(index).queryByText('You')).toBeNull();
    for (const name of ['Appearance', 'Notifications', 'Account', 'Advanced']) {
      expect(within(index).getByText(name)).toBeTruthy();
    }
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
    expect(within(index).getByText('Standard')).toBeTruthy();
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
    fireEvent.click(within(screen.getByTestId('settings-index')).getByText('Appearance'));
    expect(showing('appearance')).toBe(true);
    expect(screen.queryByTestId('settings-index')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByTestId('settings-index')).toBeTruthy();
  });

  it('steps back from a page inside Advanced to Advanced, then to the index', () => {
    open();
    fireEvent.click(within(screen.getByTestId('settings-index')).getByText('Advanced'));
    fireEvent.click(screen.getByText('open Integrations'));
    expect(showing('integrations')).toBe(true);
    expect(screen.getByRole('heading', { name: 'Integrations' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Advanced' }));
    expect(showing('advanced')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByTestId('settings-index')).toBeTruthy();
  });

  it('steps back from Plan to Account', () => {
    open({ initialTab: 'plan' });
    expect(screen.getByRole('heading', { name: 'Plan' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Account' }));
    expect(showing('account')).toBe(true);
  });

  it("names an open link in the bar and steps back to its home, then to the index", () => {
    open();
    fireEvent.click(within(screen.getByTestId('settings-index')).getByText('Beach House'));
    fireEvent.click(screen.getByText('open kitchen'));
    expect(screen.getByTestId('page-link').getAttribute('data-key')).toBe('room-KITCHEN');
    expect(screen.getByRole('heading', { name: 'Kitchen' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Beach House' }));
    expect(screen.getByTestId('page-home').textContent).toContain('Beach House');
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByTestId('settings-index')).toBeTruthy();
  });

  it('pops a home back to the index, which is where the homes are listed', () => {
    open();
    fireEvent.click(within(screen.getByTestId('settings-index')).getByText('Beach House'));
    expect(screen.getByTestId('page-home')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByTestId('settings-index')).toBeTruthy();
  });

  it('offers Add a home in the index, where All homes was', () => {
    open();
    const index = within(screen.getByTestId('settings-index'));
    expect(index.queryByText('All homes')).toBeNull();
    fireEvent.click(index.getByText('Add a home'));
    expect(screen.getByTestId('page-homes').getAttribute('data-adding')).toBe('yes');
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
});
