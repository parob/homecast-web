import { KIT_VERSION } from '@/tile-engine';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const engine = { draw: vi.fn(), check: vi.fn(), close: vi.fn() };
vi.mock('@/tile-engine', async (real) => ({ ...(await real<typeof import('@/tile-engine')>()), tileEngine: () => engine }));

import { PROGRAM_LIMIT, tryProgram } from '../try';

const HOME = { name: 'County Hall', accessories: [] };
const MANIFEST = { settings: { rooms: { kind: 'number', default: 4 } }, buttons: [], sources: {} };
// A program that draws its opened view and its card apart from its one picture.
const APART = { ...MANIFEST, views: ['opened', 'card'] };
const picture = { format: 'svg', data: '<svg></svg>', width: 640, height: 360 };
// Each test gets its own program text: what a program declares is remembered by its text.
let n = 0;
const program = () => `export function draw() { return tile({ title: 'T${n++}' }); }`;

beforeEach(() => {
  engine.check.mockReset().mockResolvedValue({ manifest: MANIFEST, problems: [] });
  engine.draw.mockReset().mockResolvedValue({ picture, html: '<div class="hc-tile"><span>Warmest rooms</span><span>Living</span></div>', problems: [] });
});

describe('a program is tried before it is kept', () => {
  it('is drawn once, as the one picture a tile is, and says what the tile says', async () => {
    const tried = await tryProgram(program(), { rooms: 2 }, HOME);
    expect(tried).toEqual({ ok: true, manifest: MANIFEST, problems: [], words: 'Warmest rooms Living', kit: KIT_VERSION });
    expect(engine.draw.mock.calls.map((call) => [call[2], call[3]])).toEqual([
      [{ width: 640, height: 360, view: 'glance' }, 'svg'],
    ]);
    // What was chosen reaches the program, with its own defaults for the rest.
    expect(engine.draw.mock.calls[0][1]).toMatchObject({ settings: { rooms: 2 }, home: { name: 'County Hall' } });
  });

  it('tries the saved layout and palette with the real program, separate from its settings', async () => {
    const source = program();
    const style = { readyMade: 'home-temperature', appearance: { theme: 'blue', chart: 'dial' } } as const;
    await tryProgram(source, { rooms: 1 }, HOME, new Date(), style);
    expect(engine.draw.mock.calls[0][0]).toEqual({ source, ...style });
    expect(engine.draw.mock.calls[0][1].settings).toEqual({ rooms: 1 });
  });

  it('is not drawn when it cannot be read, and says why', async () => {
    engine.check.mockResolvedValue({ problems: [{ kind: 'error', message: 'SyntaxError: unexpected token', line: 3 }] });
    const tried = await tryProgram(program(), undefined, HOME);
    expect(tried).toEqual({ ok: false, problems: [{ kind: 'error', message: 'SyntaxError: unexpected token', line: 3 }], words: '', kit: KIT_VERSION });
    expect(engine.draw).not.toHaveBeenCalled();
  });

  it('fails when the program stops, and says the line', async () => {
    engine.draw.mockResolvedValue({ problems: [{ kind: 'error', message: 'TypeError: cannot read property name of null', line: 4 }] });
    const tried = await tryProgram(program(), {}, HOME);
    expect(tried.ok).toBe(false);
    // Wrong everywhere, so no one view is named.
    expect(tried.problems).toEqual([{ kind: 'error', message: 'TypeError: cannot read property name of null', line: 4 }]);
    expect(tried.words).toBe('');
  });

  it('fails when the program is too slow', async () => {
    engine.draw.mockResolvedValue({ problems: [{ kind: 'too_slow', message: 'The program took too long and was stopped.' }] });
    expect((await tryProgram(program(), {}, HOME)).ok).toBe(false);
  });

  it('says what could be better without naming a view, for a tile that is one picture', async () => {
    engine.draw.mockResolvedValue({ picture, html: '<p>A</p>', problems: [{ kind: 'does_not_fit', message: 'Does not fit in the tile: "Wardrobe".' }] });
    const tried = await tryProgram(program(), {}, HOME);
    expect(tried.ok).toBe(true);
    expect(tried.problems).toEqual([{ kind: 'does_not_fit', message: 'Does not fit in the tile: "Wardrobe".' }]);
  });

  it('draws the opened view and the card too, for a program that draws them apart', async () => {
    engine.check.mockResolvedValue({ manifest: APART, problems: [] });
    await tryProgram(program(), {}, HOME);
    expect(engine.draw.mock.calls.map((call) => call[2])).toEqual([
      { width: 640, height: 360, view: 'picture' },
      { width: 640, height: 360, view: 'glance' },
      { width: 172, height: 105, view: 'card', inset: { top: 8, right: 8, bottom: 8, left: 8 } },
    ]);
  });

  it('passes with what could be better, and says which picture it is about', async () => {
    engine.check.mockResolvedValue({ manifest: APART, problems: [] });
    engine.draw
      .mockResolvedValueOnce({ picture, html: '<p>A</p>', problems: [{ kind: 'too_small', message: 'Too small to read at a glance: "x".' }] })
      .mockResolvedValueOnce({ picture, html: '<p>A</p>', problems: [
        { kind: 'too_small', message: 'Too small to read at a glance: "x".' },
        { kind: 'does_not_fit', message: 'Does not fit in the tile: "Wardrobe".' },
      ] });
    const tried = await tryProgram(program(), {}, HOME);
    expect(tried.ok).toBe(true);
    expect(tried.problems).toEqual([
      { kind: 'too_small', message: 'Too small to read at a glance: "x".', view: 'both' },
      { kind: 'does_not_fit', message: 'Does not fit in the tile: "Wardrobe".', view: 'glance' },
    ]);
  });

  it('fails when one of the pictures could not be drawn', async () => {
    engine.check.mockResolvedValue({ manifest: APART, problems: [] });
    engine.draw
      .mockResolvedValueOnce({ picture, html: '<p>A</p>', problems: [] })
      .mockResolvedValueOnce({ problems: [{ kind: 'error', message: 'The tile could not be drawn: boom' }] });
    const tried = await tryProgram(program(), {}, HOME);
    expect(tried.ok).toBe(false);
    expect(tried.problems).toEqual([{ kind: 'error', message: 'The tile could not be drawn: boom', view: 'glance' }]);
    expect(tried.words).toBe('A');
  });

  it('refuses nothing, and a program too long to be a tile\'s', async () => {
    for (const nothing of [undefined, '', '   ', 42]) {
      expect(await tryProgram(nothing, {}, HOME)).toEqual({ ok: false, problems: [{ kind: 'error', message: 'There is no program to try.' }], words: '', kit: KIT_VERSION });
    }
    const long = await tryProgram('x'.repeat(PROGRAM_LIMIT + 1), {}, HOME);
    expect(long.ok).toBe(false);
    expect(long.problems[0].message).toBe('The program is longer than 20,000 characters.');
    expect(engine.check).not.toHaveBeenCalled();
  });

  it('takes settings that are not an object as none', async () => {
    await tryProgram(program(), ['a'], HOME);
    expect(engine.draw.mock.calls[0][1].settings).toEqual({ rooms: 4 });
  });
});

