// @vitest-environment jsdom
import { act, cleanup, render, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HomeDetailView } from '../../HomeDetailView';
import { ingestHomeServingPush, resetHomeServing, setDeviceServing } from '@/server/home-serving';
import type { HomeKitHome } from '@/lib/graphql/types';
import type { HomePageId } from '@/lib/home-settings-sections';

const state = vi.hoisted(() => ({
  request: vi.fn(), refetch: vi.fn(), quality: 'good',
  homes: [] as unknown[], mqtt: { serving: false, brokerConnected: true },
}));
vi.mock('@/server/connection', () => ({ serverConnection: { request: state.request } }));
vi.mock('@/hooks/useHomeKitData', () => ({ useHomes: () => ({ data: state.homes, refetch: state.refetch }) }));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ quality: state.quality }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { accountType: 'cloud' } }) }));
vi.mock('@/hooks/useLocalMode', () => ({ useLocalMode: () => ({ active: true, reason: 'manual', identityState: 'mapped' }) }));
vi.mock('@/lib/config', () => ({ isCommunity: false, config: { apiBase: 'https://api.test', graphqlUrl: 'https://api.test/' } }));
vi.mock('@/lib/browser-logger', () => ({ browserLogger: { logInfo: vi.fn() } }));
vi.mock('@apollo/client/react', () => ({
  useQuery: () => ({ data: { homeCamerasEnabled: true, homeMqttEnabled: true,
    homeMqttStatus: state.mqtt, homeMqttBrokers: [] }, refetch: state.refetch }),
  useMutation: () => [vi.fn(), { loading: false }],
}));
const home = { id: 'HOME-A', name: 'Test Home', relayConnected: false } as HomeKitHome;
function fact(status: string, by = 'mini') {
  ingestHomeServingPush({ homeId: home.id, serving: { state: status,
    by: status === 'served' ? by : null, kind: status === 'served' ? 'cloud' : null,
    graceEndsAt: status === 'waiting' ? new Date(Date.now() + 180_000).toISOString() : null } });
}
// A home's settings are a few pages, one showing at a time: its Overview (which
// has its own connection line), then a page per feature. Each test opens the
// page of the feature it is about, and its assertions are scoped to that
// feature's section.
function show(pages: HomePageId[], asked: HomePageId, cloudManaged = true) {
  return render(
    <HomeDetailView
      home={home}
      sections={pages.filter((p): p is 'cameras' | 'mqtt' => p === 'cameras' || p === 'mqtt')}
      pages={pages}
      page={asked}
      onOpenPage={vi.fn()}
      cloudManaged={cloudManaged}
    />,
  );
}
function page(section: 'cameras' | 'mqtt', cloudManaged = true) {
  const { container } = show(['overview', section], section, cloudManaged);
  return within(container.querySelector(`[data-home-section="${section}"]`) as HTMLElement);
}
const sectionsShown = (container: HTMLElement) =>
  [...container.querySelectorAll('[data-home-section]')].map(el => el.getAttribute('data-home-section'));
beforeEach(() => {
  resetHomeServing(); state.homes = []; state.quality = 'good';
  state.mqtt = { serving: false, brokerConnected: true };
  state.request.mockReset().mockResolvedValue({ supported: true, engineWindow: true, captureAvailable: true });
});
afterEach(cleanup);

it('does not treat Local Mode as evidence that the cloud MQTT path is available', () => {
  setDeviceServing(() => ({ active: true }));
  fact('waiting');
  const screen = page('mqtt');
  expect(screen.getByText('Waiting for backup')).toBeTruthy();
  expect(screen.queryByText('Local Mode')).toBeNull();
  expect(screen.queryByText('Awaiting relay')).toBeNull();
});

it('drops stale MQTT Active when the cloud route becomes unavailable', () => {
  fact('served'); state.mqtt = { serving: true, brokerConnected: true };
  const screen = page('mqtt');
  expect(screen.getByText('Active')).toBeTruthy();
  act(() => fact('waiting'));
  expect(screen.queryByText('Active')).toBeNull();
  expect(screen.getByText('Waiting for backup')).toBeTruthy();
});

it('is one Cameras switch on a cloud-managed home', () => {
  const screen = page('cameras', true);
  const toggle = screen.getByRole('switch', { name: 'Cameras' }) as HTMLButtonElement;
  expect(toggle.getAttribute('aria-checked')).toBe('true');
  expect(toggle.disabled).toBe(false);
  expect(state.request).not.toHaveBeenCalled();
});

it('says Cameras works on Homecast Cloud on any other home, with no switch that cannot be turned on', () => {
  const screen = page('cameras', false);
  expect(screen.queryByRole('switch', { name: 'Cameras' })).toBeNull();
  expect(screen.getByText('Homecast Cloud only')).toBeTruthy();
});

it('shows the feature that was asked for and no other: a home is pages, not one page of everything', () => {
  const mqtt = show(['overview', 'cameras', 'mqtt'], 'mqtt');
  expect(sectionsShown(mqtt.container)).toEqual(['mqtt']);
  expect(mqtt.container.querySelector('[data-home-page]')?.getAttribute('data-home-page')).toBe('mqtt');
  cleanup();
  const cameras = show(['overview', 'cameras', 'mqtt'], 'cameras');
  expect(sectionsShown(cameras.container)).toEqual(['cameras']);
  expect(cameras.container.querySelector('[data-home-page]')?.getAttribute('data-home-page')).toBe('cameras');
});

it('falls back to the Overview for a feature this home does not have, rather than a page with nothing on it', () => {
  // Asked for MQTT (a search result is about "a home", not this one), on a
  // home whose pages do not include it.
  const { container } = show(['overview', 'cameras'], 'mqtt');
  expect(sectionsShown(container)).toEqual([]);
  expect(container.querySelector('[data-home-page]')?.getAttribute('data-home-page')).toBe('overview');
  expect(within(container).getByRole('heading', { level: 2, name: 'Test Home' })).toBeTruthy();
});
