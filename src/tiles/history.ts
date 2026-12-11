/**
 * The seam between Homecast and the tile engine: a home's recorded history.
 *
 * A tile's program says which stretches of history it wants drawn
 * (`export const history`). The engine only reads that; it never fetches.
 * This is where each stretch is worked out: which accessories it covers, what
 * they recorded (asked for through the same history layer Home Analytics
 * uses, so one query and one cache), and how they are made into the lines the
 * program is handed, as plain data.
 *
 * Nothing here throws, and nothing here holds a picture up for long (as
 * `sources.ts` does not). A home that records nothing, a reading with no
 * history, a server that cannot be reached, an answer that is slow to arrive:
 * each is a stretch marked `missing`, with the reason, and the tile draws
 * without it. A slow answer is there the next time the tile is drawn.
 */
import { HISTORY_LIMITS, type TileHistory, type TileHistoryAsk, type TileHistoryLine, type TileHistoryPoint, type TileHistoryReason, type TileManifest } from '@/tile-engine';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { aggregateNumericSeries, stateToNumericSeriesWith, type OnPredicate } from '@/history/aggregate';
import { fetchHistory } from '@/history/fetch';
import { canonicalHistoryType } from '@/history/keys';
import { isMockHistoryEnabled, mockHistoryData } from '@/history/mock';
import { getProfile } from '@/history/policy';
import { ANALYTICS_TTL_MS } from '@/history/seriesCache';
import { GET_ANALYTICS_STATUS } from '@/lib/graphql/queries';
import type { HistorySeriesData, HistorySeriesRefInput, HistoryStorageStatsData } from '@/lib/graphql/types';
import type { SnapshotRoom } from './snapshot';

/** The home a stretch of history is read from. */
export interface HistoryHome {
  /** Absent where the home is not known by an id: its history cannot be asked for. */
  id?: string;
  name?: string;
  accessories: readonly HomeKitAccessory[];
  rooms: readonly SnapshotRoom[];
  /**
   * Whether the home records history, where that is already known: the
   * Analytics gate (HistoryContext) saying yes, or a page that may not ask.
   * Left out, the server is asked what the gate asks it.
   */
  recording?: boolean;
}

/**
 * The most series one stretch asks for: three queries, which go out together.
 * A home with more accessories reporting one reading than this is drawn from
 * the first of them.
 */
export const SERIES_LIMIT = 180;
/** How long a stretch that could not be read is left alone before it is asked for again. */
const RETRY_MS = 60_000;
/** A picture is not held up longer than this for history that is slow to arrive. */
const WAIT_MS = 4000;
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

/**
 * The moment a stretch ends on: now, rounded down to a grid, so the same
 * question recurs and is answered from what is held. The grid is about a
 * point of the graph wide (a day is drawn a point every quarter of an hour),
 * and never more than half an hour: asking more often than a new point can
 * appear fetches every series again to draw the same line.
 */
export function stretchEnd(hours: number, now: number): number {
  const grid = hours <= 6 ? 5 * MINUTE_MS : hours <= 48 ? 15 * MINUTE_MS : 30 * MINUTE_MS;
  return Math.floor(now / grid) * grid;
}

interface Kept {
  /** The characteristic history keeps the reading under. */
  type: string;
  /** For a reading that is a state: which of its values mean yes. Left out, anything but zero. */
  yes?: OnPredicate;
}

/**
 * The plain readings of `snapshot.ts`, as history keeps them. Where an
 * accessory could hold a reading under more than one characteristic, the
 * first it has is the one, as it is there.
 */
const READINGS: Record<string, readonly Kept[]> = {
  temperature: [{ type: 'current_temperature' }],
  humidity: [{ type: 'relative_humidity' }],
  battery: [{ type: 'battery_level' }],
  position: [{ type: 'current_position' }],
  on: [{ type: 'power_state' }, { type: 'active' }],
  // A contact sensor says 1 when the contact is broken; a garage door says 0 when open, 2 while opening.
  open: [{ type: 'contact_state', yes: (value) => value !== 0 }, { type: 'current_door_state', yes: (value) => value === 0 || value === 2 }],
  locked: [{ type: 'lock_current_state', yes: (value) => value === 1 }],
  motion: [{ type: 'motion_detected' }, { type: 'occupancy_detected' }],
  value: [{ type: 'virtual_number' }, { type: 'virtual_count' }],
};

/** How a reading is kept. A name that is not a plain one is taken as the characteristic's own, as a snapshot offers both. */
function keptAs(reading: string): readonly Kept[] {
  if (Object.prototype.hasOwnProperty.call(READINGS, reading)) return READINGS[reading];
  const type = canonicalHistoryType(reading);
  const profile = getProfile(type);
  return profile && profile.kind !== 'string' ? [{ type }] : [];
}

