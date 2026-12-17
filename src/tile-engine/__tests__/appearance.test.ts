import { afterAll, describe, expect, it } from 'vitest';
import { NEW_TILE_APPEARANCE, defaultTheme, tilePalette, type TileAppearance } from '../appearance';
import { createCoreEngine } from '../core';
import { READY_MADE_TILES, readyMadeTile } from '../presets';
import { AT, TEST_ASSETS, input, stretch } from './assets';

const engine = createCoreEngine(TEST_ASSETS);
afterAll(() => engine.close());
const size = { width: 640, height: 360, view: 'glance' as const };
const source = `export function draw({ history }) {
  return tile({ title: 'Bedroom temperature', body: graph(history.day, { unit: '°', places: 1 }) });
}`;
const day = stretch(24, { points: [19.1, 22.4, 20.2, 20.8].map((v,i) => ({ t: AT.ms - [24,8,1,0][i]*3600000, v })) });
const data = input({ history: { day, temperature: day } });

describe('tile appearance', () => {
  it('keeps colours, layouts and numeric limits from imported JSON within the supported values', () => {
    const unsafe = { theme: '__proto__', start: 'red;}', ink: 'url(abc)', chart: 'bad', weight: 12, target: [22,19] };
    expect(tilePalette(unsafe as unknown as TileAppearance)).toEqual(tilePalette());
    expect(tilePalette({ target: [0,Infinity] }).target).toBeUndefined();
    expect(tilePalette({ background: 'solid', start: '#4512CA' }).end).toBe('#4512CA');
    expect(defaultTheme('clock')).toBe('blue');
  });

  it('uses Daybreak on a single graph with no saved choices and keeps the same layout for Apple Home', async () => {
    const svg = await engine.draw({ source }, data, size);
    const jpeg = await engine.draw({ source }, data, { ...size, width: 1280, height: 720 }, 'jpeg');
    expect(svg.problems).toEqual([]);
    expect(jpeg.problems).toEqual([]);
    expect(jpeg.html).toBe(svg.html);
    expect(jpeg.picture?.data).toBeInstanceOf(Uint8Array);
    expect(svg.html).toContain('hc-area');
    expect(svg.html).toContain('20.8°');
    expect(svg.html).toContain('+0.6° in 1 hour');
    expect(svg.html).toContain('Low 19.1° · High 22.4°');
    expect(svg.html).not.toContain('°C');
  });

  it('uses quiet artwork and a labelled trace without icons for new tiles', async () => {
    const appearance = NEW_TILE_APPEARANCE;
    expect(tilePalette(appearance)).toMatchObject({ theme: 'ember', weight: 600, artwork: 'hills' });
    const drawing = await engine.draw({ source, appearance }, data, size);
    const live = await engine.draw({ source, appearance }, data, { ...size, width: 1280, height: 720 }, 'jpeg');
    expect(live.problems).toEqual([]);
    expect(live.html).toBe(drawing.html);
    expect(drawing.html).toContain('stroke="#ffc584"');
    expect(drawing.html).toContain('+0.6° in 1 hour');
    expect(drawing.html).not.toMatch(/hc-trend"><svg|url\(#ridge\)/);
    expect(drawing.html?.match(/class="hc-degree-tick"/g)).toHaveLength(3);
    const plain = await engine.draw({ source, appearance: { ...appearance, background: 'solid', accent: '#89beff', detail: 'simple' } }, data, size);
    expect(plain.html).toContain('stroke="#89beff"');
    expect(plain.html).not.toMatch(/960 540|hc-degree-tick|hc-axis|hc-trend/);
  });

  it('can draw every preset in Ember', async () => {
    for (const ready of READY_MADE_TILES) {
      const drawing = await engine.draw({ source: ready.source, readyMade: ready.id, appearance: NEW_TILE_APPEARANCE }, data, size);
      expect(drawing.problems, ready.id).toEqual([]);
      expect(drawing.picture, ready.id).toBeDefined();
    }
  });

  it('keeps the sunset chart tied to the readings and only expands known temperature units', async () => {
    const temperature = `export const history = { day: { reading: 'temperature', of: 'home', span: '24 h' } };\n` + source;
    const result = await engine.draw({ source: temperature }, data, size);
    expect(result.problems).toEqual([]);
    expect(result.html).toContain('url(#glow)');
    expect(result.html).toContain('url(#ridge)');
    expect(result.html).toContain('>20.8</span><span class="hc-degrees">°C');
    // After the label gutter the 24 h series runs from x=77 to x=638.
    // The peak is 16 hours in. Both samples use the same scale as the rules.
    expect(result.html).toContain('M77.00 94.00 C264.00 94.00 264.00 28.00 451.00 28.00');
    expect(result.html).toContain('M77 8v101 M264 8v101 M451 8v101 M638 8v101');
    const falling = stretch(24, { unit: '°F', points: [24,1,0].map((h,i) => ({ t: AT.ms - h*3600000, v: 72-i })) });
    const other = await engine.draw({ source: temperature }, input({ history: { day: falling } }), size);
    expect(other.problems).toEqual([]);
    expect(other.html).toContain('>°F</span>');
    expect(other.html).toContain('-1.0° in 1 hour');
    const simple = await engine.draw({ source: temperature, appearance: { detail: 'simple' } }, data, size);
    expect(simple.html).not.toMatch(/hc-trend|hc-axis|hc-degree-tick|Low |High /);
  });

  it.each([
    [[18.2, 22.4, 20.8], ['22°', '20°', '18°']],
    [[16.4, 17.2, 16.6], ['17.5°', '17°', '16.5°']],
    [[20, 20, 20], ['20.5°', '20°', '19.5°']],
    [[-10.5, -10, -10.5], ['-9.5°', '-10°', '-10.5°']],
    [[68, 72, 69], ['72°', '70°', '68°']],
  ])('draws three legible guides for %j', async (values, labels) => {
    const points = values.map((v,i) => ({ t: AT.ms - (2-i)*3600000, v }));
    const given = input({ history: { day: stretch(24, { points }) } });
    const result = await engine.draw({ source }, given, size);
    expect(result.problems).toEqual([]);
    const ticks = result.html!.matchAll(/class="hc-degree-tick"[^>]*>\s*<span[^>]*>([^<]+)</g);
    expect(Array.from(ticks, match => match[1])).toEqual(labels);
    expect(result.html).not.toMatch(/NaN|Infinity/);
    expect(result.html?.match(/M[0-9]+ (?:16|56|96)H638/g)).toHaveLength(3);
  });

  it('respects hidden axes, non-degree readings and other layouts', async () => {
    for (const program of [
      { source: source.replace("unit: '°'", "unit: '°', axis: false") },
      { source: source.replace("unit: '°'", "unit: '%'") },
      { source, appearance: { theme: 'blue' as const } },
    ]) {
      const drawing = await engine.draw(program, data, size);
      expect(drawing.problems).toEqual([]);
      expect(drawing.html).not.toContain('hc-degree-tick');
    }
  });

  it('mixes art and chart, and leaves gaps in columns for missing samples', async () => {
    const bars = await engine.draw({ source, appearance: { theme: 'blue' } }, data, size);
    expect(bars.html?.match(/<rect /g)).toHaveLength(3);
    expect(bars.html).toContain('Now');
    const dial = await engine.draw({ source, appearance: { theme: 'blue', chart: 'dial', accent: '#ffeedd', target: [18,20] } }, data, size);
    expect(dial.problems).toEqual([]);
    expect(dial.html).toContain('Above target');
    expect(dial.html).toContain('18–20°');
    expect(dial.html).toContain('stroke="#ffeedd"');
    expect(dial.html).toContain('viewBox="0 14 100 74"');
    const minimal = await engine.draw({ source, appearance: { theme: 'garden', background: 'gradient', detail: 'simple' } }, data, size);
    expect(minimal.html).not.toMatch(/960 540|in 1 h|target|19.1°/);
  });

  it('preserves explicit graph bounds, composed bodies, Classic and warning tones', async () => {
    for (const changed of [
      source.replace("unit: '°'", 'min: 0'),
      source.replace('body: graph', "tone: 'alert', body: graph"),
      source.replace('body: graph', "body: [line('Important'), graph").replace('1 })', '1 })]'),
    ]) {
      const drawn = await engine.draw({ source: changed, appearance: { theme: 'garden' } }, data, size);
      expect(drawn.html).toContain('hc-graph-plot');
      expect(drawn.html).not.toContain('hc-reading');
      if (changed.includes('alert')) expect(drawn.html).not.toContain('0 0 960 540');
    }
    const classic = await engine.draw({ source, appearance: { theme: 'classic' } }, data, size);
    expect(classic.html).toContain('hc-graph-plot');
    expect(classic.html).not.toContain('hc-reading');
  });

  it('allows artwork to be mixed with a palette and lets alert colours be overridden explicitly', async () => {
    const alert = source.replace('body: graph', "tone: 'alert', body: graph");
    const result = await engine.draw({ source: alert, appearance: { theme: 'garden', artwork: 'dots', automaticTones: false } }, data, size);
    expect(result.html).toContain('hc-calm');
    expect(result.html).toContain('M12 14v.1');
    expect(result.html).toContain('hc-reading');
  });

  it('does not invent a change when there is no hour-old reading', async () => {
    const flat = stretch(24, { points: [24,0].map(h => ({ t: AT.ms - h*3600000, v: -1 })) });
    const result = await engine.draw({ source, appearance: { theme: 'garden' } }, input({ history: { day: flat } }), size);
    expect(result.html).toContain('-1.0°');
    expect(result.html).not.toMatch(/NaN|Infinity|in 1 h|target/);
  });

  it('draws every default preset and keeps live values and room counts on the history tiles', async () => {
    for (const ready of READY_MADE_TILES) {
      const drawing = await engine.draw({ source: ready.source, readyMade: ready.id }, data, size);
      expect(drawing.problems, ready.id).toEqual([]);
      expect(drawing.picture, ready.id).toBeDefined();
      if (ready.id === 'home-temperature') expect(drawing.html).toContain('Average of 4 rooms');
      if (ready.id === 'reading-with-its-day') expect(drawing.html).toContain('>22.4</span><span class="hc-degrees">°C');
    }
    const ready = readyMadeTile('reading-with-its-day')!;
    const empty = await engine.draw({ source: ready.source, readyMade: ready.id }, input(), size);
    expect(empty.html).not.toContain('hc-reading');
    expect(empty.picture).toBeDefined();
  });
});

it('gives a custom HTML drawing full control, with no injected artwork, header or chart', async () => {
  const source = `export function draw({settings}) {
    return html\`<div style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;background:#123456">
      <svg viewBox="0 0 40 40" style="height:10em;width:10em"><circle cx="20" cy="20" r="15" fill="#ffeed0"></circle></svg>
      <span style="font-size:6em;color:#ffffff">\${settings.caption}</span>
    </div>\`;
  }`;
  const drawing = await engine.draw({ source, appearance: { theme: 'daybreak' } }, input({ settings: { caption: 'A & B' } }), size);
  expect(drawing.problems).toEqual([]);
  expect(drawing.html).toContain('A &amp; B');
  expect(drawing.html).toContain('background:#123456');
  expect(drawing.html).not.toMatch(/hc-head|hc-tile|hc-reading|960 540/);
});
