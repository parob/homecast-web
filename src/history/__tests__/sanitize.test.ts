import { describe, it, expect } from 'vitest';
import { sanitizeSeriesData, plausibleRange, withoutNoReadings } from '../sanitize';
import type { HistorySeriesData } from '@/lib/graphql/types';

const series = (type: string, avgs: number[], prevValue: number | null = null): HistorySeriesData => ({
  accessoryId: 'A', characteristicType: type, kind: 'numeric', unit: '°',
  resolution: 'raw', prevValue,
  points: avgs.map((v, i) => ({ ts: i * 1000, min: v, avg: v, max: v, last: v, count: 1 })),
  states: [], stateBuckets: [],
});

describe('sanitizeSeriesData', () => {
  it('drops the -40° radio-fault sentinel and keeps real readings', () => {
    const { data, droppedPoints } = sanitizeSeriesData(series('current_temperature', [21.2, -40, 21.4, -40, 21.6]));
    expect(droppedPoints).toBe(2);
    expect(data.points.map(p => p.avg)).toEqual([21.2, 21.4, 21.6]);
  });

  it('drops a bogus prevValue so LOCF cannot resurrect it', () => {
    const { data } = sanitizeSeriesData(series('current_temperature', [21], -40));
    expect(data.prevValue).toBeNull();
  });

  it('clamps rolled envelopes around a sane average', () => {
    const input = series('current_temperature', [21]);
    input.points[0].min = -40; // one glitch inside the hour
    const { data } = sanitizeSeriesData(input);
    expect(data.points[0].min).toBe(-25);
  });

  it('leaves in-range series untouched (same reference)', () => {
    const input = series('current_temperature', [20, 21, 22]);
    const { data, droppedPoints } = sanitizeSeriesData(input);
    expect(droppedPoints).toBe(0);
    expect(data).toBe(input);
  });

  it('has no rule for unbounded measures', () => {
    expect(plausibleRange('virtual_count')).toBeNull();
    expect(plausibleRange('current_temperature')).toEqual([-25, 50]);
  });
});

describe('a 0 that is no reading at all', () => {
  it('is set aside when the room around it was nowhere near freezing', () => {
    // An air conditioner with nothing to report: 16, 0, 15, 0, 16 through a day.
    const { data, noReadings } = sanitizeSeriesData(series('current_temperature', [16, 0, 15, 0, 16]));
    expect(noReadings).toBe(2);
    expect(data.points.map(p => p.avg)).toEqual([16, 15, 16]);
  });

  it('is kept when its neighbours are near zero too: outdoors in winter', () => {
    const { data, noReadings } = sanitizeSeriesData(series('current_temperature', [2, 0, -1, 0, 3]));
    expect(noReadings).toBe(0);
    expect(data.points).toHaveLength(5);
  });

  it('keeps the real top of a rolled-up hour that also held zeros', () => {
    const input = series('current_temperature', [16, 8, 16]);
    input.points[1] = { ...input.points[1], min: 0, max: 16 };
    const { data, noReadings } = withoutNoReadings(input);
    expect(noReadings).toBe(1);
    expect(data.points[1]).toMatchObject({ min: 16, avg: 16, max: 16 });
  });

  it('never second-guesses a measure that really does go to 0 and back', () => {
    expect(sanitizeSeriesData(series('brightness', [80, 0, 80])).noReadings).toBe(0);
    expect(sanitizeSeriesData(series('eve_energy_watt', [900, 0, 900])).noReadings).toBe(0);
  });

  it('leaves a series of nothing but zeros alone, and does not open the window on one', () => {
    expect(sanitizeSeriesData(series('current_temperature', [0, 0])).noReadings).toBe(0);
    const opened = withoutNoReadings(series('current_temperature', [0, 17], 0));
    expect(opened.noReadings).toBe(1);
    expect(opened.data.prevValue).toBeNull();
  });
});
