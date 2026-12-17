// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

const state = vi.hoisted(() => ({
  data: new Map<unknown, unknown>(),
  queried: [] as { doc: unknown; skip?: boolean }[],
  mutate: vi.fn(),
}));

vi.mock('@apollo/client/react', () => ({
  useQuery: (doc: unknown, options?: { skip?: boolean }) => {
    state.queried.push({ doc, skip: options?.skip });
    return { data: state.data.get(doc), loading: false, refetch: vi.fn() };
  },
  useMutation: () => [state.mutate, { loading: false }],
}));
vi.mock('@/lib/config', () => ({ isCommunity: false, config: { apiUrl: 'https://api.test' } }));
vi.mock('@/components/home-members/HomeMembers', () => ({
  HomeMembers: ({ homeName }: { homeName: string }) => <div data-testid="home-members">Members of {homeName}</div>,
}));
vi.mock('@/components/shared/ShareQRCode', () => ({ ShareQRCode: () => <button type="button">QR</button> }));
vi.mock('@/components/schedule', () => ({
  SchedulePicker: () => <div data-testid="schedule-picker" />,
  formatScheduleSummary: () => 'Weekdays 9:00 AM-5:00 PM',
}));
vi.mock('@/components/widgets', () => ({ getPrimaryServiceType: () => 'lightbulb' }));

import { ShareDialog, ShareEditor } from '../ShareDialog';
import { GET_ENTITY_ACCESS, GET_SHARING_INFO } from '@/lib/graphql/queries';

/**
 * The Share dialog's body is one component shown two ways: in its dialog, and
 * in place on a link's page in Settings. The dialog must be what it was; the page
 * must offer every one of the same controls.
 */

const passcode = (over: Record<string, unknown> = {}) => ({
  id: 'p1', accessType: 'passcode', role: 'control', name: 'Cleaner',
  accessSchedule: JSON.stringify({ days: [1, 2, 3, 4, 5] }), ...over,
});

function seed(entityAccess: unknown[], shareUrl: string | null = 'https://homecast.test/s/abc') {
  state.data.set(GET_ENTITY_ACCESS, { entityAccess });
  state.data.set(GET_SHARING_INFO, { sharingInfo: { shareUrl, roomCount: 3, accessoryCount: 14 } });
}

beforeEach(() => { state.data.clear(); state.queried.length = 0; state.mutate.mockReset().mockResolvedValue({ data: {} }); });
afterEach(cleanup);

describe('ShareDialog', () => {
  const dialog = (props: Record<string, unknown> = {}) => render(
    <ShareDialog entityType="home" entityId="HALL" entityName="County Hall" open onOpenChange={vi.fn()} {...props} />,
  );

  it('is still a dialog titled for what it shares, with what that covers under it', () => {
    seed([]);
    dialog();
    const box = within(screen.getByRole('dialog'));
    expect(box.getByText('Share "County Hall"')).toBeTruthy();
    expect(box.getByText('3 rooms and 14 accessories.')).toBeTruthy();
    expect(box.getByRole('radiogroup', { name: 'Anyone with the link' })).toBeTruthy();
    // The state in a few words; the sentence is behind ⓘ.
    expect(box.getByTestId('share-link-summary').textContent).toBe('Opens for nobody yet');
    expect(box.queryByText(/Choose View or Control/)).toBeNull();
  });

  it('still lists a home\'s members and offers the way to every shared item', () => {
    seed([]);
    const onViewAllSharedItems = vi.fn();
    const onOpenChange = vi.fn();
    dialog({ onViewAllSharedItems, onOpenChange });
    expect(screen.getByTestId('home-members')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /View All Shared Items/ }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onViewAllSharedItems).toHaveBeenCalled();
  });

  it('asks the server nothing while it is closed', () => {
    seed([]);
    dialog({ open: false });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(state.queried).toEqual([]);
  });

  it('turning the link on creates public access for this thing', () => {
    seed([]);
    dialog({ entityType: 'room', entityId: 'ROOM-1', entityName: 'Kitchen', homeId: 'HALL' });
    fireEvent.click(screen.getByRole('radio', { name: 'View' }));
    expect(state.mutate).toHaveBeenCalledWith({ variables: {
      entityType: 'room', entityId: 'ROOM-1', accessType: 'public', role: 'view', homeId: 'HALL', entityName: 'Kitchen',
    } });
  });
});

