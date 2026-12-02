/**
 * The arithmetic of a chart of readings over time. Pure: no DOM, no React, no
 * clock but the one it is handed.
 *
 * One chart, one scale. Lines that share a chart are in the same unit and are
 * read against each other, so the scale is theirs together and its ends are
 * numbered. Two things in different units are two charts.
 *
 * What was recorded is changes: a value stood until the next one. A line of
 * such readings is `held` and is drawn as steps, on to the end of the chart,
 * because the last value is still the value. Joining two changes hours apart
 * with a slope draws hours of readings nobody took. Where nothing was being
 * recorded (the relay was offline) the line is broken, not carried across.
 *
 * This is what Analytics draws with and what Agent's charts are drawn with,
 * so a chart in a conversation and the same readings in Analytics look the
 * same and say the same.
 */

export interface TimeSeries {
  /** Stable for the thing it is of, so its colour never changes when others come and go. */
  key: string;
  label: string;
  /** [milliseconds, value], in time order. */
  points: [number, number][];
  /** Each value stood until the next: drawn as steps. */
  held?: boolean;
  /** Stretches where nothing was being recorded: the line is broken across them. */
  gaps?: Array<[from: number, to: number]>;
  /** Which colour, by position in the palette. Belongs to the thing, not to its place in a list. */
  ink: number;
  /** A setting or a target rather than a reading: thinner and dashed. */
  dashed?: boolean;
}

export interface TimeChartModel {
  unit?: string | null;
  from: number;
  to: number;
  series: TimeSeries[];
  /**
   * The same lines over another stretch of time, to be read against these.
   * Each is laid over the chart's own span: its `from` sits where the chart's
   * does.
   */
  compare?: { from: number; series: TimeSeries[] };
  /** Pin the scale (a blind's travel is always 0 to 100) rather than fit it to the readings. */
  scale?: { min: number; max: number };
  /**
   * How far apart the things behind a line were: [moment, lowest, highest].
   * Shaded behind the line, for one that is an average of several. Whether a
   * home is 22° everywhere or 18° and 26° is the same average.
   */
  spread?: Array<[at: number, low: number, high: number]>;
}

/** How many colours a chart has to give out (`--chart-ink-1` … in index.css). */
export const CHART_INKS = 6;
/** A line's colour. One with no colour of its own (ink below zero) is drawn in the text's grey. */
export const inkVar = (ink: number) => (ink < 0 ? 'hsl(var(--muted-foreground))' : `var(--chart-ink-${(ink % CHART_INKS) + 1})`);

