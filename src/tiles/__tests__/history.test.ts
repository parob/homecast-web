import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TileHistoryAsk, TileManifest } from '@/tile-engine';
import type { HistorySeriesData } from '@/lib/graphql/types';
import type { HomeKitAccessory } from '@/native/homekit-bridge';

// The history layer is stood in for: what would be fetched, and what the server says about recording.
const layer = vi.hoisted(() => ({ fetchHistory: vi.fn(), query: vi.fn() }));
vi.mock('@/history/fetch', () => ({ fetchHistory: layer.fetchHistory }));
vi.mock('@/lib/apollo', () => ({ apolloClient: { query: layer.query } }));

import { ANALYTICS_TTL_MS } from '@/history/seriesCache';
import { combineHistory, historyScope, resetTileHistory, stretchEnd, tileHistory, type HistoryHome } from '../history';

const HOUR = 3_600_000;
const MINUTE = 60_000;
/** On the hour, where every stretch's grid has a line: a test's moments are the stretch's own. */
const NOW = Date.UTC(2026, 11, 10, 7, 0);
const FROM = NOW - 24 * HOUR;

const accessory = (id: string, name: string, room: [string, string] | null, serviceType: string, ...types: string[]): HomeKitAccessory => ({
  id, name, category: 'Sensor', isReachable: true, ...(room ? { roomId: room[0], roomName: room[1] } : {}),
  services: [
    { serviceType: 'accessory_information', characteristics: [{ characteristicType: 'name', value: name }] },
    { serviceType, characteristics: types.map((characteristicType) => ({ characteristicType, value: 0 })) },
  ] as HomeKitAccessory['services'],
});

const LIVING: [string, string] = ['R1', 'Living'];
const KITCHEN: [string, string] = ['R2', 'Kitchen'];
const HALL: [string, string] = ['R3', 'Hall'];
const accessories = [
  accessory('L1', 'Living Sensor', LIVING, 'temperature_sensor', 'current_temperature', 'current_relative_humidity'),
  accessory('L2', 'Living Thermostat', LIVING, 'thermostat', 'current_temperature', 'target_temperature'),
  accessory('L3', 'Ceiling Light', LIVING, 'lightbulb', 'on', 'brightness'),
  accessory('K1', 'Kitchen Sensor', KITCHEN, 'temperature_sensor', 'current_temperature'),
  accessory('K2', 'Back Door', KITCHEN, 'contact_sensor', 'contact_sensor_state'),
  accessory('H1', 'Garage Door', HALL, 'garage_door_opener', 'current_door_state'),
  accessory('V1', 'Outside', null, 'temperature_sensor', 'current_temperature'),
];
const home: HistoryHome = {
  id: 'home-1', name: 'County Hall', accessories,
  rooms: [{ id: 'R1', name: 'Living' }, { id: 'R2', name: 'Kitchen' }, { id: 'R3', name: 'Hall' }],
};

const manifest = (history: Record<string, TileHistoryAsk>, settings: TileManifest['settings'] = {}): TileManifest => ({ settings, sources: {}, history, views: [] });
const ask = (over: Partial<TileHistoryAsk> = {}): TileHistoryAsk => ({ reading: 'temperature', of: 'home', hours: 24, as: 'average', ...over });
const NONE = manifest({});

/** A numeric series that held `values` in turn, changing at even moments across the day. */
function numeric(accessoryId: string, values: number[], prevValue: number | null = values[0], characteristicType = 'current_temperature'): HistorySeriesData {
  return {
    accessoryId, characteristicType, kind: 'numeric', unit: '°', resolution: 'raw', prevValue, states: [], stateBuckets: [],
    points: values.map((v, i) => ({ ts: FROM + (i * 24 * HOUR) / values.length, min: v, avg: v, max: v, last: v, count: 1 })),
  };
}

beforeEach(() => {
  resetTileHistory();
  layer.fetchHistory.mockReset().mockResolvedValue([]);
  layer.query.mockReset().mockResolvedValue({ data: { historyStorageStats: { enabled: true } } });
});

