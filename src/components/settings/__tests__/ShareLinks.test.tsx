// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const state = vi.hoisted(() => ({
  data: new Map<unknown, unknown>(),
  loading: false,
  mutate: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('@apollo/client/react', () => ({
  useQuery: (doc: unknown) => ({ data: state.data.get(doc), loading: state.loading, refetch: vi.fn() }),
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

import { CrossHomeShareLinks, HomeShareLinks, ShareLinkPage } from '../ShareLinks';
import { SettingsLayoutProvider } from '../kit';
import {
  GET_CACHED_HOMES, GET_ENTITY_ACCESS, GET_MY_SHARED_ENTITIES, GET_SHARING_INFO,
} from '@/lib/graphql/queries';

/**
 * Share links live where they belong: a home's on its page under People, a
 * collection's on Account, and each opens its own page — the Share dialog's
 * editor, drawn as Settings groups, under a breadcrumb back to where it was
 * opened from. There is no Sharing page any more.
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

beforeEach(() => { state.data.clear(); state.loading = false; state.navigate.mockClear(); seed(); });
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
  it('lists a collection\'s links apart from any home\'s', () => {
    const onOpen = vi.fn();
    inShell(<CrossHomeShareLinks onOpen={onOpen} />);
    expect(screen.getByRole('heading', { name: 'Collection links' })).toBeTruthy();
    expect(screen.getAllByTestId('share-link-row').map(r => r.textContent)).toEqual(['Evening LightsCollectionAnyone can view']);
    fireEvent.click(screen.getByText('Evening Lights'));
    expect(onOpen).toHaveBeenCalledWith('collection-C1', 'Evening Lights');
  });

  it('draws nothing when no link spans homes', () => {
    seed([...KITCHEN, HALL_LINK]);
    const { container } = inShell(<CrossHomeShareLinks onOpen={vi.fn()} />);
    expect(container.textContent).toBe('');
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

  it('is under a breadcrumb back through its home to Homes', () => {
    open('room-ROOM-1');
    fireEvent.click(screen.getByRole('button', { name: 'County Hall' }));
    expect(state.navigate).toHaveBeenCalledWith('homes', { homeId: 'HALL' });
    fireEvent.click(screen.getByRole('button', { name: 'Homes' }));
    expect(state.navigate).toHaveBeenCalledWith('homes');
  });

  it('goes straight back to Homes for a collection, which is no one home\'s', () => {
    open('collection-C1', null);
    expect(screen.getByRole('heading', { name: 'Evening Lights' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'County Hall' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Homes' })).toBeTruthy();
  });

  it('titles a home share after its home, never the bare word "Home"', () => {
    seed([...KITCHEN, { ...HALL_LINK, entityName: null }]);
    open('home-HALL');
    const editor = within(screen.getByTestId('share-editor'));
    expect(editor.getByRole('heading', { name: 'County Hall' })).toBeTruthy();
    // …and its breadcrumb does not name the home twice.
    expect(within(screen.getByTestId('settings-page-header')).getByText('Share link')).toBeTruthy();
  });

  it('says where a room\'s people are in one row, opening the home\'s People', () => {
    open('room-ROOM-1');
    fireEvent.click(screen.getByRole('button', { name: 'About People' }));
    expect(screen.getByText('Invited to all of County Hall, not to one room.')).toBeTruthy();
    const row = screen.getByTestId('share-link-people-row');
    expect(row.textContent).toBe('Members of County HallSam');
    expect(screen.queryByTestId('home-members')).toBeNull();
    fireEvent.click(row);
    expect(state.navigate).toHaveBeenCalledWith('homes', { homeId: 'HALL', anchor: 'people' });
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
