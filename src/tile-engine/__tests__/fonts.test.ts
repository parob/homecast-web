import { afterAll, describe, expect, it, vi } from 'vitest';
import { createCoreEngine } from '../core';
import { FONT_FAMILIES, fontPartsFor } from '../kit/fonts';
import { TEST_ASSETS, input } from './assets';

const PICTURE = { width: 640, height: 360 };
const tile = (title: string, name: string) => ({ source: `export function draw() { return tile({ title: ${JSON.stringify(title)}, body: rows([{ mark: 'ok', name: ${JSON.stringify(name)}, state: 'OK' }]) }); }` });

describe('which parts of the font a tile\'s words need', () => {
  it('needs none for English, and names the part for everything else Inter draws', () => {
    expect(fontPartsFor('Kitchen 21.4° · café')).toEqual([]);
    // The accents of western Europe came with the engine; central Europe's did not.
    expect(fontPartsFor('Obývací pokoj · Küche · Señal')).toEqual([]);
    expect(fontPartsFor('Dětský pokoj')).toEqual(['latin-ext']);
    expect(fontPartsFor('Łazienka')).toEqual(['latin-ext']);
    expect(fontPartsFor('Çalışma odası')).toEqual(['latin-ext']);
    expect(fontPartsFor('Спальня')).toEqual(['cyrillic']);
    expect(fontPartsFor('Κουζίνα')).toEqual(['greek']);
    expect(fontPartsFor('Phòng ngủ')).toEqual(['vietnamese']);
    expect(fontPartsFor('Ґанок ἀ')).toEqual(['cyrillic', 'greek-ext']);
  });

  it('names none for what Inter does not draw', () => {
    expect(fontPartsFor('客厅 リビング 거실 غرفة חדר ห้อง 🏠')).toEqual([]);
  });

  it('looks for words in Inter first', () => {
    expect(FONT_FAMILIES[0]).toBe('Inter');
    expect(FONT_FAMILIES).toHaveLength(7);
  });
});

describe('a tile with names from another alphabet', () => {
  const moreFonts = vi.fn(TEST_ASSETS.moreFonts!);
  const engine = createCoreEngine({ ...TEST_ASSETS, moreFonts });
  afterAll(() => engine.close());

  it('is drawn, fetching each part of the font once and only when a tile needs it', async () => {
    expect((await engine.draw(tile('Kitchen', 'Back Door'), input(), PICTURE)).problems).toEqual([]);
    expect(moreFonts).not.toHaveBeenCalled();

    const drawn = await engine.draw(tile('Obývací pokoj · Łazienka', 'Спальня'), input(), PICTURE);
    expect(drawn.problems).toEqual([]);
    expect(moreFonts.mock.calls.map((call) => call[0])).toEqual(['latin-ext', 'cyrillic']);
    // Every letter is drawn: the same tile in English letters of the same count has as many shapes.
    const shapes = (svg: unknown) => String(svg).match(/<use /g)?.length ?? 0;
    expect(shapes(drawn.picture!.data)).toBe(shapes((await engine.draw(tile('Obyvaci pokoj · Lazienka', 'Cnanbha'), input(), PICTURE)).picture!.data));

    // Again, and as a glance and a card: nothing is fetched twice.
    for (const size of [PICTURE, { ...PICTURE, view: 'glance' as const }, { width: 172, height: 172, view: 'card' as const, inset: { bottom: 44 } }]) {
      expect((await engine.draw(tile('Obývací pokoj', 'Спальня'), input(), size)).problems).toEqual([]);
    }
    expect(moreFonts).toHaveBeenCalledTimes(2);

    expect((await engine.draw(tile('Κουζίνα', 'Phòng ngủ'), input(), PICTURE)).problems).toEqual([]);
    expect(moreFonts.mock.calls.map((call) => call[0])).toEqual(['latin-ext', 'cyrillic', 'vietnamese', 'greek']);
  });

  it('still says so for a character no part of the font draws', async () => {
    const drawn = await engine.draw(tile('客厅', 'Lamp'), input(), PICTURE);
    expect(drawn.problems.map((problem) => problem.kind)).toEqual(['cannot_draw']);
    expect(drawn.problems[0].message).toContain('客');
  });
});

describe('where the rest of the font cannot be had', () => {
  it('says which characters it could not draw, as before', async () => {
    const plain = createCoreEngine({ ...TEST_ASSETS, moreFonts: undefined });
    expect((await plain.draw(tile('Спальня', 'Lamp'), input(), PICTURE)).problems.map((problem) => problem.kind)).toEqual(['cannot_draw']);
    plain.close();
    const broken = createCoreEngine({ ...TEST_ASSETS, moreFonts: async () => { throw new Error('offline'); } });
    expect((await broken.draw(tile('Спальня', 'Lamp'), input(), PICTURE)).problems.map((problem) => problem.kind)).toEqual(['cannot_draw']);
    broken.close();
  });
});

describe('optional fonts after a failed request', () => {
  it('can recover after losing a single font response', async () => {
    let calls = 0;
    const e = createCoreEngine({
      ...TEST_ASSETS,
      moreFonts: async (part) => {
        if (++calls === 1) throw new Error('temporary loss');
        return TEST_ASSETS.moreFonts!(part);
      },
    });
    try {
      const read = async () => (await e.draw(tile('Спальня', 'Lamp'), input(), PICTURE)).problems.map((p) => p.kind);
      const initial = await read();
      const second = await read();
      expect(initial).toEqual(['cannot_draw']);
      expect(second).toEqual([]);
    } finally {
      e.close();
    }
  });
  it('two concurrent renderings can use one optional font request', async () => {
    let calls = 0;
    const e = createCoreEngine({
      ...TEST_ASSETS,
      moreFonts: async (part) => {
        calls++;
        await new Promise((r) => setTimeout(r, 80));
        return TEST_ASSETS.moreFonts!(part);
      },
    });
    try {
      await e.draw(tile('Study', 'Lamp'), input(), PICTURE);
      const results = await Promise.all(
        [0, 1].map(async () => (await e.draw(tile('Спальня', 'Lamp'), input(), PICTURE)).problems.map((p) => p.kind)),
      );
      expect(calls).toBe(1);
      expect(results).toEqual([[], []]);
    } finally {
      e.close();
    }
  });
});