describe('which accessories a stretch of history covers', () => {
  const refs = (over: Partial<TileHistoryAsk>, settings: Record<string, unknown> = {}, declared: TileManifest['settings'] = {}) =>
    historyScope(ask(over), manifest({}, declared), settings, home)?.units.map((unit) => [unit.name, unit.refs.map((ref) => `${ref.accessoryId}|${ref.characteristicType}`)]);

  it('a home is made of its rooms, and what is in no room stands as the home itself', () => {
    expect(refs({})).toEqual([
      ['Living', ['L1|current_temperature', 'L2|current_temperature']],
      ['Kitchen', ['K1|current_temperature']],
      ['County Hall', ['V1|current_temperature']],
    ]);
    expect(historyScope(ask(), NONE, {}, home)).toMatchObject({ id: 'home-1', name: 'County Hall' });
  });

  it('a room is made of its accessories, named by id, by name or by a setting', () => {
    const living = [['Living Sensor', ['L1|current_temperature']], ['Living Thermostat', ['L2|current_temperature']]];
    expect(refs({ of: { room: 'r1' } })).toEqual(living);
    expect(refs({ of: { room: 'living' } })).toEqual(living);
    expect(refs({ of: { room: 'where' } }, { where: 'R2' }, { where: { kind: 'room' } })).toEqual([['Kitchen Sensor', ['K1|current_temperature']]]);
    expect(historyScope(ask({ of: { room: 'R2' } }), NONE, {}, home)).toMatchObject({ id: 'R2', name: 'Kitchen' });
    expect(historyScope(ask({ of: { room: 'Attic' } }), NONE, {}, home)).toBeNull();
  });

  it('a setting nobody has filled in stands for the first room or accessory that has the reading', () => {
    const declared: TileManifest['settings'] = { where: { kind: 'room' }, what: { kind: 'accessory' } };
    expect(historyScope(ask({ reading: 'open', of: { room: 'where' } }), manifest({}, declared), { where: null }, home)).toMatchObject({ id: 'R2', name: 'Kitchen' });
    expect(historyScope(ask({ reading: 'humidity', of: { accessory: 'what' } }), manifest({}, declared), { what: null }, home)).toMatchObject({ id: 'L1', name: 'Living Sensor' });
  });

  it('one accessory is one line, and one that does not report the reading is none', () => {
    expect(refs({ of: { accessory: 'K1' } })).toEqual([['Kitchen Sensor', ['K1|current_temperature']]]);
    expect(refs({ of: { accessory: 'living thermostat' } })).toEqual([['Living Thermostat', ['L2|current_temperature']]]);
    expect(historyScope(ask({ of: { accessory: 'L3' } }), NONE, {}, home)).toBeNull();
  });

  it('a plain reading is asked for by the name history keeps it under', () => {
    expect(refs({ reading: 'humidity' })).toEqual([['Living', ['L1|relative_humidity']]]);
    expect(refs({ reading: 'on' })).toEqual([['Living', ['L3|power_state']]]);
    expect(refs({ reading: 'open' })).toEqual([['Kitchen', ['K2|contact_state']], ['Hall', ['H1|current_door_state']]]);
    // A name HomeKit gives a reading is taken as it is; one history has never heard of covers nothing.
    expect(refs({ reading: 'target_temperature' })).toEqual([['Living', ['L2|target_temperature']]]);
    expect(historyScope(ask({ reading: 'mood' }), NONE, {}, home)).toBeNull();
  });

  it('a tile\'s own stand-in in a room is not an accessory', () => {
    const standIn = { ...accessory('T1', 'A tile', LIVING, 'temperature_sensor', 'current_temperature'), homecastTile: { id: 't' } } as HomeKitAccessory;
    const scope = historyScope(ask({ of: { room: 'R1' } }), NONE, {}, { ...home, accessories: [...accessories, standIn] });
    expect(scope?.units.map((unit) => unit.id)).toEqual(['L1', 'L2']);
  });
});

