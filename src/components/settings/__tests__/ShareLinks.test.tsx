// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const state = vi.hoisted(() => ({
  data: new Map<unknown, unknown>(),
  /** Every query that was actually asked — a skipped one is not. */
  asked: [] as unknown[],
  loading: false,
  mutate: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('@apollo/client/react', () => ({
  useQuery: (doc: unknown, options?: { skip?: boolean }) => {
    if (!options?.skip) state.asked.push(doc);
    return { data: options?.skip ? undefined : state.data.get(doc), loading: state.loading, refetch: vi.fn() };
  },
  useMutation: () => [state.mutate, { loading: false }],
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { email: 'me@example.com' } }) }));
vi.mock('@/lib/config', () => ({ isCommunity: false, config: { apiUrl: 'https://api.test' } }));
// The members list and its hook have their own tests; here they only need to
// say who is in the home.
vi.mock('@/components/home-members/HomeMembers', () => ({
  HomeMembers: ({ homeName }: { homeName: string }) => <div data-testid="home-members">Members of {homeName}</div>,
}));
vi.mock('@/components/home-members/useHomeMembers', () => ({
  useHomeMembers: (homeId: string) => ({
    loading: false,
    error: undefined,
    members: homeId === 'HALL'
      ? [{ id: 'm1', homeId, email: 'sam@example.com', name: 'Sam', role: 'control', isPending: false, status: 'active' }]
      : [],
  }),
}));
vi.mock('@/components/shared/ShareQRCode', () => ({ ShareQRCode: () => <button type="button">QR</button> }));
vi.mock('@/components/schedule', () => ({ SchedulePicker: () => null, formatScheduleSummary: () => 'Weekdays' }));
vi.mock('@/components/widgets', () => ({ getPrimaryServiceType: () => 'lightbulb' }));

import { CrossHomeShareLinks, HomeShareLinks, ShareLinkPage, useShareLinks } from '../ShareLinks';
import { SettingsLayoutProvider } from '../kit';
import {
  GET_CACHED_HOMES, GET_ENTITY_ACCESS, GET_MY_SHARED_ENTITIES, GET_SHARING_INFO,
} from '@/lib/graphql/queries';

/**
 * Share links live where they belong: a home's on that home's Sharing page,
 * under its people; a collection's in a separate group; and each opens its own page —
 * the Share dialog's editor, drawn as Settings groups, under a breadcrumb back
 * to where it was opened from. There is no one Sharing page for every home.
 */

const access = (over: Record<string, unknown>) => ({
  id: 'a1', entityType: 'room', entityId: 'ROOM-1', entityName: 'Kitchen', homeId: 'HALL',
  accessType: 'passcode', role: 'control', name: 'Cleaner', hasPasscode: true, accessSchedule: null, ...over,
});

const KITCHEN = [access({}), access({ id: 'a2', name: 'Guest access', role: 'view' })];
const HALL_LINK = access({ id: 'a3', entityType: 'home', entityId: 'HALL', entityName: 'County Hall', homeId: null, accessType: 'public', role: 'view' });
const EVENING = access({ id: 'a4', entityType: 'collection', entityId: 'C1', entityName: 'Evening Lights', homeId: null, accessType: 'public', role: 'view' });

const HALL = { id: 'HALL', name: 'County Hall' };
const BEACH = { id: 'BEACH', name: 'Beach House' };

function seed(shared: unknown[] = [...KITCHEN, HALL_LINK, EVENING]) {
  state.data.set(GET_MY_SHARED_ENTITIES, { mySharedEntities: shared });
  state.data.set(GET_CACHED_HOMES, { cachedHomes: [
    { id: 'HALL', name: 'County Hall', role: 'owner' },
    { id: 'BEACH', name: 'Beach House', role: 'owner' },
    { id: 'MUM', name: "Mum's Flat", role: 'view' },
  ] });
  state.data.set(GET_ENTITY_ACCESS, { entityAccess: shared.filter(s => (s as { entityId: string }).entityId === 'ROOM-1') });
  state.data.set(GET_SHARING_INFO, { sharingInfo: { shareUrl: 'https://homecast.test/s/abc', accessoryCount: 14 } });
}

const inShell = (node: React.ReactNode, phone = false) => render(
  <SettingsLayoutProvider value={{ phone, navigate: state.navigate }}>{node}</SettingsLayoutProvider>,
);

beforeEach(() => { state.data.clear(); state.asked.length = 0; state.loading = false; state.navigate.mockClear(); seed(); });
afterEach(cleanup);

