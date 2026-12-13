import { afterAll, describe, expect, it } from 'vitest';
import { createCoreEngine } from '../core';
import { READY_MADE_TILES } from '../presets';
import { settingsFor } from '../manifest';
import { AT, BUSY_HOME, HOME, TEST_ASSETS, input } from './assets';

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
    const source = program(`globalThis.count = (globalThis.count ?? 0) + 1; export function draw({ settings }) { settings.x = 1; return html\`<p>\${globalThis.count}</p>\`; }`);
    const given = input();
    expect((await engine.draw(source, given, PICTURE)).html).toBe('<p>1</p>');
    expect((await engine.draw(source, given, PICTURE)).html).toBe('<p>1</p>');
    expect(given.settings).toEqual({});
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
    const drawn = await engine.draw(program(`export function draw() { return html\`<div class="hc-tile hc-calm"><span style="font-size: 19em; white-space: nowrap">123456789012345</span></div>\`; }`), input(), PICTURE);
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
      export const sources = { forecast: { address: 'https://example.com/f.json', every: '15 min' }, plain: { address: 'http://example.com' } };
      export function draw() { return 'x'; }`));
    expect(checked.problems).toEqual([]);
    expect(checked.manifest).toEqual({
      settings: { room: { kind: 'room', label: 'Room' }, count: { kind: 'number', default: 4 } },
      sources: { forecast: { address: 'https://example.com/f.json', every: '15 min' } },
      history: {},
      views: [],
    });
    expect(settingsFor(checked.manifest!, { count: 2, other: 1 })).toEqual({ room: null, count: 2 });
  });

  it('names the views a program draws apart, and nothing that is not one', async () => {
    const checked = await engine.check(program(`
      export const views = ['opened', 'card', 'opened', 'tile', 'sideways', 4];
      export function draw() { return 'x'; }`));
    expect(checked.manifest?.views).toEqual(['opened', 'card']);
    expect((await engine.check(program(`export const views = 'opened'; export function draw() { return 'x'; }`))).manifest?.views).toEqual([]);
  });

  it('tells a program which picture it is drawing', async () => {
    const says = program(`export function draw({ view }) { return tile({ title: view }); }`);
    const size = { width: 640, height: 360 };
    expect((await engine.draw(says, input(), { ...size, view: 'glance' })).html).toContain('>tile<');
    expect((await engine.draw(says, input(), { ...size, view: 'picture' })).html).toContain('>opened<');
    expect((await engine.draw(says, input(), { ...size, view: 'card' })).html).toContain('>card<');
    // Its host can say, whatever the size: an opened view drawn in a card's shape is still the opened view.
    expect((await engine.draw(says, input({ view: 'opened' }), { ...size, view: 'card' })).html).toContain('>opened<');
  });
});

describe('the ready-made tiles', () => {
  for (const ready of READY_MADE_TILES) {
    it(`${ready.name} draws with nothing wrong, as a picture, a glance and a card`, async () => {
      const checked = await engine.check(ready);
      expect(checked.problems).toEqual([]);
      const given = input({ settings: settingsFor(checked.manifest!) });
      // A whole picture, Apple Home's glance, and the cards a dashboard really has: wide, small and square, and wide and short.
      for (const size of [PICTURE, { ...PICTURE, view: 'glance' as const }, { width: 354, height: 200, view: 'card' as const, inset: { bottom: 44 } }, { width: 172, height: 172, view: 'card' as const, inset: { bottom: 48 } }, { width: 172, height: 105, view: 'card' as const, inset: { bottom: 46 } }, { width: 344, height: 150, view: 'card' as const, inset: { bottom: 70 } }]) {
        const drawn = await engine.draw(ready, given, size);
        expect({ ready: ready.id, size, problems: drawn.problems }).toEqual({ ready: ready.id, size, problems: [] });
      }
    });

    it(`${ready.name} fits a home with long names and a lot going on, down to the smallest card`, async () => {
      const checked = await engine.check(ready);
      for (const change of [(home: typeof BUSY_HOME) => home, (home: typeof BUSY_HOME) => { home.accessories.find((a) => a.name === 'Living Room Balcony Door Sensor')!.readings.open = true; return home; }]) {
        const given = input({ home: change(structuredClone(BUSY_HOME)), settings: settingsFor(checked.manifest!) });
        // The last is the card a program is tried at: a phone's, with the card's own name across its foot.
        for (const size of [PICTURE, { ...PICTURE, view: 'glance' as const }, { width: 354, height: 200, view: 'card' as const, inset: { bottom: 44 } }, { width: 172, height: 172, view: 'card' as const, inset: { bottom: 44 } }, { width: 172, height: 105, view: 'card' as const, inset: { bottom: 46 } }]) {
          const drawn = await engine.draw(ready, given, size);
          expect({ ready: ready.id, size, problems: drawn.problems }).toEqual({ ready: ready.id, size, problems: [] });
        }
      }
    });

    it(`${ready.name} draws in an empty home`, async () => {
      const checked = await engine.check(ready);
      const drawn = await engine.draw(ready, input({ home: { name: 'New home', rooms: [], accessories: [] }, settings: settingsFor(checked.manifest!) }), PICTURE);
      expect(drawn.problems).toEqual([]);
    });
  }
});

describe('the ready pieces look after themselves', () => {
  const draws = async (body: string, over = {}) => engine.draw(program(`export function draw({ home, now }) { return tile({ title: 'T', body: ${body} }); }`), input(over), PICTURE);

  it('draws a long figure and long words smaller, so they still fit', async () => {
    for (const body of [`figure('1,234,567.8', 'kWh')`, `words('Wardrobe Motion Sensor in the spare bedroom is open')`, `[words('Front Door Lock is unlocked'), line('12 min')]`]) {
      const drawn = await draws(body);
      expect({ body, problems: drawn.problems }).toEqual({ body, problems: [] });
    }
    expect((await draws(`figure('1,234,567.8', 'kWh')`)).html).toContain('hc-figure-s');
    expect((await draws(`figure(21, '°')`)).html).not.toMatch(/hc-figure-[ms]/);
  });

  it('says a tile does not fit when rows run into the foot of it', async () => {
    const drawn = await draws(`rows([1, 2, 3, 4, 5, 6, 7].map((n) => ({ mark: 'ok', name: 'Door ' + n, state: 'Closed' })))`);
    expect(drawn.problems.map((p) => p.kind)).toContain('does_not_fit');
  });

  it('says so for a glance whose words leave the middle Apple Home keeps', async () => {
    const wide = program(`export function draw() { return html\`<div class="hc-tile hc-calm" style="padding: 1em"><span style="font-size: 5em">At the very edge of the picture</span></div>\`; }`);
    expect((await engine.draw(wide, input(), { ...PICTURE, view: 'glance' })).problems.map((p) => p.kind)).toContain('does_not_fit');
  });

  it('shows the first face whose time has come, and the last when none has', async () => {
    const source = (leak: boolean, open: boolean) => `faces([
      { when: ${leak}, title: 'A', tone: 'alert', body: words('Leak') },
      { when: ${open}, title: 'B', tone: 'notice', body: words('Open') },
      { title: 'C', body: words('Calm') },
    ])`;
    const face = async (leak: boolean, open: boolean) => (await engine.draw(program(`export function draw() { return ${source(leak, open)}; }`), input(), PICTURE)).html!;
    expect(await face(true, true)).toContain('Leak');
    expect(await face(false, true)).toContain('Open');
    expect(await face(false, false)).toContain('Calm');
    expect(await face(false, false)).toContain('hc-calm');
  });

  it('draws faces with nothing to show as an empty tile, not an error', async () => {
    const drawn = await engine.draw(program(`export function draw() { return faces([{ when: false, body: words('x') }]); }`), input(), PICTURE);
    expect(drawn.problems).toEqual([]);
    expect(drawn.picture).toBeDefined();
  });

  it('colours blocks from coolest to warmest, and copes when all are the same or some are missing', async () => {
    const spread = await draws(`blocks([{ label: 'A', value: 18, text: '18°' }, { label: 'B', value: 22, text: '22°' }])`);
    expect(spread.html).toContain('rgb(39, 69, 107)');
    expect(spread.html).toContain('rgb(168, 96, 31)');
    expect(spread.problems).toEqual([]);
    const same = await draws(`blocks([{ label: 'A', value: 20 }, { label: 'B', value: 20 }])`);
    expect(same.problems).toEqual([]);
    const missing = await draws(`blocks([{ label: 'A', value: null }, { label: 'B' }])`);
    expect(missing.problems).toEqual([]);
    expect((await draws(`blocks([])`)).problems).toEqual([]);
  });

  it('gives a state its time when the home knows it, and null when it does not', async () => {
    const home = structuredClone(HOME);
    home.accessories[3].changed = { open: AT.ms - 12 * 60000 };
    const drawn = await engine.draw(program(`export function draw({ home, now }) {
      const door = home.accessory('Back Door'), lamp = home.accessory('Ceiling Light');
      return html\`<p>\${span(now.ms - door.since('open'))}|\${String(lamp.since('on'))}|\${String(door.since('nothing'))}</p>\`;
    }`), input({ home }), PICTURE);
    expect(drawn.html).toBe('<p>12 min|null|null</p>');
  });
});

