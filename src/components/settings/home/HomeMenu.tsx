import type { ComponentType, ReactNode } from 'react';
import { useQuery } from '@apollo/client/react';
import {
  Activity, Bell, Cctv, ChartLine, ChevronRight, House, Radio, Users,
} from 'lucide-react';
import { useAppleHome, useAppleHomeThings } from '@/components/apple-home/useAppleHome';
import { useHomeMembers } from '@/components/home-members/useHomeMembers';
import {
  HomeStatusDot, TONE_TEXT, useHomeConnectionWords,
} from '@/components/layout/status/HomeConnectionSummary';
import { useAuth } from '@/contexts/AuthContext';
import { useNotificationMutes } from '@/hooks/useNotificationMutes';
import { stateLabel } from '@/lib/apple-home/info';
import { isCommunity } from '@/lib/config';
import { GET_HISTORY_STORAGE_STATS, GET_HOME_CAMERAS_ENABLED } from '@/lib/graphql/queries';
import type { HistoryStorageStatsData, HomeKitHome } from '@/lib/graphql/types';
import { buildMemberRows } from '@/lib/home-members';
import { HOME_PAGE_LABEL, type HomePageId } from '@/lib/home-settings-sections';
import { homeMenuSharingValue } from '@/lib/home-menu-values';
import { thisDeviceNoun } from '@/lib/platform';
import { reliabilityPercent } from '@/lib/reliability';
import { cn } from '@/lib/utils';
import { SettingsCard, SettingsRow } from '../kit';
import { useShareLinks } from '../ShareLinks';
import { useHomeUptime } from '../UptimeSection';

/**
 * A home's menu, as a page: the phone's first stop for a home.
 *
 * A desktop lists a home's pages in Settings' side menu, under its name. A
 * phone has no side menu, so the same pages are rows here — and since the
 * rows have room, each says how things stand: "Recording", "On", "3 people ·
 * 2 links". Most visits to a home's settings are to check one of those, and
 * end on this screen.
 *
 * Every value is read from the cache its own page fills, with the page's own
 * query, so opening the menu and then a page asks the server once.
 */

type IconType = ComponentType<{ className?: string }>;

const HOME_PAGE_ICON: Record<HomePageId, IconType> = {
  overview: Activity,
  sharing: Users,
  analytics: ChartLine,
  cameras: Cctv,
  appleHome: House,
  notifications: Bell,
  mqtt: Radio,
};

interface RowProps {
  home: HomeKitHome;
  cloudManaged: boolean;
}

/** "Online · 99.8% this week": the live word, and the week where it has been measured. */
function OverviewValue({ home }: RowProps) {
  const { words, tone } = useHomeConnectionWords(home);
  // Reliability is recorded server-side, so Community has none.
  const { summary } = useHomeUptime(home.id, isCommunity);
  const week = summary?.reliability?.windows.find(w => w.label === '7d');
  return (
    <>
      <span className={cn('font-medium', TONE_TEXT[tone])}>{words.status}</span>
      {week?.availabilityPercent != null && <> · {reliabilityPercent(week.availabilityPercent)} this week</>}
    </>
  );
}

function SharingValue({ home }: RowProps) {
  // The member list is given to owners and admins only; for anyone else the
  // row counts the links, which is all its page shows them.
  const canSeePeople = !isCommunity && (!home.role || home.role === 'owner' || home.role === 'admin');
  const { user } = useAuth();
  const { members, loading } = useHomeMembers(home.id, { skip: !canSeePeople });
  const { groups } = useShareLinks();
  const links = groups.find(g => g.key === `home:${home.name}`)?.items.length ?? 0;
  // Everyone with the home, the owner and the signed-in person included: the
  // rows its People group lists.
  const isOwner = !home.role || home.role === 'owner';
  const rows = buildMemberRows({
    members, ownerEmail: home.ownerEmail || (isOwner ? user?.email : undefined), selfEmail: user?.email,
  });
  const people = canSeePeople && !(loading && members.length === 0) ? rows.length : null;
  return <>{homeMenuSharingValue(people, links)}</>;
}