describe('where a tile does not fit', () => {
  it('is said for the small card alone when only the card is too small for it', async () => {
    engine.check.mockResolvedValue({ manifest: APART, problems: [] });
    engine.draw.mockImplementation(async (_program: unknown, _input: unknown, size: { view?: string }) => ({
      picture: { format: 'svg', data: '<svg></svg>', width: 1, height: 1 }, html: '<p>x</p>',
      problems: size.view === 'card' ? [{ kind: 'does_not_fit', message: 'Does not fit in the tile: "Hall".' }] : [],
    }));
    const tried = await tryProgram(program(), {}, HOME);
    expect(tried.ok).toBe(true);
    expect(tried.problems).toEqual([{ kind: 'does_not_fit', message: 'Does not fit in the tile: "Hall".', view: 'card' }]);
  });

  it('is said once, as both, when the opened view and the tile share it', async () => {
    engine.check.mockResolvedValue({ manifest: APART, problems: [] });
    engine.draw.mockImplementation(async (_program: unknown, _input: unknown, size: { view?: string }) => ({
      picture: { format: 'svg', data: '<svg></svg>', width: 1, height: 1 }, html: '<p>x</p>',
      problems: size.view === 'card' ? [] : [{ kind: 'too_small', message: 'Too small to read at a glance: "x".' }],
    }));
    expect((await tryProgram(program(), {}, HOME)).problems).toEqual([{ kind: 'too_small', message: 'Too small to read at a glance: "x".', view: 'both' }]);
  });
});
