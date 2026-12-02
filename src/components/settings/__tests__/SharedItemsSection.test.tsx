// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const state = vi.hoisted(() => ({
  data: new Map<unknown, unknown>(),
  mutate: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('@apollo/client/react', () => ({
  useQuery: (doc: unknown) => ({ data: state.data.get(doc), loading: false, refetch: vi.fn() }),
  useMutation: () => [state.mutate, { loading: false }],
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { email: 'me@example.com' } }) }));
vi.mock('@/lib/config', () => ({ isCommunity: false, config: { apiUrl: 'https://api.test' } }));
// The members list and its hook have their own tests; here they only need to
// be recognisable and to say who is in the home.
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

import { SharedItemsSection } from '../SharedItemsSection';
import { SettingsLayoutProvider } from '../kit';
import {
  GET_CACHED_HOMES, GET_ENTITY_ACCESS, GET_MY_SHARED_ENTITIES, GET_SHARING_INFO,
} from '@/lib/graphql/queries';

/**
 * Sharing is a list, and a row opens that thing's own page — the way a home
 * opens from Homes. What has to hold: every home's people and every shared
 * thing are in the list; a row opens one page and nothing opens by itself;
 * the editor is the Share dialog's own (it edits in place, with no dialog);
 * and the apps tab that used to sit here is gone.
 */

const access = (over: Record<string, unknown>) => ({
  id: 'a1', entityType: 'room', entityId: 'ROOM-1', entityName: 'Kitchen', homeId: 'HALL',
  accessType: 'passcode', role: 'control', name: 'Cleaner', hasPasscode: true, accessSchedule: null, ...over,
});

const KITCHEN = [access({}), access({ id: 'a2', name: 'Guest access', role: 'view' })];
const HALL_LINK = access({ id: 'a3', entityType: 'home', entityId: 'HALL', entityName: 'County Hall', homeId: null, accessType: 'public', role: 'view' });
const EVENING = access({ id: 'a4', entityType: 'collection', entityId: 'C1', entityName: 'Evening Lights', homeId: null, accessType: 'public', role: 'view' });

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

/** On its own: the page keeps its own selection, and its breadcrumb is the way back. */
const show = (phone = false) => render(
  <SettingsLayoutProvider value={{ phone, navigate: state.navigate }}>
    <SharedItemsSection developerMode />
  </SettingsLayoutProvider>,
);

/**
 * Inside a stand-in for the dialog, which holds what is open — as the real
 * one does, so its bar can name the page and step back from it.
 */
function InShell({ phone }: { phone: boolean }) {
  const [open, setOpen] = useState<{ key: string; title: string } | null>(null);
  return (
    <SettingsLayoutProvider value={{ phone, navigate: state.navigate }}>
      <p data-testid="bar-title">{open ? open.title : 'Sharing'}</p>
      {open && <button type="button" onClick={() => setOpen(null)}>Bar back</button>}
      <SharedItemsSection
        developerMode
        openKey={open?.key ?? null}
        onOpen={(key, title) => setOpen(key ? { key, title: title ?? '' } : null)}
      />
    </SettingsLayoutProvider>
  );
}

beforeEach(() => { state.data.clear(); state.navigate.mockClear(); seed(); });
afterEach(cleanup);

