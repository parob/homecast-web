// @vitest-environment jsdom
//
// Settings → Homes. Two sources describe the same homes — the relay's list and
// the account's cloud relay enrolments — and the page is where they are joined:
// every home is one row, a finished enrolment is a fact on that row, and an
// unfinished one is work to do, listed apart. Guarded here is that nothing the
// old pile of cards carried went missing in the join.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { CustomerEnrollmentInfo, HomeKitHome } from '@/lib/graphql/types';

const state = vi.hoisted(() => ({
  enrollments: [] as unknown[],
  enrollmentsLoading: false,
  members: [] as unknown[],
  mutate: vi.fn(() => Promise.resolve({ data: {} })),
  refetch: vi.fn(() => Promise.resolve()),
  homes: undefined as unknown[] | undefined,
}));

vi.mock('@/lib/config', () => ({ isCommunity: false, config: { apiBase: 'https://api.test', graphqlUrl: 'https://api.test/' } }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ quality: 'good' }) }));
vi.mock('@/hooks/useLocalMode', () => ({ useLocalMode: () => ({ active: false, reason: null, identityState: 'mapped' }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { accountType: 'standard', email: 'alex@example.com' } }) }));
vi.mock('@/hooks/useHasCloudRelayHome', () => ({ useHasCloudRelayHome: () => true }));
vi.mock('@/lib/browser-logger', () => ({ browserLogger: { logInfo: vi.fn() } }));
vi.mock('@/hooks/useHomeKitData', () => ({ useHomes: () => ({ data: state.homes, refetch: state.refetch }) }));
vi.mock('@/lib/pricing', () => ({
  usePricing: () => ({ standard: { amount: 7.99, symbol: '£', formatted: '£7.99' } }),
  getPricing: () => ({ standard: { amount: 7.99, symbol: '£', formatted: '£7.99' } }),
}));
// One stand-in for every query on the page: each reads its own field.
vi.mock('@apollo/client/react', () => ({
  useQuery: (_doc: unknown, options?: { skip?: boolean }) => (options?.skip
    ? { data: undefined, loading: false, refetch: state.refetch }
    : {
        data: state.enrollmentsLoading ? undefined : { myCloudManagedEnrollments: state.enrollments, homeMembers: state.members },
        loading: state.enrollmentsLoading,
        refetch: state.refetch,
      }),
  useMutation: () => [state.mutate, { loading: false }],
}));

import { HomesSection } from '../HomesSection';
import { SettingsLayoutProvider } from '../kit';

const home = (over: Partial<HomeKitHome> = {}): HomeKitHome => ({
  id: 'HOME-A', name: 'County Hall', isPrimary: true, roomCount: 9, accessoryCount: 42, relayConnected: true, ...over,
});
const enrollment = (over: Partial<CustomerEnrollmentInfo> = {}): CustomerEnrollmentInfo => ({
  id: 'e1', homeName: 'County Hall', status: 'active', inviteEmail: 'relay-eu-3@homecast.example',
  matchedHomeId: null, matchedHomeName: null, needsHomeId: false, createdAt: '', matchedAt: null,
  region: null, codeEntryAvailable: false, customerAppleId: 'alex@icloud.example', ...over,
});

const onSelectHome = vi.fn();
const upgrade = vi.fn(() => Promise.resolve());

function renderHomes(homes: HomeKitHome[], props: Record<string, unknown> = {}, phone = false) {
  return render(
    <SettingsLayoutProvider value={{ phone, navigate: vi.fn() }}>
      <HomesSection
        homes={homes}
        accountType="standard"
        handleUpgradeForCloudRelay={upgrade}
        isInMacApp={false}
        isInMobileApp={false}
        onSelectHome={onSelectHome}
        {...props}
      />
    </SettingsLayoutProvider>,
  );
}

const group = (id: string) => document.querySelector(`[data-settings-group="${id}"]`) as HTMLElement | null;
const rowFor = (name: string) => screen.getByText(name).closest('[data-testid="home-list-row"]') as HTMLElement;

beforeEach(() => {
  state.enrollments = []; state.enrollmentsLoading = false; state.members = []; state.homes = undefined;
  state.mutate.mockClear(); onSelectHome.mockClear(); upgrade.mockClear();
});
afterEach(cleanup);

