import { useMemo, useState } from 'react';
import { charLabel } from '@/components/automations/format';
import type { WritableChar } from '@/components/automations/characteristics';
import { BOOL_STATE_LABELS, stateValueLabel } from '@/history/labels';
import { coverageStart, withCarryIn } from '@/history/carry';
import { sanitizeSeriesData } from '@/history/sanitize';
import { stateTotals } from '@/history/stateSummary';
import { isQuietRange, quietSummary } from '@/history/quiet';
import StateTimeline from '@/components/widgets/StateTimeline';
import { TimeChart } from '@/components/charts/TimeChart';
import { lineNumbers, momentLabel, valuesAt, withUnit, type TimeChartModel } from '@/components/charts/chartModel';
import { measureOf } from '@/history/categories';
import { CHART_GUTTER, PLOT_LEFT, PLOT_RIGHT } from './chartGeometry';
import { counted, toTimeSeries } from './measureCharts';
import type { HistorySeriesData } from '@/lib/graphql/types';

/**
 * One accessory's characteristics, stacked on a shared time axis: a chart per
 * numeric characteristic, a timeline per categorical one, each with the same
 * caption grammar.
 *
 * This is the layout the accessory popup already had and people liked, lifted
 * out of the dialog so the Analytics surface can render the same thing at its
 * accessory scope. It was the one screen the old category-first navigation
 * could never reach — a separate component, so the two would have drifted the
 * moment either changed.
 */

/** Bool vocabulary is shared with the strips; enum labels enrich from the
 *  characteristic's own options, where the accessory's WritableChar is known. */
export function labelForValue(
  char: WritableChar | undefined, type: string, value: number, text?: string | null,
): string {
  if (text != null) return text; // string kind: the text IS the label
  const bool = BOOL_STATE_LABELS[type];
  if (bool) return bool[value === 0 ? 0 : 1];
  const option = char?.options?.find(o => o.value === value);
  if (option) return option.label;
  // Fall through to the history vocabulary before the generic Off/On. Without
  // this an accessory whose options metadata is absent printed the raw HAP
  // code — a thermostat's Cooling read "2 9h 33m", and its Heating read "On",
  // which is not even the right kind of word.
  return stateValueLabel(type, value);
}

/** Rolled stateMs keys: numeric codes for bool/enum, raw text for string. */
export function labelForKey(char: WritableChar | undefined, type: string, key: string): string {
  const parsed = Number(key);
  if (Number.isFinite(parsed) && key.trim() !== '') return labelForValue(char, type, parsed);
  return key;
}

export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/**
 * "recorded from …" — but only when the window genuinely reaches back past
 * the recording. A window that opened with a carried value was covered from
 * its start, whatever time its first sample happens to carry.
 */
export function recordedFrom(data: HistorySeriesData, fromTs: number, toTs: number): string {
  const first = coverageStart(data, fromTs);
  if (!Number.isFinite(first)) return '';
  if (first - fromTs < (toTs - fromTs) * 0.05) return '';
  return ` · recorded from ${new Date(first).toLocaleDateString(undefined, {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  })}`;
}

/**
 * One numeric characteristic of one accessory: the shared chart with a single
 * line, and under it where the line has been, or what it read at the moment
 * being pointed at.
 */
function NumericSeries({ data, noReadings, fromTs, toTs }: {
  data: HistorySeriesData;
  /** Readings of 0 that were no reading at all, already left out of `data`. */
  noReadings: number;
  fromTs: number;
  toTs: number;
}) {
  const [moment, setMoment] = useState<number | null>(null);
  const model = useMemo<TimeChartModel>(() => ({
    unit: data.unit,
    from: fromTs,
    to: toTs,
    series: [toTimeSeries(data, fromTs, { key: data.characteristicType, label: charLabel(data.characteristicType), ink: 0 })],
    // A blind's percentage means nothing unless both ends of its travel are on the scale.
    scale: measureOf(data.characteristicType).id === 'position' ? { min: 0, max: 100 } : undefined,
  }), [data, fromTs, toTs]);
  const numbers = lineNumbers(model.series[0], fromTs, toTs);
  const read = moment !== null ? valuesAt(model.series, moment)[0] : null;
  return (
    <>
      <TimeChart
        model={model}
        height={160}
        now={Date.now()}
        moment={moment}
        onMoment={setMoment}
        gutter={CHART_GUTTER}
        padRight={PLOT_RIGHT}
        label={charLabel(data.characteristicType)}
      />
      <p className="text-[0.6875rem] text-muted-foreground" style={{ paddingLeft: PLOT_LEFT }}>
        {moment !== null
          ? `At ${momentLabel(model, moment)}: ${read === null ? 'no reading' : withUnit(read, data.unit)}`
          : numbers && (
            <>
              {numbers.min === numbers.max
                ? `Steady at ${withUnit(numbers.min, data.unit)}`
                : `${withUnit(numbers.min, data.unit)} to ${withUnit(numbers.max, data.unit)}, average ${withUnit(numbers.avg, data.unit)}`}
              {noReadings > 0 && ` · ${counted(noReadings, 'reading')} of 0 left out`}
              {recordedFrom(data, fromTs, toTs)}
            </>
          )}
      </p>
    </>
  );
}

