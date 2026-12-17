/**
 * The seam between Homecast and the tile engine: what a tile reads from
 * outside the home.
 *
 * A program names addresses (`export const sources`). It never fetches them:
 * inside the engine there is no network. Nor does this device fetch them, or
 * every phone showing a tile would call the same address and a page could be
 * made to call anything on the network it is on. The server fetches each
 * address, keeps the answer a while and hands the same one to everyone, and it
 * is the server that refuses an address it should not call.
 *
 * Whatever happens, a program is handed one of two things for each source:
 * the data, or why there is none.
 */
import type { TileManifest, TileSourceData } from '@/tile-engine';

/** An address is asked for again no sooner than this, whatever a program says. */
export const SOONEST_MS = 5 * 60_000;
/** And no later than this, so a tile is never a day behind without saying so. */
export const LATEST_MS = 24 * 60 * 60_000;
/** A picture is not held up longer than this for an address that is slow to answer. */
const WAIT_MS = 4000;
/** After the server says it cannot do this at all, it is not asked again for a while. */
const NOT_HERE_MS = 10 * 60_000;

const TILE_SOURCES = `
  query TileSources($homeId: String!, $sources: [TileSourceInput!]!) {
    tileSources(homeId: $homeId, sources: $sources) { name ok body contentType fetchedAt error }
  }
`;

interface Fetched { name: string; ok: boolean; body?: string | null; contentType?: string | null; fetchedAt?: string | null; error?: string | null }
type Ask = (homeId: string, sources: { name: string; address: string; everySeconds: number }[]) => Promise<Fetched[]>;

// The app's way of asking the server is loaded only when a tile names an
// address: most tiles name none, and drawing one should not wait on it.
const askServer: Ask = async (homeId, sources) => {
  const [{ gql }, { apolloClient }, { isCommunity }] = await Promise.all([import('@apollo/client'), import('@/lib/apollo'), import('@/lib/config')]);
  // Community has no server to fetch for it.
  if (isCommunity) throw new Error('No server to fetch for a tile here');
  const result = await apolloClient.query<{ tileSources: Fetched[] }>({ query: gql(TILE_SOURCES), variables: { homeId, sources }, fetchPolicy: 'no-cache' });
  return result.data?.tileSources ?? [];
};

/** How often a program asked for an address, as milliseconds, held between the soonest and the latest. */
export function everyMs(every: string | undefined): number {
  const said = /^\s*(\d+(?:\.\d+)?)\s*(s|sec|second|seconds|m|min|minute|minutes|h|hr|hour|hours|d|day|days)\s*$/i.exec(every ?? '');
  if (!said) return SOONEST_MS;
  const unit = said[2].toLowerCase();
  const each = unit.startsWith('s') ? 1000 : unit.startsWith('m') ? 60_000 : unit.startsWith('h') ? 3_600_000 : 86_400_000;
  return Math.min(LATEST_MS, Math.max(SOONEST_MS, Number(said[1]) * each));
}

/** What the server sent, as a program is handed it: parsed where it is JSON, the text itself where it is not. */
export function asData(fetched: Fetched, now: number = Date.now()): TileSourceData {
  if (!fetched.ok || typeof fetched.body !== 'string') return { ok: false, reason: fetched.error || 'Could not be fetched' };
  const at = fetched.fetchedAt ? Date.parse(fetched.fetchedAt) : now;
  const text = fetched.body;
  const looksJson = /json/i.test(fetched.contentType ?? '') || /^\s*[[{]/.test(text);
  if (looksJson) {
    try {
      return { ok: true, data: JSON.parse(text), at: Number.isFinite(at) ? at : now };
    } catch {
      // Said to be JSON and is not: the program is handed the text, which is what there is.
    }
  }
  return { ok: true, data: text, at: Number.isFinite(at) ? at : now };
}

interface Held { data: TileSourceData; checked: number; retryAt?: number }
const held = new Map<string, Held>();
const asking = new Map<string, Promise<void>>();
let session = 0;

function remember(key: string, value: Held) {
  held.delete(key);
  held.set(key, value);
  if (held.size > 256) held.delete(held.keys().next().value!);
}

const NOT_HERE: TileSourceData = { ok: false, reason: 'Not available here' };
/** What a program is told about an address that has been asked for and not answered yet. */
export const STILL_FETCHING = 'Still fetching';
const STILL: TileSourceData = { ok: false, reason: STILL_FETCHING };

/**
 * What to hand a program for the addresses it names. Never throws and never
 * waits long: an address still being fetched is handed over as "still
 * fetching", and is there the next time the tile is drawn.
 */
export async function sourcesFor(
  homeId: string | undefined, manifest: TileManifest | null, ask: Ask = askServer, now: () => number = Date.now,
): Promise<Record<string, TileSourceData>> {
  const wanted = Object.entries(manifest?.sources ?? {});
  if (wanted.length === 0) return {};
  const out: Record<string, TileSourceData> = {};
  // A tile with no home has nobody to fetch for.
  const current = session;
  if (!homeId) {
    for (const [name] of wanted) out[name] = NOT_HERE;
    return out;
  }
  const key = (address: string) => `${homeId.toUpperCase()}|${address}`;
  const due = wanted.filter(([, source]) => {
    const has = held.get(key(source.address));
    if (asking.has(key(source.address))) return false;
    if (!has) return true;
    const age = now() - has.checked;
    if (age < 0) return true;
    if (has.retryAt) return now() >= has.retryAt;
    return age >= (has.data.ok ? everyMs(source.every) : SOONEST_MS);
  });
  if (due.length > 0) {
    const names = due.map(([name, source]) => ({ name, address: source.address, everySeconds: Math.round(everyMs(source.every) / 1000) }));
    const going = ask(homeId, names).then((answers) => {
      if (session !== current) return;
      for (const [name, source] of due) {
        const answer = answers.find((entry) => entry.name === name);
        const data = answer ? asData(answer, now()) : { ok: false as const, reason: 'Could not be fetched' };
        // A failure is asked for again sooner than a success, but not at once.
        // An hourly reader must not extend the cache life of a five-minute reader.
        const checked = data.ok ? Math.min(now(), data.at) : now();
        remember(key(source.address), { data, checked });
      }
    }).catch(() => {
      // The server does not know the question (an older one), or cannot be reached.
      if (session !== current) return;
      for (const [, source] of due) {
        remember(key(source.address), { data: NOT_HERE, checked: now(), retryAt: now() + NOT_HERE_MS });
      }
    }).finally(() => {
      if (session === current) for (const [, source] of due) asking.delete(key(source.address));
    });
    for (const [, source] of due) asking.set(key(source.address), going);
  }
  const pending = wanted.map(([, source]) => asking.get(key(source.address))).filter((p): p is Promise<void> => !!p);
  if (pending.length > 0) await Promise.race([Promise.all(pending), new Promise((resolve) => setTimeout(resolve, WAIT_MS))]);
  for (const [name, source] of wanted) {
    const has = held.get(key(source.address));
    if (session !== current) out[name] = NOT_HERE;
    else if (asking.has(key(source.address))) out[name] = STILL;
    else if (has?.data.ok && now() - has.checked >= everyMs(source.every)) {
      out[name] = { ok: false, reason: 'Reading is out of date' };
    } else out[name] = has?.data ?? STILL;
  }
  return out;
}

/** Invalidate in-flight requests too when changing account. */
export function forgetSources(): void {
  held.clear();
  asking.clear();
  session++;
}
