// The one way recorded history is fetched.
//
// Home Analytics asks for it from a hook (useMultiSeriesHistory), which shows
// progress and can be abandoned. A tile that draws a graph asks for it with no
// React at all, on the relay as well as in the app. Both come through here, so
// there is one query, one fallback for old servers, one per-series cache
// (seriesCache) and one place that collapses identical requests.

import type { ApolloClient } from '@apollo/client';
import { GET_HISTORY, GET_PUBLIC_ENTITY_HISTORY } from '@/lib/graphql/queries';
import type { HistorySeriesData, HistorySeriesRefInput } from '@/lib/graphql/types';
import { getCachedSeries, inflight, seriesCacheGeneration, seriesCacheKey, setCachedSeries } from './seriesCache';

/** The wire takes at most this many series in one query. */
export const HISTORY_CHUNK = 60;
/** How many queries are outstanding at once: bounds memory, and leaves connections for controls. */
export const HISTORY_WORKERS = 3;

/** A share link's credential. A share reads through the public documents, and never spans homes. */
export interface HistoryShare {
  shareHash: string;
  passcode?: string | null;
}

/**
 * Where an answer is kept in the per-series cache: the home, or the share. A
 * share re-verifies its scope on every call and must never read an entry a
 * signed-in view put there.
 */
export function historyNamespace(homeId: string, share?: HistoryShare | null): string {
  return share ? JSON.stringify(['share', share.shareHash, share.passcode ?? null]) : homeId;
}

/**
 * One query's worth of series (at most `HISTORY_CHUNK`), each answer kept in
 * the per-series cache under what was asked for. Two callers asking for the
 * same chunk at once share one request.
 */
export function fetchHistoryChunk(
  client: Pick<ApolloClient, 'query'>,
  where: { homeId: string; share?: HistoryShare | null },
  refs: HistorySeriesRefInput[],
  fromTs: number,
  toTs: number,
  maxPoints: number,
  gen: number = seriesCacheGeneration(),
): Promise<HistorySeriesData[]> {
  const share = where.share ?? null;
  const dedupeKey = [
    share ? JSON.stringify([share.shareHash, share.passcode]) : where.homeId,
    gen, fromTs, toTs, maxPoints,
    refs.map(r => `${r.accessoryId}|${r.characteristicType}`).join(','),
  ].join('#');
  const fetchChunk = (chunkRefs: HistorySeriesRefInput[]) => client.query<{
    history?: HistorySeriesData[];
    publicEntityHistory?: HistorySeriesData[];
  }>({
    query: share ? GET_PUBLIC_ENTITY_HISTORY : GET_HISTORY,
    variables: share
      ? {
          shareHash: share.shareHash, passcode: share.passcode ?? null,
          series: chunkRefs, fromTs, toTs, maxPoints,
        }
      : { homeId: where.homeId, series: chunkRefs, fromTs, toTs, maxPoints },
    // The per-series cache owns reuse. Apollo normalising every point
    // adds work and retains a second copy of these large payloads.
    fetchPolicy: 'no-cache',
  });
  return inflight(dedupeKey, async () => {
    let series: HistorySeriesData[];
    try {
      const result = await fetchChunk(refs);
      series = result.data?.publicEntityHistory ?? result.data?.history ?? [];
    } catch (error) {
      // Old cloud servers and bundled Community relays still cap at
      // six. A rolling deployment must keep their charts working.
      if (refs.length <= 6 || !(error instanceof Error)
        || !error.message.includes('history queries take 1-6 series')) throw error;
      series = [];
      for (let i = 0; i < refs.length; i += 6) {
        const result = await fetchChunk(refs.slice(i, i + 6));
        series.push(...(result.data?.publicEntityHistory ?? result.data?.history ?? []));
      }
    }
    for (const s of series) {
      // Keyed by what was ASKED for, so the next view asking the same
      // question finds it — the answer carries its own ids, which a
      // caller has no way to guess in advance.
      setCachedSeries(
        seriesCacheKey(historyNamespace(where.homeId, share), s.accessoryId, s.characteristicType, fromTs, toTs, maxPoints),
        s,
        gen,
      );
    }
    return series;
  });
}

/**
 * Every series asked for, for one home: what the per-series cache already
 * holds, and the rest fetched in chunks, a few at a time. In the order asked;
 * a series the server has nothing to say about is left out.
 */
export async function fetchHistory(
  client: Pick<ApolloClient, 'query'>,
  homeId: string,
  refs: HistorySeriesRefInput[],
  fromTs: number,
  toTs: number,
  maxPoints: number,
): Promise<HistorySeriesData[]> {
  const gen = seriesCacheGeneration();
  const keyOf = (accessoryId: string, characteristicType: string) => `${accessoryId.toUpperCase()}|${characteristicType}`;
  const held = new Map<string, HistorySeriesData>();
  const misses: HistorySeriesRefInput[] = [];
  for (const ref of refs) {
    const hit = getCachedSeries(seriesCacheKey(homeId, ref.accessoryId, ref.characteristicType, fromTs, toTs, maxPoints));
    if (hit) held.set(keyOf(ref.accessoryId, ref.characteristicType), hit);
    else misses.push({ accessoryId: ref.accessoryId, characteristicType: ref.characteristicType });
  }

  const chunks: HistorySeriesRefInput[][] = [];
  for (let i = 0; i < misses.length; i += HISTORY_CHUNK) chunks.push(misses.slice(i, i + HISTORY_CHUNK));
  let next = 0;
  const worker = async () => {
    for (;;) {
      const chunk = chunks[next++];
      if (!chunk) return;
      for (const s of await fetchHistoryChunk(client, { homeId }, chunk, fromTs, toTs, maxPoints, gen)) {
        held.set(keyOf(s.accessoryId, s.characteristicType), s);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(HISTORY_WORKERS, chunks.length) }, worker));

  return refs.flatMap((ref) => held.get(keyOf(ref.accessoryId, ref.characteristicType)) ?? []);
}
