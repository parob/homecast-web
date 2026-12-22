// @vitest-environment jsdom
// How often the dashboard asks the relay for virtual accessory values.

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  request: vi.fn(async () => ({ states: { V1: 1 }, timers: {} })),
  listeners: new Set<(m: unknown) => void>(),
  rows: [] as { entityId: string; dataJson: string; updatedAt: string }[],
}));
vi.mock('@/server/connection', () => ({
  serverConnection: {
    request: h.request,
    subscribeToBroadcasts: (l: (m: unknown) => void) => { h.listeners.add(l); return () => h.listeners.delete(l); },
  },
  invalidateCommunityAccessories: vi.fn(),
}));
vi.mock('@/contexts/WebSocketContext', () => ({ useWebSocket: () => ({ isConnected: true }) }));
vi.mock('@/hooks/useHomeKitData', () => ({ invalidateHomeKitCache: vi.fn() }));
vi.mock('@apollo/client/react', () => {
  let held: { rows: unknown; data: unknown } | null = null;
  return {
    useQuery: () => {
      if (held?.rows !== h.rows) held = { rows: h.rows, data: { virtualAccessories: h.rows } };
      return { data: held!.data, refetch: vi.fn() };
    },
    useMutation: () => [vi.fn()],
  };
});

import { useVirtualAccessories } from '../useVirtualAccessories';

const helper = (id: string, type: string) => ({ entityId: id, updatedAt: '', dataJson: JSON.stringify({ id, type, name: id }) });
let hidden = false;
const setHidden = (value: boolean) => act(async () => {
  hidden = value;
  document.dispatchEvent(new Event('visibilitychange'));
});
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const start = async (type: string) => {
  h.rows = [helper('V1', type)];
  const hook = renderHook(() => useVirtualAccessories('home'));
  await pass(0);
  h.request.mockClear();
  return hook;
};

beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('asking the relay for virtual accessory values', () => {
  it('is a slow fallback without a timer, and as often as before with one', async () => {
    const slow = await start('input_number');
    await pass(59_000);
    expect(h.request).not.toHaveBeenCalled();
    await pass(1_000);
    expect(h.request).toHaveBeenCalledTimes(1);
    slow.unmount();

    await start('timer');
    await pass(30_000);
    expect(h.request).toHaveBeenCalledTimes(3);
  });

  it('stops while hidden and asks at once on return', async () => {
    await start('timer');
    await setHidden(true);
    await pass(300_000);
    expect(h.request).not.toHaveBeenCalled();
    await setHidden(false);
    expect(h.request).toHaveBeenCalledTimes(1);
    await pass(10_000);
    expect(h.request).toHaveBeenCalledTimes(2);
  });

  it('takes a broadcast value without asking', async () => {
    const { result } = await start('input_number');
    await act(async () => { for (const l of h.listeners) l({ type: 'characteristic_update', accessoryId: 'v1', characteristicType: 'virtual_number', value: 42 }); });
    expect(result.current.states.V1).toBe(42);
    expect(h.request).not.toHaveBeenCalled();
  });

  it('asks when a timer is started or stopped, for when it ends', async () => {
    await start('timer');
    await act(async () => { for (const l of h.listeners) l({ type: 'characteristic_update', accessoryId: 'V1', characteristicType: 'virtual_timer', value: 'active' }); });
    expect(h.request).toHaveBeenCalledTimes(1);
  });
});