interface Ref extends HistorySeriesRefInput { yes?: OnPredicate }
/** One line's worth: a room of a home, or an accessory of a room. */
interface Unit { id?: string; name: string; refs: Ref[] }
interface Scope { id?: string; name: string; units: Unit[] }

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The series that holds a reading for one accessory, if it reports it at all. */
function refOf(accessory: HomeKitAccessory, kept: readonly Kept[]): Ref | null {
  const types = new Set<string>();
  for (const service of accessory.services ?? []) {
    if (service.serviceType?.toLowerCase() === 'accessory_information') continue;
    for (const characteristic of service.characteristics ?? []) types.add(canonicalHistoryType(characteristic.characteristicType));
  }
  const held = kept.find((one) => types.has(one.type));
  return held ? { accessoryId: accessory.id, characteristicType: held.type, ...(held.yes ? { yes: held.yes } : {}) } : null;
}

/**
 * Which room or accessory a stretch names: an id or a name written into the
 * program, or what was chosen in the setting it names. Nothing, while that
 * setting has not been filled in.
 */
function chosenIn(name: string, manifest: TileManifest, settings: Record<string, unknown>): string | null {
  if (!Object.prototype.hasOwnProperty.call(manifest.settings ?? {}, name)) return name;
  const value = settings[name];
  return typeof value === 'string' && value ? value : null;
}

/**
 * The accessories a stretch covers, as the lines it could be drawn as. A
 * home's are its rooms; a room's are its accessories. A setting nobody has
 * filled in yet stands for the first room, or accessory, that has the reading.
 */
export function historyScope(ask: TileHistoryAsk, manifest: TileManifest, settings: Record<string, unknown>, home: HistoryHome): Scope | null {
  const kept = keptAs(ask.reading);
  if (!kept.length) return null;
  // A tile's own stand-in in a room is not an accessory.
  const reporting = home.accessories
    .filter((accessory) => !(accessory as { homecastTile?: unknown }).homecastTile)
    .flatMap((accessory) => {
      const ref = refOf(accessory, kept);
      return ref ? [{ accessory, ref }] : [];
    });
  const roomName = (id: string | undefined) => (id ? home.rooms.find((room) => same(room.id, id))?.name : undefined);

  if (ask.of === 'home') {
    const rooms = new Map<string, Unit>();
    for (const { accessory, ref } of reporting) {
      const key = accessory.roomId?.toLowerCase() ?? '';
      const unit = rooms.get(key) ?? { ...(accessory.roomId ? { id: accessory.roomId } : {}), name: roomName(accessory.roomId) ?? accessory.roomName ?? home.name ?? '', refs: [] };
      unit.refs.push(ref);
      rooms.set(key, unit);
    }
    return { ...(home.id ? { id: home.id } : {}), name: home.name ?? '', units: [...rooms.values()] };
  }

  if ('room' in ask.of) {
    const chosen = chosenIn(ask.of.room, manifest, settings);
    const inRoom = (id: string) => reporting.filter(({ accessory }) => accessory.roomId && same(accessory.roomId, id));
    const room = chosen
      ? home.rooms.find((one) => same(one.id, chosen)) ?? home.rooms.find((one) => same(one.name, chosen))
      : home.rooms.find((one) => inRoom(one.id).length > 0);
    if (!room) return null;
    return { id: room.id, name: room.name, units: inRoom(room.id).map(({ accessory, ref }) => ({ id: accessory.id, name: accessory.name, refs: [ref] })) };
  }

  const chosen = chosenIn(ask.of.accessory, manifest, settings);
  const one = chosen
    ? reporting.find(({ accessory }) => same(accessory.id, chosen)) ?? reporting.find(({ accessory }) => same(accessory.name, chosen))
    : reporting[0];
  if (!one) return null;
  return { id: one.accessory.id, name: one.accessory.name, units: [{ id: one.accessory.id, name: one.accessory.name, refs: [one.ref] }] };
}

const tidy = (value: number) => Math.round(value * 100) / 100;

/**
 * What a scope's accessories recorded, made into the lines asked for.
 *
 * Every series is put on one grid first (history records on change, so no two
 * series share their moments; between two samples the value held). A room is
 * then the average of its accessories at each moment, and a home is made of
 * its rooms, so one room full of sensors does not outweigh the rest. A total
 * is the sum of every accessory.
 */