describe('Settings → Homes', () => {
  it('says what the page is and offers to add a home to the cloud relay', () => {
    renderHomes([home()]);
    const header = screen.getByTestId('settings-page-header');
    expect(within(header).getByText('Homes')).toBeTruthy();
    expect(within(header).getByRole('button', { name: 'Add a home' })).toBeTruthy();
  });

  it('lists a Homecast Cloud home once, as the home, with how it is connected', () => {
    state.enrollments = [enrollment()];
    renderHomes([home()]);
    expect(screen.getAllByTestId('home-list-row')).toHaveLength(1);
    const row = rowFor('County Hall');
    expect(within(row).getByText('Homecast Cloud')).toBeTruthy();
    // What the old enrolment card said about who runs it is still on the row.
    expect(within(row).getByText('relay-eu-3@homecast.example')).toBeTruthy();
    expect(within(row).getByText('Primary')).toBeTruthy();
    expect(within(row).queryByText('Move to cloud')).toBeNull();
    expect(group('setup')).toBeNull();
  });

  it('shows a home on your own Mac, with the way to move it beside that', () => {
    renderHomes([home({ isPrimary: false, isAdmin: false })]);
    const row = rowFor('County Hall');
    expect(within(row).getByText('Your Mac')).toBeTruthy();
    // Apple Home access is the home page's fact; beside a role it read as a
    // contradiction ("Control", "View-only").
    expect(within(row).queryByText('View-only')).toBeNull();
    // Its own target, above the row's: it does not open the home.
    fireEvent.click(within(row).getByRole('button', { name: 'Move to cloud' }));
    expect(onSelectHome).not.toHaveBeenCalled();
    expect(screen.getByText('Which Apple ID will you invite the relay from?')).toBeTruthy();
  });

  it('says nothing about moving a home that is already on the cloud relay', () => {
    state.enrollments = [enrollment()];
    renderHomes([home()]);
    expect(screen.queryByRole('button', { name: 'Move to cloud' })).toBeNull();
  });

  it('keeps the header to a title and its one action', () => {
    renderHomes([home()]);
    const header = screen.getByTestId('settings-page-header');
    expect(header.querySelector('p')).toBeNull();
  });

  it('gives every row the dashboard’s own status, and who else has the home', () => {
    state.members = [
      { email: 'sam@example.com', name: 'Sam', role: 'control', status: 'active', isPending: false },
      { email: 'jo@example.com', name: null, role: 'view', status: 'awaiting_signup', isPending: true },
    ];
    renderHomes([home()]);
    const row = rowFor('County Hall');
    // A word on the row — the same word the home's page uses.
    const status = within(row).getByTestId('home-list-status');
    expect(status.textContent).toBe('Checking…');
    expect(status.getAttribute('title')).toBe('Checking…');
    expect(within(row).getByTestId('home-members-line').textContent).toBe('Sam · 1 invited');
  });

  it('says "Only you" for a home nobody else has, once the list has answered', () => {
    renderHomes([home()]);
    expect(within(rowFor('County Hall')).getByText('Only you')).toBeTruthy();
  });

  it('opens a home from its row', () => {
    renderHomes([home()]);
    fireEvent.click(screen.getByRole('button', { name: 'County Hall' }));
    expect(onSelectHome).toHaveBeenCalledWith('HOME-A');
  });

  it('keeps homes shared with you apart, with your role and whose they are', () => {
    renderHomes([
      home(),
      home({ id: 'HOME-B', name: "Mum's Flat", isPrimary: false, role: 'control', ownerEmail: 'mum@example.com' }),
    ]);
    const shared = group('shared-homes')!;
    const row = within(shared).getByTestId('home-list-row');
    expect(within(row).getByText("Mum's Flat")).toBeTruthy();
    expect(within(row).getByText('Control')).toBeTruthy();
    expect(within(row).getByText("The owner's Mac")).toBeTruthy();
    expect(within(row).getByText('Owned by mum@example.com')).toBeTruthy();
    // Not yours to move, and not yours to list the people of.
    expect(within(row).queryByText('Move to cloud')).toBeNull();
    expect(within(row).queryByTestId('home-members-line')).toBeNull();
  });

  it('lists an unfinished enrolment under "Finish setting up", on the step it is waiting for', () => {
    state.enrollments = [enrollment({ homeName: 'New home', status: 'pending' })];
    renderHomes([home()]);
    const setup = group('setup')!;
    expect(within(setup).getByText('Finish setting up')).toBeTruthy();
    expect(within(setup).getByText('New cloud home')).toBeTruthy();
    const current = setup.querySelector('[aria-current="step"]')!;
    expect(current.textContent).toContain('Invite the relay');
    expect(within(setup).getByText('relay-eu-3@homecast.example')).toBeTruthy();
    // The home it will serve is still in the list, still on a Mac for now.
    expect(within(rowFor('County Hall')).getByText('Your Mac')).toBeTruthy();
    fireEvent.click(within(setup).getByRole('button', { name: "I've sent the invite" }));
    expect(state.mutate).toHaveBeenCalledWith({ variables: { enrollmentId: 'e1' } });
  });

  it('still shows an active enrolment the relay reports no home for', () => {
    state.enrollments = [enrollment({ homeName: 'Beach House' })];
    renderHomes([]);
    const row = rowFor('Beach House');
    expect(within(row).getByText('Homecast Cloud')).toBeTruthy();
    expect(within(row).getByText(/has not heard from this home yet/)).toBeTruthy();
    expect(within(row).queryByRole('button', { name: 'Beach House' })).toBeNull();
  });

  it('does not guess how a home is connected before the enrolments have answered', () => {
    state.enrollmentsLoading = true;
    renderHomes([home()]);
    const row = rowFor('County Hall');
    expect(within(row).queryByText('Your Mac')).toBeNull();
    expect(within(row).queryByText('Homecast Cloud')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Move to cloud' })).toBeNull();
  });

  it('says so when there are no homes at all', () => {
    renderHomes([]);
    expect(screen.getByText('No homes connected yet.')).toBeTruthy();
  });

  it('offers the cloud relay to an account on the free plan under its homes, and nothing that needs it', () => {
    renderHomes([home()], { accountType: 'free' });
    expect(screen.queryByRole('button', { name: 'Move to cloud' })).toBeNull();
    const offer = group('cloud-relay')!;
    // The detail is behind ⓘ; the offer itself is a line and a button.
    fireEvent.click(within(offer).getByTestId('settings-info'));
    expect(document.body.textContent).toMatch(/limited and subject to fair use/);
    // How many homes a plan may hold is never put as a number.
    expect(document.body.textContent).not.toMatch(/\d+ homes?/);
    fireEvent.click(within(offer).getByRole('button', { name: 'Upgrade to Cloud for £7.99/mo' }));
    expect(upgrade).toHaveBeenCalled();
  });

  it('can be the pop-ups alone, opened at once, with no page under them', () => {
    // What "Add a home" in the menu mounts, over whatever page is showing.
    renderHomes([home()], { dialogsOnly: true, openChooser: 1 });
    expect(screen.queryByTestId('homes-settings')).toBeNull();
    const chooser = within(screen.getByTestId('add-home-chooser'));
    expect(chooser.getByText('On the cloud relay')).toBeTruthy();
    fireEvent.click(chooser.getByRole('button', { name: 'Set up' }));
    expect(screen.getByText('Which Apple ID will you invite the relay from?')).toBeTruthy();
  });

  it('explains every way to add a home, and starts the cloud relay setup from its row', () => {
    renderHomes([home()]);
    fireEvent.click(screen.getByRole('button', { name: 'Add a home' }));
    const chooser = within(screen.getByTestId('add-home-chooser'));
    expect(chooser.getByText('From your Mac')).toBeTruthy();
    expect(chooser.getByText('On the cloud relay')).toBeTruthy();
    expect(chooser.getByText('Shared with you')).toBeTruthy();
    fireEvent.click(chooser.getByRole('button', { name: 'Set up' }));
    expect(screen.getByText('Which Apple ID will you invite the relay from?')).toBeTruthy();
  });

  it('offers the upgrade for the cloud relay on the free plan, from the same chooser', () => {
    renderHomes([home()], { accountType: 'free' });
    fireEvent.click(screen.getByRole('button', { name: 'Add a home' }));
    const cloud = within(screen.getByTestId('add-home-cloud'));
    expect(cloud.queryByRole('button', { name: 'Set up' })).toBeNull();
    fireEvent.click(cloud.getByRole('button', { name: 'Upgrade' }));
    expect(upgrade).toHaveBeenCalled();
  });

  it('says signups are paused instead of offering an upgrade that cannot be taken', () => {
    renderHomes([home()], { accountType: 'free', cloudSignupsAvailable: false });
    expect(screen.queryByRole('button', { name: /Upgrade to Cloud/ })).toBeNull();
    expect(screen.getByText('Signups paused while we are at capacity')).toBeTruthy();
  });

  it('is a list of rows, not a table, at any width', () => {
    renderHomes([home()]);
    expect(screen.queryByText('Connected through')).toBeNull();
    cleanup();
    renderHomes([home()], {}, true);
    // On a phone the status joins the facts under the name instead of taking
    // width from it; nothing is dropped.
    const row = rowFor('County Hall');
    expect(within(row).getByText('Your Mac')).toBeTruthy();
    expect(within(row).getByTestId('home-list-status')).toBeTruthy();
    expect(within(row).getByText('Only you')).toBeTruthy();
  });

  it('calls an accessory an accessory', () => {
    state.enrollments = [enrollment({ id: 'e2', homeName: 'New home', status: 'pending' })];
    renderHomes([home()]);
    expect(document.body.textContent).not.toMatch(/\bdevices?\b/i);
  });
});