function AnalyticsValue({ home }: RowProps) {
  const { data } = useQuery<{ historyStorageStats: HistoryStorageStatsData }>(
    GET_HISTORY_STORAGE_STATS,
    { variables: { homeId: home.id }, fetchPolicy: 'cache-first' },
  );
  if (!data?.historyStorageStats) return null;
  return <>{data.historyStorageStats.enabled ? 'Recording' : 'Off'}</>;
}

function CamerasValue({ home, cloudManaged }: RowProps) {
  const { data } = useQuery<{ homeCamerasEnabled: boolean | null }>(GET_HOME_CAMERAS_ENABLED, {
    variables: { homeId: home.id },
    fetchPolicy: 'cache-first',
    errorPolicy: 'ignore',
    skip: !cloudManaged,
  });
  if (!cloudManaged) return <>Homecast Cloud only</>;
  if (!data) return null;
  return <>{data.homeCamerasEnabled === true ? 'On' : 'Off'}</>;
}

function AppleHomeValue({ home }: RowProps) {
  const { info } = useAppleHome(home.id);
  const { shownCount } = useAppleHomeThings(home.id, { skip: !info.available });
  if (!info.available) return null;
  const added = info.state !== 'not_added' && info.state !== 'adding';
  return <>{stateLabel(info.state)}{added && shownCount > 0 && <> · {shownCount} shown</>}</>;
}

function NotificationsValue({ home }: RowProps) {
  const { fingerprint, deviceMuted, isMuted } = useNotificationMutes();
  // A browser has no push, so there is nothing to say about it.
  if (!fingerprint) return null;
  const noun = thisDeviceNoun();
  const device = noun === 'device' ? 'this device' : `this ${noun}`;
  return <>{deviceMuted || isMuted('home', home.id) ? `Off for ${device}` : `On for ${device}`}</>;
}

const VALUE: Partial<Record<HomePageId, ComponentType<RowProps>>> = {
  overview: OverviewValue,
  sharing: SharingValue,
  analytics: AnalyticsValue,
  cameras: CamerasValue,
  appleHome: AppleHomeValue,
  notifications: NotificationsValue,
};

/** The verdict on the home, at the head of its menu: "Working", and through what. */
function HomeVerdict({ home }: { home: HomeKitHome }) {
  const { words, answer } = useHomeConnectionWords(home);
  const facts: ReactNode[] = [];
  if (words.through) facts.push(words.through);
  facts.push(`${home.accessoryCount ?? 0} ${home.accessoryCount === 1 ? 'accessory' : 'accessories'}`);
  return (
    <SettingsCard>
      <SettingsRow
        testId="home-menu-verdict"
        leading={<span className="flex w-5 justify-center"><HomeStatusDot home={home} /></span>}
        title={answer.verdict}
        description={facts.map((fact, index) => <span key={index}>{index > 0 && ' · '}{fact}</span>)}
      />
    </SettingsCard>
  );
}

export function HomeMenu({ home, pages, cloudManaged, onOpen }: {
  home: HomeKitHome;
  /** The home's pages, from `useHomePages`. */
  pages: readonly HomePageId[];
  cloudManaged: boolean;
  onOpen: (page: HomePageId) => void;
}) {
  return (
    <>
      <HomeVerdict home={home} />
      <SettingsCard>
        <nav aria-label={`${home.name} settings`} className="divide-y divide-border/70" data-testid="home-menu">
          {pages.map(page => {
            const Icon = HOME_PAGE_ICON[page];
            const Value = VALUE[page];
            return (
              <button
                key={page}
                type="button"
                onClick={() => onOpen(page)}
                data-testid={`home-menu-${page}`}
                className="flex min-h-[3.25rem] w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors active:bg-muted/60"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center text-muted-foreground" aria-hidden="true">
                  <Icon className="h-[1.125rem] w-[1.125rem]" />
                </span>
                {/* The name wins the width; the value takes what is left and gives way first. */}
                <span className="shrink-0 font-medium">{HOME_PAGE_LABEL[page]}</span>
                <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground" data-testid={`home-menu-${page}-value`}>
                  {Value && <Value home={home} cloudManaged={cloudManaged} />}
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden="true" />
              </button>
            );
          })}
        </nav>
      </SettingsCard>
    </>
  );
}
