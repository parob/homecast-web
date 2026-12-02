/**
 * Recorded history turned into lines, and the small decisions around them.
 */
import { describe, expect, it } from 'vitest';

import { assignInks, counted, NO_INK, reach, sameHoursOn, stretchBefore, toTimeSeries, windowOnDay } from '../measureCharts';
import type { HistorySeriesData } from '@/lib/graphql/types';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const recorded = (more: Partial<HistorySeriesData>): HistorySeriesData => ({
  accessoryId: 'A', characteristicType: 'current_temperature', kind: 'numeric', unit: '°',
  resolution: 'raw', prevValue: null, points: [], states: [], stateBuckets: [], ...more,
} as HistorySeriesData);
const point = (ts: number, v: number) => ({ ts, min: v, avg: v, max: v, last: v, count: 1 });

describe('a recorded series as a line', () => {
  it('starts at the window edge with the value it opened on, and is held when raw', () => {
    const line = toTimeSeries(
      recorded({ prevValue: 18, points: [point(2 * HOUR, 19)], gaps: [{ fromTs: 3 * HOUR, toTs: 4 * HOUR }] }),
      HOUR, { key: 'k', label: 'Kitchen', ink: 2 },
    );
    expect(line.points).toEqual([[HOUR, 18], [2 * HOUR, 19]]);
    expect(line.held).toBe(true);
    expect(line.gaps).toEqual([[3 * HOUR, 4 * HOUR]]);
    expect(line.ink).toBe(2);
  });

  it('joins rolled-up averages, which no value stood between', () => {
    const line = toTimeSeries(recorded({ resolution: 'hourly', points: [point(0, 18)] }), 0, { key: 'k', label: 'K', ink: 0 });
    expect(line.held).toBe(false);
  });
});

describe('which colour a line gets', () => {
  const home = new Map(['Annex', 'Bedroom', 'Garden', 'Hall', 'Kitchen', 'Living', 'Study', 'Utility'].map((id, i) => [id, i]));

  it('is the thing\'s own, so a room is the same colour on every card', () => {
    expect(assignInks(['Annex', 'Kitchen'], home)).toEqual([0, 4]);
    expect(assignInks(['Kitchen'], home)).toEqual([4]);
  });

  it('is shared by two lines of the same thing', () => {
    expect(assignInks(['Kitchen', 'Kitchen'], home)).toEqual([4, 4]);
  });

  it('is the next one free when its own is taken, and none once all six are', () => {
    // Study's own (6) wraps onto Annex's, so it takes the first free.
    expect(assignInks(['Annex', 'Study'], home)).toEqual([0, 1]);
    const all = assignInks([...home.keys()], home);
    expect(all.slice(0, 6)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(all.slice(6)).toEqual([NO_INK, NO_INK]);
  });
});

describe('words around a chart', () => {
  it('gives the reach of the readings, leaving targets out', () => {
    const series = [
      { key: 'a', label: 'A', ink: 0, points: [[0, 15.3], [HOUR, 19.2]] as [number, number][] },
      { key: 't', label: 'Target', ink: 0, dashed: true, points: [[0, 30]] as [number, number][] },
    ];
    expect(reach({ series, from: 0, to: 2 * HOUR, unit: '°' })).toBe('15.3° to 19.2°');
    expect(reach({ series: [series[1]], from: 0, to: HOUR, unit: '°' })).toBeNull();
  });

  it('counts in words and names the stretch before', () => {
    expect(counted(1, 'room')).toBe('1 room');
    expect(counted(4, 'room')).toBe('4 rooms');
    expect(stretchBefore(DAY)).toBe('the day before');
    expect(stretchBefore(7 * DAY)).toBe('the week before');
    expect(stretchBefore(6 * HOUR)).toBe('the 6 hours before');
    expect(stretchBefore(30 * DAY)).toBe('the 30 days before');
  });
});

describe('picking a day', () => {
  it('compares the same hours on that day', () => {
    const windowFrom = new Date(2026, 11, 1, 20, 16).getTime();
    const picked = new Date(2026, 10, 12, 9, 0);
    expect(new Date(sameHoursOn(picked, windowFrom))).toEqual(new Date(2026, 10, 12, 20, 16));
  });

  it('looks at the whole of that day, or the range from that morning, never past now', () => {
    const day = new Date(2026, 10, 12, 15, 30);
    const midnight = new Date(2026, 10, 12).getTime();
    const farOff = new Date(2027, 0, 1).getTime();
    expect(windowOnDay(day, 6 * HOUR, farOff)).toEqual({ from: midnight, to: midnight + DAY });
    expect(windowOnDay(day, 7 * DAY, farOff)).toEqual({ from: midnight, to: midnight + 7 * DAY });
    // Today: up to now, since nothing has been recorded after it.
    expect(windowOnDay(day, DAY, midnight + 10 * HOUR)).toEqual({ from: midnight, to: midnight + 10 * HOUR });
  });
});