describe('a tile keeps its heading and its signs in order', () => {
  it('cuts a long heading short, so what is at its right stays on the tile', async () => {
    for (const size of [PICTURE, { ...PICTURE, view: 'glance' as const }]) {
      const drawn = await engine.draw(program(`export function draw() { return tile({ title: 'Living Room Thermostat and Humidity Sensor', right: 'Living Room', body: figure(20.5, '°') }); }`), input(), size);
      expect({ size, problems: drawn.problems }).toEqual({ size, problems: [] });
    }
  });

  it('draws a degree or percent sign with its number, at the number\'s size', async () => {
    const html = async (call: string) => (await engine.draw(program(`export function draw() { return tile({ title: 'T', body: ${call} }); }`), input(), PICTURE)).html!;
    expect(await html(`figure(20.5, '°')`)).toContain('<span>20.5°</span><span class="hc-unit"></span>');
    expect(await html(`figure(48, '%')`)).toContain('<span>48%</span>');
    // A unit that is a word stays a small unit beside the number.
    expect(await html(`figure(1.8, 'kW')`)).toContain('<span>1.8</span><span class="hc-unit">kW</span>');
    expect(await html(`figure('', '°')`)).toContain('<span>°</span>');
  });
});

describe('what Apple Home shows of a tile in a room', () => {
  // Apple Home crops a still to its middle: three quarters of the width, two thirds of the height.
  // Drawn up to that line, a tile's words began exactly at the edge of Apple Home's tile.
  it('is drawn inside what survives the crop, with a margin', async () => {
    const size = { ...PICTURE, view: 'glance' as const };
    const drawn = await engine.draw(program(`export function draw() { return tile({ title: 'Lights on', right: '7 days', body: [bars([{ label: 'Living Room', value: 2, text: '2' }, { label: 'Kitchen', value: 1, text: '1' }]), line('The last line of the tile', { quiet: true })] }); }`), input(), size);
    expect(drawn.problems).toEqual([]);
    const places = [...String(drawn.picture!.data).matchAll(/<use [^>]*x="([0-9.]+)" y="([0-9.]+)"/g)].map((match) => ({ x: Number(match[1]), y: Number(match[2]) }));
    expect(places.length).toBeGreaterThan(20);
    const left = size.width / 8, top = size.height / 6;
    // At least 3% of the width in from each side of what survives, and inside it above and below.
    expect(Math.min(...places.map((place) => place.x))).toBeGreaterThanOrEqual(left + size.width * 0.03);
    expect(Math.max(...places.map((place) => place.x))).toBeLessThanOrEqual(size.width - left - size.width * 0.03);
    expect(Math.min(...places.map((place) => place.y))).toBeGreaterThanOrEqual(top + size.height * 0.03);
    expect(Math.max(...places.map((place) => place.y))).toBeLessThanOrEqual(size.height - top);
  });

  it('says so when words would be cut by the crop', async () => {
    const wide = await engine.draw(program(`export function draw() { return html\`<div class="hc-tile hc-calm" style="padding: 0"><div style="font-size: 8em; white-space: nowrap">These words run from one edge of the picture to the other</div></div>\`; }`), input(), { ...PICTURE, view: 'glance' as const });
    expect(wide.problems.map((problem) => problem.kind)).toContain('does_not_fit');
  });
});

