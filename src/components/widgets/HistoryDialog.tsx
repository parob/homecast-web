import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ExternalLink, Loader2, LineChart } from 'lucide-react';
import { useQuery } from '@apollo/client/react';
import {
  GET_ANALYTICS_STATUS, GET_ANALYTICS_SERIES, GET_PUBLIC_ENTITY_ANALYTICS_SERIES,
} from '@/lib/graphql/queries';
import { getRecordableCharacteristics, sortByHistoryImportance, type WritableChar } from '@/components/automations/characteristics';
import { isMockHistoryEnabled, mockRecordedSeries } from '@/history/mock';
import { analyticsWindowEnd } from '@/history/seriesCache';
import { useHistory, type AnalyticsScope } from '@/contexts/HistoryContext';
import type { StatusHistoryCategory } from '@/history/status-series';
import { useMultiSeriesHistory } from '@/components/home-analytics/useMultiSeriesHistory';
import { RANGES as ANALYTICS_RANGE_LIST } from '@/components/home-analytics/scope';
import { AnimatedCollapse } from '@/components/ui/animated-collapse';
import type {
  HomeKitAccessory,
  HistoryPointData,
  HistorySeriesData,
  HistorySeriesInfo,
  HistoryStorageStatsData,
  HistorySeriesRefInput,
} from '@/lib/graphql/types';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { AccessorySeriesSection } from '@/components/home-analytics/AccessorySections';

const HistoryChart = lazy(() => import('./HistoryChart'));
// Lazy for the same reason: it pulls the charting stack.
const GroupHistorySections = lazy(() => import('@/components/home-analytics/GroupHistorySections'));
const StatusHistorySections = lazy(() => import('@/components/home-analytics/StatusHistorySections'));


const RANGES = [
  { label: '6h', ms: 6 * 3_600_000 },
  { label: '24h', ms: 24 * 3_600_000 },
  { label: '7d', ms: 7 * 86_400_000 },
  { label: '30d', ms: 30 * 86_400_000 },
  { label: '1y', ms: 365 * 86_400_000 },
  { label: 'All', ms: 2 * 365 * 86_400_000 },
] as const;

/** The ranges Analytics itself offers; this popup has one more ("All"). */
const ANALYTICS_RANGES: ReadonlySet<number> = new Set(ANALYTICS_RANGE_LIST.map(r => r.ms));

// Bool vocabulary is shared with the Analytics strips (history/labels);
// enum labels enrich from the characteristic's own options here, where the
// accessory's WritableChar is at hand.



/** Status mode: the sensor categories behind a Status bubble or its row. */
export interface StatusHistoryScope {
  /** "Status · Kitchen", or the bubble's own name with the area. */
  title: string;
  /** What is in here — "temperature, humidity and motion · 11 sensors". */
  subtitle?: string;
  categories: StatusHistoryCategory[];
  /** Where "Open in Analytics" lands. Defaults to the home. */
  analyticsScope?: AnalyticsScope;
}

export interface HistoryTarget {
  homeId: string;
  /** Accessory mode: per-characteristic charts for one accessory. */
  accessory?: HomeKitAccessory;
  /** Group mode: the same layout, aggregated across the group's members. */
  group?: { id: string; name: string; memberIds: string[]; memberNames?: Record<string, string> };
  /** Status mode: one aggregate chart per Status bubble. */
  status?: StatusHistoryScope;
}

interface HistoryDialogProps {
  target: HistoryTarget | null;
  onClose: () => void;
  /** Open the home's settings page (wired from the dashboard shell). */
  onOpenSettings?: () => void;
}


/** Time-in-state totals + transition count across the served range. */


