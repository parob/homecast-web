// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, renderHook } from '@testing-library/react';
import { useTileWriter } from '../useAppleHome';

const mocks = vi.hoisted(() => ({ save: vi.fn(), info: vi.fn() }));
vi.mock('@apollo/client/react', () => ({ useMutation: () => [mocks.save, { loading: false }] }));
vi.mock('sonner', () => ({ toast: { info: mocks.info } }));
vi.mock('@/lib/graphql/queries', () => ({ GET_APPLE_HOME: 1, TILES: 2, VIRTUAL_ACCESSORIES: 3 }));
vi.mock('@/lib/graphql/mutations', () => ({ SAVE_TILE: 4 }));
vi.mock('@/server/websocket', () => ({}));
vi.mock('@/hooks/useHomeKitData', () => ({}));
vi.mock('@/server/connection', () => ({}));
vi.mock('@/native/homekit-bridge', () => ({}));
const tile = { kind: 'parts' as const, name: 'Tea', homeId: 'HOME', parts: [{ type: 'clock' as const }] };

beforeEach(() => { mocks.save.mockReset().mockResolvedValue({}); mocks.info.mockClear(); });
afterEach(cleanup);

it('reports a confirmed change separately from a failed refresh', async () => {
  const refetch = vi.fn().mockRejectedValue(new Error('offline'));
  const { result } = renderHook(() => useTileWriter('HOME', refetch));
  expect(await result.current.writeTile(tile)).toBeNull();
  expect(mocks.save).toHaveBeenCalledTimes(1);
  expect(mocks.info).toHaveBeenCalledOnce();
});

it('retains one ID across a lost response but allocates another after a successful refresh', async () => {
  mocks.save.mockRejectedValueOnce(new Error('timeout'));
  const { result } = renderHook(() => useTileWriter('HOME', vi.fn().mockResolvedValue({})));
  expect(await result.current.writeTile(tile)).toBe('timeout');
  await result.current.writeTile(tile);
  await result.current.writeTile(tile);
  const ids = mocks.save.mock.calls.map(([{ variables }]) => variables.tileId);
  expect(ids[0]).toBeTruthy();
  expect(ids[1]).toBe(ids[0]);
  expect(ids[2]).not.toBe(ids[0]);
  expect(mocks.save.mock.calls[0][0].variables.expectedUpdatedAt).toBe('new');
});

it('sends the original version outside the stored JSON and surfaces conflicts', async () => {
  const refetch = vi.fn();
  mocks.save.mockRejectedValueOnce(new Error('conflict'));
  const { result } = renderHook(() => useTileWriter('HOME', refetch));
  expect(await result.current.writeTile({ ...tile, id: 'ID', updatedAt: 'v1' })).toBe('conflict');
  expect(mocks.save.mock.calls[0][0].variables).toEqual({
    tileId: 'ID', homeId: 'HOME', expectedUpdatedAt: 'v1', data: JSON.stringify({ ...tile, id: 'ID' }),
  });
  expect(refetch).not.toHaveBeenCalled();
});

it('reuses a pending ID after a reload, scopes by home and never persists the tile text', async () => {
  const { webcrypto } = await import('node:crypto');
  const { reserveTile, forgetTileRetries } = await import('@/lib/apple-home/tile-retry');
  vi.stubGlobal('crypto', webcrypto);
  try {
    const first = await reserveTile('HOME', 'private text');
    expect(sessionStorage.length).toBeGreaterThan(0);
    expect(JSON.stringify(sessionStorage)).not.toContain('private text');
    expect((await reserveTile('HOME', 'private text')).id).toBe(first.id);
    expect((await reserveTile('OTHER', 'private text')).id).not.toBe(first.id);
    first.confirm();
    expect((await reserveTile('HOME', 'private text')).id).not.toBe(first.id);
    forgetTileRetries();
    expect(sessionStorage.getItem('hc.tile-retry.v1')).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});
