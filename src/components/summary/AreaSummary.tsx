/**
 * AreaSummary - Aggregated sensor summary bar for HomeKit accessories.
 * Displays at the top of home/room/collection views with hover tooltips for breakdowns.
 *
 * **Readings, then only what needs you.** Temperature and humidity are
 * readings, in the page's own ink, and so is motion while there is some. Locks,
 * doors and windows, and batteries appear only when something is wrong — "1
 * unlocked", "2 open", "2 low battery" — in amber. Good news is not said:
 * "All closed", "Locked" and "No motion" used to sit beside the two things that
 * needed you, in a third colour, and made the row a list to read rather than a
 * glance (Rob, 2026-12-03). Everything that went is still in each accessory's
 * tile, and in Analytics.
 *
 * There used to be a chart button at the end of the row, opening every reading
 * at once. It went with them: each reading's panel keeps its own, and the home's
 * Analytics is in ⋯.
 */

import { AppleGauge } from '@/components/widgets/shared/appleArt';
import { useAppTheme } from '@/contexts/ThemeContext';
import { useCallback, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Thermometer,
  Droplets,
  Activity,
  LockOpen,
  DoorOpen,
  BatteryWarning,
  LineChart,
} from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useSensorAggregation, type SensorReading } from '@/hooks/useSensorAggregation';
import { useHistory, type AnalyticsScope } from '@/contexts/HistoryContext';
import {
  buildStatusCategories,
  describeStatusCategories,
  STATUS_CATEGORY_TITLE,
  type StatusCategoryKey,
} from '@/history/status-series';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { cn } from '@/lib/utils';
import { resolveWidgetTint, STANDARD_TINT } from '@/lib/widget-tint';
import { overlayScrim } from '@/lib/overlay-scrim';
import { EdgeSampleSlivers } from '@/components/shared/EdgeSampleSlivers';
import { useBackgroundContext } from '@/contexts/BackgroundContext';

// ============================================================================
// Types
// ============================================================================

interface AreaSummaryProps {
  appearance?: 'bubbles' | 'inline';
  accessories: HomeKitAccessory[];
  isDarkBackground?: boolean;
  className?: string;
  /**
   * Where the analytics dialog's "Open in Analytics" link lands. A room view
   * knows which room it is showing; the whole-home view passes nothing and
   * gets the home.
   */
  analyticsScope?: AnalyticsScope;
  /**
   * What this row is summarising — a room, a home, a collection. Names the
   * analytics dialog, which otherwise just says "Status" at you.
   */
  areaName?: string;
}

// ============================================================================
// Helper Components
// ============================================================================

interface SummaryItemProps {
  appearance?: 'bubbles' | 'inline';
  icon: React.ReactNode;
  /** The same, as the Apple Home theme marks it. */
  appleIcon?: React.ReactNode;
  label: string;
  /** What the reading is of. Said only by themes whose status is a chip with a name. */
  category?: string;
  tooltip: React.ReactNode;
  /** `warning` is for something that needs you, and nothing else. */
  variant?: 'default' | 'warning';
  isDarkBackground?: boolean;
  /** When set, the expanded panel carries an analytics button, top right. */
  onAnalytics?: () => void;
}

// Once the tooltip opens (usually from hover), clicks can't close it again until
// this much time has passed — otherwise the click that follows a hover-open
// immediately dismisses the tooltip the user was trying to open.
const CLICK_CLOSE_GRACE_MS = 1000;

