import { afterAll, describe, expect, it } from 'vitest';
import { createCoreEngine } from '../core';
import { READY_MADE_TILES } from '../presets';
import { settingsFor } from '../manifest';
import { AT, HOME, TEST_ASSETS, input, line, stretch } from './assets';

/**
 * A tile that draws what a home recorded: what a program may ask for, what it
 * is handed, the pieces that draw it, and the ready-made tiles made of them.
 * The engine fetches nothing, so every stretch here is handed in.
 */
const engine = createCoreEngine(TEST_ASSETS);
afterAll(() => engine.close());
const PICTURE = { width: 640, height: 360 };
/** A whole picture, Apple Home's glance, and the cards a dashboard really has: wide, small and square, and wide and short. */
const VIEWS = [
  PICTURE, { ...PICTURE, view: 'glance' as const },
  { width: 354, height: 200, view: 'card' as const, inset: { bottom: 44 } }, { width: 172, height: 172, view: 'card' as const, inset: { bottom: 48 } },
  { width: 172, height: 105, view: 'card' as const, inset: { bottom: 46 } }, { width: 344, height: 150, view: 'card' as const, inset: { bottom: 70 } },
];
const program = (source: string) => ({ source });

describe('the history a program asks for', () => {
  const declares = async (history: string) => (await engine.check(program(`export const history = ${history}; export function draw() { return 'x'; }`))).manifest?.history;

  it('is read without drawing, with how far back in hours', async () => {
    expect(await declares(`{
      temps: { reading: 'temperature', of: 'home', span: '24 h', as: 'average' },
      week: { reading: 'humidity', of: { room: 'room' }, span: '7 days', as: 'each' },
      one: { reading: 'battery', of: { accessory: ' a1 ' }, span: '36 hours', as: 'low' },
    }`)).toEqual({
      temps: { reading: 'temperature', of: 'home', hours: 24, as: 'average' },
      week: { reading: 'humidity', of: { room: 'room' }, hours: 168, as: 'each' },
      one: { reading: 'battery', of: { accessory: 'a1' }, hours: 36, as: 'low' },
    });
  });

  it('is the whole home over a day, on average, where a program does not say', async () => {
    expect(await declares(`{ on: { reading: 'on' } }`)).toEqual({ on: { reading: 'on', of: 'home', hours: 24, as: 'average' } });
  });

  it('goes no further back than thirty days', async () => {
    expect(await declares(`{ year: { reading: 'temperature', span: '365 days' }, moment: { reading: 'temperature', span: '0.2 h' } }`))
      .toMatchObject({ year: { hours: 720 }, moment: { hours: 1 } });
  });

  it('drops what makes no sense, and keeps no more than four', async () => {
    expect(Object.keys((await declares(`{
      nothing: null, words: 'temperature', unnamed: { of: 'home' }, odd: { reading: 'not a reading' },
      where: { reading: 'on', of: 'garden' }, both: { reading: 'on', of: { room: 'a', accessory: 'b' } }, empty: { reading: 'on', of: { room: '' } },
      when: { reading: 'on', span: 'a while' }, never: { reading: 'on', span: '0 h' }, how: { reading: 'on', as: 'median' },
      a: { reading: 'on' }, b: { reading: 'on' }, c: { reading: 'on' }, d: { reading: 'on' }, e: { reading: 'on' },
    }`))!)).toEqual(['a', 'b', 'c', 'd']);
    expect(await declares(`'history'`)).toEqual({});
  });

  it('is handed over as plain data, with what it ends on', async () => {
    const source = program(`export const history = { day: { reading: 'temperature' } };
      export function draw({ history }) { return html\`<p>\${history.day.points.length}|\${history.day.last}|\${history.day.name}|\${history.day.count}|\${String(history.day.missing)}</p>\`; }`);
    const drawn = await engine.draw(source, input({ history: { day: stretch(24, { count: 3 }) } }), PICTURE);
    expect(drawn.html).toBe('<p>96|21.73|County Hall|3|false</p>');
  });

  it('always says whether a stretch is missing, and a missing one has a reason and nothing to draw', async () => {
    const source = program(`export const history = { day: { reading: 'temperature' } };
      export function draw({ history }) { return html\`<p>\${String(history.day.missing)}|\${String(history.day.reason)}|\${history.day.points.length}</p>\`; }`);
    const said = async (day: unknown) => (await engine.draw(source, input({ history: { day } as never }), PICTURE)).html;
    expect(await said(stretch(24))).toBe('<p>false|undefined|96</p>');
    // A host that marks a stretch missing and leaves points in it is not believed about the points.
    expect(await said({ ...stretch(24), missing: true })).toBe('<p>true|unavailable|0</p>');
    expect(await said({ ...stretch(24), missing: true, reason: 'off' })).toBe('<p>true|off|0</p>');
    expect(await said('nonsense')).toBe('<p>true|unavailable|0</p>');
  });

  it('is there to read, marked missing, when its host had none to give', async () => {
    const source = program(`export const history = { day: { reading: 'temperature' }, week: { reading: 'temperature', as: 'each' } };
      export function draw({ history }) { return html\`<p>\${String(history.day.missing)}|\${history.day.reason}|\${history.day.points.length}|\${history.day.last}|\${history.week.each.length}|\${history.week.reason}</p>\`; }`);
    const drawn = await engine.draw(source, input({ history: { week: { from: 0, to: 1, name: '', points: [], count: 0, missing: true, reason: 'off' } } }), PICTURE);
    expect(drawn.html).toBe('<p>true|unavailable|0||0|off</p>');
    // An input from before history was in it draws the same way.
    const { history: _history, ...before } = input();
    expect((await engine.draw(source, before as never, PICTURE)).html).toBe('<p>true|unavailable|0||0|unavailable</p>');
  });
});

