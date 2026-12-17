// Recorded history, fetched with no React: what a tile's graph is read
// through. The hook Home Analytics uses goes through the same chunk fetch
// (useMultiSeriesHistory.cache.test.tsx holds that side).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistorySeriesData, HistorySeriesRefInput } from '@/lib/graphql/types';
import { fetchHistory } from '../fetch';
import { __resetSeriesCacheForTests, clearSeriesCache } from '../seriesCache';

const TYPE = 'current_temperature';
const refs = (ids: string[]): HistorySeriesRefInput[] => ids.map((accessoryId) => ({ accessoryId, characteristicType: TYPE }));
const series = (accessoryId: string): HistorySeriesData => ({
  accessoryId, characteristicType: TYPE, kind: 'numeric', unit: '°', resolution: 'raw', prevValue: 20, points: [], states: [], stateBuckets: [],
});

type Asked = { variables: { homeId: string; series: HistorySeriesRefInput[]; fromTs: number; toTs: number; maxPoints: number } };
const query = vi.fn(async ({ variables }: Asked) => ({ data: { history: variables.series.map((ref) => series(ref.accessoryId)) } }));
const client = { query } as unknown as Parameters<typeof fetchHistory>[0];
const asked = () => query.mock.calls.map(([options]) => options.variables.series.map((ref) => ref.accessoryId));

beforeEach(() => {
  __resetSeriesCacheForTests();
  query.mockClear();
});

describe('history fetched for something that is not a screen', () => {
  it('asks for every series in one query, and answers in the order asked', async () => {
    const got = await fetchHistory(client, 'HOME-1', refs(['a', 'b', 'c']), 0, 1000, 96);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0].variables).toEqual({ homeId: 'HOME-1', series: refs(['a', 'b', 'c']), fromTs: 0, toTs: 1000, maxPoints: 96 });
    expect(got.map((s) => s.accessoryId)).toEqual(['a', 'b', 'c']);
  });

  it('asks in sixties, however many are wanted', async () => {
    const ids = Array.from({ length: 130 }, (_, i) => `acc-${i}`);
    const got = await fetchHistory(client, 'HOME-1', refs(ids), 0, 1000, 96);
    expect(asked().map((chunk) => chunk.length).sort((a, b) => b - a)).toEqual([60, 60, 10]);
    expect(got.map((s) => s.accessoryId)).toEqual(ids);
  });

  it('asks only for what is not already held, for the same home and window', async () => {
    await fetchHistory(client, 'HOME-1', refs(['a', 'b']), 0, 1000, 96);
    await fetchHistory(client, 'HOME-1', refs(['a', 'b', 'c']), 0, 1000, 96);
    expect(asked()).toEqual([['a', 'b'], ['c']]);
    // The same series again costs nothing; another home, another window or a refresh is asked for.
    await fetchHistory(client, 'HOME-1', refs(['A', 'c']), 0, 1000, 96);
    expect(query).toHaveBeenCalledTimes(2);
    await fetchHistory(client, 'HOME-2', refs(['a']), 0, 1000, 96);
    await fetchHistory(client, 'HOME-1', refs(['a']), 0, 2000, 96);
    clearSeriesCache();
    await fetchHistory(client, 'HOME-1', refs(['a']), 0, 1000, 96);
    expect(query).toHaveBeenCalledTimes(5);
  });

  it('shares one request between two callers asking at once', async () => {
    await Promise.all([fetchHistory(client, 'HOME-1', refs(['a']), 0, 1000, 96), fetchHistory(client, 'HOME-1', refs(['a']), 0, 1000, 96)]);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('leaves out a series the server has nothing to say about', async () => {
    query.mockImplementationOnce(async ({ variables }: Asked) => ({ data: { history: variables.series.slice(1).map((ref) => series(ref.accessoryId)) } }));
    expect((await fetchHistory(client, 'HOME-1', refs(['a', 'b']), 0, 1000, 96)).map((s) => s.accessoryId)).toEqual(['b']);
  });

  it('asks an older server in sixes', async () => {
    query.mockImplementationOnce(async () => { throw new Error('history queries take 1-6 series'); });
    const ids = Array.from({ length: 8 }, (_, i) => `acc-${i}`);
    const got = await fetchHistory(client, 'HOME-1', refs(ids), 0, 1000, 96);
    expect(asked().map((chunk) => chunk.length)).toEqual([8, 6, 2]);
    expect(got).toHaveLength(8);
  });

  it('fails as the request failed, and holds nothing of it', async () => {
    query.mockImplementationOnce(async () => { throw new Error('Home not found or you don\'t have access.'); });
    await expect(fetchHistory(client, 'HOME-1', refs(['a']), 0, 1000, 96)).rejects.toThrow('Home not found');
    expect((await fetchHistory(client, 'HOME-1', refs(['a']), 0, 1000, 96))).toHaveLength(1);
  });
});