describe('SharedItemsSection', () => {
  it('lists people by home, then every link, each named for what it opens', () => {
    show();
    const groups = screen.getAllByTestId('sharing-group');
    expect(groups.map(g => g.querySelector('h3')?.textContent)).toEqual(['People', 'Share links']);

    const people = within(groups[0]).getAllByTestId('sharing-people-row');
    // A home nobody has a link into is still a home somebody may be in; a home
    // you only view has no people you can manage.
    expect(people.map(r => r.textContent)).toEqual(['County HallSam', 'Beach HouseOnly you']);

    // The heading says they are links; each row says what it opens, where,
    // and who the link lets in.
    expect(within(groups[1]).getAllByTestId('sharing-item-row').map(r => r.textContent)).toEqual([
      'County HallWhole homeAnyone can view',
      'KitchenRoom in County Hall · 2 passcodesPasscode only',
      'Evening LightsCollectionAnyone can view',
    ]);
    expect(screen.queryByText("Mum's Flat")).toBeNull();
  });

  it('opens nothing by itself — the list is the page until a row is chosen', () => {
    show();
    expect(screen.queryByTestId('share-editor')).toBeNull();
    expect(screen.queryByTestId('sharing-people')).toBeNull();
    expect(screen.queryByTestId('home-members')).toBeNull();
  });

  it('opens a home\'s people as a page of its own, under a breadcrumb back to the list', () => {
    show();
    fireEvent.click(within(screen.getAllByTestId('sharing-group')[0]).getAllByTestId('sharing-people-row')[0]);
    const page = within(screen.getByTestId('sharing-people'));
    expect(page.getByRole('heading', { name: 'People in County Hall' })).toBeTruthy();
    expect(page.getByTestId('home-members').textContent).toBe('Members of County Hall');
    // The list is gone: one page at a time, as everywhere else in Settings.
    expect(screen.queryByTestId('sharing-item-row')).toBeNull();

    fireEvent.click(page.getByRole('button', { name: 'Sharing' }));
    expect(screen.getAllByTestId('sharing-item-row').length).toBeGreaterThan(0);
  });

  it('edits a share in place — the dialog\'s own controls, no dialog', () => {
    show();
    fireEvent.click(screen.getByText('Kitchen'));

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

  it('titles a home share after its home, never the bare word "Home"', () => {
    seed([...KITCHEN, { ...HALL_LINK, entityName: null }]);
    show();
    fireEvent.click(within(screen.getAllByTestId('sharing-group')[1]).getByText('County Hall'));
    expect(within(screen.getByTestId('share-editor')).getByRole('heading', { name: 'County Hall' })).toBeTruthy();
  });

  it('says where a room\'s people are in one row, instead of listing them twice', () => {
    show();
    fireEvent.click(screen.getByText('Kitchen'));
    fireEvent.click(screen.getByRole('button', { name: 'About People' }));
    expect(screen.getByText('Invited to all of County Hall, not to one room.')).toBeTruthy();
    const row = screen.getByTestId('sharing-people-row');
    expect(row.textContent).toBe('Members of County HallSam');
    expect(screen.queryByTestId('home-members')).toBeNull();

    fireEvent.click(row);
    expect(screen.getByTestId('home-members')).toBeTruthy();
  });

  it('needs no explanation for a whole home\'s people', () => {
    show();
    fireEvent.click(within(screen.getAllByTestId('sharing-group')[1]).getByText('County Hall'));
    expect(screen.queryByText(/Invited to all of/)).toBeNull();
    expect(screen.getByTestId('sharing-people-row').textContent).toContain('Members of County Hall');
  });

  it('keeps developer endpoints with the share, and says why a room has no control endpoints', () => {
    show();
    fireEvent.click(screen.getByText('Kitchen'));
    const editor = within(screen.getByTestId('share-editor'));
    expect(editor.getByText('Endpoints')).toBeTruthy();
    expect(editor.getByText('Offered for an accessory or a group of one type. Not for a home or room.')).toBeTruthy();
  });

  it('links a home\'s people to that home\'s page', () => {
    show();
    fireEvent.click(within(screen.getAllByTestId('sharing-group')[0]).getAllByTestId('sharing-people-row')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Open County Hall' }));
    expect(state.navigate).toHaveBeenCalledWith('homes', { homeId: 'HALL' });
  });

  it('no longer carries the apps tab — connected apps are on Integrations', () => {
    show();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByText('Authorized Apps')).toBeNull();
  });

  it('hands what is open to the dialog, with a title for its bar, and has no back button of its own', () => {
    render(<InShell phone />);
    expect(screen.getByTestId('bar-title').textContent).toBe('Sharing');

    fireEvent.click(screen.getByText('Kitchen'));
    expect(screen.getByTestId('bar-title').textContent).toBe('Kitchen');
    expect(screen.getByTestId('share-editor')).toBeTruthy();
    expect(screen.queryByTestId('sharing-item-row')).toBeNull();
    // The dialog's bar is the one way back. The page used to add a second.
    expect(screen.queryByRole('button', { name: /All shared items/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Bar back' }));
    expect(screen.queryByTestId('share-editor')).toBeNull();
    expect(screen.getAllByTestId('sharing-item-row').length).toBeGreaterThan(0);
  });

  it('keeps a share\'s page open when the share drops out of the list under it', () => {
    const { rerender } = render(<InShell phone={false} />);
    fireEvent.click(screen.getByText('Kitchen'));
    // Its link and passcodes all removed: nothing shares the kitchen any more.
    seed([HALL_LINK, EVENING]);
    rerender(<InShell phone={false} />);
    expect(within(screen.getByTestId('share-editor')).getByRole('heading', { name: 'Kitchen' })).toBeTruthy();
  });

  it('says so when nothing is shared and there is nobody to manage', () => {
    seed([]);
    state.data.set(GET_CACHED_HOMES, { cachedHomes: [{ id: 'MUM', name: "Mum's Flat", role: 'view' }] });
    show();
    expect(screen.getByText('Nothing shared yet')).toBeTruthy();
  });
});