describe('a small card says its main thing before it says everything', () => {
  const SMALL = { width: 172, height: 105, view: 'card' as const, inset: { bottom: 46 } };
  // Tall enough for everything at its full size.
  const WIDE = { width: 354, height: 330, view: 'card' as const, inset: { bottom: 44 } };
  const source = program(`export function draw() { return tile({ title: 'T', body: [words('Bedroom 2 Air Conditioner Power'), line('Not responding'), line('Next: Bedroom CA72 is not responding and 3 more', { quiet: true, spare: true })] }); }`);

  // A picture is letters as shapes, so what is drawn is counted, not read: one shape for each letter.
  const without = program(`export function draw() { return tile({ title: 'T', body: [words('Bedroom 2 Air Conditioner Power'), line('Not responding')] }); }`);
  const letters = async (of: { source: string }, size: Parameters<typeof engine.draw>[2]) => {
    const drawn = await engine.draw(of, input(), size);
    expect(drawn.problems).toEqual([]);
    return String(drawn.picture!.data).match(/<use /g)?.length ?? 0;
  };

  it('leaves out a line marked spare where keeping it would shrink the rest, and keeps it where there is room', async () => {
    expect(await letters(source, SMALL)).toBe(await letters(without, SMALL));
    expect(await letters(source, WIDE)).toBeGreaterThan(await letters(without, WIDE));
    // The whole picture and the glance always have it.
    for (const size of [PICTURE, { ...PICTURE, view: 'glance' as const }]) expect(await letters(source, size)).toBeGreaterThan(await letters(without, size));
  });

  it('still says what does not fit when nothing was marked spare', async () => {
    const all = program(`export function draw() { return tile({ title: 'T', body: [words('Bedroom 2 Air Conditioner Power'), line('Not responding'), line('Next: Bedroom CA72 is not responding and 3 more', { quiet: true }), line('And another line that is long enough to wrap around')] }); }`);
    expect((await engine.draw(all, input(), SMALL)).problems.map((problem) => problem.kind)).toEqual(['does_not_fit']);
  });

  it('gives a long name in a bar or a block the room it needs', async () => {
    const bars = await engine.draw(program(`export function draw() { return tile({ title: 'T', body: bars([{ label: 'Bedroom 2 Ensuite', value: 19.6, text: '19.6°' }, { label: 'Kitchen', value: 19.1, text: '19.1°' }]) }); }`), input(), PICTURE);
    expect(bars.problems).toEqual([]);
    // Every letter of the long name is drawn: cut short, it would end in an ellipsis and be fewer.
    const short = await engine.draw(program(`export function draw() { return tile({ title: 'T', body: bars([{ label: 'Bedroom 2 Ensuit', value: 19.6, text: '19.6°' }, { label: 'Kitchen', value: 19.1, text: '19.1°' }]) }); }`), input(), PICTURE);
    const count = (drawn: typeof bars) => String(drawn.picture!.data).match(/<use /g)?.length ?? 0;
    expect(count(bars)).toBe(count(short) + 1);
    // Six blocks, the last with a name longer than its share: it wraps, and nothing is pushed off the tile.
    const blocks = await engine.draw(program(`export function draw() { return tile({ title: 'T', body: blocks(['Bedroom 1', 'Bedroom 2', 'Living', 'Kitchen', 'Bathroom 1', 'Bedroom 2 Ensuite'].map((label, i) => ({ label, value: 16 + i, text: 16 + i + '°' }))) }); }`), input(), PICTURE);
    expect(blocks.problems).toEqual([]);
  });
});

