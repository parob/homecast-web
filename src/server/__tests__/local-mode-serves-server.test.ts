// @vitest-environment jsdom
//
// Which homes this device tells the server it is serving itself.
//
// Agent, on a phone with no relay behind it, is answered by the phone
// (local-serving.ts). The phone must name exactly the homes Local Mode is
// engaged for and no other: a home whose relay is serving it is the relay's.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../hooks/useHomeKitData', () => ({ revalidateHomeKitCache: vi.fn() }));

const runtime = vi.hoisted(() => ({ socket: 'connected', relayCapable: false, liveIds: ['LIVE-A', 'LIVE-B', 'LIVE-C'] }));
vi.mock('../../native/homekit-bridge', () => ({
  HomeKit: {
    getStatus: async () => ({ authorized: true, homeCount: 3 }),
    isAvailable: () => true,
    startObserving: async () => ({ observing: true }),
    stopObserving: async () => ({}),
    resetObservationTimeout: async () => ({}),
  },
  isLocalCapable: () => true,
  isRelayCapable: () => runtime.relayCapable,
  withCallReason: (_reason: string, fn: () => unknown) => fn(),
}));
vi.mock('../../relay/local-handler', () => ({
  executeHomeKitAction: async () => ({ homes: runtime.liveIds.map(id => ({ id, name: `Home ${id.slice(-1)}` })) }),
}));
vi.mock('../../automation/service-group-resolver', () => ({
  HomeKitServiceGroupResolver: class { start() {} stop() {} },
}));
vi.mock('../../relay/relay-write', () => ({
  setRelayWritePublisher: vi.fn(), getRelayWritePublisher: () => ({}),
}));
vi.mock('../../lib/browser-logger', () => ({ browserLogger: { logInfo: vi.fn() } }));
vi.mock('../connection', () => ({
  serverConnection: { getState: () => ({ connectionState: runtime.socket }), emitBroadcast: vi.fn() },
  communityRequest: vi.fn(async () => ({})),
  clearCommunityCache: vi.fn(), setLocalModeRouter: vi.fn(),
}));
vi.mock('../local-identity', () => ({
  localIdentity: {
    loadLast() {}, hasUser: () => false,
    counts: () => ({ matched: 3, reported: 3 }), sync: async () => null,
    stableToLive: () => new Map([['HC-A', 'LIVE-A'], ['HC-B', 'LIVE-B'], ['HC-C', 'LIVE-C']]),
    toStable: (id: string) => id.toUpperCase().replace('LIVE-', 'HC-'),
    toLivePayload: (p: unknown) => p, toStablePayload: (p: unknown) => p,
  },
}));

async function setup() {
  const serving = await import('../home-serving');
  serving.setThisDevice('this-phone');
  const setHome = (id: string, state: 'served' | 'offline') => {
    serving.ingestHomeServingPush({ homeId: id, serving: {
      state, by: state === 'served' ? 'managed-mini' : null, kind: state === 'served' ? 'cloud' : null,
      since: null, graceEndsAt: null,
    } });
  };
  for (const id of ['HC-A', 'HC-B', 'HC-C']) setHome(id, 'served');
  const { controller } = await import('../local-mode-controller');
  const { answersServer, servedHomes } = await import('../local-serving');
  controller.start();
  await vi.advanceTimersByTimeAsync(1_000);
  return { controller, setHome, answersServer, servedHomes };
}

describe('the homes this device says it serves itself', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    runtime.socket = 'connected';
    runtime.relayCapable = false;
    runtime.liveIds = ['LIVE-A', 'LIVE-B', 'LIVE-C'];
    localStorage.setItem('homecast-homekit-cache', JSON.stringify({ homes: {
      data: ['HC-A', 'HC-B', 'HC-C'].map(id => ({ id, isCloudManaged: true })),
    } }));
  });
  afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); localStorage.clear(); vi.resetModules(); });

  it('are none while every home has its relay', async () => {
    const { servedHomes, answersServer } = await setup();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(servedHomes()).toEqual([]);
    expect(answersServer('accessories.list', { homeId: 'LIVE-A' })).toBe(false);
  });

  it('are only the ones whose relay is gone, in this device\'s own ids, with the stable id beside', async () => {
    const { setHome, servedHomes, answersServer } = await setup();
    setHome('HC-A', 'offline');
    await vi.advanceTimersByTimeAsync(10_000);

    expect(servedHomes()).toEqual([{ id: 'LIVE-A', name: 'Home A', stableId: 'HC-A' }]);
    expect(answersServer('accessories.list', { homeId: 'LIVE-A' })).toBe(true);
    expect(answersServer('state.set', { homeId: 'live-a' })).toBe(true);
    // Its neighbours are still their relay's.
    expect(answersServer('accessories.list', { homeId: 'LIVE-B' })).toBe(false);
  });

  it('stop being its own once the relay is back', async () => {
    const { setHome, servedHomes } = await setup();
    setHome('HC-A', 'offline');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(servedHomes()).toHaveLength(1);
    setHome('HC-A', 'served');
    await vi.advanceTimersByTimeAsync(40_000);
    expect(servedHomes()).toEqual([]);
  });

  it('are every home it has, when the account has never had a relay', async () => {
    localStorage.setItem('homecast-homekit-cache', JSON.stringify({ homes: { data: [] } }));
    const { servedHomes } = await setup();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(servedHomes().map((home) => home.id)).toEqual(['LIVE-A', 'LIVE-B', 'LIVE-C']);
  });
});