describe('the pieces that draw history', () => {
  const day = stretch(24, { count: 4, low: line(24, 18.4, 1.2, 0.05), high: line(24, 22.6, 1.9, -0.04) });
  const rooms = [{ name: 'Living', points: line(168, 21.8) }, { name: 'Kitchen', points: line(168, 20.6, 2.2, 0.1) }, { name: 'Bedroom 2', points: line(168, 18.9, 1, 0.3) }, { name: 'Wardrobe', points: line(168, 17, 1, 0.3) }];
  const history = { day, week: stretch(168, { points: [], count: 4, each: rooms }), month: stretch(720), flat: stretch(24, { points: [{ t: AT.ms - 3_600_000, v: 20 }] }) };

  /** Draws `body` in every view and says what was wrong with any of them. */
  async function everywhere(body: string): Promise<{ html: string; wrong: unknown[] }> {
    const source = program(`export function draw({ history }) { return tile({ title: 'History', body: ${body} }); }`);
    const wrong: unknown[] = [];
    let html = '';
    for (const size of VIEWS) {
      // Count only the original graph paths, without decorative artwork.
      const drawn = await engine.draw({ ...source, appearance: { theme: 'classic' } }, input({ history }), size);
      html = drawn.html ?? '';
      if (drawn.problems.length || !drawn.picture) wrong.push({ size, problems: drawn.problems });
    }
    return { html, wrong };
  }

  it('a graph draws one line, with what it ends on and the time under it', async () => {
    const { html, wrong } = await everywhere(`graph(history.day.points, { unit: '°', places: 1 })`);
    expect(wrong).toEqual([]);
    expect(html.match(/<path /g)).toHaveLength(1);
    expect(html).toContain('<span class="hc-graph-end-text">21.7°</span>');
    expect(html).toContain('<div class="hc-axis"><span>07:10</span><span>15:10</span><span>23:10</span><span>Now</span></div>');
  });

  it('a graph of a stretch of history draws its band, and reads the band at its end', async () => {
    const { html, wrong } = await everywhere(`graph(history.day, { places: 1 })`);
    expect(wrong).toEqual([]);
    expect(html.match(/<path /g)).toHaveLength(2);
    expect(html).toContain('fill-opacity="0.16"');
    // The stretch's own unit, and the highest and the lowest it ends between.
    expect(html.match(/hc-graph-end-text">[^<]+/g)).toEqual(['hc-graph-end-text">24.5°', 'hc-graph-end-text">19.4°']);
  });

  it('a graph draws up to four lines, each named, a day at a time under a week', async () => {
    const { html, wrong } = await everywhere(`graph(history.week, { unit: '°', height: 20 })`);
    expect(wrong).toEqual([]);
    expect(html.match(/<path /g)).toHaveLength(4);
    expect(html.match(/hc-legend-name">[^<]+/g)?.map((name) => name.split('>')[1])).toEqual(['Living', 'Kitchen', 'Bedroom 2', 'Wardrobe']);
    expect(html.match(/hc-graph-end-text/g)).toHaveLength(4);
    expect(html.match(/hc-axis-cell[^>]*>[^<]*/g)?.map((cell) => cell.split('>')[1])).toEqual(['T', 'F', 'S', 'S', 'M', 'T', 'W', '']);
    // A fifth line is not drawn, and lines too many to label beside the graph are named above it only.
    const five = await everywhere(`graph([...history.week.each, { name: 'Hall', points: history.day.points }], { height: 12 })`);
    expect(five.wrong).toEqual([]);
    expect(five.html.match(/<path /g)).toHaveLength(4);
    expect(five.html).not.toContain('hc-graph-end-text');
  });

  it('a graph shades the range a reading should stay in, and takes its own words for the axis', async () => {
    const { html, wrong } = await everywhere(`graph(history.day.points, { zone: { from: 19, to: 21 }, axis: ['Yesterday', 'Today'], ends: false })`);
    expect(wrong).toEqual([]);
    expect(html).toContain('<rect ');
    expect(html).toContain('stroke-dasharray');
    expect(html).toContain('<div class="hc-axis"><span>Yesterday</span><span>Today</span></div>');
    expect(html).not.toContain('hc-graph-end-text');
  });

  it('a graph takes the range as a pair as well, and the band as yes, no or two lines of its own', async () => {
    // Written `[from, to]`, the range was not drawn and nothing said so.
    const pair = await everywhere(`graph(history.day.points, { zone: [21, 19] })`);
    expect(pair.wrong).toEqual([]);
    expect(pair.html).toContain('<rect ');
    expect((await everywhere(`graph(history.day.points, { zone: [19] })`)).html).not.toContain('<rect ');
    // `band: true` used to take the band away: `true` has no low or high of its own.
    const yes = await everywhere(`graph(history.day, { band: true })`);
    expect(yes.html).toContain('fill-opacity="0.16"');
    const no = await everywhere(`graph(history.day, { band: false })`);
    expect(no.wrong).toEqual([]);
    expect(no.html).not.toContain('fill-opacity="0.16"');
    expect(no.html.match(/hc-graph-end-text/g)).toHaveLength(1);
    const given = await everywhere(`graph(history.day.points, { band: { low: history.day.low, high: history.day.high } })`);
    expect(given.html).toContain('fill-opacity="0.16"');
    // A band asked for where the stretch has none is simply not drawn.
    expect((await everywhere(`graph(history.day.points, { band: true })`)).html).not.toContain('fill-opacity="0.16"');
  });

  it('a graph dates a month, draws a single reading, and draws nothing where there is nothing', async () => {
    const month = await everywhere(`[graph(history.month, { height: 8 }), graph(history.flat, { axis: false, height: 8 })]`);
    expect(month.wrong).toEqual([]);
    expect(month.html).toContain('<span>10 Nov</span><span>20 Nov</span><span>30 Nov</span><span>Now</span>');
    expect(month.html).toContain(' l0.01 0');
    const nothing = await everywhere(`[words('Nothing'), graph([]), graph(null), graph({ missing: true }), daybars([]), axis()]`);
    expect(nothing.wrong).toEqual([]);
    expect(nothing.html).not.toContain('<svg');
  });

  it('an axis on its own spreads its words, or sets each in its share of the width', async () => {
    const { html, wrong } = await everywhere(`[columns([3, 5, 2, 6], { now: 3 }), axis(['Mon', 'Tue', 'Wed', 'Thu'], { between: true }), axis(['Start', 'End'])]`);
    expect(wrong).toEqual([]);
    expect(html.match(/hc-axis-cell/g)).toHaveLength(4);
  });

  it('daybars draw a value for each day, and say what today\'s is', async () => {
    const { html, wrong } = await everywhere(`daybars([19.2, 20.4, null, 21.7, 20.1, 19.8, 22.3], ['F', 'S', 'S', 'M', 'T', 'W', 'T'], { now: 6, unit: '°', places: 1, min: 15 })`);
    expect(wrong).toEqual([]);
    expect(html.match(/hc-daybar-label/g)).toHaveLength(7);
    expect(html).toContain('<div class="hc-daybar hc-daybar-now"><span class="hc-daybar-value">22.3°</span>');
    expect(html.match(/hc-daybar-value">[^<]/g)).toHaveLength(1);
  });

  it('days makes a line into a value for each day, which daybars draw', async () => {
    const source = program(`export function draw({ history }) {
      const week = days(history.week.each[0].points, 'high');
      return html\`<p>\${week.labels.join('')}|\${week.now}|\${week.values.map((v) => round(v, 1)).join(',')}|\${round(days(history.day.points).values[1], 2)}</p>\`;
    }`);
    expect((await engine.draw(source, input({ history }), PICTURE)).html).toBe('<p>TFSSMTWT|7|23.2,23.3,23.3,23.3,23.3,23.3,23.3,23.3|21.34</p>');
    const { wrong } = await everywhere(`(() => { const week = days(history.week.each[0].points); return daybars(week.values, week.labels, { now: week.now, unit: '°', min: 18 }); })()`);
    expect(wrong).toEqual([]);
  });

  it('a faint graph is drawn behind what the tile says', async () => {
    const { html, wrong } = await everywhere(`behind(graph(history.day, { faint: true }), figure('21.7', '°'), line('Last 24 hours', { quiet: true }))`);
    expect(wrong).toEqual([]);
    expect(html).toContain('<div class="hc-behind"><div class="hc-behind-back"><svg ');
    expect(html).not.toContain('hc-axis');
  });

  it('says quietly that there is no history, and why when recording is off', async () => {
    const { html, wrong } = await everywhere(`[noHistory(history.day), noHistory({ reason: 'off' })]`);
    expect(wrong).toEqual([]);
    expect(html).toContain('<div class="hc-line hc-quiet">No history yet</div><div class="hc-line hc-quiet">History is off</div>');
  });

  it('never lets a name become markup', async () => {
    const source = program(`export function draw({ history }) { return tile({ body: graph(history.week, { unit: '<b>' }) }); }`);
    const named = { week: stretch(168, { points: [], each: [{ name: '<img src=x>', points: line(168, 20) }, { name: '"two"', points: line(168, 21) }] }) };
    const drawn = await engine.draw(source, input({ history: named }), PICTURE);
    expect(drawn.html).not.toContain('<img');
    expect(drawn.html).not.toContain('<b>');
    expect(drawn.html).toContain('&lt;img src=x&gt;');
  });
});

describe('the ready-made tiles that draw history', () => {
  const history = {
    day: stretch(24, { count: 4, low: line(24, 18.4, 1.2, 0.05), high: line(24, 22.6, 1.9, -0.04) }),
    week: stretch(168, { points: [], count: 5, each: [{ name: 'Living', points: line(168, 21.8) }, { name: 'Kitchen', points: line(168, 20.6, 2.2, 0.1) }, { name: 'Bedroom 2', points: line(168, 18.9, 1, 0.3) }, { name: 'Hall', points: line(168, 17, 1, 0.3) }] }),
    temperature: stretch(24, { name: 'Living Sensor', id: 'a1', points: line(24, 22.1) }),
  };
  const ready = (id: string) => READY_MADE_TILES.find((tile) => tile.id === id)!;
  async function everywhere(id: string, over: Parameters<typeof input>[0] = {}): Promise<{ html: string; wrong: unknown[] }> {
    const checked = await engine.check(ready(id));
    const wrong: unknown[] = [...checked.problems];
    let html = '';
    for (const size of VIEWS) {
      const drawn = await engine.draw({ ...ready(id), readyMade: id, appearance: { theme: 'classic' } }, input({ settings: settingsFor(checked.manifest!), history, ...over }), size);
      html = drawn.html ?? '';
      if (drawn.problems.length || !drawn.picture) wrong.push({ size, problems: drawn.problems });
    }
    return { html, wrong };
  }

  it('Home temperature draws the average now, how many rooms it is of, the day and the band', async () => {
    const { html, wrong } = await everywhere('home-temperature');
    expect(wrong).toEqual([]);
    expect(html).toContain('<span class="hc-cell-value">20.3°</span>');
    expect(html).toContain('Average of 4 rooms');
    expect(html.match(/<path /g)).toHaveLength(2);
    expect((await engine.check(ready('home-temperature'))).manifest?.history).toEqual({ day: { reading: 'temperature', of: 'home', hours: 24, as: 'average' } });
  });

  it('Home temperature says so quietly where there is no history, or recording is off', async () => {
    const none = await everywhere('home-temperature', { history: {} });
    expect(none.wrong).toEqual([]);
    expect(none.html).toContain('<span class="hc-cell-value">20.3°</span>');
    expect(none.html).toContain('No history yet');
    const off = await everywhere('home-temperature', { history: { day: { from: 0, to: 1, name: '', points: [], count: 0, missing: true, reason: 'off' } } });
    expect(off.wrong).toEqual([]);
    expect(off.html).toContain('History is off');
  });

  it('Rooms compared draws three rooms over a week, each named', async () => {
    const { html, wrong } = await everywhere('rooms-compared');
    expect(wrong).toEqual([]);
    expect(html.match(/<path /g)).toHaveLength(3);
    expect(html.match(/hc-legend-name">[^<]+/g)?.map((name) => name.split('>')[1])).toEqual(['Living', 'Kitchen', 'Bedroom 2']);
    const none = await everywhere('rooms-compared', { history: {} });
    expect(none.wrong).toEqual([]);
    expect(none.html).toContain('No history yet');
  });

  it('Reading with its day draws the reading large, with its day behind it', async () => {
    const { html, wrong } = await everywhere('reading-with-its-day');
    expect(wrong).toEqual([]);
    // No accessory is chosen yet, so it is the one the stretch of history is of.
    expect(html).toContain('<span class="hc-title">Living Sensor</span>');
    expect(html).toContain('<span>22.4°</span>');
    expect(html).toContain('Low 20.6° · High 23.6°');
    expect(html).toContain('hc-behind-back"><svg ');
  });

  it('Reading with its day draws the accessory that was chosen, and humidity where that is what it reads', async () => {
    const home = structuredClone(HOME);
    home.accessories.push({ id: 'a11', name: 'Bathroom Sensor', kind: 'sensor', roomId: 'r4', room: 'Hall', reachable: true, readings: { humidity: 61 } });
    const chosen = await everywhere('reading-with-its-day', { home, settings: { accessory: 'a11' }, history: { humidity: stretch(24, { name: 'Bathroom Sensor', id: 'a11', points: line(24, 60, 6), unit: '%' }) } });
    expect(chosen.wrong).toEqual([]);
    expect(chosen.html).toContain('<span class="hc-title">Bathroom Sensor</span>');
    expect(chosen.html).toContain('<span>61.0%</span>');
    const none = await everywhere('reading-with-its-day', { settings: { accessory: 'a3' }, history: {} });
    expect(none.wrong).toEqual([]);
    expect(none.html).toContain('<span>21.0°</span>');
    expect(none.html).toContain('No history yet');
    // An accessory with nothing to read says so instead of drawing a figure.
    const light = await everywhere('reading-with-its-day', { settings: { accessory: 'a2' }, history: {} });
    expect(light.wrong).toEqual([]);
    expect(light.html).toContain('Nothing to read here');
  });
});
