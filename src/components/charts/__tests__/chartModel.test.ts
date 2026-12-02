/**
 * The arithmetic of the one chart: what a line looks like, what it read at a
 * moment, and what its numbers are.
 */
import { describe, expect, it } from 'vitest';

import { chartCsv, lineNumbers, plotTimeChart, valuesAt, withUnit, type TimeSeries } from '../chartModel';

const HOUR = 3_600_000;
const line = (points: [number, number][], more: Partial<TimeSeries> = {}): TimeSeries =>
  ({ key: 'a', label: 'A', ink: 0, points, ...more });

describe('a line of changes', () => {
  it('runs flat to the next change and on to the end, never sloping between two', () => {
    const plot = plotTimeChart(
      { from: 0, to: 4 * HOUR, series: [line([[0, 10], [2 * HOUR, 20]], { held: true })] },
      400, 100, 0,
    );
    const d = plot.lines[0].d;
    // Across to the change, straight up, across to the end: no diagonal.
    expect(d).toMatch(/^M0,\d+(\.\d+)? H200 V\d+(\.\d+)? H400$/);
    expect(d).not.toContain('L');
  });

  it('lifts the pen where nothing was being recorded', () => {
    const plot = plotTimeChart(
      { from: 0, to: 4 * HOUR, series: [line([[0, 10]], { held: true, gaps: [[HOUR, 2 * HOUR]] })] },
      400, 100, 0,
    );
    // Two strokes: up to the gap, and from its end.
    expect(plot.lines[0].d.match(/M/g)).toHaveLength(2);
    expect(plot.lines[0].d).toContain('H100');
    expect(plot.lines[0].d).toContain('M200,');
  });

  it('joins averages with a slope, since no value stood between them', () => {
    const plot = plotTimeChart({ from: 0, to: 2 * HOUR, series: [line([[0, 10], [2 * HOUR, 20]])] }, 400, 100, 0);
    expect(plot.lines[0].d).toContain('L400,');
  });
});

describe('the scale', () => {
  it('is shared by every line, the compared stretch included', () => {
    const plot = plotTimeChart({
      from: 10 * HOUR,
      to: 12 * HOUR,
      series: [line([[10 * HOUR, 18], [11 * HOUR, 20]])],
      compare: { from: 0, series: [line([[0, 12], [HOUR, 25]])] },
    }, 400, 100, 0);
    expect([plot.low, plot.high]).toEqual([12, 25]);
    // The other stretch is laid over this one: its start sits on this one's.
    expect(plot.ghosts[0].d.startsWith('M0,')).toBe(true);
  });

  it('keeps a level line off the floor, and can be pinned', () => {
    const level = plotTimeChart({ from: 0, to: HOUR, series: [line([[0, 5]])] }, 400, 100, 0);
    expect([level.low, level.high]).toEqual([4, 6]);
    const pinned = plotTimeChart({ from: 0, to: HOUR, series: [line([[0, 40]])], scale: { min: 0, max: 100 } }, 400, 100, 0);
    expect([pinned.low, pinned.high]).toEqual([0, 100]);
  });

  it('numbers no half-way mark on a scale that counts whole things', () => {
    const counting = { from: 0, to: HOUR, series: [line([[0, 1]], { held: true })] };
    expect(plotTimeChart({ ...counting, scale: { min: 0, max: 1 } }, 400, 200, 0).ticks.map(t => t.label)).toEqual(['1', '0']);
    expect(plotTimeChart({ ...counting, scale: { min: 0, max: 4 } }, 400, 200, 0).ticks.map(t => t.label)).toEqual(['4', '2', '0']);
    // A measure with a unit is not a count: 0 to 100% has a middle.
    expect(plotTimeChart({ ...counting, unit: '%', scale: { min: 0, max: 100 } }, 400, 200, 0).ticks).toHaveLength(3);
  });

  it('shades the spread behind an average, and makes room for it on the scale', () => {
    const plot = plotTimeChart({
      from: 0, to: 2 * HOUR,
      series: [line([[0, 20], [HOUR, 21]], { held: true })],
      spread: [[0, 18, 22], [HOUR, 19, 26]],
    }, 400, 100, 0);
    expect([plot.low, plot.high]).toEqual([18, 26]);
    expect(plot.band.startsWith('M0,')).toBe(true);
    expect(plot.band.endsWith('Z')).toBe(true);
    expect(plotTimeChart({ from: 0, to: HOUR, series: [line([[0, 5]])] }, 400, 100, 0).band).toBe('');
  });

  it('says Now at the end only when the chart runs up to now', () => {
    const model = { from: 0, to: 24 * HOUR, series: [line([[0, 5]])] };
    expect(plotTimeChart(model, 600, 100, 24 * HOUR).marks.at(-1)?.label).toBe('Now');
    expect(plotTimeChart(model, 600, 100, 72 * HOUR).marks.at(-1)?.label).not.toBe('Now');
  });
});

describe('what a line read', () => {
  const held = line([[0, 10], [2 * HOUR, 20]], { held: true });
  const joined = line([[0, 10], [2 * HOUR, 20]]);

  it('is the value that stood for a held line, and a point along the join otherwise', () => {
    expect(valuesAt([held, joined], HOUR)).toEqual([10, 15]);
  });

  it('is nothing before the first reading or inside a gap', () => {
    const late = line([[HOUR, 10]], { held: true, gaps: [[2 * HOUR, 3 * HOUR]] });
    expect(valuesAt([late], 0)).toEqual([null]);
    expect(valuesAt([late], 2.5 * HOUR)).toEqual([null]);
    expect(valuesAt([late], 3.5 * HOUR)).toEqual([10]);
  });

  it('averages a held line over time, not over how many times it changed', () => {
    // 10 for three hours, 20 for one: a plain mean of the readings says 15.
    const numbers = lineNumbers(line([[0, 10], [3 * HOUR, 20]], { held: true }), 0, 4 * HOUR);
    expect(numbers).toMatchObject({ min: 10, max: 20, avg: 12.5, latest: 20 });
    expect(lineNumbers(line([]), 0, HOUR)).toBeNull();
  });
});

describe('the readings as a file', () => {
  it('has a row per moment anything changed and a column per line', () => {
    const csv = chartCsv({ series: [
      line([[0, 10], [2 * HOUR, 20]], { held: true, label: 'Kitchen' }),
      line([[HOUR, 5.126]], { held: true, key: 'b', label: 'Hall, upstairs' }),
    ] });
    expect(csv.split('\n')).toEqual([
      'Time,Kitchen,"Hall, upstairs"',
      '1970-01-01T00:00:00.000Z,10,',
      '1970-01-01T01:00:00.000Z,10,5.13',
      '1970-01-01T02:00:00.000Z,20,5.13',
    ]);
  });
});

describe('a number with its unit', () => {
  it('sets a degree or percent sign against the number and a word apart from it', () => {
    expect(withUnit(19.46, '°')).toBe('19.5°');
    expect(withUnit(40, '%')).toBe('40%');
    expect(withUnit(12, 'W')).toBe('12 W');
    expect(withUnit(3, null)).toBe('3');
  });
});
