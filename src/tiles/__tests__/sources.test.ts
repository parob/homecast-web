import { beforeEach, describe, expect, it, vi } from 'vitest';

import { LATEST_MS, SOONEST_MS, asData, everyMs, forgetSources, sourcesFor } from '../sources';

const manifest = (sources: Record<string, { address: string; every?: string }>) => ({ settings: {}, sources, history: {}, views: [] });
const ONE = manifest({ forecast: { address: 'https://example.com/f.json', every: '15 min' } });
let clock = 1_000_000;
const now = () => clock;
beforeEach(() => { forgetSources(); clock = 1_000_000; });

describe('how often an address is asked for', () => {
  it('is what the program said, held between five minutes and a day', () => {
    expect(everyMs('15 min')).toBe(15 * 60_000);
    expect(everyMs('2 h')).toBe(2 * 3_600_000);
    expect(everyMs('1 hour')).toBe(3_600_000);
    expect(everyMs('10 s')).toBe(SOONEST_MS);
    expect(everyMs('30 days')).toBe(LATEST_MS);
    expect(everyMs(undefined)).toBe(SOONEST_MS);
    expect(everyMs('whenever')).toBe(SOONEST_MS);
    expect(everyMs('0 min')).toBe(SOONEST_MS);
  });
});

describe('what the server sent, as a program is handed it', () => {
  it('is parsed where it is JSON, by its type or by its look', () => {
    expect(asData({ name: 'a', ok: true, body: '{"t": 9}', contentType: 'application/json', fetchedAt: '2026-12-11T03:00:00Z' })).toEqual({ ok: true, data: { t: 9 }, at: Date.parse('2026-12-11T03:00:00Z') });
    expect(asData({ name: 'a', ok: true, body: ' [1, 2]', contentType: 'text/plain' }, 5)).toEqual({ ok: true, data: [1, 2], at: 5 });
  });

  it('is the text itself where it is not JSON, or says it is and is not', () => {
    expect(asData({ name: 'a', ok: true, body: 'BEGIN:VCALENDAR', contentType: 'text/calendar' }, 5)).toEqual({ ok: true, data: 'BEGIN:VCALENDAR', at: 5 });
    expect(asData({ name: 'a', ok: true, body: '{ not json', contentType: 'application/json' }, 5)).toEqual({ ok: true, data: '{ not json', at: 5 });
  });

  it('says why when there is nothing', () => {
    expect(asData({ name: 'a', ok: false, error: 'Answered 404' })).toEqual({ ok: false, reason: 'Answered 404' });
    expect(asData({ name: 'a', ok: false })).toEqual({ ok: false, reason: 'Could not be fetched' });
    expect(asData({ name: 'a', ok: true, body: null })).toEqual({ ok: false, reason: 'Could not be fetched' });
  });
});