function SummaryItem({ icon, appleIcon, label, category, tooltip, variant = 'default', isDarkBackground, onAnalytics, appearance = 'bubbles' }: SummaryItemProps) {
  const appleHome = useAppTheme() === 'apple-home';
  const [open, setOpen] = useState(false);
  const openedAtRef = useRef(0);
  // Radix closes an open tooltip on pointerdown, before click fires — so the
  // click toggle must decide from the state at press time, not at click time.
  const openRef = useRef(open);
  openRef.current = open;
  const pressOpenRef = useRef<boolean | null>(null);

  const variantStyles = {
    default: isDarkBackground
      ? 'bg-black/25 text-white/90 hover:bg-black/35'
      : 'bg-muted text-muted-foreground hover:bg-muted/80',
    warning: isDarkBackground
      ? 'bg-amber-950/50 text-amber-200 hover:bg-amber-950/60'
      : 'bg-amber-100 text-amber-700 hover:bg-amber-200',
  };

  const inlineStyles = {
    default: isDarkBackground ? 'text-white/90 hover:text-white' : 'text-muted-foreground hover:text-foreground',
    warning: isDarkBackground ? 'text-amber-200' : 'text-amber-700 dark:text-amber-300',
  };
  // The inline panel is a tile: the same glass an off accessory widget paints
  // (WidgetWrapper's resolveWidgetTint at the standard tint), so it belongs to
  // the grid it opens over rather than reading as a system tooltip. `isOn`
  // false is the resting look of nearly every tile on the page.
  const { effectiveLuminance } = useBackgroundContext();
  const glass = resolveWidgetTint({
    tint: STANDARD_TINT,
    intensity: null,
    isOn: false,
    isDarkWallpaper: !!isDarkBackground,
    wallpaperLuminance: effectiveLuminance,
  });
  const tooltipStyles = appearance === 'inline'
    ? cn('rounded-2xl border-none ring-1 ring-inset backdrop-blur-xl', glass.tone === 'light' ? 'text-white' : 'text-foreground')
    : isDarkBackground
    ? 'bg-black/35 backdrop-blur-md text-white border-none'
    : 'bg-white/60 backdrop-blur-md text-foreground shadow-[0_0_15px_rgba(0,0,0,0.6)] border border-gray-200';
  const tooltipStyle = appearance === 'inline'
    ? { backgroundColor: glass.backgroundColor, ['--tw-ring-color' as string]: glass.ringColor } as React.CSSProperties
    : undefined;

  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip
        open={open}
        onOpenChange={(value) => {
          if (value) openedAtRef.current = Date.now();
          setOpen(value);
        }}
      >
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-expanded={open}
            // preventDefault suppresses Radix's internal close-on-press where
            // the event is cancelable, avoiding a closed flicker mid-press
            onPointerDown={(e) => {
              pressOpenRef.current = openRef.current;
              e.preventDefault();
            }}
            onClick={(e) => {
              e.preventDefault();
              const wasOpen = pressOpenRef.current ?? openRef.current;
              pressOpenRef.current = null;
              if (!wasOpen) {
                openedAtRef.current = Date.now();
                setOpen(true);
              } else if (Date.now() - openedAtRef.current >= CLICK_CLOSE_GRACE_MS) {
                setOpen(false);
              } else {
                // Freshly opened (usually by the hover preceding this click):
                // keep it open, restoring it if Radix's press-close slipped through
                setOpen(true);
              }
            }}
            className={cn(
              appearance === 'inline'
                ? 'status-item inline-flex min-h-[24px] items-center gap-[6px] rounded-md py-[2px] text-[13px] font-medium transition-colors cursor-pointer'
                : 'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors cursor-default',
              appearance === 'inline' ? inlineStyles[variant] : variantStyles[variant]
            )}
          >
            {appleIcon && appleHome ? appleIcon : icon}
            <span className="status-words">
              {category && <span className="status-category">{category}</span>}
              <span>{label}</span>
            </span>
          </button>
        </TooltipTrigger>
        {/* Tapped open on the dashboard, the panel pushes the page back the way
            an expanded widget does — the one scrim every overlay shares. Under
            the tooltip (z 10005), over everything else; Radix treats a press on
            it as outside and closes. Portalled so the summary row's own
            stacking cannot trap it. */}
        {appearance === 'inline' && open && createPortal(
          <>
            <div aria-hidden className={cn('fixed-full-screen z-[10004]', overlayScrim(isDarkBackground))} />
            {/* The scrim's half of the deal — every full-viewport scrim owes
                the browser's own bars an answer, and this one used to skip it.
                iOS 26 Safari then filled both bands from the undimmed canvas
                and drew two lit bars around a dimmed page
                (parob/homecast-cloud#165). Same dim as `overlayScrim` above;
                same z as the scrim, after it in tree order, so it paints over
                the scrim and under the panel. See EdgeSampleSlivers. */}
            <EdgeSampleSlivers dim={isDarkBackground ? 0.4 : 0.2} zIndex={10004} />
          </>,
          document.body,
        )}
        <TooltipContent
          side="bottom"
          style={tooltipStyle}
          className={cn(
            // Roomier than a one-line tooltip: this one lists rooms and their
            // sensors, so it reads as a panel and wants a panel's inset. Fixed
            // px so it does not tighten up at the small text setting.
            'relative max-w-xs max-h-[75vh] overflow-y-auto shadow-lg px-[16px] py-[14px]',
            tooltipStyles
          )}
        >
          {onAnalytics && (
            <button
              type="button"
              onClick={() => {
                // Close first: a tooltip left standing behind a modal is a
                // stray panel nobody can dismiss.
                setOpen(false);
                onAnalytics();
              }}
              className={cn(
                'absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-full transition-colors',
                isDarkBackground
                  ? 'bg-white/15 text-white hover:bg-white/25'
                  : 'bg-black/[0.06] text-foreground/70 hover:bg-black/10 hover:text-foreground'
              )}
              aria-label={`Analytics for ${label}`}
              title="Analytics"
            >
              <LineChart className="h-3 w-3" />
            </button>
          )}
          {tooltip}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

type SummaryVariant = 'default' | 'warning' | 'success';
type ItemVariant = 'default' | 'warning' | 'success' | 'danger';

interface ReadingListProps {
  title: string;
  readings: SensorReading[];
  formatValue: (value: number | boolean) => string;
  getItemVariant?: (value: number | boolean) => ItemVariant;
  isDarkBackground?: boolean;
  variant?: SummaryVariant;
}

function ReadingList({ title, readings, formatValue, getItemVariant, isDarkBackground, variant = 'default' }: ReadingListProps) {
  // Group readings by room
  const roomGroups = useMemo(() => {
    const groups = new Map<string, SensorReading[]>();
    for (const reading of readings) {
      const roomKey = reading.roomName || 'Unknown';
      const existing = groups.get(roomKey) || [];
      existing.push(reading);
      groups.set(roomKey, existing);
    }
    return Array.from(groups.entries());
  }, [readings]);

  const hasMultipleRooms = roomGroups.length > 1;

  // Color schemes based on variant
  const colorSchemes = {
    default: {
      muted: isDarkBackground ? 'text-white/60' : 'text-muted-foreground',
      border: isDarkBackground ? 'border-white/20' : 'border-muted',
    },
    warning: {
      muted: isDarkBackground ? 'text-amber-200/70' : 'text-amber-600',
      border: isDarkBackground ? 'border-amber-400/30' : 'border-amber-300',
    },
    success: {
      muted: isDarkBackground ? 'text-emerald-200/70' : 'text-emerald-600',
      border: isDarkBackground ? 'border-emerald-400/30' : 'border-emerald-300',
    },
  };

  // Per-item value colors
  const itemColors = {
    default: isDarkBackground ? 'text-white/60' : 'text-muted-foreground',
    warning: isDarkBackground ? 'text-amber-300' : 'text-amber-600',
    success: isDarkBackground ? 'text-emerald-300' : 'text-emerald-600',
    danger: isDarkBackground ? 'text-red-300' : 'text-red-600',
  };

  const { muted: mutedTextClass, border: borderClass } = colorSchemes[variant];

  const getValueClass = (value: number | boolean) => {
    if (!getItemVariant) return mutedTextClass;
    return itemColors[getItemVariant(value)];
  };

  const renderReading = (reading: SensorReading) => (
    <div key={reading.accessoryId} className="flex items-center justify-between gap-2">
      <span className="truncate">{reading.accessoryName}</span>
      <span className={cn('shrink-0 font-medium', getValueClass(reading.value))}>
        {formatValue(reading.value)}
      </span>
    </div>
  );

  return (
    <div className="space-y-1.5">
      {/* pr-8 keeps the heading clear of the analytics button pinned top right. */}
      <div className="font-medium text-sm pr-8">{title}</div>
      {hasMultipleRooms ? (
        // Tree structure grouped by room
        <div className="text-xs space-y-1.5">
          {roomGroups.map(([roomName, roomReadings]) => (
            <div key={roomName}>
              <div className={cn('font-medium', mutedTextClass)}>
                {roomName}
              </div>
              <div className={cn('mt-0.5 space-y-0.5 pl-2 ml-1')}>
                {roomReadings.map(renderReading)}
              </div>
            </div>
          ))}
        </div>
      ) : (
        // Flat list for single room
        <div className="text-xs space-y-0.5 ml-2 pl-2">
          {readings.map(renderReading)}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// Format helpers
// ============================================================================

/** The Home app gives the lowest and the highest, "13.0–14.0°", where we give the average. */
function spread(readings: ReadonlyArray<{ value: unknown }>, format: (v: number) => string, unit: string): string {
  const all = readings.map(r => Number(r.value)).filter(Number.isFinite);
  const low = format(Math.min(...all));
  const high = format(Math.max(...all));
  return low === high ? `${low}${unit}` : `${low}–${high}${unit}`;
}

function formatTemperature(value: number): string {
  return `${value.toFixed(1)}°C`;
}

function formatHumidity(value: number): string {
  return `${Math.round(value)}%`;
}

function formatLockState(value: number | boolean): string {
  if (typeof value === 'boolean') return value ? 'Locked' : 'Unlocked';
  switch (value) {
    case 0:
      return 'Unlocked';
    case 1:
      return 'Locked';
    case 2:
      return 'Jammed';
    default:
      return 'Unknown';
  }
}

function formatContactState(value: number | boolean): string {
  if (typeof value === 'boolean') return value ? 'Open' : 'Closed';
  return value === 0 ? 'Closed' : 'Open';
}

function formatMotionState(value: number | boolean): string {
  return value ? 'Motion detected' : 'No motion';
}

// ============================================================================
// Main Component
// ============================================================================

export function AreaSummary({ appearance = 'bubbles',
  accessories,
  isDarkBackground = false,
  className,
  analyticsScope,
  areaName,
}: AreaSummaryProps) {
  const appleHome = useAppTheme() === 'apple-home';
  const sensorData = useSensorAggregation(accessories);
  const { defaultHomeId, analyticsAvailableFor, openStatusHistory } = useHistory();

  // Accessories off the wire don't always carry a homeId; the selected home
  // is the fallback, exactly as openHistory has always done.
  const isHomeRecording = useCallback(
    (homeId: string | undefined) => analyticsAvailableFor(homeId ?? defaultHomeId),
    [analyticsAvailableFor, defaultHomeId],
  );

  // Which bubbles have history behind them. Empty on a home that doesn't
  // record, and empty outside HistoryProvider — which is how the shared-link
  // views end up with no analytics buttons without knowing anything about it.
  const chartable = useMemo(
    () => new Set(buildStatusCategories(sensorData, { isHomeRecording }).map(c => c.key)),
    [sensorData, isHomeRecording],
  );

  const openAnalytics = useCallback((only?: StatusCategoryKey) => {
    // Built at the click rather than held: one bubble gets the bigger
    // per-category budget, the whole row shares the smaller one.
    const categories = buildStatusCategories(sensorData, {
      isHomeRecording,
      only,
      ...(only ? { maxRefsPerCategory: 24 } : {}),
    });
    if (categories.length === 0) return;
    const homeId = categories[0].refs[0]?.homeId ?? defaultHomeId;
    if (!homeId) return;
    const what = only ? STATUS_CATEGORY_TITLE[only] : 'Status';
    openStatusHistory(homeId, {
      title: areaName ? `${what} · ${areaName}` : what,
      subtitle: describeStatusCategories(categories),
      categories,
      analyticsScope,
    });
  }, [sensorData, isHomeRecording, defaultHomeId, openStatusHistory, analyticsScope, areaName]);

  const analyticsFor = useCallback(
    (key: StatusCategoryKey) => (chartable.has(key) ? () => openAnalytics(key) : undefined),
    [chartable, openAnalytics],
  );

  // Build summary items
  const items = useMemo(() => {
    const result: React.ReactNode[] = [];

    // Temperature
    if (sensorData.temperature) {
      const { avg, readings } = sensorData.temperature;
      const label = appleHome ? spread(readings, v => v.toFixed(1), '°') : formatTemperature(avg);
      result.push(
        <SummaryItem
          appearance={appearance}
          key="temperature"
          category="Temperature"
          onAnalytics={analyticsFor('temperature')}
          icon={<Thermometer className="h-3.5 w-3.5" />}
          appleIcon={<AppleGauge of="temperature" />}
          label={label}
          isDarkBackground={isDarkBackground}
          tooltip={
            <ReadingList
              title={`Temperature: ${formatTemperature(avg)} (avg)`}
              readings={readings}
              formatValue={(v) => formatTemperature(v as number)}
              isDarkBackground={isDarkBackground}
            />
          }
        />
      );
    }

    // Humidity
    if (sensorData.humidity) {
      const { avg, readings } = sensorData.humidity;
      const label = appleHome ? spread(readings, v => String(Math.round(v)), '%') : formatHumidity(avg);
      result.push(
        <SummaryItem
          appearance={appearance}
          key="humidity"
          category="Humidity"
          onAnalytics={analyticsFor('humidity')}
          icon={<Droplets className="h-3.5 w-3.5" />}
          appleIcon={<AppleGauge of="humidity" />}
          label={label}
          isDarkBackground={isDarkBackground}
          tooltip={
            <ReadingList
              title={`Humidity: ${formatHumidity(avg)} (avg)`}
              readings={readings}
              formatValue={(v) => formatHumidity(v as number)}
              isDarkBackground={isDarkBackground}
            />
          }
        />
      );
    }

    // Motion: a reading while there is some. Not amber — movement in your
    // own home is not a fault — and nothing at all while there is none.
    if (sensorData.motion && sensorData.motion.activeCount > 0) {
      const { activeCount, totalCount, readings } = sensorData.motion;
      const label = `${activeCount} active`;
      result.push(
        <SummaryItem
          appearance={appearance}
          key="motion"
          category="Motion"
          onAnalytics={analyticsFor('motion')}
          icon={<Activity className="h-3.5 w-3.5" />}
          label={label}
          isDarkBackground={isDarkBackground}
          tooltip={
            <ReadingList
              title={`Motion: ${activeCount}/${totalCount} active`}
              readings={readings}
              formatValue={formatMotionState}
              isDarkBackground={isDarkBackground}
            />
          }
        />
      );
    }

    // Locks: only when one is not locked. Jammed outranks unlocked — it is
    // the one you cannot fix from here.
    if (sensorData.locks && (sensorData.locks.unlockedCount > 0 || sensorData.locks.jammedCount > 0)) {
      const { lockedCount, unlockedCount, jammedCount, readings } = sensorData.locks;
      const totalCount = readings.length;
      const label = jammedCount > 0 ? `${jammedCount} jammed` : `${unlockedCount} unlocked`;

      result.push(
        <SummaryItem
          appearance={appearance}
          key="locks"
          category="Security"
          onAnalytics={analyticsFor('locks')}
          icon={<LockOpen className="h-3.5 w-3.5" />}
          label={label}
          variant="warning"
          isDarkBackground={isDarkBackground}
          tooltip={
            <ReadingList
              title={`Locks: ${lockedCount}/${totalCount} locked`}
              readings={readings}
              formatValue={formatLockState}
              getItemVariant={(v) => {
                if (v === 1) return 'success'; // Locked
                if (v === 2) return 'danger';  // Jammed
                return 'warning'; // Unlocked
              }}
              isDarkBackground={isDarkBackground}
              variant="warning"
            />
          }
        />
      );
    }

    // Contact sensors: only when something is open.
    if (sensorData.contacts && sensorData.contacts.openCount > 0) {
      const { openCount, closedCount, readings } = sensorData.contacts;
      const label = `${openCount} open`;

      result.push(
        <SummaryItem
          appearance={appearance}
          key="contacts"
          category="Doors"
          onAnalytics={analyticsFor('contacts')}
          icon={<DoorOpen className="h-3.5 w-3.5" />}
          label={label}
          variant="warning"
          isDarkBackground={isDarkBackground}
          tooltip={
            <ReadingList
              title={`Contacts: ${openCount} open, ${closedCount} closed`}
              readings={readings}
              formatValue={formatContactState}
              getItemVariant={(v) => v === 0 ? 'success' : 'warning'} // 0 = Closed, 1 = Open
              isDarkBackground={isDarkBackground}
              variant="warning"
            />
          }
        />
      );
    }

    // Low battery
    if (sensorData.lowBattery) {
      const { count, readings } = sensorData.lowBattery;
      result.push(
        <SummaryItem
          appearance={appearance}
          key="battery"
          category="Battery"
          onAnalytics={analyticsFor('battery')}
          icon={<BatteryWarning className="h-3.5 w-3.5" />}
          label={`${count} low battery`}
          variant="warning"
          isDarkBackground={isDarkBackground}
          tooltip={
            <ReadingList
              title={`Low Battery: ${count} device${count !== 1 ? 's' : ''}`}
              readings={readings}
              formatValue={() => 'Low battery'}
              getItemVariant={() => 'warning'}
              isDarkBackground={isDarkBackground}
              variant="warning"
            />
          }
        />
      );
    }

    return result;
  }, [sensorData, isDarkBackground, analyticsFor, appearance, appleHome]);

  // Nothing to say — no readings, and nothing that needs you — draws nothing.
  if (!sensorData.hasData || items.length === 0) {
    return null;
  }

  return (
    <div aria-label="Status" className={cn(appearance === 'inline' ? 'flex flex-wrap items-center gap-x-[14px] gap-y-0' : 'flex flex-wrap items-center gap-2', className)}>
      {items}
    </div>
  );
}

export default AreaSummary;