describe('a home\'s share links', () => {
  it('lists the links into that home, each named for what it opens, and nothing else', () => {
    const onOpen = vi.fn();
    inShell(<HomeShareLinks home={HALL} onOpen={onOpen} />);
    expect(screen.getByRole('heading', { name: 'Share links' })).toBeTruthy();
    expect(screen.getAllByTestId('share-link-row').map(r => r.textContent)).toEqual([
      'County HallWhole homeAnyone can view',
      'KitchenRoom in County Hall · 2 passcodesPasscode only',
    ]);
    expect(screen.queryByText('Evening Lights')).toBeNull();
  });

  it('opens a link with its name, for the bar on a phone', () => {
    const onOpen = vi.fn();
    inShell(<HomeShareLinks home={HALL} onOpen={onOpen} />);
    fireEvent.click(screen.getByText('Kitchen'));
    expect(onOpen).toHaveBeenCalledWith('room-ROOM-1', 'Kitchen');
    // The link to the whole home, from the home's own page, is not "County Hall" twice.
    fireEvent.click(screen.getAllByTestId('share-link-row')[0]);
    expect(onOpen).toHaveBeenCalledWith('home-HALL', 'Share link');
  });

  it('draws nothing for a home with no links — Share is where one is made', () => {
    const { container } = inShell(<HomeShareLinks home={BEACH} onOpen={vi.fn()} />);
    expect(container.textContent).toBe('');
  });

  it('opens nothing by itself — the list is the page until a row is chosen', () => {
    inShell(<HomeShareLinks home={HALL} onOpen={vi.fn()} />);
    expect(screen.queryByTestId('share-editor')).toBeNull();
  });
});

describe('links that span homes', () => {
  function CrossList({ unmatched = false, onOpen = vi.fn() }: { unmatched?: boolean; onOpen?: () => void }) {
    const shares = useShareLinks();
    return <CrossHomeShareLinks tab={unmatched ? 'unmatched-links' : 'collection-links'}
      items={unmatched ? shares.unmatched : shares.collections} onOpen={onOpen} />;
  }

  it('lists a collection\'s links apart from any home\'s', () => {
    const onOpen = vi.fn();
    inShell(<CrossList onOpen={onOpen} />);
    expect(screen.getByRole('heading', { name: 'Collection links' })).toBeTruthy();
    expect(screen.getAllByTestId('share-link-row').map(r => r.textContent)).toEqual(['Evening LightsCollectionAnyone can view']);
    fireEvent.click(screen.getByText('Evening Lights'));
    expect(onOpen).toHaveBeenCalledWith('collection-C1', 'Evening Lights');
  });

  it('does not misclassify rooms while the list of homes loads', () => {
    state.data.delete(GET_CACHED_HOMES);
    state.loading = true;
    inShell(<CrossList unmatched />);
    expect(screen.queryByTestId('share-link-row')).toBeNull();
  });

  it('separates unknown home IDs without listing member-only rows', () => {
    seed([...KITCHEN, access({ entityName: 'Old lamp', entityType: 'accessory', entityId: 'OLD', homeId: null }),
      { ...HALL_LINK, entityId: 'stable', accessType: 'member' }]);
    const onOpen = vi.fn();
    inShell(<CrossList unmatched onOpen={onOpen} />);
    expect(screen.getByRole('heading', { name: 'Unmatched links' })).toBeTruthy();
    expect(screen.getAllByTestId('share-link-row')).toHaveLength(1);
    fireEvent.click(screen.getByText('Old lamp'));
    expect(onOpen).toHaveBeenCalledWith('accessory-OLD', 'Old lamp');
  });
});

describe('the list of links, asked for by something that may have no home open', () => {
  // The Settings shell asks which pages the open home has, and that depends on
  // whether it has links. With another page of Settings showing there is no
  // home to ask about, and so nothing to fetch.
  function Probe({ skip }: { skip?: boolean }) {
    const { groups, loading } = useShareLinks({ skip });
    return <div data-testid="probe" data-groups={groups.map(g => g.key).join(',')} data-loading={String(loading)} />;
  }

  it('asks the server nothing while skipped, and answers with no links', () => {
    render(<Probe skip />);
    expect(state.asked).toEqual([]);
    expect(screen.getByTestId('probe').dataset.groups).toBe('');
    expect(screen.getByTestId('probe').dataset.loading).toBe('false');
  });

  it('asks as before when not skipped', () => {
    render(<Probe />);
    expect(state.asked).toContain(GET_MY_SHARED_ENTITIES);
    expect(state.asked).toContain(GET_CACHED_HOMES);
    expect(screen.getByTestId('probe').dataset.groups).toContain('home:County Hall');
  });
});

