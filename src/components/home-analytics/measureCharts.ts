/**
 * Recorded history, turned into what the one chart draws (charts/chartModel.ts).
 *
 * Pure: everything here is arithmetic on what was fetched, so the screens that
 * use it only decide what to show.
 */
import { withCarryIn } from '@/history/carry';
import { CHART_INKS, lineNumbers, withUnit, type TimeChartModel, type TimeSeries } from '@/components/charts/chartModel';
import type { HistorySeriesData } from '@/lib/graphql/types';

/** How many lines a chart can tell apart by colour. A seventh is drawn without one. */
export const INKS = CHART_INKS;
/** No colour of its own: drawn in the text's grey, told apart by its name and number. */
export const NO_INK = -1;

/**
 * One recorded series as a line.
 *
 * The value the window opened with is carried in, so the line starts at the
 * window's edge and not at the first time something changed. Raw readings are
 * changes, so they are held; rolled-up hours and days are averages and are
 * joined. Where the home recorded nothing at all the line is broken.
 */
export function toTimeSeries(
  data: HistorySeriesData,
  fromTs: number,
  line: Pick<TimeSeries, 'key' | 'label' | 'ink' | 'dashed'>,
  held = data.resolution === 'raw',
): TimeSeries {
  return {
    ...line,
    points: withCarryIn(data, fromTs).map(p => [p.ts, p.avg] as [number, number]),
    held,
    gaps: data.gaps?.map(g => [g.fromTs, g.toTs] as [number, number]),
  };
}

/**
 * Which colour each line of one chart gets.
 *
 * A thing has a colour of its own for the whole view (`home`), so Kitchen is
 * the same blue on the temperature card and the humidity card. Six colours do
 * not stretch to nine rooms, though: where a thing's own colour is already
 * taken on this chart it gets the next one free, and once all six are taken
 * the rest go without. Two lines of the same thing (a reading and its target)
 * share one.
 */
export function assignInks(identities: string[], home: Map<string, number>): number[] {
  const given = new Map<string, number>();
  const taken = new Set<number>();
  return identities.map((identity) => {
    const already = given.get(identity);
    if (already !== undefined) return already;
    const own = (home.get(identity) ?? 0) % INKS;
    let ink = NO_INK;
    if (!taken.has(own)) ink = own;
    else {
      for (let candidate = 0; candidate < INKS; candidate += 1) {
        if (!taken.has(candidate)) { ink = candidate; break; }
      }
    }
    if (ink !== NO_INK) taken.add(ink);
    given.set(identity, ink);
    return ink;
  });
}

/** The lowest and highest any of the lines went, in words: "15.3° to 19.2°". Null with no readings. */
export function reach(model: Pick<TimeChartModel, 'series' | 'from' | 'to' | 'unit'>): string | null {
  let low = Infinity;
  let high = -Infinity;
  for (const line of model.series) {
    if (line.dashed) continue;
    const numbers = lineNumbers(line, model.from, model.to);
    if (!numbers) continue;
    low = Math.min(low, numbers.min);
    high = Math.max(high, numbers.max);
  }
  if (!Number.isFinite(low)) return null;
  return low === high ? withUnit(low, model.unit) : `${withUnit(low, model.unit)} to ${withUnit(high, model.unit)}`;
}

/** "1 room", "4 rooms". */
export function counted(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The stretch before a window of this length, as people say it: "the day before", "the 6 hours before". */
export function stretchBefore(rangeMs: number): string {
  if (rangeMs === DAY) return 'the day before';
  if (rangeMs === 7 * DAY) return 'the week before';
  if (rangeMs === 365 * DAY) return 'the year before';
  if (rangeMs < 2 * DAY) return `the ${Math.round(rangeMs / HOUR)} hours before`;
  return `the ${Math.round(rangeMs / DAY)} days before`;
}

/**
 * The same hours on another day: where a compared stretch starts when a day
 * is picked for it. The window's own start time of day, on that day, so 20:16
 * yesterday is read against 20:16 on the day chosen.
 */
export function sameHoursOn(day: Date, windowFrom: number): number {
  const from = new Date(windowFrom);
  const start = new Date(day);
  start.setHours(from.getHours(), from.getMinutes(), 0, 0);
  return start.getTime();
}

/**
 * The window for a day picked off a calendar: the whole of that day for a
 * range of a day or less, otherwise the range starting that morning. Never
 * past now, since nothing has been recorded there.
 */
export function windowOnDay(day: Date, rangeMs: number, now: number): { from: number; to: number } {
  const start = new Date(day);
  start.setHours(0, 0, 0, 0);
  const from = start.getTime();
  const to = Math.min(from + Math.max(rangeMs, DAY), now);
  return { from, to: Math.max(to, from + 60_000) };
}
