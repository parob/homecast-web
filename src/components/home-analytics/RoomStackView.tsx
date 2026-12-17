import { useCallback, useMemo, useState } from 'react';
import { CalendarDays, Check, ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { toast } from 'sonner';
import { isSetpointType, measuresIn, MEASURE_COMPLEMENTS, SETPOINT_STATE_TYPES, type AccessoryInfoEntry } from '@/history/categories';
import { canonicalHistoryType } from '@/history/keys';
import { sanitizeSeriesData } from '@/history/sanitize';
import { formatStateDuration } from '@/history/stateSummary';
import { lightingCountSeries, lightingSeries, lightingSummary, type LightingInput } from '@/history/lighting';
import { aggregateNumericSeries, aggregateToSeries } from '@/history/aggregate';
import { launchAgent, useAgentAvailable } from '@/lib/agent-launch';
import { saveTextFile } from '@/lib/saveFile';
import { AgentIcon } from '@/components/icons/AgentIcon';
import { ShowInAppleHomeChip } from '@/components/apple-home/ShowInAppleHomeChip';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ChartKey, TimeChart, type ChartKeyRow } from '@/components/charts/TimeChart';
import { InfoButton } from '@/components/settings/kit';
import {
  chartCsv, lineNumbers, momentLabel, spanLabel, valuesAt, withUnit, type TimeChartModel, type TimeSeries,
} from '@/components/charts/chartModel';
import ActivityStrips, { type ActivityEntry, type ActivityGroup } from './ActivityStrips';
import ChartSkeleton, { SeriesProgress } from './ChartSkeleton';
import { assignInks, counted, INKS, NO_INK, reach, sameHoursOn, stretchBefore, toTimeSeries } from './measureCharts';
import { buildSels } from './selBuilder';
import { useMultiSeriesHistory, type MultiSeriesEntry } from './useMultiSeriesHistory';
import { compareStart, type AnalyticsCompare, type AnalyticsSettings } from './scope';
import { windowLabel } from './address';
import type { SeriesSel } from './types';
import type { HistorySeriesData, HistorySeriesInfo, HistorySeriesRefInput } from '@/lib/graphql/types';

const PER_MEASURE_CAP = 10;
/** The lights of a place, read as one measure beside the others. */
const LIGHTING = 'lighting';

const CARD = 'rounded-2xl bg-muted/50';
const CHIP_SHAPE = 'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const CHIP = `${CHIP_SHAPE} bg-muted text-foreground hover:bg-muted/70`;
/** A chip that is switched on: filled, so its state reads at a glance. */
const CHIP_ON = `${CHIP_SHAPE} bg-primary text-primary-foreground hover:bg-primary/90`;

/** One line of a measure, before it is given a colour. */
interface Line {
  key: string;
  /** The thing it is of: a room, or an accessory. What its colour belongs to. */
  identity: string;
  label: string;
  data: HistorySeriesData;
  /** Each value stood until the next. */
  held: boolean;
  /** A target, not a reading. */
  setpoint?: boolean;
}

/** One measure of a place, ready to draw. */
interface Sheet {
  id: string;
  title: string;
  unit: string | null;
  scale?: { min: number; max: number };
  lines: Line[];
  /** Said under the title: "4 rooms", "3 sensors". */
  source: string;
  /** Targets this measure could also draw, and how many there are. */
  targets: number;
  /** Readings of 0 that were no reading at all, left out. */
  noReadings: number;
  /** Said in place of the lines' reach, where the measure has a better summary of its own. */
  summary?: string;
}

/**
 * A place's measures, as a board of cards and, one at a time, opened out.
 *
 * A home, a group of rooms and a room are the same screen: a card for each
 * thing measured there, each the same chart with a line per room (or per
 * sensor, inside one room), every line named with what it reads now. Things
 * that are on or off are strips under the cards, not lines. Opening a card
 * gives that one measure the room to be read: which lines to draw, each one's
 * lowest, highest and average, another stretch of time faint behind it, and
 * the readings on screen as a file.
 *
 * Lines that share a chart share a unit. Humidity is never drawn on the
 * temperature chart; it is the card beside it, on the same hours.
 */