export function combineHistory(ask: TileHistoryAsk, scope: Scope, series: readonly HistorySeriesData[], from: number, to: number): TileHistory {
  const base = { from, to, name: scope.name, ...(scope.id ? { id: scope.id } : {}) };
  const steps = HISTORY_LIMITS.points;
  const step = (to - from) / (steps - 1);
  const answered = new Map(series.map((one) => [`${one.accessoryId.toUpperCase()}|${canonicalHistoryType(one.characteristicType)}`, one]));

  let unit: string | undefined;
  // Each unit on the grid: its average and how many of its accessories were known, at every step.
  const grids = scope.units.map((one) => {
    const numeric: HistorySeriesData[] = [];
    for (const ref of one.refs) {
      const data = answered.get(`${ref.accessoryId.toUpperCase()}|${ref.characteristicType}`);
      if (!data || data.kind === 'string') continue;
      if (data.kind === 'numeric') unit ??= data.unit ?? getProfile(ref.characteristicType)?.unit ?? undefined;
      numeric.push(data.kind === 'numeric' ? data : stateToNumericSeriesWith(data, ref.yes ?? ((value) => value !== 0)));
    }
    const grid: ({ avg: number; count: number } | null)[] = Array.from({ length: steps }, () => null);
    // The grid runs one step past the end, so its last moment is the end itself.
    for (const row of aggregateNumericSeries(numeric, from, to + step, steps)) {
      const at = Math.round((row.ts - from) / step);
      if (at >= 0 && at < steps) grid[at] = { avg: row.avg, count: row.count };
    }
    return { unit: one, grid, known: grid.filter(Boolean).length };
  }).filter((one) => one.known > 0);

  if (grids.length === 0) return { ...base, points: [], count: 0, missing: true, reason: 'none' };

  const line = (pick: (values: { avg: number; count: number }[]) => number): TileHistoryPoint[] => {
    const points: TileHistoryPoint[] = [];
    for (let i = 0; i < steps; i++) {
      const values = grids.flatMap((one) => one.grid[i] ?? []);
      if (values.length) points.push({ t: Math.round(from + i * step), v: tidy(pick(values)) });
    }
    return points;
  };
  const mean = (values: { avg: number }[]) => values.reduce((sum, value) => sum + value.avg, 0) / values.length;
  const lowest = (values: { avg: number }[]) => Math.min(...values.map((value) => value.avg));
  const highest = (values: { avg: number }[]) => Math.max(...values.map((value) => value.avg));
  const shared = { ...base, count: grids.length, ...(unit ? { unit } : {}) };

  switch (ask.as) {
    case 'each': {
      // The lines with the most to show, and among equals the first.
      const fullest = [...grids].sort((a, b) => b.known - a.known).slice(0, HISTORY_LIMITS.lines);
      const each: TileHistoryLine[] = fullest.map((one) => ({
        name: one.unit.name,
        ...(one.unit.id ? { id: one.unit.id } : {}),
        points: one.grid.flatMap((value, i) => (value ? [{ t: Math.round(from + i * step), v: tidy(value.avg) }] : [])),
      }));
      return { ...shared, points: [], each };
    }
    case 'low': return { ...shared, points: line(lowest) };
    case 'high': return { ...shared, points: line(highest) };
    case 'total': return { ...shared, points: line((values) => values.reduce((sum, value) => sum + value.avg * value.count, 0)) };
    default:
      return grids.length > 1
        ? { ...shared, points: line(mean), low: line(lowest), high: line(highest) }
        : { ...shared, points: line(mean) };
  }
}

type Client = Parameters<typeof fetchHistory>[0];
/** The app's own client, loaded the first time a tile asks for history: most tiles never do. */
let client: Promise<Client> | null = null;
const theClient = (): Promise<Client> => (client ??= import('@/lib/apollo').then((apollo) => apollo.apolloClient).catch((error) => { client = null; throw error; }));

// Whether each home records, as the server last said: the question the Analytics gate asks, asked the same way.
const recording = new Map<string, { says: Promise<boolean>; at: number }>();
function records(home: HistoryHome & { id: string }, now: number): Promise<boolean> {
  if (home.recording !== undefined) return Promise.resolve(home.recording);
  if (isMockHistoryEnabled()) return Promise.resolve(true);
  const key = home.id.toUpperCase();
  const known = recording.get(key);
  if (known && now - known.at < ANALYTICS_TTL_MS) return known.says;
  const says = theClient()
    .then((apollo) => apollo.query<{ historyStorageStats?: Pick<HistoryStorageStatsData, 'enabled'> }>({
      query: GET_ANALYTICS_STATUS, variables: { homeId: home.id }, fetchPolicy: 'network-only',
    }))
    .then((result) => result.data?.historyStorageStats?.enabled ?? false);
  recording.set(key, { says, at: now });
  // A server that could not say is asked again shortly, not on every draw.
  says.catch(() => { if (recording.get(key)?.says === says) recording.set(key, { says, at: now - ANALYTICS_TTL_MS + RETRY_MS }); });
  return says;
}

/** What a promise comes to, or `otherwise` when it has not by the time a picture should not wait any longer. */
function soon<T>(promise: Promise<T>, otherwise: () => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(otherwise()), WAIT_MS);
    promise.then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
  });
}

