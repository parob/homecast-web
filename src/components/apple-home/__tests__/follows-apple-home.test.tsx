// @vitest-environment jsdom
//
// The server follows Apple Home: a thing moved or renamed in the Home app is
// moved or renamed in Homecast, and the server says only that something
// changed. An open app reads its tiles and virtual accessories again, and the
// home's accessories too when a virtual accessory is somewhere else or called
// something else, because the dashboard takes those from there.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';

const rows = vi.hoisted(() => ({
  accessories: [] as Array<{ entityId: string; dataJson: string }>,
  next: [] as Array<{ entityId: string; dataJson: string }>,
  refetchedTiles: 0,
}));
const invalidated = vi.hoisted(() => ({ homeKit: vi.fn(), community: vi.fn() }));

vi.mock('@apollo/client/react', () => ({
  useQuery: (document: unknown) => (document === 'TILES'
    ? { data: { tiles: [] }, refetch: async () => { rows.refetchedTiles += 1; return { data: { tiles: [] } }; } }
    : { data: { virtualAccessories: rows.accessories }, refetch: async () => ({ data: { virtualAccessories: rows.next } }) }),
  useMutation: () => [vi.fn()],
}));
vi.mock('@/lib/graphql/queries', () => ({ GET_APPLE_HOME: 'APPLE_HOME', TILES: 'TILES', VIRTUAL_ACCESSORIES: 'VIRTUAL_ACCESSORIES' }));
vi.mock('@/lib/graphql/mutations', () => ({ BEGIN_APPLE_HOME: 1, DELETE_TILE: 2, REMOVE_APPLE_HOME: 3, SAVE_TILE: 4, SAVE_VIRTUAL_ACCESSORY: 5 }));
vi.mock('@/server/websocket', () => ({ APPLE_HOME_UPDATE_EVENT: 'homecast:apple-home-update' }));
vi.mock('@/hooks/useHomeKitData', () => ({ invalidateHomeKitCache: invalidated.homeKit }));
vi.mock('@/server/connection', () => ({ invalidateCommunityAccessories: invalidated.community }));
vi.mock('@/native/homekit-bridge', () => ({ HomeKit: {}, isLocalCapable: () => false, isRelayCapable: () => false }));

import { useAppleHomeThings } from '../useAppleHome';

const row = (name: string, roomId: string) => ({
  entityId: 'va-1', dataJson: JSON.stringify({ id: 'va-1', name, type: 'input_boolean', homeId: 'HOME', roomId, appleHome: true }),
});

async function told() {
  await act(async () => {
    window.dispatchEvent(new CustomEvent('homecast:apple-home-update'));
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  rows.accessories = [row('Test', 'ROOM-KITCHEN')];
  rows.next = rows.accessories;
  rows.refetchedTiles = 0;
  invalidated.homeKit.mockClear();
  invalidated.community.mockClear();
});
afterEach(cleanup);

describe('when the server says Apple Home changed', () => {
  it('reads the tiles again', async () => {
    renderHook(() => useAppleHomeThings('HOME'));
    await told();
    expect(rows.refetchedTiles).toBe(1);
  });

  it('reads the home\'s accessories again when a virtual accessory was moved in the Home app', async () => {
    renderHook(() => useAppleHomeThings('HOME'));
    rows.next = [row('Test', 'ROOM-BEDROOM')];
    await told();
    expect(invalidated.homeKit).toHaveBeenCalledWith('accessories', { prefix: true });
    expect(invalidated.community).toHaveBeenCalledTimes(1);
  });

  it('and when it was renamed there', async () => {
    renderHook(() => useAppleHomeThings('HOME'));
    rows.next = [row('Guests', 'ROOM-KITCHEN')];
    await told();
    expect(invalidated.homeKit).toHaveBeenCalledTimes(1);
  });

  it('leaves them alone when nothing moved: the same message says the hub came or went', async () => {
    renderHook(() => useAppleHomeThings('HOME'));
    await told();
    expect(invalidated.homeKit).not.toHaveBeenCalled();
    expect(invalidated.community).not.toHaveBeenCalled();
  });

  it('does nothing where Apple Home is not offered', async () => {
    renderHook(() => useAppleHomeThings('HOME', { skip: true }));
    rows.next = [row('Guests', 'ROOM-BEDROOM')];
    await told();
    expect(rows.refetchedTiles).toBe(0);
    expect(invalidated.homeKit).not.toHaveBeenCalled();
  });
});