describe('ShareEditor on the Sharing page', () => {
  const editor = (props: Record<string, unknown> = {}) => render(
    <ShareEditor
      variant="page"
      entityType="room"
      entityId="ROOM-1"
      entityName="Kitchen"
      homeId="HALL"
      header={scope => <p data-testid="scope">{scope.counts ?? scope.summary}</p>}
      {...props}
    />,
  );

  it('offers the link, its actions and the passcodes as groups of rows', () => {
    seed([passcode(), passcode({ id: 'p2', name: 'Guest access', role: 'view', accessSchedule: null })]);
    editor();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('scope').textContent).toBe('14 accessories');

    const link = within(screen.getByTestId('share-link'));
    // A few words in view; the sentence is behind ⓘ.
    expect(link.getByTestId('share-link-summary').textContent).toBe('Opens only with a passcode');
    fireEvent.click(link.getByRole('button', { name: 'About Anyone with the link' }));
    expect(screen.getByText('The link asks for a passcode before it opens.')).toBeTruthy();
    expect(link.getByRole('button', { name: /Copy link/ })).toBeTruthy();
    expect(link.getByRole('button', { name: /Open/ })).toBeTruthy();
    expect(link.getByRole('button', { name: 'QR' })).toBeTruthy();

    const codes = within(screen.getByTestId('share-passcodes'));
    expect(codes.getByText('Cleaner')).toBeTruthy();
    expect(codes.getByText('Weekdays 9:00 AM-5:00 PM')).toBeTruthy();
    expect(codes.getByText('Control')).toBeTruthy();
    // A passcode with no schedule says when it works rather than saying nothing.
    expect(codes.getByText('Any time')).toBeTruthy();
    expect(codes.getByRole('button', { name: 'Delete passcode Guest access' })).toBeTruthy();
  });

  it('creates a passcode through the same form, schedule and all', () => {
    seed([]);
    editor();
    fireEvent.click(screen.getByRole('button', { name: 'Create passcode' }));
    const form = within(screen.getByRole('dialog'));
    expect(form.getByLabelText('Name (optional)')).toBeTruthy();
    expect(form.getByLabelText('Passcode')).toBeTruthy();
    expect(form.getByText('Access Level')).toBeTruthy();
    expect(form.getByTestId('schedule-picker')).toBeTruthy();
  });

  it('deletes a passcode from its row', () => {
    seed([passcode()]);
    editor();
    fireEvent.click(screen.getByRole('button', { name: 'Delete passcode Cleaner' }));
    expect(state.mutate).toHaveBeenCalledWith({ variables: { accessId: 'p1' } });
  });

  it('keeps endpoints behind Developer Mode', () => {
    seed([{ id: 'pub', accessType: 'public', role: 'view' }]);
    editor();
    expect(screen.queryByText('State endpoint')).toBeNull();
    cleanup();

    editor({ developerMode: true });
    fireEvent.click(screen.getByText('State endpoint'));
    expect(screen.getByText('https://api.test/s/abc')).toBeTruthy();
    expect(screen.getByTitle('Copy state endpoint')).toBeTruthy();
  });

  it('lists control endpoints for an accessory, and explains itself for a room', () => {
    seed([{ id: 'pub', accessType: 'public', role: 'control' }]);
    editor({ developerMode: true, entityType: 'accessory', entityId: 'ACC-1', entityName: 'Porch Light', availableCharacteristics: ['on', 'brightness'] });
    fireEvent.click(screen.getByText('Control endpoints'));
    expect(screen.getByText('https://api.test/s/abc/toggle')).toBeTruthy();
    expect(screen.getByText('https://api.test/s/abc/brightness/{0-100}')).toBeTruthy();
    expect(screen.queryByText('https://api.test/s/abc/lock')).toBeNull();
    cleanup();

    editor({ developerMode: true });
    expect(screen.getByText('Offered for an accessory or a group of one type. Not for a home or room.')).toBeTruthy();
  });

  it('shows the caller\'s own note where a home\'s members would be', () => {
    seed([]);
    editor({ entityType: 'home', entityId: 'HALL', entityName: 'County Hall', peopleSlot: <p>People are under People.</p> });
    expect(screen.getByText('People are under People.')).toBeTruthy();
    expect(screen.queryByTestId('home-members')).toBeNull();
  });

  it('tells someone who cannot manage the home that they cannot share it', () => {
    seed([]);
    editor({ entityType: 'home', entityId: 'HALL', entityName: 'County Hall', callerRole: 'view' });
    expect(screen.getByText('Only home owners and admins can manage sharing settings.')).toBeTruthy();
    expect(screen.queryByTestId('share-link')).toBeNull();
    expect(screen.queryByTestId('share-passcodes')).toBeNull();
  });
});
