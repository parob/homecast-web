// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HomeOverviewSection } from '../HomeOverviewSection';
import { HomeListRow } from '../../HomesSection';
import { ingestHomeServingPush, resetHomeServing, setDeviceServing, setThisDevice } from '@/server/home-serving';
import type { HomeKitHome } from '@/lib/graphql/types';

const state = vi.hoisted(() => ({ quality: 'good', local: { active: false, reason: null as string | null, identityState: 'mapped' } }));
vi.mock('@/lib/config', () => ({ isCommunity: false, config: { apiBase: 'https://api.test', graphqlUrl: 'https://api.test/' } }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ quality: state.quality }) }));
vi.mock('@/hooks/useLocalMode', () => ({ useLocalMode: () => state.local }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { accountType: 'standard' } }) }));
// The plan no longer says whose relay it is; the account's cloud-relay homes do.
vi.mock('@/hooks/useHasCloudRelayHome', () => ({ useHasCloudRelayHome: () => true }));
vi.mock('@/lib/browser-logger', () => ({ browserLogger: { logInfo: vi.fn() } }));

const home: HomeKitHome = { id: 'HOME-A', name: 'Test Home', isPrimary: true, roomCount: 2,
  accessoryCount: 4, relayConnected: true, isAdmin: true };
function fact(state: string, by: string | null = null, kind: string | null = null) {
  ingestHomeServingPush({ homeId: home.id, serving: { state, by, kind, since: null,
    graceEndsAt: state === 'waiting' ? new Date(Date.now() + 180_000).toISOString() : null } });
}
// The list row and the home's page are two sizes of the same fact: the row has
// a word (and the sentence on why, when something is wrong), the page has the
// whole answer.
const entry = (h: HomeKitHome) => ({ key: h.id, home: h, enrollment: null, name: h.name });
function renderBoth() {
  return render(<MockedProvider mocks={[]}><>
    <HomeListRow entry={entry(home)} />
    <HomeOverviewSection home={home} />
  </></MockedProvider>);
}

beforeEach(() => { resetHomeServing(); setThisDevice('this-device'); state.quality = 'good'; state.local = { active: false, reason: null, identityState: 'mapped' }; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('shows checking in both settings surfaces when no routing fact is known', () => {
  renderBoth();
  const row = screen.getByTestId('home-list-status');
  expect(row.textContent).toBe('Checking…');
  expect(screen.getByTestId('home-connection-status').textContent).toBe('Checking…');
  expect(screen.queryByText('Offline')).toBeNull();
  expect(screen.queryByText(/^Online/)).toBeNull();
});

it('keeps a known takeover wait clear through slow client traffic', () => {
  fact('waiting');
  state.quality = 'slow';
  renderBoth();
  expect(screen.getAllByText('Not answering')).toHaveLength(2);
  expect(screen.getAllByText(/takes over in 3 min/)).toHaveLength(2);
  expect(screen.queryByText('Offline')).toBeNull();
});

it('updates both surfaces when a backup starts serving', () => {
  fact('waiting');
  renderBoth();
  act(() => fact('served', 'backup', 'self_hosted'));
  expect(screen.getAllByText('Online')).toHaveLength(2);
  expect(screen.getAllByText('Standing in until Homecast Cloud is back.')).toHaveLength(2);
  expect(screen.queryByText('Not answering')).toBeNull();
  expect(screen.getByTestId('home-connected-through').textContent).toBe('Your Mac');
});

it('describes direct Local Mode as this device, without naming a relay', () => {
  fact('served', 'mini', 'cloud');
  state.local = { active: true, reason: 'manual', identityState: 'mapped' };
  setDeviceServing(() => ({ active: true }));
  renderBoth();
  expect(screen.getAllByText('Online')).toHaveLength(2);
  // Switched on by hand is not a fault: the row says nothing more, the page says how.
  expect(screen.getAllByText('Talking to your home directly.')).toHaveLength(1);
  expect(screen.getByTestId('home-connected-through').textContent).toBe('This device');
  expect(screen.queryByText(/relay/i)).toBeNull();
});

it('keeps another home’s working route when one home goes offline', () => {
  fact('offline');
  ingestHomeServingPush({ homeId: 'HOME-B', serving: { state: 'served', by: 'mini', kind: 'cloud', since: null, graceEndsAt: null } });
  render(<MockedProvider mocks={[]}><>
    <HomeListRow entry={entry(home)} />
    <HomeOverviewSection home={{ ...home, id: 'HOME-B', name: 'Other Home' }} />
  </></MockedProvider>);
  expect(screen.getByTestId('home-list-status').textContent).toBe('Offline');
  expect(screen.getByTestId('home-connection-status').textContent).toBe('Online');
  expect(screen.getByTestId('home-connected-through').textContent).toBe('Homecast Cloud');
});

it('updates the takeover countdown without requiring another server message', () => {
  vi.useFakeTimers();
  fact('waiting');
  renderBoth();
  expect(screen.getAllByText(/takes over in 3 min/)).toHaveLength(2);
  act(() => { vi.advanceTimersByTime(61_000); });
  expect(screen.getAllByText(/takes over in 2 min/)).toHaveLength(2);
});

it('names the Mac serving the home by whose it is, never by its device id', () => {
  fact('served', 'backup-device', 'self_hosted');
  render(<MockedProvider mocks={[]}><HomeOverviewSection home={{ ...home, relayId: 'old-preferred-relay' }} developerMode /></MockedProvider>);
  expect(screen.getByTestId('home-connected-through').textContent).toBe('Your Mac');
  expect(screen.queryByText('backup-device')).toBeNull();
  expect(screen.queryByText('old-preferred-relay')).toBeNull();
  expect(screen.queryByText('Serving device')).toBeNull();
  cleanup();
  render(<MockedProvider mocks={[]}><HomeOverviewSection home={{ ...home, role: 'control', ownerEmail: 'jo@example.com', relayOwnerEmail: 'jo@example.com' }} /></MockedProvider>);
  expect(screen.getByTestId('home-connected-through').textContent).toBe("jo@example.com's Mac");
  expect(screen.queryByText('Relay operator')).toBeNull();
});

it('calls this Mac This Mac when it is the one serving', () => {
  fact('served', 'this-device', 'self_hosted');
  render(<MockedProvider mocks={[]}><HomeOverviewSection home={home} /></MockedProvider>);
  expect(screen.getByTestId('home-connected-through').textContent).toBe('This Mac');
  expect(screen.getByTestId('home-connection-status').textContent).toBe('Online');
});
