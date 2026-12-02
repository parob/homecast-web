import { useMemo, useState } from 'react';
import { aggregateNumericSeries, stateToNumericSeriesWith, type OnPredicate } from '@/history/aggregate';
import { sanitizeSeriesData } from '@/history/sanitize';
import { onMsWith, eventCount } from '@/history/insights';
import { canonicalHistoryType } from '@/history/keys';
import { stateValueLabel } from '@/history/labels';
import StateTimeline from '@/components/widgets/StateTimeline';
import { ChartKey, TimeChart, type ChartKeyRow } from '@/components/charts/TimeChart';
import { lineNumbers, momentLabel, valuesAt, withUnit, type TimeChartModel, type TimeSeries } from '@/components/charts/chartModel';
import { CHART_GUTTER, PLOT_LEFT, PLOT_RIGHT } from './chartGeometry';
import { formatDuration } from './AccessorySections';
import { INKS, NO_INK, toTimeSeries } from './measureCharts';
import type { HistorySeriesData } from '@/lib/graphql/types';

const NONZERO_IS_ON: OnPredicate = v => v !== 0;

export interface AggregateEntry {
  data: HistorySeriesData;
  /** What this line is called once the aggregate is split apart. */
  label: string;
}

/**
 * Several series of the same characteristic, drawn as one chart.
 *
 * Two shapes, and which one you get is the series' kind:
 *
 *  - numeric — the average with the min–max envelope shaded behind it. One
 *    bold line inside a band says more than nineteen thin ones, and the band
 *    is the honest answer to "is that 22° everywhere or 18° and 26°?".
 *  - state — "how many are on" over time, from each member's on-fraction.
 *
 * An average is a claim about a group, and sometimes the question is which
 * member made it — so a section with more than one series can be split into
 * its parts: the numeric chart redraws as a line per sensor over the same
 * band, each named with what it reads, and the state chart becomes one
 * timeline per member. Nothing is
 * recomputed and nothing is refetched; it is the same data, ungrouped.
 *
 * Extracted from the service-group view so the group popup, the Groups
 * screen and the Status analytics dialog cannot drift into telling three
 * different stories about the same arithmetic.
 */