describe('what was recorded, made into lines', () => {
  const scope = historyScope(ask(), NONE, {}, home)!;
  const series = [numeric('L1', [20, 22]), numeric('L2', [22, 24]), numeric('K1', [18, 17]), numeric('V1', [5, 4])];

  it('a home\'s average is the average of its rooms, between the coolest and the warmest of them', () => {
    const drawn = combineHistory(ask(), scope, series, FROM, NOW);
    expect(drawn).toMatchObject({ from: FROM, to: NOW, name: 'County Hall', id: 'home-1', count: 3, unit: '°' });
    // Living is 21 then 23 (two sensors, one room), Kitchen 18 then 17, outside 5 then 4.
    expect(drawn.points[0]).toEqual({ t: FROM, v: 14.67 });
    expect(drawn.points.at(-1)).toEqual({ t: NOW, v: 14.67 });
    expect(drawn.low?.[0].v).toBe(5);
    expect(drawn.high?.at(-1)?.v).toBe(23);
    expect(drawn.missing).toBeUndefined();
  });

  it('never has more points than a tile can show, and ends on the end of the stretch', () => {
    const busy = numeric('K1', Array.from({ length: 500 }, (_, i) => 18 + (i % 7)));
    const drawn = combineHistory(ask({ of: { accessory: 'K1' } }), historyScope(ask({ of: { accessory: 'K1' } }), NONE, {}, home)!, [busy], FROM, NOW);
    expect(drawn.points).toHaveLength(96);
    expect(drawn.points.at(-1)?.t).toBe(NOW);
    // One thing has nothing either side of it.
    expect(drawn.low).toBeUndefined();
    expect(drawn.count).toBe(1);
  });

  it('gives the lowest, the highest and the total when asked', () => {
    expect(combineHistory(ask({ as: 'low' }), scope, series, FROM, NOW).points.at(-1)?.v).toBe(4);
    expect(combineHistory(ask({ as: 'high' }), scope, series, FROM, NOW).points[0].v).toBe(21);
    // A total is of every accessory: 20 + 22 + 18 + 5.
    expect(combineHistory(ask({ as: 'total' }), scope, series, FROM, NOW).points[0].v).toBe(65);
  });

  it('gives a line each, the fullest first and never more than four', () => {
    const rooms = Array.from({ length: 6 }, (_, i) => accessory(`S${i}`, `Sensor ${i}`, [`Q${i}`, `Room ${i}`], 'temperature_sensor', 'current_temperature'));
    const wide = { ...home, accessories: rooms, rooms: rooms.map((a) => ({ id: a.roomId!, name: a.roomName! })) };
    // Room 5 has a value from the start; the rest begin halfway through the day.
    const recorded = rooms.map((a, i) => ({ ...numeric(a.id, [18 + i], i === 5 ? 18 : null), points: [{ ts: i === 5 ? FROM : FROM + 12 * HOUR, min: 18 + i, avg: 18 + i, max: 18 + i, last: 18 + i, count: 1 }] }));
    const drawn = combineHistory(ask({ as: 'each' }), historyScope(ask({ as: 'each' }), NONE, {}, wide)!, recorded, FROM, NOW);
    expect(drawn.each?.map((line) => line.name)).toEqual(['Room 5', 'Room 0', 'Room 1', 'Room 2']);
    expect(drawn.each?.[0]).toMatchObject({ id: 'Q5' });
    expect(drawn.each?.[0].points).toHaveLength(96);
    expect(drawn.each?.[1].points.length).toBeLessThan(60);
    expect(drawn.points).toEqual([]);
    expect(drawn.count).toBe(6);
  });

  it('reads a state as how much of the time it was so', () => {
    const open = ask({ reading: 'open', as: 'total' });
    const doors = historyScope(open, NONE, {}, home)!;
    const state = (accessoryId: string, characteristicType: string, prevValue: number, value: number): HistorySeriesData => ({
      accessoryId, characteristicType, kind: 'enum', unit: null, resolution: 'raw', prevValue, points: [], stateBuckets: [],
      states: [{ ts: FROM + 12 * HOUR, value, valueText: null }],
    });
    // The back door opens at midday (1 is open); the garage, open all morning (0 is open), shuts then (1).
    const drawn = combineHistory(open, doors, [state('K2', 'contact_state', 0, 1), state('H1', 'current_door_state', 0, 1)], FROM, NOW);
    expect(drawn.points[0].v).toBe(1);
    expect(drawn.points.at(-1)?.v).toBe(1);
    expect(drawn.unit).toBeUndefined();
  });

  it('says there is none when nothing was recorded', () => {
    const empty: HistorySeriesData = { ...numeric('L1', []), prevValue: null };
    expect(combineHistory(ask(), scope, [empty], FROM, NOW)).toEqual({ from: FROM, to: NOW, name: 'County Hall', id: 'home-1', points: [], count: 0, missing: true, reason: 'none' });
  });
});

