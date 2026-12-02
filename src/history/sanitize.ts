// Bogus-data rules for charts.
//
// Real homes record sentinel garbage: a TRV reports -40° when its radio
// drops, a bridge pegs 100000 lux at boot, an air conditioner with nothing
// to report says 0°. One such reading stretches the axis until every real
// line is a flat band. Two rules clean it up, and what they leave out is
// counted so the screen can say so:
//
// 1. Range rule: readings outside the measure's physically-plausible range
//    are dropped (-40° is a radio fault, not weather).
// 2. No-reading rule: for ambient measures, a reading of exactly 0 that is
//    further from its neighbours than the measure can move is not a reading.

import { measureOf } from './categories';
import { canonicalHistoryType } from './keys';
import type { HistorySeriesData } from '@/lib/graphql/types';

/** Physically-plausible value range per measure id; null = no rule. */
const PLAUSIBLE_RANGES: Record<string, [number, number]> = {
  temperature: [-25, 50],
  humidity: [0, 100],
  light: [0, 120_000],
  co2: [0, 20_000],
  co: [0, 2_000],
  particulates: [0, 2_000],
  pressure: [700, 1_300],
  power: [0, 20_000],
  energy: [0, 1_000_000],
  voltage: [0, 500],
  current: [0, 100],
  brightness: [0, 100],
  position: [0, 100],
  speed: [0, 100],
  volume: [0, 100],
  water: [0, 100],
  battery: [0, 100],
  tilt: [-180, 180],
};

export function plausibleRange(characteristicType: string): [number, number] | null {
  const measure = measureOf(canonicalHistoryType(characteristicType));
  return PLAUSIBLE_RANGES[measure.id] ?? null;
}

export interface SanitizeResult {
  data: HistorySeriesData;
  /** Readings outside the plausible range that were dropped. */
  droppedPoints: number;
  /** Readings of exactly 0 set aside because the accessory had nothing to report. */
  noReadings: number;
}

/**
 * How far a measure can believably move between one recorded reading and the
 * next. Only ambient measures: a light's brightness or a plug's power really
 * does go to 0 and back.
 *
 * The server applies the same rule, with the same numbers, to what Agent and
 * the API read (homecast/history/readings.py). Keep the two in step.
 */
const MAX_BELIEVABLE_STEP: Record<string, number> = {
  current_temperature: 10,
  relative_humidity: 35,
};

type Point = HistorySeriesData['points'][number];

/** What a point says the level was: a bucket that also holds zeros is judged by its top. */
const level = (p: Point) => (p.min === 0 ? p.max : p.avg);

/**
 * Some accessories report 0 when they have nothing to report: an air
 * conditioner in a room at 16° recorded 16, 0, 15, 0, 16 through a day.
 * Nothing in that room was at freezing, and drawn as temperatures those zeros
 * turn the line into a comb and drag the scale to the floor.
 *
 * A reading of exactly 0 that is further from its neighbours than the measure
 * can move is "no reading". A sensor that really is near zero (outdoors in
 * winter) has neighbours near zero and keeps everything.
 */
export function withoutNoReadings(data: HistorySeriesData): { data: HistorySeriesData; noReadings: number } {
  const step = MAX_BELIEVABLE_STEP[canonicalHistoryType(data.characteristicType)];
  const points = data.points;
  // Nothing but zeros has no neighbour to judge them by.
  if (step === undefined || data.kind !== 'numeric' || !points.some(p => level(p) !== 0)) return { data, noReadings: 0 };

  const kept: Point[] = [];
  let noReadings = 0;
  // The nearest real level on each side, found in two passes rather than a scan per point.
  const before: Array<number | null> = [];
  let last: number | null = data.prevValue !== null && data.prevValue !== 0 ? data.prevValue : null;
  for (const p of points) { before.push(last); if (level(p) !== 0) last = level(p); }
  const after: Array<number | null> = new Array(points.length).fill(null);
  last = null;
  for (let i = points.length - 1; i >= 0; i -= 1) { after[i] = last; if (level(points[i]) !== 0) last = level(points[i]); }

  points.forEach((p, i) => {
    if (p.min !== 0) { kept.push(p); return; }
    if (p.max > step) {
      // A bucket of several readings, some real: its average was dragged down
      // by the zeros, so only its real top is worth keeping.
      kept.push({ ...p, min: p.max, avg: p.max, last: p.max });
      noReadings += 1;
      return;
    }
    const near = [before[i], after[i]].filter((v): v is number => v !== null).map(Math.abs);
    if (near.length === 0 || Math.min(...near) <= step) kept.push(p);
    else noReadings += 1;
  });
  if (noReadings === 0) return { data, noReadings: 0 };
  // The value the window opens with is judged the same way, against the first real reading.
  const opensOnNothing = data.prevValue === 0 && kept.length > 0 && Math.abs(level(kept[0])) > step;
  return { data: { ...data, points: kept, prevValue: opensOnNothing ? null : data.prevValue }, noReadings };
}

/** Drop numeric readings outside the measure's plausible range, and the zeros that are no reading at all. */
export function sanitizeSeriesData(raw: HistorySeriesData): SanitizeResult {
  if (raw.kind !== 'numeric' || raw.points.length === 0) {
    return { data: raw, droppedPoints: 0, noReadings: 0 };
  }
  const { data, noReadings } = withoutNoReadings(raw);
  const range = plausibleRange(data.characteristicType);
  if (!range) return { data, droppedPoints: 0, noReadings };
  const [lo, hi] = range;
  const inRange = (v: number) => v >= lo && v <= hi;

  const points = data.points.filter(p => inRange(p.avg));
  const droppedPoints = data.points.length - points.length;
  const prevValue = data.prevValue !== null && inRange(data.prevValue) ? data.prevValue : null;
  // Rolled points can carry a bogus min/max around a sane average (one -40
  // inside an hour) — clamp the envelope so a single glitch doesn't stretch
  // the band.
  const needsClamp = points.some(p => p.min < lo || p.max > hi);
  if (droppedPoints === 0 && prevValue === data.prevValue && !needsClamp) {
    return { data, droppedPoints: 0, noReadings };
  }
  const clamped = needsClamp
    ? points.map(p => ({ ...p, min: Math.max(p.min, lo), max: Math.min(p.max, hi) }))
    : points;
  return {
    data: { ...data, points: clamped, prevValue },
    droppedPoints,
    noReadings,
  };
}