export default function AggregateSeriesSection({
  title,
  source,
  entries,
  kind,
  unit,
  fromTs,
  toTs,
  isOn = NONZERO_IS_ON,
  onLabel,
  note,
}: {
  /** Panel heading. */
  title: string;
  /** Provenance line at the top right ("average of 3 sensors · shaded = spread"). */
  source: string;
  entries: AggregateEntry[];
  kind: 'numeric' | 'state';
  unit: string | null;
  fromTs: number;
  toTs: number;
  /** State only: what counts as "on". Defaults to non-zero. */
  isOn?: OnPredicate;
  /** State only: the word in "___ for 2h 14m in total". */
  onLabel?: string;
  /** Appended to the caption — a truncation note, usually. */
  note?: string;
}) {
  const [separate, setSeparate] = useState(false);
  const [moment, setMoment] = useState<number | null>(null);
  // Lines switched off by hand, once the average is split into its parts.
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  const numeric = kind === 'numeric';
  // Radio-fault sentinels (-40°) never reach the aggregate or the lines —
  // one would drag the average and flatten everything else.
  const prepared = useMemo(
    () => entries.map(e => (numeric
      ? { ...e, data: sanitizeSeriesData(e.data).data }
      : { ...e, data: stateToNumericSeriesWith(e.data, isOn) })),
    [entries, numeric, isOn],
  );

  const aggregate = useMemo(
    () => aggregateNumericSeries(prepared.map(e => e.data), fromTs, toTs),
    [prepared, fromTs, toTs],
  );

  // A line per member, for when the average is split apart. Six have a
  // colour; any more are drawn in grey and told apart by name.
  const memberLines = useMemo<TimeSeries[]>(
    () => prepared.map((e, i) => toTimeSeries(e.data, fromTs, {
      key: `${e.data.accessoryId}|${e.data.characteristicType}`,
      label: e.label,
      ink: i < INKS ? i : NO_INK,
    })),
    [prepared, fromTs],
  );

  if (entries.length === 0) return null;

  const splittable = entries.length > 1;

  const frame = (children: React.ReactNode, caption?: string) => (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold leading-5">{title}</span>
        <span className="flex min-w-0 items-baseline justify-end gap-2">
          <span className="truncate text-[0.625rem] text-muted-foreground text-right">{source}</span>
          {splittable && (
            // Says what you will get, not what you are looking at — a toggle
            // labelled with its current state reads as a status line.
            <button
              type="button"
              onClick={() => setSeparate(v => !v)}
              className="shrink-0 rounded px-1.5 py-0.5 text-[0.625rem] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              title={separate
                ? 'Combine these back into one average'
                : `Draw each of the ${entries.length} separately`}
            >
              {separate ? 'Combine' : 'Separate'}
            </button>
          )}
        </span>
      </div>
      {children}
      {caption && (
        <p className="text-[0.6875rem] text-muted-foreground" style={{ paddingLeft: PLOT_LEFT }}>
          {caption}{note ? ` · ${note}` : ''}
        </p>
      )}
    </div>
  );

  const now = Date.now();
  const chart = (model: TimeChartModel, height = 160) => (
    <TimeChart
      model={model}
      height={height}
      now={now}
      moment={moment}
      onMoment={setMoment}
      gutter={CHART_GUTTER}
      padRight={PLOT_RIGHT}
      label={title}
    />
  );

  if (numeric) {
    if (aggregate.length === 0) return null;
    // Sampled from values that each stood until the next, so drawn the same way.
    const average: TimeSeries = {
      key: 'average', label: 'Average', ink: 0, held: true,
      points: aggregate.map(p => [p.ts, p.avg] as [number, number]),
    };
    const numbers = lineNumbers(average, fromTs, toTs);
    const low = Math.min(...aggregate.map(p => p.min));
    const high = Math.max(...aggregate.map(p => p.max));
    const caption = moment !== null
      ? `At ${momentLabel({ from: fromTs, to: toTs }, moment)}: ${(() => {
          const read = valuesAt([average], moment)[0];
          return read === null ? 'no reading' : `average ${withUnit(read, unit)}`;
        })()}`
      : `${withUnit(low, unit)} to ${withUnit(high, unit)}${numbers ? `, average ${withUnit(numbers.avg, unit)}` : ''}`;

    if (separate) {
      const shown = memberLines.filter(line => !hidden.has(line.key));
      const read = moment !== null ? valuesAt(memberLines, moment) : null;
      const rows: ChartKeyRow[] = memberLines.map((line, i) => ({
        key: line.key,
        label: line.label,
        ink: line.ink,
        hidden: hidden.has(line.key),
        value: (() => {
          const value = read ? read[i] : lineNumbers(line, fromTs, toTs)?.latest;
          return value === null || value === undefined ? '–' : withUnit(value, unit);
        })(),
      }));
      return frame(
        <>
          {/* The spread stays: each line is worth more against the range it came from. */}
          {chart({
            unit, from: fromTs, to: toTs, series: shown,
            spread: aggregate.map(p => [p.ts, p.min, p.max] as [number, number, number]),
          }, 200)}
          <div style={{ paddingLeft: PLOT_LEFT, paddingRight: PLOT_RIGHT }}>
            <ChartKey
              rows={rows}
              dense
              className="grid gap-x-4 gap-y-0.5 sm:grid-cols-2"
              onToggle={(key) => setHidden((prev) => {
                const next = new Set(prev);
                if (next.has(key)) next.delete(key); else next.add(key);
                return next;
              })}
            />
          </div>
        </>,
        caption,
      );
    }

    return frame(
      chart({
        unit, from: fromTs, to: toTs, series: [average],
        spread: entries.length > 1 ? aggregate.map(p => [p.ts, p.min, p.max] as [number, number, number]) : undefined,
      }),
      caption,
    );
  }

  // State kinds: "how many are on" over time, the honest aggregate of a set
  // of on/off members, plus totals.
  if (aggregate.length === 0) return null;
  const counting: TimeSeries = {
    key: 'count', label: onLabel ?? 'On', ink: 0, held: true,
    points: aggregate.map(p => [p.ts, p.avg * p.count] as [number, number]),
  };

  const totalOnMs = entries.reduce((a, e) => a + onMsWith(e.data, fromTs, toTs, isOn), 0);
  const changes = entries.reduce((a, e) => a + eventCount(e.data), 0);
  const changeText = `${changes} change${changes === 1 ? '' : 's'}`;
  const caption = moment !== null && !separate
    ? `At ${momentLabel({ from: fromTs, to: toTs }, moment)}: ${Math.round(valuesAt([counting], moment)[0] ?? 0)} of ${entries.length}`
    : onLabel
      ? `${onLabel} for ${formatDuration(totalOnMs)} in total · ${changeText}`
      : `combined on-time ${formatDuration(totalOnMs)} · ${changeText}`;

  if (separate) {
    // A count-of-N line per member would be N lines pinned to 0 and 1, drawn
    // on top of each other. A state series' own chart is its timeline, so
    // that is what each member gets: one labelled row apiece.
    return frame(
      <div className="space-y-1">
        {entries.map(e => (
          <div key={`${e.data.accessoryId}|${e.data.characteristicType}`} className="space-y-0.5">
            <span className="text-[0.625rem] text-muted-foreground">{e.label}</span>
            <StateTimeline
              fromTs={fromTs}
              toTs={toTs}
              padLeft={PLOT_LEFT}
              padRight={PLOT_RIGHT}
              prevValue={e.data.prevValue}
              prevValueText={e.data.prevValueText}
              states={e.data.states}
              stateBuckets={e.data.stateBuckets}
              labelFor={(v, text) => text ?? stateValueLabel(canonicalHistoryType(e.data.characteristicType), v)}
            />
          </div>
        ))}
      </div>,
      caption,
    );
  }

  // Whole members only, on a scale that always runs to all of them.
  return frame(
    chart({ unit: null, from: fromTs, to: toTs, series: [counting], scale: { min: 0, max: entries.length } }),
    caption,
  );
}
