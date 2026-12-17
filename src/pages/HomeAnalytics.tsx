import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useHomes, useAccessoriesForHomes, useServiceGroups } from '@/hooks/useHomeKitData';
import { isMockHistoryEnabled, mockHistoryVariant } from '@/history/mock';
import AnalyticsContent from '@/components/home-analytics/AnalyticsContent';
import { useAnalyticsScope, type AnalyticsScope } from '@/components/home-analytics/scope';
import { addressParams, parseAddress, settingsForWindow, windowOfSettings } from '@/components/home-analytics/address';
import { analyticsWindowEnd } from '@/history/seriesCache';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';

/**
 * Standalone /analytics page — a thin host around AnalyticsContent for deep
 * links, bookmarks, and the screenshot capture. The primary way in is the
 * dialog on the Dashboard (HistoryContext.openAnalytics), which reuses the
 * dashboard's already-loaded data; this page fetches its own homes,
 * accessories and groups for the standalone case.
 */

/**
 * ?room= / ?accessory= / ?group= → where to open.
 *
 * Legacy ?category= and ?preset= links land on the room they named, or on the
 * home: the category level no longer exists, and a link is better honoured
 * approximately than 404'd.
 */
function initialScopeFromParams(params: URLSearchParams): AnalyticsScope | undefined {
  const { scope } = parseAddress(params);
  return scope.level === 'home' ? undefined : scope;
}

export default function HomeAnalytics() {
  const mock = isMockHistoryEnabled();
  const [searchParams, setSearchParams] = useSearchParams();

  const { data: homes } = useHomes({ skip: mock });
  const [homeId, setHomeId] = useState<string | null>(searchParams.get('home'));
  const effectiveHomeId = mock ? 'MOCK-HOME' : (homeId ?? homes?.[0]?.id ?? null);

  const { data: accessories } = useAccessoriesForHomes(
    effectiveHomeId && !mock ? [effectiveHomeId] : [],
  );
  const { data: serviceGroups } = useServiceGroups(mock ? null : effectiveHomeId, { skip: mock });

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const nav = useAnalyticsScope(initialScopeFromParams(searchParams), parseAddress(searchParams).measure ?? null);
  // A link can say when as well as where: ?range=7d, or ?from=…&to=… for a
  // window between two instants, and what it is being read against. Read
  // once, on arrival.
  const arrivedWith = useRef(parseAddress(searchParams));
  const { setSettings } = nav;
  useEffect(() => {
    const { window, compare } = arrivedWith.current;
    if (window) setSettings(settingsForWindow(window, analyticsWindowEnd()));
    if (compare) setSettings({ compare });
  }, [setSettings]);

  // Mirror the location to the URL so every view is linkable.
  const current = nav.scope;
  useEffect(() => {
    const params = addressParams({
      homeId: effectiveHomeId && !mock ? effectiveHomeId : undefined,
      scope: current,
      measure: nav.measure ?? undefined,
      window: windowOfSettings(nav.settings),
      // Only where it is drawn: on a board nothing is being compared.
      compare: nav.measure ? nav.settings.compare ?? undefined : undefined,
    });
    // Preserve the variant — rewriting ?mockHistory=big to =1 flipped the
    // catalogue to the small home mid-session and orphaned every lookup.
    if (mock) params.mockHistory = mockHistoryVariant() === 'big' ? 'big' : '1';
    setSearchParams(params, { replace: true });
  }, [current, nav.measure, nav.settings, effectiveHomeId, mock, setSearchParams]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Full height and edge to edge, with no AppHeader above it: the page
          keeps clear of the status bar and the home indicator itself. */}
      <main
        className="mx-auto flex h-screen max-w-6xl flex-col p-4"
        style={{ paddingTop: 'calc(var(--safe-area-top, 0px) + 1rem)', paddingBottom: 'calc(var(--safe-area-bottom, 0px) + 1rem)' }}
        data-testid="analytics-page"
      >
        <AnalyticsContent
          title="Analytics"
          homeId={effectiveHomeId}
          homeName={(homes ?? []).find(h => h.id === effectiveHomeId)?.name ?? 'Home'}
          homes={(homes ?? []).map(h => ({ id: h.id, name: h.name }))}
          onSelectHome={(id) => { setHomeId(id); nav.setScope({ level: 'home' }); }}
          accessories={accessories ?? null}
          serviceGroups={serviceGroups ?? null}
          nav={nav}
        />
      </main>
    </div>
  );
}