describe('a link\'s page', () => {
  const open = (key: string, home: { id: string; name: string } | null = HALL, onUnresolved = vi.fn()) =>
    inShell(<ShareLinkPage linkKey={key} home={home} developerMode onUnresolved={onUnresolved} />);

  it('edits a share in place — the dialog\'s own controls, no dialog', () => {
    open('room-ROOM-1');
    const editor = within(screen.getByTestId('share-editor'));
    expect(editor.getByRole('heading', { name: 'Kitchen' })).toBeTruthy();
    expect(editor.getByText('Room in County Hall · 14 accessories')).toBeTruthy();
    expect(editor.getByRole('radiogroup', { name: 'Anyone with the link' })).toBeTruthy();
    expect(editor.getByText('Opens only with a passcode')).toBeTruthy();
    expect((editor.getByLabelText('Share link') as HTMLInputElement).value).toBe('https://homecast.test/s/abc');
    expect(editor.getByText('Cleaner')).toBeTruthy();
    expect(editor.getByText('Guest access')).toBeTruthy();
    expect(editor.getByRole('button', { name: 'Create passcode' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is under a breadcrumb back to its home, then to that home\'s Sharing page', () => {
    open('room-ROOM-1');
    const crumbs = screen.getByTestId('settings-page-header').querySelectorAll('button');
    // Home › Sharing › the link: the way it was reached, and nothing above the
    // home — there is no page that lists the homes to go back to.
    expect(Array.from(crumbs).slice(0, 2).map(c => c.textContent)).toEqual(['County Hall', 'Sharing']);
    expect(screen.queryByRole('button', { name: 'Homes' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'County Hall' }));
    expect(state.navigate).toHaveBeenLastCalledWith('homes', { homeId: 'HALL' });
    fireEvent.click(screen.getByRole('button', { name: 'Sharing' }));
    expect(state.navigate).toHaveBeenLastCalledWith('homes', { homeId: 'HALL', homePage: 'sharing' });
  });

  it('returns to Collection links without selecting a home', () => {
    inShell(<ShareLinkPage linkKey="collection-C1" home={null} parentTab="collection-links" onUnresolved={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Evening Lights' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'County Hall' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sharing' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Collection links' }));
    expect(state.navigate).toHaveBeenLastCalledWith('collection-links');
  });

  it('titles a home share after its home, never the bare word "Home"', () => {
    seed([...KITCHEN, { ...HALL_LINK, entityName: null }]);
    open('home-HALL');
    const editor = within(screen.getByTestId('share-editor'));
    expect(editor.getByRole('heading', { name: 'County Hall' })).toBeTruthy();
    // …and its breadcrumb does not name the home twice.
    expect(within(screen.getByTestId('settings-page-header')).getByText('Share link')).toBeTruthy();
  });

  it('says where a room\'s people are in one row, opening the home\'s Sharing page', () => {
    open('room-ROOM-1');
    fireEvent.click(screen.getByRole('button', { name: 'About People' }));
    expect(screen.getByText('Invited to all of County Hall, not to one room.')).toBeTruthy();
    const row = screen.getByTestId('share-link-people-row');
    expect(row.textContent).toBe('Members of County HallSam');
    expect(screen.queryByTestId('home-members')).toBeNull();
    fireEvent.click(row);
    // The home's people are a page of the home now, not a group to scroll to.
    expect(state.navigate).toHaveBeenCalledWith('homes', { homeId: 'HALL', homePage: 'sharing' });
  });

  it('keeps developer endpoints with the share, and says why a room has no control endpoints', () => {
    open('room-ROOM-1');
    const editor = within(screen.getByTestId('share-editor'));
    expect(editor.getByText('Endpoints')).toBeTruthy();
    expect(editor.getByText('Offered for an accessory or a group of one type. Not for a home or room.')).toBeTruthy();
  });

  it('stays open when the link drops out of the list under it', () => {
    const view = open('room-ROOM-1');
    // Its link and passcodes all removed: nothing shares the kitchen any more.
    seed([HALL_LINK, EVENING]);
    view.rerender(
      <SettingsLayoutProvider value={{ phone: false, navigate: state.navigate }}>
        <ShareLinkPage linkKey="room-ROOM-1" home={HALL} developerMode onUnresolved={vi.fn()} />
      </SettingsLayoutProvider>,
    );
    expect(within(screen.getByTestId('share-editor')).getByRole('heading', { name: 'Kitchen' })).toBeTruthy();
  });

  it('goes back when the key names nothing once the list has loaded', () => {
    const onUnresolved = vi.fn();
    open('room-GONE', HALL, onUnresolved);
    expect(onUnresolved).toHaveBeenCalledTimes(1);
  });

  it('waits rather than going back while the list is still loading', () => {
    state.data.delete(GET_MY_SHARED_ENTITIES);
    state.loading = true;
    const onUnresolved = vi.fn();
    open('room-ROOM-1', HALL, onUnresolved);
    expect(screen.getByTestId('share-link-loading')).toBeTruthy();
    expect(onUnresolved).not.toHaveBeenCalled();
  });
});