const missing = (scope: Pick<Scope, 'id' | 'name'>, from: number, to: number, reason: TileHistoryReason): TileHistory =>
  ({ from, to, name: scope.name, ...(scope.id ? { id: scope.id } : {}), points: [], count: 0, missing: true, reason });

/**
 * What is kept of each stretch: the answer for one window, and the request
 * for the next while it is out. A day's graph is not asked for again because
 * a light changed, and a tile is never held up by a refresh: the older answer
 * is drawn until the newer one is in.
 */
interface Answer { value?: TileHistory; to?: number; pending?: Promise<TileHistory>; retryAt?: number }
const answers = new Map<string, Answer>();
const ANSWERS_LIMIT = 64;

async function stretch(ask: TileHistoryAsk, scope: Scope, home: HistoryHome & { id: string }, from: number, to: number, now: number): Promise<TileHistory> {
  const refs = scope.units.flatMap((unit) => unit.refs).slice(0, SERIES_LIMIT);
  const asked = new Set(refs);
  const within: Scope = { ...scope, units: scope.units.map((unit) => ({ ...unit, refs: unit.refs.filter((ref) => asked.has(ref)) })).filter((unit) => unit.refs.length) };
  const key = JSON.stringify([home.id.toUpperCase(), ask.reading, ask.as, ask.hours, scope.id ?? '', refs.map((ref) => `${ref.accessoryId}|${ref.characteristicType}`)]);

  const entry = answers.get(key) ?? {};
  if (entry.value && (entry.to === to || now < (entry.retryAt ?? 0))) return entry.value;
  if (!entry.pending) {
    const wire = refs.map(({ accessoryId, characteristicType }) => ({ accessoryId, characteristicType }));
    entry.pending = (async () => {
      const series = isMockHistoryEnabled()
        ? mockHistoryData(wire, from, to, HISTORY_LIMITS.points)
        : await fetchHistory(await theClient(), home.id, wire, from, to, HISTORY_LIMITS.points);
      return combineHistory(ask, within, series, from, to);
    })().then((value) => {
      entry.value = value;
      entry.to = to;
      entry.retryAt = 0;
      return value;
    }, () => {
      // What was drawn before is better than nothing; either way it is asked for again shortly.
      entry.value ??= missing(scope, from, to, 'unavailable');
      entry.retryAt = now + RETRY_MS;
      return entry.value;
    }).finally(() => { entry.pending = undefined; });
    answers.delete(key);
    answers.set(key, entry);
    if (answers.size > ANSWERS_LIMIT) answers.delete(answers.keys().next().value as string);
  }
  // An answer that says only that nothing could be read is not worth drawing again while a real one is on its way.
  return entry.value && entry.value.reason !== 'unavailable' ? entry.value : (entry.pending as Promise<TileHistory>);
}

/**
 * Every stretch of history a tile's program asked for, by the name it gave
 * each. `settings` are the ones the program is handed (a chosen room or
 * accessory as its id), and `at` is the moment the tile is drawn for.
 */
export async function tileHistory(manifest: TileManifest, settings: Record<string, unknown>, home: HistoryHome, at: Date = new Date()): Promise<Record<string, TileHistory>> {
  const asks = Object.entries(manifest.history ?? {});
  if (asks.length === 0) return {};
  const now = at.getTime();

  // The gate is asked once for the tile, and only when the tile asks for anything.
  let gate: 'on' | TileHistoryReason;
  const known = home.id ? { ...home, id: home.id } : null;
  try {
    gate = !known ? 'unavailable' : await soon(records(known, now).then((yes) => (yes ? 'on' as const : 'off' as const)), () => 'waiting' as const);
  } catch {
    gate = 'unavailable';
  }

  const out: Record<string, TileHistory> = {};
  await Promise.all(asks.map(async ([name, ask]) => {
    const to = stretchEnd(ask.hours, now);
    const from = to - ask.hours * HOUR_MS;
    try {
      const scope = historyScope(ask, manifest, settings, home);
      const about = scope ?? { name: home.name ?? '', ...(home.id ? { id: home.id } : {}) };
      if (gate !== 'on' || !known) out[name] = missing(about, from, to, gate === 'on' ? 'unavailable' : gate);
      else if (!scope || scope.units.length === 0) out[name] = missing(about, from, to, 'none');
      else out[name] = await soon(stretch(ask, scope, known, from, to, now), () => missing(scope, from, to, 'waiting'));
    } catch {
      out[name] = missing({ name: home.name ?? '' }, from, to, 'unavailable');
    }
  }));
  return out;
}

/** For tests: forget every answer. */
export function resetTileHistory(): void {
  answers.clear();
  recording.clear();
}
