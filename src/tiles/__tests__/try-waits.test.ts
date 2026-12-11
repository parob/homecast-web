import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TileHistory, TileSourceData } from '@/tile-engine';

const engine = { draw: vi.fn(), check: vi.fn(), close: vi.fn() };
vi.mock('@/tile-engine', async (real) => ({ ...(await real<typeof import('@/tile-engine')>()), tileEngine: () => engine }));

const seam = vi.hoisted(() => ({ programInput: vi.fn(), drawProgramTile: vi.fn() }));
vi.mock('../program', () => ({ programInput: seam.programInput, drawProgramTile: seam.drawProgramTile, wordsOf: () => 'Home temperature 20.3°' }));

import { SETTLE_MS, tryProgram } from '../try';

const HOME = { id: 'HOME-1', name: 'County Hall', accessories: [] };
const picture = { format: 'svg', data: '<svg></svg>', width: 640, height: 360 };
const here: TileHistory = { from: 0, to: 1, name: 'County Hall', points: [{ t: 0, v: 20 }], count: 1 };
const waiting: TileHistory = { from: 0, to: 1, name: 'County Hall', points: [], count: 0, missing: true, reason: 'waiting' };
const input = (history: Record<string, TileHistory>, sources: Record<string, TileSourceData> = {}) => ({ home: { name: 'County Hall', rooms: [], accessories: [] }, settings: {}, sources, history, now: { ms: 0, offsetMinutes: 0 } });
let n = 0;
const program = () => `export function draw() { return tile({ title: 'T${n++}' }); }`;

beforeEach(() => {
  vi.useFakeTimers();
  engine.check.mockReset();
  seam.programInput.mockReset();
  seam.drawProgramTile.mockReset().mockResolvedValue({ picture, html: '<p>x</p>', problems: [] });
});

afterEach(() => { vi.useRealTimers(); });

describe('a trial waits for what the program asked for', () => {
  it('draws once the history that was still being read is there', async () => {
    engine.check.mockResolvedValue({ manifest: { settings: {}, sources: {}, history: { day: { reading: 'temperature', of: 'home', hours: 24, as: 'average' } } }, problems: [] });
    seam.programInput.mockResolvedValueOnce(input({ day: waiting })).mockResolvedValueOnce(input({ day: waiting })).mockResolvedValue(input({ day: here }));
    const trying = tryProgram(program(), {}, HOME);
    await vi.advanceTimersByTimeAsync(2000);
    const tried = await trying;
    expect(tried.ok).toBe(true);
    expect(seam.programInput).toHaveBeenCalledTimes(3);
    // Nothing was drawn while it was waiting.
    expect(seam.drawProgramTile).toHaveBeenCalledTimes(3);
  });

  it('waits for an address still being fetched, too', async () => {
    engine.check.mockResolvedValue({ manifest: { settings: {}, sources: { weather: { address: 'https://example.com/w' } }, history: {} }, problems: [] });
    seam.programInput.mockResolvedValueOnce(input({}, { weather: { ok: false, reason: 'Still fetching' } })).mockResolvedValue(input({}, { weather: { ok: true, data: { t: 7 }, at: 0 } }));
    const trying = tryProgram(program(), {}, HOME);
    await vi.advanceTimersByTimeAsync(1000);
    expect((await trying).ok).toBe(true);
    expect(seam.programInput).toHaveBeenCalledTimes(2);
  });

  it('does not wait for ever: history that never arrives is drawn as it is', async () => {
    engine.check.mockResolvedValue({ manifest: { settings: {}, sources: {}, history: { day: { reading: 'temperature', of: 'home', hours: 24, as: 'average' } } }, problems: [] });
    seam.programInput.mockResolvedValue(input({ day: waiting }));
    const trying = tryProgram(program(), {}, HOME);
    await vi.advanceTimersByTimeAsync(SETTLE_MS + 1000);
    expect((await trying).ok).toBe(true);
    expect(seam.drawProgramTile).toHaveBeenCalledTimes(3);
  });

  it('does not wait at all for history that is off, missing or could not be read, or when nothing was asked for', async () => {
    engine.check.mockResolvedValue({ manifest: { settings: {}, sources: {}, history: { day: { reading: 'temperature', of: 'home', hours: 24, as: 'average' } } }, problems: [] });
    seam.programInput.mockResolvedValue(input({ day: { ...waiting, reason: 'off' } }));
    expect((await tryProgram(program(), {}, HOME)).ok).toBe(true);
    expect(seam.programInput).toHaveBeenCalledTimes(1);

    seam.programInput.mockClear();
    engine.check.mockResolvedValue({ manifest: { settings: {}, sources: {}, history: {} }, problems: [] });
    expect((await tryProgram(program(), {}, HOME)).ok).toBe(true);
    expect(seam.programInput).not.toHaveBeenCalled();
  });

  it('still tries the program when the home could not be read for the wait', async () => {
    engine.check.mockResolvedValue({ manifest: { settings: {}, sources: {}, history: { day: { reading: 'temperature', of: 'home', hours: 24, as: 'average' } } }, problems: [] });
    seam.programInput.mockRejectedValue(new Error('no home'));
    expect((await tryProgram(program(), {}, HOME)).ok).toBe(true);
  });
});
