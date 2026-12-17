// @vitest-environment jsdom
/**
 * The cache is the one door, and the account of moves in flight hears through it.
 *
 * A blind's tile, its open panel, a group tile and a scene's sheet all read
 * "is it on its way" from lib/transit, and none of them tell it anything. What
 * tells it is `updateAccessoryCharacteristicInCache`, the single place every
 * characteristic value passes — an optimistic write from this screen, a
 * scene's, a report from the relay. These cases pin that hook-up: break it and
 * every surface goes back to showing a blind that was told to close as simply
 * standing still.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

const PERSIST_KEY = 'homecast-homekit-cache';

// This environment's localStorage is a partial stub (no .clear), so install a
// real one rather than testing against a shape the browser doesn't have.
const store = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() { return store.size; },
  },
});

// The cache module pulls in the relay connection; none of it is exercised here.
vi.mock('../../server/connection', () => ({
  serverConnection: {
    request: vi.fn().mockResolvedValue({}),
    isConnected: () => false,
    shouldActivate: () => false,
  },
}));

const HOME = 'HOME-1';
const BLIND = 'BLIND-1';

const blind = (current: number, target: number, state = 2) => ({
  id: BLIND, name: 'Bedroom Blind', homeId: HOME, isReachable: true,
  services: [{
    id: 'wc', name: 'Blind', serviceType: 'window_covering',
    characteristics: [
      { id: 'cp', characteristicType: 'current_position', value: JSON.stringify(current), isReadable: true, isWritable: false },
      { id: 'tp', characteristicType: 'target_position', value: JSON.stringify(target), isReadable: true, isWritable: true },
      { id: 'ps', characteristicType: 'position_state', value: JSON.stringify(state), isReadable: true, isWritable: false },
    ],
  }],
});

/** A fresh cache holding one blind, and the registry module the cache feeds. */
async function withBlind(current: number, target: number) {
  localStorage.clear();
  localStorage.setItem(PERSIST_KEY, JSON.stringify({
    [`accessories:${HOME}`]: { data: [blind(current, target)], timestamp: Date.now() },
  }));
  vi.resetModules();
  const cache = await import('../useHomeKitData');
  // After the reset, so it is the same instance the cache module holds.
  const transit = await import('@/lib/transit');
  return { ...cache, ...transit };
}

describe('the cache telling the account of moves in flight', () => {
  beforeEach(() => { vi.useRealTimers(); });

  it('hears this screen\'s own write, measured from where the blind stood', async () => {
    const { updateAccessoryCharacteristicInCache, getTransit } = await withBlind(60, 60);
    // An optimistic write: isServerUpdate = false.
    updateAccessoryCharacteristicInCache(HOME, BLIND, 'target_position', 100, false);
    expect(getTransit(BLIND, 'target_position')).toMatchObject({ target: 100, from: 60, started: false });
  });

  it('hears a move somebody else asked for, as the relay reports it', async () => {
    const { updateAccessoryCharacteristicInCache, getTransit } = await withBlind(60, 60);
    updateAccessoryCharacteristicInCache(HOME, BLIND, 'target_position', 0, true);
    expect(getTransit(BLIND, 'target_position')).toMatchObject({ target: 0, from: 60 });
  });

  it('hears the blind start and arrive through the same door', async () => {
    const { updateAccessoryCharacteristicInCache, getTransit, getLastTransitEnd } = await withBlind(60, 60);
    updateAccessoryCharacteristicInCache(HOME, BLIND, 'target_position', 100, false);
    updateAccessoryCharacteristicInCache(HOME, BLIND, 'position_state', 1, true);
    expect(getTransit(BLIND, 'target_position')?.started).toBe(true);
    updateAccessoryCharacteristicInCache(HOME, BLIND, 'current_position', 80, true);
    expect(getTransit(BLIND, 'target_position')).not.toBeNull();
    updateAccessoryCharacteristicInCache(HOME, BLIND, 'current_position', 100, true);
    expect(getTransit(BLIND, 'target_position')).toBeNull();
    expect(getLastTransitEnd(BLIND, 'target_position')?.reason).toBe('arrived');
  });

  it('matches the accessory whatever the case of the ids it is given', async () => {
    const { updateAccessoryCharacteristicInCache, getTransit } = await withBlind(60, 60);
    updateAccessoryCharacteristicInCache(HOME.toLowerCase(), BLIND.toLowerCase(), 'target_position', 100, true);
    expect(getTransit(BLIND, 'target_position')).not.toBeNull();
  });

  it('does not follow a stale report that our own write is protecting against', async () => {
    const { updateAccessoryCharacteristicInCache, markPendingUpdate, getTransit } = await withBlind(60, 60);
    markPendingUpdate(BLIND, 'target_position', 100);
    updateAccessoryCharacteristicInCache(HOME, BLIND, 'target_position', 100, false);
    // The bridge still reporting the target it had before: ignored by the
    // cache, so it must not turn the move round either.
    updateAccessoryCharacteristicInCache(HOME, BLIND, 'target_position', 60, true);
    expect(getTransit(BLIND, 'target_position')).toMatchObject({ target: 100 });
  });
});