describe('What needs me', () => {
  const ready = READY_MADE_TILES.find((tile) => tile.id === 'what-needs-me')!;
  const says = async (change: (home: typeof HOME) => void, at = AT) => {
    const home = structuredClone(HOME);
    change(home);
    const drawn = await engine.draw(ready, input({ home, now: at }), PICTURE);
    expect(drawn.problems).toEqual([]);
    return drawn.html!.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
  };
  const quiet = (home: typeof HOME) => { for (const a of home.accessories) { if (a.readings.open) a.readings.open = false; if (a.readings.low_battery) a.readings.low_battery = false; } };

  it('is calm, with the time, when nothing needs anyone', async () => {
    expect(await says(quiet)).toContain('|07:10|Nothing needs you|');
  });

  it('puts water before an open door, and names what is next', async () => {
    const said = await says((home) => { home.accessories.find((a) => a.id === 'a9')!.readings.leak = true; });
    expect(said).toContain('Water at Sink Sensor');
    expect(said).toContain('Next: Back Door is open');
    expect(await says((home) => { quiet(home); home.accessories.find((a) => a.id === 'a6')!.readings.locked = false; home.accessories.find((a) => a.id === 'a9')!.readings.low_battery = true; })).toContain('Next: Sink Sensor battery is low');
    expect(said).toMatch(/hc-alert|Kitchen/);
  });

  it('says how long a door has been open when the home knows, and nothing when it does not', async () => {
    const known = await says((home) => { quiet(home); const door = home.accessories.find((a) => a.id === 'a4')!; door.readings.open = true; door.changed = { open: AT.ms - 12 * 60000 }; });
    expect(known).toContain('|Back Door is open|12 min|');
    const unknown = await says((home) => { quiet(home); home.accessories.find((a) => a.id === 'a4')!.readings.open = true; });
    expect(unknown).toContain('|Back Door is open|');
    expect(unknown).not.toContain('min');
  });

  it('says "Just now" of something that has only just happened, never "0 min"', async () => {
    const fresh = await says((home) => { quiet(home); const door = home.accessories.find((a) => a.id === 'a4')!; door.readings.open = true; door.changed = { open: AT.ms - 20_000 }; });
    expect(fresh).toContain('|Back Door is open|Just now|');
    expect(fresh).not.toContain('0 min');
    const minute = await says((home) => { quiet(home); const door = home.accessories.find((a) => a.id === 'a4')!; door.readings.open = true; door.changed = { open: AT.ms - 60_000 }; });
    expect(minute).toContain('|Back Door is open|1 min|');
  });

  it('counts the rest when more than two things need a look', async () => {
    const said = await says((home) => { home.accessories.find((a) => a.id === 'a6')!.readings.locked = false; home.accessories.find((a) => a.id === 'a2')!.reachable = false; });
    expect(said).toMatch(/Next: .* and 2 more/);
  });
});