describe('what a program is handed for the addresses it names', () => {
  it('is nothing at all when it names none', async () => {
    const ask = vi.fn();
    expect(await sourcesFor('H1', manifest({}), ask, now)).toEqual({});
    expect(await sourcesFor('H1', null, ask, now)).toEqual({});
    expect(ask).not.toHaveBeenCalled();
  });

  it('is fetched by the server once, and kept for as long as the program asked', async () => {
    const ask = vi.fn().mockResolvedValue([{ name: 'forecast', ok: true, body: '{"t": 9}', contentType: 'application/json' }]);
    expect(await sourcesFor('H1', ONE, ask, now)).toEqual({ forecast: { ok: true, data: { t: 9 }, at: clock } });
    expect(ask).toHaveBeenCalledWith('H1', [{ name: 'forecast', address: 'https://example.com/f.json', everySeconds: 900 }]);
    clock += 14 * 60_000;
    await sourcesFor('h1', ONE, ask, now);
    expect(ask).toHaveBeenCalledTimes(1);
    clock += 2 * 60_000;
    await sourcesFor('H1', ONE, ask, now);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('is asked for once however many tiles want it at the same moment', async () => {
    let answer: (value: unknown) => void = () => undefined;
    const ask = vi.fn().mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const both = Promise.all([sourcesFor('H1', ONE, ask, now), sourcesFor('H1', ONE, ask, now)]);
    answer([{ name: 'forecast', ok: true, body: '1', contentType: 'application/json' }]);
    const [first, second] = await both;
    expect(ask).toHaveBeenCalledTimes(1);
    expect(first).toEqual(second);
  });

  it('keeps the last good answer while a failure is tried again, and tries a failure again sooner', async () => {
    const ask = vi.fn()
      .mockResolvedValueOnce([{ name: 'forecast', ok: false, error: 'Answered 500' }])
      .mockResolvedValueOnce([{ name: 'forecast', ok: true, body: '2', contentType: 'application/json' }]);
    expect(await sourcesFor('H1', ONE, ask, now)).toEqual({ forecast: { ok: false, reason: 'Answered 500' } });
    clock += SOONEST_MS + 1;
    expect((await sourcesFor('H1', ONE, ask, now)).forecast).toMatchObject({ ok: true, data: 2 });
  });

  it('says it is not available where the server cannot do it, and stops asking for a while', async () => {
    const ask = vi.fn().mockRejectedValue(new Error('Cannot query field "tileSources"'));
    expect(await sourcesFor('H1', ONE, ask, now)).toEqual({ forecast: { ok: false, reason: 'Not available here' } });
    await sourcesFor('H1', ONE, ask, now);
    expect(ask).toHaveBeenCalledTimes(1);
    clock += 11 * 60_000;
    await sourcesFor('H1', ONE, ask, now);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('says so when a tile has no home to fetch for', async () => {
    const ask = vi.fn();
    expect(await sourcesFor(undefined, ONE, ask, now)).toEqual({ forecast: { ok: false, reason: 'Not available here' } });
    expect(ask).not.toHaveBeenCalled();
  });

  it('answers for each name when the server leaves one out', async () => {
    const two = manifest({ a: { address: 'https://example.com/a' }, b: { address: 'https://example.com/b' } });
    const ask = vi.fn().mockResolvedValue([{ name: 'a', ok: true, body: 'x', contentType: 'text/plain' }]);
    const got = await sourcesFor('H1', two, ask, now);
    expect(got.a).toMatchObject({ ok: true, data: 'x' });
    expect(got.b).toEqual({ ok: false, reason: 'Could not be fetched' });
  });
});

it('5 minute reader can refresh an address another tile keeps for an hour', async () => {
  const ask = vi.fn().mockResolvedValue([{ name: 'forecast', ok: true, body: '12' }]);
  const view = (every: string) => manifest({ forecast: { address: 'https://example.com/forecast', every } });
  await sourcesFor('H1', view('1 hour'), ask, now);
  clock += 6 * 60000;
  await sourcesFor('H1', view('5 min'), ask, now);
  expect(ask).toHaveBeenCalledTimes(2);
});
it('another home can use a different feed after a transport failure', async () => {
  const ask = vi.fn().mockResolvedValue([{ name: 'b', ok: true, body: '7' }]);
  await sourcesFor('H1', ONE, vi.fn().mockRejectedValue(new Error('offline')), now);
  clock += 60000;
  const next = await sourcesFor('H2', manifest({ b: { address: 'https://example.org/b' } }), ask, now);
  expect(next.b.ok).toBe(true);
});

it('discards replies from a previous account even if the new account uses the same home', async () => {
  let finish!: (value: unknown) => void;
  const pending = sourcesFor(
    'H1',
    ONE,
    vi.fn().mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    ),
    now,
  );
  forgetSources();
  const ask = vi.fn().mockResolvedValue([{ name: 'forecast', ok: true, body: 'fresh' }]);
  await sourcesFor('H1', ONE, ask, now);
  finish([{ name: 'forecast', ok: true, body: 'private' }]);
  expect((await pending).forecast.ok).toBe(false);
  expect((await sourcesFor('H1', ONE, ask, now)).forecast).toMatchObject({ data: 'fresh' });
});