describe('a tile\'s history is fetched for it', () => {
  const temps = manifest({ day: ask(), week: ask({ hours: 168, as: 'each' }) });
  const at = new Date(NOW + 60_000);
  const answer = [numeric('L1', [20, 22]), numeric('K1', [18, 17])];

  it('asks for nothing when the program asked for nothing', async () => {
    expect(await tileHistory(NONE, {}, home, at)).toEqual({});
    expect(layer.query).not.toHaveBeenCalled();
    expect(layer.fetchHistory).not.toHaveBeenCalled();
  });

  it('ends a stretch on a grid about a point wide, so the same question is asked again', () => {
    const at = Date.UTC(2026, 11, 10, 7, 44, 30);
    expect(stretchEnd(1, at)).toBe(Date.UTC(2026, 11, 10, 7, 40));
    expect(stretchEnd(24, at)).toBe(Date.UTC(2026, 11, 10, 7, 30));
    expect(stretchEnd(168, at)).toBe(Date.UTC(2026, 11, 10, 7, 30));
    expect(stretchEnd(168, at + 20 * MINUTE)).toBe(Date.UTC(2026, 11, 10, 8, 0));
  });

  it('asks once for every series a stretch covers, a point every quarter of an hour', async () => {
    layer.fetchHistory.mockResolvedValue(answer);
    const history = await tileHistory(manifest({ day: ask() }), {}, home, at);
    expect(layer.fetchHistory).toHaveBeenCalledTimes(1);
    expect(layer.fetchHistory).toHaveBeenCalledWith(expect.anything(), 'home-1', [
      { accessoryId: 'L1', characteristicType: 'current_temperature' }, { accessoryId: 'L2', characteristicType: 'current_temperature' },
      { accessoryId: 'K1', characteristicType: 'current_temperature' }, { accessoryId: 'V1', characteristicType: 'current_temperature' },
    ], FROM, NOW, 96);
    expect(history.day).toMatchObject({ from: FROM, to: NOW, count: 2 });
    expect(history.day.points.at(-1)).toEqual({ t: NOW, v: 19.5 });
  });

  it('respects the gate: a home that records nothing is told so, and nothing is fetched', async () => {
    layer.query.mockResolvedValue({ data: { historyStorageStats: { enabled: false } } });
    const history = await tileHistory(temps, {}, home, at);
    expect(history.day).toEqual({ from: FROM, to: NOW, name: 'County Hall', id: 'home-1', points: [], count: 0, missing: true, reason: 'off' });
    expect(history.week).toMatchObject({ from: NOW - 168 * HOUR, missing: true, reason: 'off' });
    expect(layer.fetchHistory).not.toHaveBeenCalled();
  });

  it('asks the server whether the home records once, not for every draw', async () => {
    await Promise.all([tileHistory(temps, {}, home, at), tileHistory(temps, {}, home, at)]);
    await tileHistory(temps, {}, home, new Date(NOW + 2 * 60_000));
    expect(layer.query).toHaveBeenCalledTimes(1);
    expect(layer.query.mock.calls[0][0].variables).toEqual({ homeId: 'home-1' });
    // After a while it is asked again: someone may have switched recording on.
    await tileHistory(temps, {}, home, new Date(NOW + ANALYTICS_TTL_MS + 60_000));
    expect(layer.query).toHaveBeenCalledTimes(2);
  });

  it('takes the Analytics gate\'s word where it has already answered', async () => {
    expect((await tileHistory(temps, {}, { ...home, recording: false }, at)).day.reason).toBe('off');
    layer.fetchHistory.mockResolvedValue(answer);
    expect((await tileHistory(temps, {}, { ...home, recording: true }, at)).day.missing).toBeUndefined();
    expect(layer.query).not.toHaveBeenCalled();
  });

  it('keeps an answer: a tile drawn again is not fetched for again', async () => {
    layer.fetchHistory.mockResolvedValue(answer);
    const first = await tileHistory(temps, {}, home, at);
    const again = await tileHistory(temps, {}, home, new Date(NOW + 14 * MINUTE));
    expect(layer.fetchHistory).toHaveBeenCalledTimes(2);   // once for each stretch
    expect(again.day).toBe(first.day);
    // Two pictures of one tile drawn together share one request.
    resetTileHistory();
    layer.fetchHistory.mockClear();
    await Promise.all([tileHistory(manifest({ day: ask() }), {}, home, at), tileHistory(manifest({ day: ask() }), {}, home, at)]);
    expect(layer.fetchHistory).toHaveBeenCalledTimes(1);
  });

  it('keeps answers apart by home and by what was asked', async () => {
    layer.fetchHistory.mockResolvedValue(answer);
    await tileHistory(manifest({ day: ask() }), {}, home, at);
    await tileHistory(manifest({ day: ask() }), {}, { ...home, id: 'home-2' }, at);
    await tileHistory(manifest({ day: ask({ as: 'high' }) }), {}, home, at);
    await tileHistory(manifest({ day: ask({ of: { room: 'R1' } }) }), {}, home, at);
    expect(layer.fetchHistory).toHaveBeenCalledTimes(4);
  });

  it('draws the older answer while a newer one is fetched, so a tile is never held up', async () => {
    layer.fetchHistory.mockResolvedValue(answer);
    const one = manifest({ day: ask() });
    const first = await tileHistory(one, {}, home, at);

    let arrive: (series: HistorySeriesData[]) => void = () => undefined;
    layer.fetchHistory.mockReturnValue(new Promise((resolve) => { arrive = resolve; }));
    const later = new Date(NOW + 16 * MINUTE);
    expect((await tileHistory(one, {}, home, later)).day).toBe(first.day);
    await vi.waitFor(() => expect(layer.fetchHistory).toHaveBeenCalledTimes(2));
    expect(layer.fetchHistory.mock.calls[1].slice(3, 5)).toEqual([FROM + 15 * MINUTE, NOW + 15 * MINUTE]);

    arrive([numeric('L1', [30]), numeric('K1', [30])]);
    await vi.waitFor(async () => expect((await tileHistory(one, {}, home, later)).day.to).toBe(NOW + 15 * MINUTE));
    expect(layer.fetchHistory).toHaveBeenCalledTimes(2);
  });

  describe('when the answer is slow', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it('does not hold the picture up: the tile is told it is still being read, and has it the next time', async () => {
      let arrive: (series: HistorySeriesData[]) => void = () => undefined;
      layer.fetchHistory.mockReturnValue(new Promise((resolve) => { arrive = resolve; }));
      const one = manifest({ day: ask() });
      const first = tileHistory(one, {}, home, at);
      await vi.advanceTimersByTimeAsync(4000);
      expect((await first).day).toEqual({ from: FROM, to: NOW, name: 'County Hall', id: 'home-1', points: [], count: 0, missing: true, reason: 'waiting' });

      arrive(answer);
      await vi.advanceTimersByTimeAsync(0);
      expect((await tileHistory(one, {}, home, new Date(NOW + 2 * MINUTE))).day.points).toHaveLength(96);
      expect(layer.fetchHistory).toHaveBeenCalledTimes(1);
    });

    it('does not wait on a server slow to say whether the home records, either', async () => {
      let say: (result: unknown) => void = () => undefined;
      layer.query.mockReturnValue(new Promise((resolve) => { say = resolve; }));
      const first = tileHistory(temps, {}, home, at);
      await vi.advanceTimersByTimeAsync(4000);
      expect((await first).week).toMatchObject({ missing: true, reason: 'waiting' });
      expect(layer.fetchHistory).not.toHaveBeenCalled();

      layer.fetchHistory.mockResolvedValue(answer);
      say({ data: { historyStorageStats: { enabled: true } } });
      await vi.advanceTimersByTimeAsync(0);
      expect((await tileHistory(temps, {}, home, new Date(NOW + 2 * MINUTE))).day.missing).toBeUndefined();
      expect(layer.query).toHaveBeenCalledTimes(1);
    });
  });

  it('is missing, not a crash, when history cannot be read', async () => {
    layer.fetchHistory.mockRejectedValue(new Error('Home not found or you don\'t have access.'));
    const history = await tileHistory(temps, {}, home, at);
    expect(history.day).toMatchObject({ missing: true, reason: 'unavailable', points: [] });
    expect(layer.fetchHistory).toHaveBeenCalledTimes(2);   // once for each stretch
    // It is left alone for a minute, then asked for again.
    await tileHistory(temps, {}, home, new Date(NOW + 90_000));
    expect(layer.fetchHistory).toHaveBeenCalledTimes(2);
    layer.fetchHistory.mockResolvedValue(answer);
    expect((await tileHistory(temps, {}, home, new Date(NOW + 3 * 60_000))).day.missing).toBeUndefined();
    expect(layer.fetchHistory).toHaveBeenCalledTimes(4);
  });

  it('is missing when the server cannot say whether the home records, or the home has no id', async () => {
    layer.query.mockRejectedValue(new Error('Failed to fetch'));
    expect((await tileHistory(temps, {}, home, at)).day).toMatchObject({ missing: true, reason: 'unavailable' });
    // It is not asked again on the next draw, and is a minute later.
    await tileHistory(temps, {}, home, new Date(NOW + 90_000));
    expect(layer.query).toHaveBeenCalledTimes(1);
    layer.query.mockResolvedValue({ data: { historyStorageStats: { enabled: false } } });
    expect((await tileHistory(temps, {}, home, new Date(NOW + 3 * 60_000))).day.reason).toBe('off');
    const { id: _id, ...nameless } = home;
    expect((await tileHistory(temps, {}, nameless, at)).day).toMatchObject({ missing: true, reason: 'unavailable' });
    expect(layer.fetchHistory).not.toHaveBeenCalled();
  });

  it('is missing when nothing in the home has the reading, or nothing came back for it', async () => {
    const asked = manifest({ lux: ask({ reading: 'current_ambient_light_level' }), day: ask() });
    const history = await tileHistory(asked, {}, home, at);
    expect(history.lux).toMatchObject({ missing: true, reason: 'none', name: 'County Hall' });
    // Asked for, and the server had nothing: the relay of a cloud home is answered this way today.
    expect(history.day).toMatchObject({ missing: true, reason: 'none' });
    expect(layer.fetchHistory).toHaveBeenCalledTimes(1);
  });

  it('never asks for more series than three queries carry', async () => {
    const many = Array.from({ length: 200 }, (_, i) => accessory(`A${i}`, `Sensor ${i}`, [`Q${i % 20}`, `Room ${i % 20}`], 'temperature_sensor', 'current_temperature'));
    await tileHistory(manifest({ day: ask() }), {}, { ...home, accessories: many, rooms: [] }, at);
    expect(layer.fetchHistory.mock.calls[0][2]).toHaveLength(180);
  });
});