/** "19.5°", "40%", "12 W": a degree or percent sign sits against the number, a word does not. */
export function withUnit(value: number, unit: string | null | undefined): string {
  const number = String(Math.round(value * 10) / 10);
  if (!unit) return number;
  return unit === '°' || unit === '%' ? `${number}${unit}` : `${number} ${unit}`;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const day = (at: number) => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' });

/** A moment on the chart, as words: the time, with the day when the chart spans more than one. */
export function momentLabel(model: Pick<TimeChartModel, 'from' | 'to'>, at: number): string {
  const span = model.to - model.from;
  if (span > 14 * DAY) return day(at);
  return span > 36 * HOUR ? `${day(at)}, ${clock(at)}` : clock(at);
}

/** The span covered: "Last 24 hours" when it runs up to now, else its two ends. */
export function spanLabel(model: Pick<TimeChartModel, 'from' | 'to'>, now: number): string {
  const span = model.to - model.from;
  if (Math.abs(now - model.to) <= 10 * 60_000) {
    const hours = Math.round(span / HOUR);
    if (hours < 48) return hours === 1 ? 'Last hour' : `Last ${hours} hours`;
    const days = Math.round(span / DAY);
    return days >= 360 ? 'Last year' : `Last ${days} days`;
  }
  return span > 36 * HOUR ? `${day(model.from)} to ${day(model.to)}` : `${momentLabel(model, model.from)} to ${momentLabel(model, model.to)}`;
}

export interface PlottedLine {
  key: string;
  d: string;
  ink: number;
  dashed: boolean;
}

export interface TimeChartPlot {
  lines: PlottedLine[];
  /** The compared stretch, laid over this one. Drawn faint, behind. */
  ghosts: PlottedLine[];
  /** The spread, as a closed shape to fill. Empty when there is none. */
  band: string;
  /** Numbered lines across the chart, top first: the scale's two ends, and its middle when there is the height. */
  ticks: Array<{ y: number; value: number; label: string }>;
  /** Moments named under the chart, left to right, with where each sits across it (0 to 1). */
  marks: Array<{ at: number; across: number; label: string }>;
  /** Where a moment falls across the box, and the moment at a place across it. */
  x: (at: number) => number;
  at: (x: number) => number;
  low: number;
  high: number;
}

const round = (value: number) => Math.round(value * 10) / 10;

/** One line's path. Held values run flat to the next change; a gap lifts the pen. */
function path(series: TimeSeries, x: (at: number) => number, y: (value: number) => number, from: number, to: number): string {
  const points = series.points.filter(([at]) => at <= to);
  if (points.length === 0) return '';
  const gaps = (series.gaps ?? []).filter(([a, b]) => b > from && a < to).sort((a, b) => a[0] - b[0]);
  let d = '';
  let penDown = false;

  // Carry the pen along at `value` from `start` to `end`, lifting it over any gap on the way.
  const run = (start: number, end: number, value: number) => {
    let cursor = start;
    for (const [gapFrom, gapTo] of gaps) {
      if (gapTo <= cursor || gapFrom >= end) continue;
      if (gapFrom > cursor) {
        d += penDown ? ` H${x(gapFrom)}` : ` M${x(cursor)},${y(value)} H${x(gapFrom)}`;
      }
      penDown = false;
      cursor = Math.min(gapTo, end);
    }
    if (cursor < end) {
      d += penDown ? ` H${x(end)}` : ` M${x(cursor)},${y(value)} H${x(end)}`;
      penDown = true;
    }
  };

  if (series.held) {
    for (let i = 0; i < points.length; i += 1) {
      const [at, value] = points[i];
      const start = Math.max(at, from);
      const end = i + 1 < points.length ? Math.min(points[i + 1][0], to) : to;
      if (end <= start) continue;
      // Straight to the new value, where the line was already being drawn.
      if (penDown) d += ` V${y(value)}`;
      run(start, end, value);
    }
    return d.trim();
  }

  for (let i = 0; i < points.length; i += 1) {
    const [at, value] = points[i];
    const inGap = gaps.some(([a, b]) => at >= a && at <= b);
    const crossed = i > 0 && gaps.some(([a, b]) => a >= points[i - 1][0] && b <= at);
    if (inGap) { penDown = false; continue; }
    d += penDown && !crossed ? ` L${x(at)},${y(value)}` : ` M${x(at)},${y(value)}`;
    penDown = true;
  }
  return d.trim();
}

/**
 * Everything on one scale. The scale runs to the lowest and highest reading
 * with a little room inside the box, so no line lies on an edge, and readings
 * that never moved are a level line in the middle, not a division by zero.
 */
export function plotTimeChart(model: TimeChartModel, width: number, height: number, now: number, inset = 6): TimeChartPlot {
  const everything = [...model.series, ...(model.compare?.series ?? [])];
  const spread = (model.spread ?? []).filter(([at]) => at >= model.from && at <= model.to);
  const values = [...everything.flatMap((s) => s.points.map((p) => p[1])), ...spread.flatMap(([, lowest, highest]) => [lowest, highest])];
  let low = model.scale ? model.scale.min : Math.min(...values);
  let high = model.scale ? model.scale.max : Math.max(...values);
  if (!Number.isFinite(low) || !Number.isFinite(high)) { low = 0; high = 1; }
  if (low === high) { low -= 1; high += 1; }
  const span = Math.max(model.to - model.from, 1);
  const x = (at: number) => round((Math.min(Math.max(at - model.from, 0), span) / span) * width);
  const y = (value: number) => round(height - inset - ((Math.min(Math.max(value, low), high) - low) / (high - low)) * (height - inset * 2));

  const lines = model.series.map((s) => ({ key: s.key, d: path(s, x, y, model.from, model.to), ink: s.ink, dashed: !!s.dashed }));
  // The compared stretch is moved along so that its start sits on this one's.
  const shift = model.compare ? model.from - model.compare.from : 0;
  const ghosts = (model.compare?.series ?? []).map((s) => {
    const moved: TimeSeries = {
      ...s,
      points: s.points.map(([at, value]) => [at + shift, value] as [number, number]),
      gaps: s.gaps?.map(([a, b]) => [a + shift, b + shift] as [number, number]),
    };
    return { key: s.key, d: path(moved, x, y, model.from, model.to), ink: s.ink, dashed: !!s.dashed };
  });

  const tick = (value: number) => ({ y: y(value), value, label: withUnit(value, model.unit) });
  const ticks = [tick(high)];
  // A scale that counts whole things (how many lights, how many unlocked)
  // has no half-way mark worth numbering: "0.5 lights" is not a reading.
  const counts = !!model.scale && Number.isInteger(low) && Number.isInteger(high) && !model.unit;
  if (height >= 150 && !(counts && !Number.isInteger((low + high) / 2))) ticks.push(tick((low + high) / 2));
  ticks.push(tick(low));

  // Along the top of the spread and back along the bottom.
  const band = spread.length < 2 ? '' : [
    ...spread.map(([at, , highest], i) => `${i === 0 ? 'M' : 'L'}${x(at)},${y(highest)}`),
    ...[...spread].reverse().map(([at, lowest]) => `L${x(at)},${y(lowest)}`),
    'Z',
  ].join(' ');

  const endsNow = Math.abs(now - model.to) <= 10 * 60_000;
  const count = width >= 520 ? 5 : width >= 300 ? 3 : 2;
  const marks = Array.from({ length: count }, (_, i) => {
    const across = i / (count - 1);
    const at = model.from + across * span;
    return { at, across, label: i === count - 1 && endsNow ? 'Now' : momentLabel(model, at) };
  });

  return {
    lines, ghosts, band, ticks, marks, x, low, high,
    at: (across: number) => model.from + (Math.min(Math.max(across, 0), width) / width) * span,
  };
}

/**
 * What each line read at a moment: the value that stood then for a held line,
 * a point on the line between its neighbours otherwise. Null before a line's
 * first reading and inside a gap, where nothing is known.
 */
export function valuesAt(series: TimeSeries[], at: number): Array<number | null> {
  return series.map((line) => {
    const points = line.points;
    if (points.length === 0 || at < points[0][0]) return null;
    if ((line.gaps ?? []).some(([a, b]) => at >= a && at < b)) return null;
    let index = 0;
    while (index + 1 < points.length && points[index + 1][0] <= at) index += 1;
    const [t0, v0] = points[index];
    if (line.held || index + 1 >= points.length) return v0;
    const [t1, v1] = points[index + 1];
    return t1 === t0 ? v0 : v0 + ((v1 - v0) * (at - t0)) / (t1 - t0);
  });
}

export interface LineNumbers {
  min: number;
  max: number;
  /** Over time for a held line (each value counts for as long as it stood), over the readings otherwise. */
  avg: number;
  latest: number;
}

/** Lowest, highest, average and latest of one line within a window. Null when it has no readings there. */
export function lineNumbers(line: TimeSeries, from: number, to: number): LineNumbers | null {
  const points = line.points.filter(([at]) => at <= to);
  if (points.length === 0) return null;
  const values = points.map((p) => p[1]);
  let avg: number;
  if (line.held) {
    let total = 0;
    let weighted = 0;
    points.forEach(([at, value], i) => {
      const start = Math.max(at, from);
      const end = i + 1 < points.length ? Math.min(points[i + 1][0], to) : to;
      if (end > start) { total += end - start; weighted += value * (end - start); }
    });
    avg = total > 0 ? weighted / total : values[values.length - 1];
  } else {
    avg = values.reduce((sum, value) => sum + value, 0) / values.length;
  }
  return { min: Math.min(...values), max: Math.max(...values), avg, latest: values[values.length - 1] };
}

/** The readings on a chart as rows of a table: a line per moment anything changed, a column per line. */
export function chartRows(model: Pick<TimeChartModel, 'series'>): { header: string[]; rows: Array<[number, ...Array<number | null>]> } {
  const moments = [...new Set(model.series.flatMap((s) => s.points.map((p) => p[0])))].sort((a, b) => a - b);
  return {
    header: ['Time', ...model.series.map((s) => s.label)],
    rows: moments.map((at) => [at, ...valuesAt(model.series, at)] as [number, ...Array<number | null>]),
  };
}

/** The same table as CSV text, times in ISO 8601 so any spreadsheet reads them. */
export function chartCsv(model: Pick<TimeChartModel, 'series'>): string {
  const { header, rows } = chartRows(model);
  const cell = (text: string) => (/[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
  return [
    header.map(cell).join(','),
    ...rows.map(([at, ...values]) => [new Date(at).toISOString(), ...values.map((v) => (v === null ? '' : String(Math.round(v * 100) / 100)))].join(',')),
  ].join('\n');
}
