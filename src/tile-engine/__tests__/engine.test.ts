import { afterAll, describe, expect, it } from 'vitest';
import { createCoreEngine } from '../core';
import { READY_MADE_TILES } from '../presets';
import { settingsFor } from '../manifest';
import { AT, HOME, TEST_ASSETS, input } from './assets';

const engine = createCoreEngine(TEST_ASSETS);
afterAll(() => engine.close());
const PICTURE = { width: 640, height: 360 };
const program = (source: string) => ({ source });

describe('a tile program is run and drawn', () => {
  it('draws what the program returns, as SVG by default', async () => {
    const drawn = await engine.draw(program(`export function draw({ home }) { return tile({ title: home.name, body: words('Hello') }); }`), input(), PICTURE);
    expect(drawn.problems).toEqual([]);
    expect(drawn.html).toContain('County Hall');
    expect(drawn.picture?.format).toBe('svg');
    expect(String(drawn.picture?.data)).toMatch(/^<svg/);
  });

  it('draws a JPEG for Apple Home and a PNG', async () => {
    const source = program(`export function draw() { return tile({ title: 'A', body: figure(21, '°') }); }`);
    const jpeg = (await engine.draw(source, input(), { width: 1280, height: 720 }, 'jpeg')).picture!;
    expect([...(jpeg.data as Uint8Array).slice(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    const png = (await engine.draw(source, input(), PICTURE, 'png')).picture!;
    expect([...(png.data as Uint8Array).slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
  });

  it('hands the program the home, with ways to ask it things', async () => {
    const drawn = await engine.draw(program(`export function draw({ home }) {
      const kitchen = home.room('kitchen');
      return html\`<p>\${kitchen.reading('temperature')}|\${home.count('on')}|\${home.where('open').map((a) => a.name)}|\${String(home.accessory('Front Door').reading('locked'))}|\${home.room('r1').accessories.length}</p>\`;
    }`), input(), PICTURE);
    expect(drawn.html).toBe('<p>21|1|Back Door|true|2</p>');
  });

  it('hands it the time of the place it is shown', async () => {
    const source = program(`export function draw({ now }) { return html\`<p>\${now.time} \${now.date} \${clock(now.ms + 3600000)} \${span(125 * 60000)}</p>\`; }`);
    expect((await engine.draw(source, input(), PICTURE)).html).toBe('<p>07:10 Thursday 10 December 08:10 2 h 5 min</p>');
    expect((await engine.draw(source, input({ now: { ms: AT.ms, offsetMinutes: -300 } }), PICTURE)).html).toContain('02:10 Thursday 10 December');
  });

  it('never lets words from outside become markup', async () => {
    const home = structuredClone(HOME);
    home.name = '<img src=x onerror=alert(1)> & "co"';
    const drawn = await engine.draw(program(`export function draw({ home }) { return tile({ title: home.name, body: words(home.name) }); }`), input({ home }), PICTURE);
    expect(drawn.html).not.toContain('<img');
    expect(drawn.html).toContain('&lt;img src=x onerror=alert(1)&gt; &amp; &quot;co&quot;');
  });
});

describe('a program is sealed', () => {
  it('has no network, page or storage to reach', async () => {
    const drawn = await engine.draw(program(`export function draw() {
      return html\`<p>\${[typeof fetch, typeof XMLHttpRequest, typeof WebSocket, typeof window, typeof self, typeof document, typeof localStorage, typeof indexedDB, typeof importScripts, typeof require, typeof process].join(',')}</p>\`;
    }`), input(), PICTURE);
    expect(drawn.html).toBe(`<p>${Array(11).fill('undefined').join(',')}</p>`);
  });

  it('cannot import anything', async () => {
    const drawn = await engine.draw(program(`import fs from 'fs'; export function draw() { return 'x'; }`), input(), PICTURE);
    expect(drawn.picture).toBeUndefined();
    expect(drawn.problems[0].kind).toBe('error');
  });

  it('is stopped when it runs too long', async () => {
    const started = Date.now();
    const drawn = await engine.draw(program(`export function draw() { while (true) {} }`), input(), PICTURE);
    expect(drawn.picture).toBeUndefined();
    expect(drawn.problems).toEqual([{ kind: 'too_slow', message: 'The program took too long and was stopped.' }]);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('is stopped when it takes too much memory', async () => {
    const small = createCoreEngine(TEST_ASSETS, { milliseconds: 5000, memoryBytes: 2 * 1024 * 1024, htmlBytes: 1000 });
    const drawn = await small.draw(program(`export function draw() { const a = []; while (true) a.push({ n: a.length }); }`), input(), PICTURE);
    small.close();
    expect(drawn.picture).toBeUndefined();
    expect(drawn.problems[0]).toMatchObject({ kind: 'error' });
    expect(drawn.problems[0].message).toMatch(/out of memory/);
  });

  it('keeps nothing from one run to the next', async () => {
    const source = program(`globalThis.count = (globalThis.count ?? 0) + 1; export function draw({ memory }) { memory.x = 1; return html\`<p>\${globalThis.count}</p>\`; }`);
    const given = input();
    expect((await engine.draw(source, given, PICTURE)).html).toBe('<p>1</p>');
    expect((await engine.draw(source, given, PICTURE)).html).toBe('<p>1</p>');
    expect(given.memory).toEqual({});
  });
});

describe('what went wrong is said, not thrown', () => {
  it('names the line of a mistake', async () => {
    const drawn = await engine.draw(program(`export function draw({ home }) {\n  const room = home.room('Attic');\n  return words(room.name);\n}`), input(), PICTURE);
    expect(drawn.picture).toBeUndefined();
    expect(drawn.problems[0]).toMatchObject({ kind: 'error', line: 3 });
    expect(drawn.problems[0].message).toMatch(/TypeError/);
  });

  it('says when the program has no draw, or does not parse', async () => {
    expect((await engine.check(program(`export const settings = {};`))).problems[0].message).toBe('The program does not export a draw function.');
    expect((await engine.check(program(`export function draw( {`))).problems[0].kind).toBe('error');
  });

  it('says when words do not fit in the tile', async () => {
    const drawn = await engine.draw(program(`export function draw() { return tile({ title: 'T', body: [figure('123456789012345')] }); }`), input(), PICTURE);
    expect(drawn.picture).toBeDefined();
    expect(drawn.problems.map((p) => p.kind)).toContain('does_not_fit');
  });

  it('says when words are too small to read at a glance', async () => {
    const drawn = await engine.draw(program(`export function draw() { return html\`<div class="hc-tile hc-calm"><span style="font-size: 1.5em">tiny words</span></div>\`; }`), input(), PICTURE);
    expect(drawn.problems).toEqual([{ kind: 'too_small', message: 'Too small to read at a glance: "tiny words".' }]);
  });

  it('says when a character cannot be drawn', async () => {
    const drawn = await engine.draw(program(`export function draw() { return tile({ title: 'T', body: words('完了') }); }`), input(), PICTURE);
    expect(drawn.problems.map((p) => p.kind)).toContain('cannot_draw');
  });
});

describe('what a program declares', () => {
  it('is read without drawing', async () => {
    const checked = await engine.check(program(`
      export const settings = { room: { kind: 'room', label: 'Room' }, count: { kind: 'number', default: 4 }, bad: { kind: 'nonsense' } };
      export const buttons = ['Fed', 'Walked', 'Fed', '', 'A', 'B', 'C'];
      export const sources = { forecast: { address: 'https://example.com/f.json', every: '15 min' }, plain: { address: 'http://example.com' } };
      export function draw() { return 'x'; }`));
    expect(checked.problems).toEqual([]);
    expect(checked.manifest).toEqual({
      settings: { room: { kind: 'room', label: 'Room' }, count: { kind: 'number', default: 4 } },
      buttons: ['Fed', 'Walked', 'A', 'B'],
      sources: { forecast: { address: 'https://example.com/f.json', every: '15 min' } },
    });
    expect(settingsFor(checked.manifest!, { count: 2, other: 1 })).toEqual({ room: null, count: 2 });
  });
});

describe('the ready-made tiles', () => {
  for (const ready of READY_MADE_TILES) {
    it(`${ready.name} draws with nothing wrong, as a picture, a glance and a card`, async () => {
      const checked = await engine.check(ready);
      expect(checked.problems).toEqual([]);
      const given = input({ settings: settingsFor(checked.manifest!) });
      for (const size of [PICTURE, { ...PICTURE, view: 'glance' as const }, { width: 354, height: 200, view: 'card' as const, inset: { bottom: 44 } }, { width: 172, height: 172, view: 'card' as const, inset: { bottom: 48 } }]) {
        const drawn = await engine.draw(ready, given, size);
        expect({ ready: ready.id, size, problems: drawn.problems }).toEqual({ ready: ready.id, size, problems: [] });
      }
    });

    it(`${ready.name} draws in an empty home`, async () => {
      const checked = await engine.check(ready);
      const drawn = await engine.draw(ready, input({ home: { name: 'New home', rooms: [], accessories: [] }, settings: settingsFor(checked.manifest!) }), PICTURE);
      expect(drawn.problems).toEqual([]);
    });
  }
});