export function AccessorySeriesSection({
  raw, fromTs, toTs, char,
}: {
  raw: HistorySeriesData;
  fromTs: number;
  toTs: number;
  char?: WritableChar;
}) {
  const isNumeric = raw.kind === 'numeric';
  // Radio-fault sentinels (-40°) and zeros that mean "nothing to report"
  // would stretch this little chart flat.
  const clean = isNumeric ? sanitizeSeriesData(raw) : null;
  const s = clean ? clean.data : raw;
  const points = isNumeric ? withCarryIn(s, fromTs) : s.points;
  const states = !isNumeric ? stateTotals(s, fromTs, toTs) : null;
  const empty = points.length === 0 && s.states.length === 0 && s.stateBuckets.length === 0
    && s.prevValue === null;
  // An air conditioner whose bridge only ever reports Off and Standby draws a
  // timeline identical to its own Power strip, one of whose words flatly
  // contradicts the other. Such a strip earns a line, not 40px of bar.
  //
  // Only the characteristics with a named summary fold here — quietSummary is
  // undefined for the rest, which keeps their timelines exactly as they were.
  // This is the accessory's own page: a quiet smoke alarm still gets its full
  // strip, because "nothing happened" is the whole reason you opened it. The
  // aggressive folding belongs to ActivityStrips, where a room's worth of them
  // stack up. Either way the totals still print — nothing is lost.
  const quietLine = !isNumeric && states && isQuietRange(s.characteristicType, states.totals)
    ? quietSummary(s.characteristicType)
    : undefined;

  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between">
        <span className="text-sm font-semibold leading-5">{charLabel(s.characteristicType)}</span>
        {s.resolution !== 'raw' && (
          <span className="text-[0.625rem] text-muted-foreground">{s.resolution} averages</span>
        )}
      </div>
      {empty ? (
        <div className="flex h-12 items-center justify-center rounded-md border border-dashed">
          <span className="text-xs text-muted-foreground">
            {isNumeric ? 'No data in this range' : 'Monitoring — no events in this range'}
          </span>
        </div>
      ) : isNumeric ? (
        <NumericSeries data={s} noReadings={clean?.noReadings ?? 0} fromTs={fromTs} toTs={toTs} />
      ) : (
        <>
          {quietLine ? (
            <p className="text-[0.6875rem] italic text-muted-foreground">{quietLine}</p>
          ) : (
            <StateTimeline
              fromTs={fromTs}
              toTs={toTs}
              padLeft={PLOT_LEFT}
              padRight={PLOT_RIGHT}
              prevValue={s.prevValue}
              prevValueText={s.prevValueText}
              states={s.states}
              stateBuckets={s.stateBuckets}
              labelFor={(v, text) => labelForValue(char, s.characteristicType, v, text)}
            />
          )}
          {states && states.totals.length > 0 && (
            <p className="text-[0.6875rem] text-muted-foreground" style={{ paddingLeft: PLOT_LEFT }}>
              {states.totals.slice(0, 3).map(([key, ms]) =>
                `${labelForKey(char, s.characteristicType, key)} ${formatDuration(ms)}`,
              ).join(' · ')}
              {states.transitions > 0 && ` · ${states.transitions} changes`}
              {recordedFrom(s, fromTs, toTs)}
            </p>
          )}
        </>
      )}
    </div>
  );
}