export function HistoryDialog({ target, onClose, onOpenSettings }: HistoryDialogProps) {
  const { openAnalytics, transport, analyticsAvailable } = useHistory();
  const [rangeMs, setRangeMs] = useState<number>(24 * 3_600_000);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => { setShowAll(false); }, [target]);
  const mock = isMockHistoryEnabled();

  // Snapshot "now" per open+range so the query key is stable while the dialog
  // is up (a ticking `to` would refetch on every render). Quantised, so an
  // accessory already charted on the Analytics page is served from its cache
  // rather than fetched again for the popup.
  const toTs = useMemo(() => analyticsWindowEnd(), [target, rangeMs]); // eslint-disable-line react-hooks/exhaustive-deps
  const fromTs = toTs - rangeMs;

  const recordable = useMemo(
    () => (target?.accessory ? sortByHistoryImportance(getRecordableCharacteristics(target.accessory)) : []),
    [target],
  );
  const charByType = useMemo(() => {
    const map = new Map<string, WritableChar>();
    for (const c of recordable) map.set(c.type, c);
    return map;
  }, [recordable]);

  // EVERY recordable characteristic, importance-ordered — the chunked fetch
  // handles the bounded wire batches (the old first-6 cap hid lux and
  // air quality on multi-sensor devices).
  const refs = useMemo<HistorySeriesRefInput[]>(
    () => recordable.map(c => ({
      accessoryId: target!.accessory!.id,
      characteristicType: c.type,
    })),
    [recordable, target],
  );

  // Both queries below are authenticated. On a share page there is no session,
  // so they must not merely fail quietly — they must not be issued. The share
  // already knows whether analytics is available (the server told it once, in
  // publicEntity.analyticsEnabled) and its series listing has a public
  // document of its own.
  const shared = transport?.kind === 'share' ? transport : null;

  const { data: statsData } = useQuery<{ historyStorageStats: HistoryStorageStatsData }>(
    GET_ANALYTICS_STATUS,
    { variables: { homeId: target?.homeId }, skip: !target || mock || !!shared },
  );
  const historyEnabled = mock
    ? true
    : shared
      ? analyticsAvailable
      : (statsData?.historyStorageStats?.enabled ?? true);

  // Group mode needs the home's recorded-series listing for member lookup.
  const { data: recordedData } = useQuery<{
    historySeries?: HistorySeriesInfo[];
    publicEntityHistorySeries?: HistorySeriesInfo[];
  }>(shared ? GET_PUBLIC_ENTITY_ANALYTICS_SERIES : GET_ANALYTICS_SERIES, {
    variables: shared
      ? { shareHash: shared.shareHash, passcode: shared.passcode ?? null }
      : { homeId: target?.homeId },
    skip: !target?.group || mock || !historyEnabled,
    fetchPolicy: 'cache-and-network',
  });
  const recorded = useMemo<HistorySeriesInfo[]>(
    () => (mock
      ? mockRecordedSeries()
      : (recordedData?.publicEntityHistorySeries ?? recordedData?.historySeries ?? [])),
    [mock, recordedData],
  );

  const { data: histMap, loading } = useMultiSeriesHistory(
    target?.homeId ?? null, refs, fromTs, toTs, mock,
    { enabled: !!target && historyEnabled },
  );

  const series: HistorySeriesData[] = useMemo(() => {
    if (!target?.accessory) return [];
    const accessoryKey = target.accessory.id.toUpperCase();
    return recordable.flatMap(c => {
      const entry = histMap.get(`${accessoryKey}|${c.type}`);
      return entry ? [entry.main] : [];
    });
  }, [target, recordable, histMap]);

  const hasAnyData = series.some(
    s => s.points.length > 0 || s.states.length > 0 || s.stateBuckets.length > 0,
  );

  // The section renderer lives in home-analytics now: the Analytics surface
  // renders the SAME component at its accessory scope, so the layout people
  // like here cannot drift away from the one they meet there.
  const renderSeriesRow = (raw: HistorySeriesData) => (
    <AccessorySeriesSection
      key={raw.characteristicType}
      raw={raw}
      fromTs={fromTs}
      toTs={toTs}
      char={charByType.get(raw.characteristicType)}
      gradientKey={target?.accessory?.id ?? 'group'}
    />
  );

  return (
    <Dialog open={!!target} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto overflow-x-hidden">
        {/* The header is the name and nothing else. An action used to sit at the
            end of this row, where the close button's 40px hit circle reaches
            23px past the content edge — it collided whenever the name was long
            enough to stop the row shrinking, which is most names on a phone.

            Two columns — the icon, then the text — so the title and the
            subtitle share a column and start on the same edge. The icon used
            to lead a flex row *inside* the title, which put the two on
            different axes: the title was laid out in the remainder after the
            16px icon and its 8px gap, the subtitle across the whole header.
            Below `sm`, where DialogHeader is `text-center`, that is half of
            24px = a 12px difference in centre; at `sm` and up, `text-left`,
            the same 24px as a left edge. Left-aligning at every width also
            puts the header on the same edge as everything below it. */}
        <DialogHeader className="min-w-0 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-0.5 space-y-0 text-left">
          <LineChart className="h-4 w-4 shrink-0 text-muted-foreground" />
          <DialogTitle className="text-base leading-tight pr-8 min-w-0 truncate">
            {target?.accessory?.name ?? target?.group?.name ?? target?.status?.title ?? 'Analytics'}
          </DialogTitle>
          {target?.status?.subtitle && (
            // col-start-2 keeps it under the title rather than under the icon.
            <DialogDescription className="col-start-2 text-xs pr-8">
              {target.status.subtitle}
            </DialogDescription>
          )}
        </DialogHeader>

        {/* Range and scope in one row: both answer "what am I looking at". It
            wraps rather than colliding, so a narrow dialog drops the link to a
            line of its own instead of under the X. */}
        <div className="flex flex-wrap items-center gap-1">
          {RANGES.map(r => (
            <button
              key={r.label}
              onClick={() => setRangeMs(r.ms)}
              className={`text-[0.6875rem] px-2 py-0.5 rounded transition-colors ${
                rangeMs === r.ms
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted'
              }`}
            >
              {r.label}
            </button>
          ))}
          <button
            onClick={() => {
              const accessory = target?.accessory;
              const group = target?.group;
              const status = target?.status;
              const homeId = target?.homeId;
              onClose();
              // Carried over: it used to open Analytics at its own default
              // whatever range had just been chosen here. "All" has no
              // counterpart there and is left to Analytics' own.
              const carried = ANALYTICS_RANGES.has(rangeMs) ? { rangeMs } : {};
              if (status) openAnalytics({ ...(status.analyticsScope ?? { level: 'home', homeId }), ...carried });
              else if (group) openAnalytics({ level: 'group', groupId: group.id, homeId, ...carried });
              else openAnalytics(accessory ? { level: 'accessory', accessory, homeId, ...carried } : undefined);
            }}
            className="ml-auto shrink-0 text-xs text-muted-foreground hover:text-foreground inline-flex items-center gap-1 py-0.5"
            title="Open full-screen and compare with other accessories"
          >
            Open in Analytics <ExternalLink className="h-3 w-3" />
          </button>
        </div>

        {!historyEnabled ? (
          <div className="py-8 text-center space-y-2">
            <p className="text-sm text-muted-foreground">
              Analytics is off for this home. Nothing is being recorded.
            </p>
            {onOpenSettings && (
              <button className="text-sm text-primary underline" onClick={onOpenSettings}>
                Turn on in Settings → Homes → this home
              </button>
            )}
          </div>
        ) : target?.status ? (
          <Suspense fallback={<div className="h-[240px]" />}>
            <StatusHistorySections
              homeId={target.homeId}
              mock={mock}
              categories={target.status.categories}
              fromTs={fromTs}
              toTs={toTs}
            />
          </Suspense>
        ) : target?.group ? (
          <Suspense fallback={<div className="h-[240px]" />}>
            <GroupHistorySections
              homeId={target.homeId}
              mock={mock}
              group={target.group}
              recorded={recorded}
              fromTs={fromTs}
              toTs={toTs}
            />
          </Suspense>
        ) : loading && !hasAnyData ? (
          <div className="py-10 flex items-center justify-center text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : !hasAnyData ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Nothing recorded for this range yet — charts fill in as the
            accessory reports changes.
          </p>
        ) : (
          <div className="space-y-5">
            {series.slice(0, 6).map(renderSeriesRow)}
            {series.length > 6 && (
              <>
                <AnimatedCollapse open={showAll}>
                  <div className="space-y-5 pb-1">{series.slice(6).map(renderSeriesRow)}</div>
                </AnimatedCollapse>
                <button
                  className="w-full text-[0.6875rem] text-muted-foreground hover:text-foreground inline-flex items-center justify-center gap-1 py-1"
                  onClick={() => setShowAll(v => !v)}
                >
                  <ChevronDown className={`h-3 w-3 transition-transform ${showAll ? 'rotate-180' : ''}`} />
                  {showAll ? 'Show fewer' : `Show ${series.length - 6} more`}
                </button>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
