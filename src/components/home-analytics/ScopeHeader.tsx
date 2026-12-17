import { useState, useSyncExternalStore } from 'react';
import { CalendarDays, ChevronRight, Menu, RotateCw, X } from 'lucide-react';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { windowOnDay } from './measureCharts';
import { analyticsFetchCount, subscribeAnalyticsFetching } from '@/history/seriesCache';
import { RANGES, type AnalyticsScope, type AnalyticsSettings } from './scope';
import { windowLabel } from './address';

/**
 * The one bar: what this screen is, where you are in it, and how far back you
 * are looking — all on a single line.
 *
 * It used to be two, the host's title bar and then, below a gap, the
 * breadcrumb and the range. That spent a strip of a chart screen restating a
 * word that never changes. The title now leads the same row the breadcrumb
 * walks along, one size up so it reads as the screen's name rather than as
 * the first step of the trail.
 *
 * The range belongs to the session, not the view: picking 7d and then opening
 * a room used to drop you back to 24h, because each view owned its own copy.
 * The breadcrumb is the way back up — every step is a scope you can click,
 * which is also how an accessory reaches its own room.
 */
export default function ScopeHeader({
  title,
  onOpenNav,
  onClose,
  crumbs,
  settings,
  onSettings,
  onSelect,
  onRefresh,
}: {
  /** The screen's name, leading the row. */
  title?: string;
  /** Opens the tree on a phone, where it cannot be a permanent column. */
  onOpenNav?: () => void;
  /** Closes the host dialog. Ours rather than the dialog's own, so it sits
   *  inside the safe area with everything else instead of over the notch. */
  onClose?: () => void;
  crumbs: Array<{ label: string; scope: AnalyticsScope }>;
  settings: AnalyticsSettings;
  onSettings: (next: Partial<AnalyticsSettings>) => void;
  onSelect: (scope: AnalyticsScope) => void;
  /** Drops every cached series and re-asks as of now. */
  onRefresh?: () => void;
}) {
  // Read from the cache module rather than threaded down as a prop: the fetch
  // lives inside whichever scope view is mounted, three components away, and
  // after a refresh those views keep their old data on screen — so without
  // this the button would be the only possible sign that anything happened.
  const fetching = useSyncExternalStore(
    subscribeAnalyticsFetching,
    () => analyticsFetchCount() > 0,
    () => false,
  );
  const [pickingDay, setPickingDay] = useState(false);
  return (
    // 56px and centred: the text gets equal air above and below rather than
    // sitting tight against the rule, and everything in the row — burger,
    // title, breadcrumb, range, close — shares one centre line. The close is
    // OURS rather than the dialog's, so it lives inside the safe area with
    // the rest instead of floating at the window's true top corner, over the
    // notch on a phone.
    <div className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2">
      {/* On a phone the row cannot hold a title, a trail, five range buttons
          and a close: the trail lost, which is the one part that says where
          you are. The title goes (the screen is obviously analytics) and the
          range drops to its own line, leaving the breadcrumb the width. */}
      <nav className="order-1 flex min-w-0 flex-1 flex-wrap items-center gap-x-1 gap-y-0.5 text-sm leading-6">
        {onOpenNav && (
          // The tree is the only way DOWN — the breadcrumb only walks up — so
          // hiding it on a phone left no way into a room at all.
          <button
            className="mr-1 shrink-0 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            onClick={onOpenNav}
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>
        )}
        {title && (
          <span className="hidden shrink-0 items-center gap-0.5 sm:inline-flex">
            <span className="text-base font-semibold leading-6">{title}</span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          </span>
        )}
        {crumbs.map((crumb, i) => {
          const last = i === crumbs.length - 1;
          return (
            // The chevron TRAILS its own crumb rather than leading the next
            // one, so when the trail wraps it stays at the end of the line it
            // finished — a line that opens with a separator reads as a step
            // whose parent is missing.
            <span key={`${crumb.label}-${i}`} className="flex items-center gap-0.5">
              {last ? (
                <span className="font-medium">{crumb.label}</span>
              ) : (
                <button
                  className="text-left text-muted-foreground transition-colors hover:text-foreground"
                  onClick={() => onSelect(crumb.scope)}
                >
                  {crumb.label}
                </button>
              )}
              {!last && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
            </span>
          );
        })}
      </nav>

      <div className="order-3 flex basis-full flex-wrap items-center justify-end gap-x-2 gap-y-1 sm:order-2 sm:basis-auto">
        {/* Looking between two fixed instants (arrived from a chart or a link):
            said in words, since no button below describes it, with the way
            back to a window that ends now. */}
        {settings.pinned && (
          <span className="inline-flex items-center gap-1 rounded-lg bg-primary/10 py-1 pl-2.5 pr-1 text-[0.6875rem] font-medium text-foreground" data-testid="analytics-fixed-window">
            {windowLabel(settings.windowEnd - settings.rangeMs, settings.windowEnd)}
            <button
              className="rounded-md p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              onClick={() => onSettings({ rangeMs: 24 * 3_600_000 })}
              aria-label="Back to the last 24 hours"
              title="Back to the last 24 hours"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        )}
        <div className="inline-flex items-center rounded-lg bg-muted p-0.5">
        {RANGES.map(r => (
          <button
            key={r.label}
            onClick={() => onSettings({ rangeMs: r.ms })}
            className={`rounded-md px-2.5 py-1 text-[0.6875rem] transition-colors ${
              settings.rangeMs === r.ms && !settings.pinned
                ? 'bg-background font-medium text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {r.label}
          </button>
        ))}
          {/* Any day, not only the ones that end now: the range chosen, starting
              that morning. The app's own calendar, never the platform's date
              field, which the Mac app draws as something else entirely. */}
          <Popover open={pickingDay} onOpenChange={setPickingDay}>
            <PopoverTrigger asChild>
              <button
                className={`rounded-md px-2 py-1 transition-colors ${
                  settings.pinned ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                }`}
                aria-label="Pick a day"
                title="Pick a day"
              >
                <CalendarDays className="h-3.5 w-3.5" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="z-[10060] w-auto p-0">
              <Calendar
                mode="single"
                selected={settings.pinned ? new Date(settings.windowEnd - settings.rangeMs) : undefined}
                defaultMonth={new Date(settings.windowEnd - settings.rangeMs)}
                disabled={{ after: new Date() }}
                onSelect={(day) => {
                  if (!day) return;
                  const { from, to } = windowOnDay(day, settings.rangeMs, Date.now());
                  onSettings({ rangeMs: to - from, windowEnd: to, pinned: true });
                  setPickingDay(false);
                }}
                initialFocus
              />
            </PopoverContent>
          </Popover>
        </div>
        {onRefresh && (
          <button
            className="ml-1 shrink-0 rounded-full p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            onClick={onRefresh}
            aria-label="Refresh"
            title="Refresh"
          >
            <RotateCw className={`h-4 w-4${fetching ? ' animate-spin' : ''}`} />
          </button>
        )}
      </div>

      {onClose && (
        <button
          className="order-2 -mr-1 shrink-0 rounded-full p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:order-3"
          onClick={onClose}
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
