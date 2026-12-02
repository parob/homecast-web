/**
 * The one chart of readings over time: what Analytics draws with, and the
 * look Agent's charts have.
 *
 * Lines on one scale, its ends numbered in a gutter of their own so no line
 * runs under a number; the time it covers named under it; touch or hover
 * anywhere and the moment under the pointer is reported, so whatever holds
 * the chart can say what each line read then. Everything it knows about
 * shapes is in chartModel.ts; this only draws.
 *
 * Colour comes from `--chart-ink-N` (index.css): one fixed order, checked for
 * colour-blind separation, with its own steps for the dark theme.
 */
import { useMemo, type PointerEvent } from 'react';

import { inkVar, plotTimeChart, withUnit, type TimeChartModel } from './chartModel';

const WIDTH = 600;

export function TimeChart({ model, height, now, moment = null, onMoment, label, gutter, padRight = 0 }: {
  model: TimeChartModel;
  height: number;
  /**
   * Fix the width of the scale's gutter, in pixels, so charts and strips
   * stacked on one page share a left edge and one moment reads straight down
   * them. A gutter that narrow has no room for a unit in words, so the scale
   * is then numbered bare and the unit is left to the heading. Unset, the
   * gutter is as wide as its numbers.
   */
  gutter?: number;
  /** Space kept clear at the right, to match strips drawn under the chart. */
  padRight?: number;
  /** The present, so a chart that runs up to it can say "Now". */
  now: number;
  /** The moment being pointed at, when whoever holds the chart is tracking one. */
  moment?: number | null;
  onMoment?: (at: number | null) => void;
  /** What the chart is of, for someone who cannot see it. */
  label: string;
}) {
  const plot = useMemo(() => plotTimeChart(model, WIDTH, height, now), [model, height, now]);

  const follow = (event: PointerEvent<HTMLDivElement>) => {
    if (!onMoment) return;
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width > 0) onMoment(plot.at(((event.clientX - box.left) / box.width) * WIDTH));
  };

  return (
    <div className="flex gap-2" style={padRight ? { paddingRight: padRight } : undefined}>
      <div
        className="flex flex-none flex-col justify-between overflow-hidden whitespace-nowrap text-right text-[0.625rem] tabular-nums leading-none text-muted-foreground"
        style={{ height, width: gutter }}
      >
        {plot.ticks.map((tick, index) => (
          <span key={index}>
            {gutter !== undefined && model.unit && model.unit !== '°' && model.unit !== '%' ? withUnit(tick.value, null) : tick.label}
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div
          className="relative touch-pan-y"
          style={{ height }}
          onPointerMove={follow}
          onPointerDown={follow}
          onPointerLeave={() => onMoment?.(null)}
          onPointerCancel={() => onMoment?.(null)}
        >
          <svg viewBox={`0 0 ${WIDTH} ${height}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" role="img" aria-label={label}>
            {plot.ticks.map((tick, index) => (
              <line key={index} x1={0} x2={WIDTH} y1={tick.y} y2={tick.y} className="stroke-foreground/15" strokeWidth={1} strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
            ))}
            {plot.band && <path d={plot.band} fill={inkVar(model.series[0]?.ink ?? 0)} fillOpacity={0.14} stroke="none" />}
            {/* The compared stretch first, so the readings being looked at are drawn over it. */}
            {plot.ghosts.map((line) => line.d && (
              <path key={`ghost-${line.key}`} d={line.d} fill="none" stroke={inkVar(line.ink)} strokeOpacity={0.3} strokeWidth={1.5}
                strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            ))}
            {plot.lines.map((line) => line.d && (
              <path key={line.key} d={line.d} fill="none" stroke={inkVar(line.ink)} strokeWidth={line.dashed ? 1.25 : 2}
                strokeDasharray={line.dashed ? '5 4' : undefined} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            ))}
            {moment !== null && (
              <line x1={plot.x(moment)} x2={plot.x(moment)} y1={0} y2={height} className="stroke-foreground/50" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            )}
          </svg>
        </div>
        <div className="relative mt-1 h-3 text-[0.625rem] leading-none text-muted-foreground">
          {plot.marks.map((mark, index) => (
            <span
              key={index}
              className="absolute top-0 whitespace-nowrap"
              style={index === 0 ? { left: 0 } : index === plot.marks.length - 1 ? { right: 0 } : { left: `${mark.across * 100}%`, transform: 'translateX(-50%)' }}
            >
              {mark.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export interface ChartKeyRow {
  key: string;
  label: string;
  ink: number;
  /** What it reads now, or read at the moment pointed at. */
  value: string;
  /** Said under the name: where the line has been ("15.1° to 16°, average 15.5°"). */
  detail?: string;
  /** Not drawn at the moment. */
  hidden?: boolean;
  dashed?: boolean;
}

/**
 * The lines of a chart, named. Colour is never the only way to tell two
 * apart: each has its name and its number beside its dot. Where the lines can
 * be shown and hidden, the row is the switch.
 */
export function ChartKey({ rows, onToggle, dense = false, className = 'flex flex-col gap-1' }: {
  rows: ChartKeyRow[];
  onToggle?: (key: string) => void;
  /** One line a row, names cut short, for a card. */
  dense?: boolean;
  /** How the rows are laid out: one column by default, several where there are many. */
  className?: string;
}) {
  return (
    <ul className={className}>
      {rows.map((row) => {
        const body = (
          <>
            {row.dashed ? (
              // A target is drawn dashed, so its mark is a dash: told from a reading without reading the name.
              <span
                aria-hidden="true"
                className="h-0 w-2.5 flex-none translate-y-[-3px] border-t-2 border-dashed"
                style={{ borderColor: inkVar(row.ink), opacity: row.hidden ? 0.5 : 1 }}
              />
            ) : (
              <span
                aria-hidden="true"
                className="h-2 w-2 flex-none translate-y-[-1px] rounded-full"
                style={row.hidden ? { boxShadow: `inset 0 0 0 1.5px ${inkVar(row.ink)}` } : { background: inkVar(row.ink) }}
              />
            )}
            <span className="min-w-0 flex-1 text-left">
              <span className={`block ${dense ? 'truncate' : 'break-words'} ${row.hidden ? 'text-muted-foreground line-through' : ''}`}>{row.label}</span>
              {row.detail && <span className="block text-muted-foreground">{row.detail}</span>}
            </span>
            <span className={`flex-none whitespace-nowrap font-semibold tabular-nums ${row.hidden ? 'text-muted-foreground' : ''}`}>{row.value}</span>
          </>
        );
        return (
          <li key={row.key} className="text-xs">
            {onToggle ? (
              <button
                type="button"
                aria-pressed={!row.hidden}
                onClick={() => onToggle(row.key)}
                className="flex w-full items-baseline gap-2 rounded-md px-1 py-0.5 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {body}
              </button>
            ) : (
              <div className="flex items-baseline gap-2 px-1 py-0.5">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