export default function RoomStackView({
  homeId,
  mock,
  roomSeries,
  room,
  byRoom = false,
  accessoryInfo,
  groups,
  settings,
  measure = null,
  onMeasure,
  onSettings,
  place,
  onLeave,
}: {
  homeId: string | null;
  mock: boolean;
  /** Every recorded series in scope, across all categories. */
  roomSeries: HistorySeriesInfo[];
  room: string | null;
  /**
   * Whole-home scope: collapse each room's sensors into ONE line per room,
   * so the home reads as nine rooms rather than ninety sensors.
   */
  byRoom?: boolean;
  accessoryInfo: Map<string, AccessoryInfoEntry>;
  /** Service groups, so a room's lights read as one row rather than nine. */
  groups: ActivityGroup[];
  settings: AnalyticsSettings;
  /** The one measure opened out, or null for the board. */
  measure?: string | null;
  onMeasure?: (next: string | null) => void;
  onSettings?: (next: Partial<AnalyticsSettings>) => void;
  /** What this place is called, for the words around the charts. */
  place?: string;
  /** Called when something here takes the person elsewhere in the app (Ask Agent), so a dialog can get out of the way. */
  onLeave?: () => void;
}) {
  const { rangeMs } = settings;
  const toTs = settings.windowEnd;
  const fromTs = toTs - rangeMs;
  const here = place ?? room ?? 'this home';

  // Targets are flat lines that rarely move, and drawn as peers they turned a
  // three-sensor chart into seven. Off until asked for, per measure.
  const [withTargets, setWithTargets] = useState<Set<string>>(new Set());
  // Lines switched off (or, for those without a colour, on) by hand, per measure.
  const [toggled, setToggled] = useState<Record<string, Set<string>>>({});
  // The moment under the pointer, shared by every card: point at 08:00 on one
  // and the others say what they read at 08:00 too.
  const [moment, setMoment] = useState<number | null>(null);

  // A heater-cooler reports BOTH thresholds whatever mode it is in, so the
  // one it isn't aiming at draws a flat line that commands nothing. Auto, and
  // any accessory whose mode we can't read, keeps both.
  const governsNow = useCallback((characteristicType: string, accessoryId: string) => {
    const canonical = canonicalHistoryType(characteristicType);
    if (canonical !== 'heating_threshold' && canonical !== 'cooling_threshold') return true;
    const mode = accessoryInfo.get(accessoryId.toUpperCase())?.hvacMode;
    if (!mode || mode === 'both') return true;
    return mode === (canonical === 'heating_threshold' ? 'heat' : 'cool');
  }, [accessoryInfo]);

  // One panel per measure present here, importance-ordered.
  const panels = useMemo(() => measuresIn(roomSeries).map((meta) => {
    const typeSet = new Set(meta.types);
    // Brightness has the Lights card; a fan's speed belongs to that fan.
    // Neither says anything as a line for a whole place.
    if (meta.id === 'brightness' || meta.id === 'speed') return null;
    // A virtual accessory's counter or number is that accessory's own
    // bookkeeping, not a property of a place: averaged by room it was one
    // counter averaged with itself. It keeps its chart on its own page.
    if (byRoom && (meta.id === 'value' || meta.id === 'count')) return null;
    const infos = roomSeries.filter(s => s.kind === 'numeric' && typeSet.has(canonicalHistoryType(s.characteristicType)));
    const readings = infos.filter(s => !isSetpointType(canonicalHistoryType(s.characteristicType)));
    if (readings.length === 0) return null;
    // Targets only: the one thing worth drawing beside a reading on its own
    // scale. Anything in another unit is a card of its own.
    const targetTypes = new Set((MEASURE_COMPLEMENTS[meta.id] ?? []).filter(c => c.setpoint).flatMap(c => c.types));
    const targets = roomSeries.filter(s =>
      s.kind === 'numeric' && targetTypes.has(canonicalHistoryType(s.characteristicType))
      && governsNow(s.characteristicType, s.accessoryId));
    return {
      meta,
      sels: buildSels(byRoom ? readings : readings.slice(0, PER_MEASURE_CAP), accessoryInfo),
      targets: buildSels(targets, accessoryInfo),
      total: readings.length,
    };
  }).filter((p): p is NonNullable<typeof p> => p !== null), [roomSeries, accessoryInfo, byRoom, governsNow]);

  // Lights are their own question: how many were on, not nine flat brightness lines.
  const lightSels = useMemo(
    () => buildSels(roomSeries.filter(s => canonicalHistoryType(s.characteristicType) === 'brightness'), accessoryInfo),
    [roomSeries, accessoryInfo],
  );
  const powerSels = useMemo(
    () => (lightSels.length === 0 ? [] : buildSels(
      roomSeries.filter(s =>
        canonicalHistoryType(s.characteristicType) === 'power_state'
        // Lightbulbs only. Every outlet, switch and fan also reports power,
        // and counting those made a home of nine bulbs claim twenty-one.
        && accessoryInfo.get(s.accessoryId.toUpperCase())?.widgetType === 'lightbulb'),
      accessoryInfo,
    )),
    [roomSeries, accessoryInfo, lightSels.length],
  );

  const stripSels = useMemo(() => {
    const infos = roomSeries.filter(s =>
      s.kind !== 'numeric' && !SETPOINT_STATE_TYPES.has(canonicalHistoryType(s.characteristicType)));
    // No tight cap here: grouping collapses a room's nine bulbs into one row,
    // so truncating first would hide members from their own group.
    return buildSels(infos.slice(0, 40), accessoryInfo);
  }, [roomSeries, accessoryInfo]);

  // Everything on screen, and nothing else: opened out, only that measure is asked for.
  const refs = useMemo<HistorySeriesRefInput[]>(() => {
    const wanted: SeriesSel[] = [];
    for (const panel of panels) {
      if (measure && panel.meta.id !== measure) continue;
      wanted.push(...panel.sels);
      if (withTargets.has(panel.meta.id)) wanted.push(...panel.targets);
    }
    if (!measure) wanted.push(...stripSels);
    if (!measure || measure === LIGHTING) wanted.push(...powerSels);
    // One accessory's power state can be both a strip and a light; asking for
    // it twice is a whole extra round trip for a duplicate.
    const seen = new Set<string>();
    return wanted.flatMap((s) => {
      const key = `${s.accessoryId.toUpperCase()}|${canonicalHistoryType(s.characteristicType)}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ accessoryId: s.accessoryId, characteristicType: s.characteristicType }];
    });
  }, [panels, stripSels, powerSels, withTargets, measure]);

  const { data, loading, progress } = useMultiSeriesHistory(homeId, refs, fromTs, toTs, mock, {
    enabled: refs.length > 0,
  });
  // The other stretch, asked for only where it is drawn: one measure, opened out.
  const comparedFrom = measure ? compareStart(settings) : null;
  const compared = useMultiSeriesHistory(homeId, refs, comparedFrom ?? 0, (comparedFrom ?? 0) + rangeMs, mock, {
    enabled: comparedFrom !== null && refs.length > 0,
  });
  // First load only: once there is data, a range change redraws from what is
  // already on screen rather than blanking it.
  const firstLoad = loading && data.size === 0;

  // One colour per thing, fixed for the whole view, so the cards can be read together.
  const identityOf = useCallback(
    (sel: SeriesSel) => (byRoom ? (sel.room ?? 'Elsewhere') : sel.accessoryId.toUpperCase()),
    [byRoom],
  );
  const colourIndex = useMemo(() => {
    const order: string[] = [];
    const add = (id: string) => { if (!order.includes(id)) order.push(id); };
    for (const panel of panels) {
      // Rooms in name order, as the lines are drawn; sensors as they are listed.
      const identities = panel.sels.map(identityOf);
      for (const id of byRoom ? [...identities].sort((a, b) => a.localeCompare(b)) : identities) add(id);
    }
    return new Map(order.map((id, i) => [id, i]));
  }, [panels, byRoom, identityOf]);

  /** One measure's lines over a window, from whatever was fetched for it. */
  const sheetOf = useCallback((
    panel: typeof panels[number],
    fetched: Map<string, MultiSeriesEntry>,
    from: number,
    to: number,
  ): Sheet => {
    let noReadings = 0;
    const read = (sel: SeriesSel) => {
      const entry = fetched.get(`${sel.accessoryId.toUpperCase()}|${canonicalHistoryType(sel.characteristicType)}`);
      if (!entry) return null;
      // Always: a -40° radio fault, a pegged sensor or a 0 that means "nothing
      // to report" is not a reading, and nobody wanted the chart with it in.
      const clean = sanitizeSeriesData(entry.main);
      noReadings += clean.noReadings;
      return clean.data;
    };
    const perAccessory = panel.sels.flatMap((sel) => {
      const main = read(sel);
      return main ? [{ sel, main }] : [];
    });
    const named = new Map<string, number>();
    for (const { sel } of perAccessory) {
      if (sel.accessoryName) named.set(sel.accessoryName, (named.get(sel.accessoryName) ?? 0) + 1);
    }
    const lines: Line[] = byRoom
      ? [...perAccessory.reduce((acc, { sel, main }) => {
          const key = sel.room ?? 'Elsewhere';
          acc.set(key, [...(acc.get(key) ?? []), main]);
          return acc;
        }, new Map<string, HistorySeriesData[]>())]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([roomName, mains]) => ({
          key: `room:${roomName}`,
          identity: roomName,
          label: roomName,
          // Sampled from values that each stood until the next, so it is drawn the same way.
          held: true,
          data: aggregateToSeries(
            aggregateNumericSeries(mains, from, to),
            { accessoryId: `room:${roomName}`, characteristicType: 'room_average', unit: panel.meta.unit },
            mains[0]?.resolution ?? 'raw',
          ),
        }))
      : perAccessory.map(({ sel, main }) => ({
          key: `${sel.accessoryId}|${sel.characteristicType}`,
          identity: identityOf(sel),
          // The card already says what is measured and the screen says where,
          // so the accessory's name is the whole label wherever it is enough
          // to tell the lines apart.
          label: sel.accessoryName && named.get(sel.accessoryName) === 1 ? sel.accessoryName : sel.label,
          held: main.resolution === 'raw',
          data: main,
        }));
    if (withTargets.has(panel.meta.id)) {
      // "Kitchen target" where that says which; the accessory too where a
      // place has more than one thing being aimed at.
      const perPlace = new Map<string, number>();
      for (const sel of panel.targets) perPlace.set(identityOf(sel), (perPlace.get(identityOf(sel)) ?? 0) + 1);
      for (const sel of panel.targets) {
        const main = read(sel);
        if (!main) continue;
        const where = byRoom ? (sel.room ?? 'Elsewhere') : (sel.accessoryName ?? sel.label);
        const several = (perPlace.get(identityOf(sel)) ?? 0) > 1;
        lines.push({
          key: `${sel.accessoryId}|${sel.characteristicType}`,
          identity: identityOf(sel),
          label: several ? `${byRoom ? `${where} · ${sel.accessoryName ?? ''}` : sel.label} target` : `${where} target`,
          held: main.resolution === 'raw',
          data: main,
          setpoint: true,
        });
      }
    }
    const readings = lines.filter(l => !l.setpoint).length;
    return {
      id: panel.meta.id,
      title: panel.meta.title,
      unit: panel.meta.unit,
      // A blind's percentage means nothing unless both ends of its travel are on the scale.
      scale: panel.meta.id === 'position' ? { min: 0, max: 100 } : undefined,
      lines,
      source: byRoom
        ? `${counted(readings, 'room')}, from ${counted(perAccessory.length, 'sensor')}`
        : `${counted(readings, 'sensor')}${panel.total > panel.sels.length ? `, ${panel.total - panel.sels.length} more not drawn` : ''}`,
      targets: panel.targets.length,
      noReadings,
    };
  }, [byRoom, identityOf, withTargets]);

  /**
   * The lights of this place as a measure: how many were on. One line however
   * many rooms, because a light is on or off, and nine rooms of on-and-off
   * drawn over each other is a comb. Which lights, and when, is the strips'.
   */
  const lightingOf = useCallback((fetched: Map<string, MultiSeriesEntry>, from: number, to: number): Sheet | null => {
    const lights: LightingInput[] = powerSels.flatMap((sel) => {
      const power = fetched.get(`${sel.accessoryId.toUpperCase()}|${canonicalHistoryType(sel.characteristicType)}`)?.main;
      return power ? [{ power }] : [];
    });
    if (lights.length === 0) return null;
    const points = lightingSeries(lights, from, to, 400);
    if (points.length === 0) return null;
    const litMs = lightingSummary(points, to).onMs;
    return {
      id: LIGHTING,
      title: 'Lights',
      unit: null,
      // Whole lights, on a scale that always runs to all of them, so two rooms compare by eye.
      scale: { min: 0, max: lights.length },
      lines: [{ key: 'lights', identity: 'lights', label: 'Lights on', held: true, data: lightingCountSeries(points) }],
      source: counted(lights.length, 'light'),
      targets: 0,
      noReadings: 0,
      summary: litMs > 0 ? `On for ${formatStateDuration(litMs)}` : 'None on',
    };
  }, [powerSels]);

  const sheets = useMemo(() => {
    const out: Sheet[] = [];
    if (!measure || measure === LIGHTING) {
      const lights = lightingOf(data, fromTs, toTs);
      if (lights) out.push(lights);
    }
    for (const panel of panels) {
      if (measure && panel.meta.id !== measure) continue;
      const sheet = sheetOf(panel, data, fromTs, toTs);
      if (sheet.lines.length > 0) out.push(sheet);
    }
    return out;
  }, [panels, data, fromTs, toTs, measure, sheetOf, lightingOf]);

  // The board has every on-and-off thing as a strip. Lights opened out has
  // just the lights: which of them, and when.
  const stripEntries = useMemo<ActivityEntry[]>(() => {
    const wanted = !measure ? stripSels : measure === LIGHTING ? powerSels : [];
    return wanted.flatMap((sel) => {
      const main = data.get(`${sel.accessoryId.toUpperCase()}|${canonicalHistoryType(sel.characteristicType)}`)?.main;
      return main ? [{ sel, data: main }] : [];
    });
  }, [stripSels, powerSels, data, measure]);

  if (firstLoad) return <ChartSkeleton progress={progress} panels={measure ? 1 : 2} />;

  if (measure) {
    const sheet = sheets[0];
    const panel = panels.find(p => p.meta.id === measure);
    const comparedSheet = comparedFrom === null || compared.data.size === 0 ? null
      : measure === LIGHTING ? lightingOf(compared.data, comparedFrom, comparedFrom + rangeMs)
        : panel ? sheetOf(panel, compared.data, comparedFrom, comparedFrom + rangeMs) : null;
    return (
      <div className="space-y-3">
        {loading && <SeriesProgress progress={progress} />}
        <MeasureFocus
          sheet={sheet ?? null}
          title={sheet?.title ?? (measure === LIGHTING ? 'Lights' : panel?.meta.title ?? 'Nothing recorded')}
          compared={comparedSheet}
          comparedFrom={comparedFrom}
          comparing={compared.loading}
          colourIndex={colourIndex}
          from={fromTs}
          to={toTs}
          settings={settings}
          place={here}
          homeId={homeId}
          toggled={toggled[measure] ?? EMPTY}
          onToggle={(key) => setToggled((prev) => {
            const next = new Set(prev[measure] ?? []);
            if (next.has(key)) next.delete(key); else next.add(key);
            return { ...prev, [measure]: next };
          })}
          targetsOn={withTargets.has(measure)}
          onTargets={() => setWithTargets((prev) => {
            const next = new Set(prev);
            if (next.has(measure)) next.delete(measure); else next.add(measure);
            return next;
          })}
          onBack={() => onMeasure?.(null)}
          onCompare={onSettings ? (compare) => onSettings({ compare }) : undefined}
          onLeave={onLeave}
        />
        <ActivityStrips entries={stripEntries} groups={groups} fromTs={fromTs} toTs={toTs} />
      </div>
    );
  }

  if (sheets.length === 0 && stripEntries.length === 0) {
    return (
      <div className="py-12 text-center">
        <p className="text-sm text-muted-foreground">Nothing recorded here yet.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Held series paint at once, so "there is data" no longer means "we are done". */}
      {loading && <SeriesProgress progress={progress} />}
      <div className="grid gap-3 lg:grid-cols-2">
        {sheets.map(sheet => (
          <MeasureCard
            key={sheet.id}
            sheet={sheet}
            colourIndex={colourIndex}
            from={fromTs}
            to={toTs}
            moment={moment}
            onMoment={setMoment}
            onOpen={onMeasure ? () => onMeasure(sheet.id) : undefined}
          />
        ))}
      </div>
      {/* Owns its own panel: how many timelines it ends up drawing is its decision (see quiet.ts). */}
      <ActivityStrips entries={stripEntries} groups={groups} fromTs={fromTs} toTs={toTs} />
    </div>
  );
}

const EMPTY: Set<string> = new Set();
/** How many lines can be named beside a chart before the list outgrows it. */
const BESIDE = 6;

/** A sheet's lines with their colours, as the chart takes them. */
function inked(sheet: Sheet, colourIndex: Map<string, number>, from: number): TimeSeries[] {
  const inks = assignInks(sheet.lines.map(l => l.identity), colourIndex);
  return sheet.lines.map((line, i) => toTimeSeries(
    line.data, from,
    { key: line.key, label: line.label, ink: inks[i], dashed: line.setpoint },
    line.held,
  ));
}

const numberOr = (value: number | null | undefined, unit: string | null) =>
  (value === null || value === undefined ? '–' : withUnit(value, unit));

/**
 * One measure on the board: the chart, small, and every line named with what
 * it reads. The whole head opens it.
 */
function MeasureCard({ sheet, colourIndex, from, to, moment, onMoment, onOpen }: {
  sheet: Sheet;
  colourIndex: Map<string, number>;
  from: number;
  to: number;
  moment: number | null;
  onMoment: (at: number | null) => void;
  onOpen?: () => void;
}) {
  const all = useMemo(() => inked(sheet, colourIndex, from), [sheet, colourIndex, from]);
  // Six colours, six lines. The rest are named below and drawn when the card is opened.
  const drawn = useMemo(() => all.filter(line => line.ink !== NO_INK), [all]);
  const model = useMemo<TimeChartModel>(
    () => ({ unit: sheet.unit, from, to, series: drawn, scale: sheet.scale }),
    [sheet.unit, sheet.scale, from, to, drawn],
  );
  const now = Date.now();
  const at = moment !== null && moment >= from && moment <= to ? moment : null;
  const read = at !== null ? valuesAt(drawn, at) : null;
  const rows: ChartKeyRow[] = drawn.map((line, i) => ({
    key: line.key,
    label: line.label,
    ink: line.ink,
    dashed: line.dashed,
    value: numberOr(read ? read[i] : lineNumbers(line, from, to)?.latest, sheet.unit),
  }));
  const more = all.length - drawn.length;
  const said = sheet.summary ?? reach(model);

  const head = (
    <>
      <span className="min-w-0">
        <span className="block text-sm font-semibold leading-5">{sheet.title}</span>
        {/* Pointing at the chart turns this line into the moment pointed at,
            so the numbers below are never read without their time. */}
        <span className="block text-xs text-muted-foreground">
          {at !== null ? `At ${momentLabel(model, at)}` : `${sheet.source}${said ? ` · ${said}` : ''}`}
        </span>
      </span>
      {onOpen && (
        <span className="flex flex-none items-center gap-0.5 text-xs font-medium text-muted-foreground group-hover:text-foreground">
          Open <ChevronRight className="h-3.5 w-3.5" />
        </span>
      )}
    </>
  );

  return (
    <section className={`${CARD} flex min-w-0 flex-col gap-2.5 p-3.5`} data-testid={`measure-card-${sheet.id}`}>
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className="group -m-1 flex items-start justify-between gap-3 rounded-xl p-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {head}
        </button>
      ) : <div className="flex items-start justify-between gap-3">{head}</div>}
      <TimeChart model={model} height={120} now={now} moment={at} onMoment={onMoment} label={`${sheet.title}, ${spanLabel(model, now)}`} />
      <ChartKey rows={rows} dense />
      {more > 0 && (
        <p className="text-[0.6875rem] leading-4 text-muted-foreground">
          And {more} more. Open to see {more === 1 ? 'it' : 'them'}.
        </p>
      )}
    </section>
  );
}

/**
 * One measure, with the room to be read: the chart large, its lines listed
 * with where each has been, and the controls that only make sense for one
 * measure at a time.
 */
function MeasureFocus({
  sheet, title, compared, comparedFrom, comparing, colourIndex, from, to, settings, place, homeId,
  toggled, onToggle, targetsOn, onTargets, onBack, onCompare, onLeave,
}: {
  /** The home these readings are from, when there is one to save a tile to. */
  homeId?: string | null;
  sheet: Sheet | null;
  title: string;
  /** The same measure over the other stretch, when one is being compared. */
  compared: Sheet | null;
  comparedFrom: number | null;
  comparing: boolean;
  colourIndex: Map<string, number>;
  from: number;
  to: number;
  settings: AnalyticsSettings;
  place: string;
  /** Lines whose showing has been flipped from how they start. */
  toggled: Set<string>;
  onToggle: (key: string) => void;
  targetsOn: boolean;
  onTargets: () => void;
  onBack: () => void;
  onCompare?: (compare: AnalyticsCompare | null) => void;
  onLeave?: () => void;
}) {
  const [moment, setMoment] = useState<number | null>(null);
  const agent = useAgentAvailable();
  const now = Date.now();

  const all = useMemo(() => (sheet ? inked(sheet, colourIndex, from) : []), [sheet, colourIndex, from]);
  // A line with a colour starts shown, one without starts hidden: six can be
  // told apart, and a seventh is a choice. Either can be flipped.
  const isShown = useCallback((line: TimeSeries) => (line.ink !== NO_INK) !== toggled.has(line.key), [toggled]);
  const shown = useMemo(() => all.filter(isShown), [all, isShown]);
  const ghosts = useMemo(() => {
    if (!compared || comparedFrom === null) return undefined;
    const theirs = inked(compared, colourIndex, comparedFrom);
    const inkOf = new Map(all.map(line => [line.key, line.ink]));
    const wanted = new Set(shown.map(line => line.key));
    // Only the readings being looked at, each in its own line's colour. A
    // target then is a setting, not something to read today against.
    return theirs.filter(line => wanted.has(line.key) && !line.dashed).map(line => ({ ...line, ink: inkOf.get(line.key) ?? line.ink }));
  }, [compared, comparedFrom, colourIndex, all, shown]);
  const model = useMemo<TimeChartModel>(() => ({
    unit: sheet?.unit ?? null,
    from,
    to,
    series: shown,
    scale: sheet?.scale,
    compare: ghosts && comparedFrom !== null ? { from: comparedFrom, series: ghosts } : undefined,
  }), [sheet?.unit, sheet?.scale, from, to, shown, ghosts, comparedFrom]);

  const span = settings.pinned ? windowLabel(from, to) : spanLabel({ from, to }, now);
  const versus = comparedFrom === null ? null
    : settings.compare?.kind === 'previous' ? stretchBefore(to - from)
      : windowLabel(comparedFrom, comparedFrom + (to - from));

  if (!sheet) {
    return (
      <section className={`${CARD} space-y-3 p-4`}>
        <BackTo place={place} onBack={onBack} />
        <p className="py-10 text-center text-sm text-muted-foreground">Nothing recorded for this here in these hours.</p>
      </section>
    );
  }

  const read = moment !== null ? valuesAt(all, moment) : null;
  const before = moment !== null && ghosts && comparedFrom !== null
    ? new Map(ghosts.map((line, i) => [line.key, valuesAt(ghosts, moment - from + comparedFrom)[i]]))
    : null;
  const rows: ChartKeyRow[] = all.map((line, i) => {
    const numbers = lineNumbers(line, from, to);
    const then = before?.get(line.key);
    return {
      key: line.key,
      label: line.label,
      ink: line.ink,
      dashed: line.dashed,
      hidden: !isShown(line),
      value: numberOr(read ? read[i] : numbers?.latest, sheet.unit),
      detail: moment !== null
        ? (then !== null && then !== undefined ? `${withUnit(then, sheet.unit)} ${versus === null ? 'then' : `in ${versus}`}` : undefined)
        // A target's own low and high say little; its number beside the reading is the point.
        : line.dashed ? undefined
        : numbers
          ? (numbers.min === numbers.max
            ? `Steady at ${withUnit(numbers.min, sheet.unit)}`
            : `${withUnit(numbers.min, sheet.unit)} to ${withUnit(numbers.max, sheet.unit)}, average ${withUnit(numbers.avg, sheet.unit)}`)
          : 'No readings in these hours',
    };
  });

  // A tile shows one reading. A line that is one accessory's can be one; a
  // line averaged over a room is no single reading, and neither is a target.
  const single = sheet.lines.filter(line => !line.setpoint && !line.data.accessoryId.startsWith('room:')
    && shown.some(series => series.key === line.key));
  const tileOf = single.length > 0
    ? {
      name: single.length === 1 && sheet.lines.filter(line => !line.setpoint).length === 1 ? `${place} ${sheet.title}` : `${single[0].label} ${sheet.title}`,
      accessoryId: single[0].data.accessoryId,
      characteristicType: single[0].data.characteristicType,
    }
    : null;

  const exportIt = async () => {
    const name = `${place} ${sheet.title} ${new Date(from).toISOString().slice(0, 10)}`.replace(/[^\w.-]+/g, '-').toLowerCase();
    const outcome = await saveTextFile(`${name}.csv`, chartCsv({ series: shown }), 'text/csv');
    if (outcome === 'copied') toast.success('Copied to the clipboard as CSV');
    else if (outcome === 'failed') toast.error('Could not save the readings');
  };
  const askAgent = () => {
    const when = settings.pinned ? `from ${windowLabel(from, to)}` : spanLabel({ from, to }, now).toLowerCase().replace(/^last/, 'over the last');
    // Left for the person to finish: the place, the measure and the hours are said for them.
    if (launchAgent({ text: `About ${sheet.title.toLowerCase()} in ${place} ${when}: ` })) onLeave?.();
  };

  return (
    <section className={`${CARD} flex min-w-0 flex-col gap-3 p-4`} data-testid={`measure-focus-${sheet.id}`}>
      {/* The way back and what this is on the left; what can be done with it
          on the right, dropping underneath where there is not the width. */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2.5">
          <BackTo place={place} onBack={onBack} />
          <div>
            <h3 className="text-base font-semibold leading-6">{title}</h3>
            <p className="text-xs text-muted-foreground">
              {span} · {sheet.source}
              {versus !== null && (comparing && !compared ? ` · fetching ${versus}` : ` · faint lines are ${versus}`)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {sheet.targets > 0 && (
            <button type="button" aria-pressed={targetsOn} onClick={onTargets} className={targetsOn ? CHIP_ON : CHIP}>
              {targetsOn && <Check className="h-3.5 w-3.5" />}
              Targets
            </button>
          )}
          {onCompare && <CompareControl settings={settings} from={from} to={to} versus={versus} onCompare={onCompare} />}
          <button type="button" onClick={() => void exportIt()} className={CHIP}>
            <Download className="h-3.5 w-3.5" /> Export
          </button>
          {agent && (
            <button type="button" onClick={askAgent} className={CHIP}>
              <AgentIcon className="h-3.5 w-3.5" /> Ask Agent
            </button>
          )}
          {homeId && tileOf && (
            <ShowInAppleHomeChip
              homeId={homeId}
              name={tileOf.name}
              accessoryId={tileOf.accessoryId}
              characteristicType={tileOf.characteristicType}
              unit={sheet?.unit}
              className={CHIP}
              pressedClassName={CHIP_ON}
            />
          )}
        </div>
      </div>

      {/* A handful of lines are named beside the chart; more than that would
          run on past it, so they go under it in columns instead. */}
      <div className={`grid gap-4 ${rows.length <= BESIDE ? 'lg:grid-cols-[minmax(0,1fr)_17rem]' : ''}`}>
        <div className="min-w-0">
          <TimeChart model={model} height={260} now={now} moment={moment} onMoment={setMoment} label={`${title} in ${place}, ${span}`} />
        </div>
        <div className="min-w-0 space-y-1.5">
          <div className="flex items-center gap-1 px-1">
            <p className="text-[0.6875rem] font-medium uppercase tracking-wide text-muted-foreground">
              {moment !== null ? `At ${momentLabel(model, moment)}` : settings.pinned ? 'At the end' : 'Now'}
            </p>
            {(all.length > 1 || sheet.noReadings > 0) && (
              <InfoButton label="About these lines">
                {all.length > 1 && (
                  <p>
                    Tap a name to hide or show its line. Its colour stays its own.
                    {all.length > INKS ? ` Only ${INKS} have a colour; the rest are drawn in grey.` : ''}
                  </p>
                )}
                {sheet.noReadings > 0 && <p>Readings of 0 are left out where the accessory had nothing to report.</p>}
              </InfoButton>
            )}
          </div>
          <ChartKey
            rows={rows}
            onToggle={onToggle}
            className={rows.length <= BESIDE ? undefined : 'grid gap-x-4 gap-y-1 sm:grid-cols-2 xl:grid-cols-3'}
          />
        </div>
      </div>

      {sheet.noReadings > 0 && (
        <p className="text-xs text-muted-foreground">
          {counted(sheet.noReadings, 'reading')} of 0{sheet.unit === '°' || sheet.unit === '%' ? sheet.unit : ''} left out
        </p>
      )}
    </section>
  );
}

function BackTo({ place, onBack }: { place: string; onBack: () => void }) {
  return (
    <button type="button" onClick={onBack} className={`${CHIP} pl-2`}>
      <ChevronLeft className="h-4 w-4" /> {place}
    </button>
  );
}

/**
 * Read these hours against others: the stretch just before, or the same hours
 * on a day picked off the calendar.
 */
function CompareControl({ settings, from, to, versus, onCompare }: {
  settings: AnalyticsSettings;
  from: number;
  to: number;
  /** What is being compared with, in words, or null when nothing is. */
  versus: string | null;
  onCompare: (compare: AnalyticsCompare | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const current = settings.compare ?? null;
  const choose = (compare: AnalyticsCompare | null) => { onCompare(compare); setOpen(false); setPicking(false); };
  const option = (label: string, on: boolean, act: () => void) => (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={on}
      onClick={act}
      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex h-4 w-4 flex-none items-center justify-center">{on && <Check className="h-4 w-4" />}</span>
      <span className="first-letter:uppercase">{label}</span>
    </button>
  );
  return (
    <Popover open={open} onOpenChange={(next) => { setOpen(next); if (!next) setPicking(false); }}>
      <PopoverTrigger asChild>
        <button type="button" className={current ? CHIP_ON : CHIP}>
          {versus === null ? 'Compare' : <span>Compared with {versus}</span>}
        </button>
      </PopoverTrigger>
      {/* Above the Analytics dialog, which a popover's own layer sits under. */}
      <PopoverContent align="end" className="z-[10060] w-auto min-w-56 p-1.5">
        {picking ? (
          <Calendar
            mode="single"
            selected={current?.kind === 'from' ? new Date(current.from) : undefined}
            // Only days whose same hours have already happened, and not the hours being looked at.
            disabled={(day) => sameHoursOn(day, from) + (to - from) > from}
            defaultMonth={new Date(from)}
            onSelect={(day) => { if (day) choose({ kind: 'from', from: sameHoursOn(day, from) }); }}
            initialFocus
          />
        ) : (
          <div role="menu" aria-label="Compare with">
            {option('Nothing', current === null, () => choose(null))}
            {option(stretchBefore(to - from), current?.kind === 'previous', () => choose({ kind: 'previous' }))}
            <button
              type="button"
              role="menuitemradio"
              aria-checked={current?.kind === 'from'}
              onClick={() => setPicking(true)}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex h-4 w-4 flex-none items-center justify-center">
                {current?.kind === 'from' ? <Check className="h-4 w-4" /> : <CalendarDays className="h-4 w-4 text-muted-foreground" />}
              </span>
              <span>{current?.kind === 'from' ? `${versus}. Pick another day` : 'Another day…'}</span>
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

