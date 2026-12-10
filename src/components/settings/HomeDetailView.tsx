import { useEffect } from 'react';
import { Badge } from '@/components/ui/badge';
import { ChevronRight } from 'lucide-react';
import { useHomes } from '@/hooks/useHomeKitData';
import {
  HOME_PAGE_LABEL, resolveHomePage, type HomePageId, type HomeSettingsSectionId,
} from '@/lib/home-settings-sections';
import type { HomeKitHome } from '@/lib/graphql/types';
import { HomeHistorySettings } from './HistorySection';
import { HomeOverviewSection } from './home/HomeOverviewSection';
import { HomeNotificationsSection } from './home/HomeNotificationsSection';
import { HomeMQTTSection } from './home/HomeMQTTSection';
import { HomeCamerasSection } from './home/HomeCamerasSection';
import { HomeAppleHomeSection } from './home/HomeAppleHomeSection';
import { HomeMenu } from './home/HomeMenu';
import { RemoveFromCloudRelay } from './home/RemoveFromCloudRelay';
import { HomeMembers } from '@/components/home-members/HomeMembers';
import { HomeShareLinks } from './ShareLinks';
import { useAuth } from '@/contexts/AuthContext';
import { DevBadge, SettingsCard, SettingsPageHeader, useSettingsLayout } from './kit';

/**
 * One home's settings: a small menu of pages, and the one that is showing.
 *
 * A home was one page of ten groups. It is pages now, each a screen at most:
 * Overview (is it working, and the way out), Sharing (who has it, and the
 * links handed out to it), then a page per feature. On a desktop the menu is
 * in Settings' own side menu, under the home's name, and this draws the page.
 * On a phone there is no side menu, so with no page asked for this draws the
 * home's menu itself — the same rows, each saying how things stand.
 *
 * The container keeps what every page shares: one live `home` object, polled
 * here rather than in each of them so the poll can't be duplicated.
 */

interface HomeDetailViewProps {
  home: HomeKitHome;
  developerMode?: boolean;
  /** What this home offers, from `visibleHomeSettingsSections`. */
  sections: HomeSettingsSectionId[];
  /** `isCloudManagedHome` — only these homes can turn cameras on. */
  cloudManaged: boolean;
  /** The pages this home has, from `useHomePages`: the same list the menu shows. */
  pages: readonly HomePageId[];
  /**
   * Which of the home's pages to show. Null is the home's own menu, which is
   * the phone's first stop; a desktop always asks for a page.
   */
  page: HomePageId | null;
  /** Go to one of this home's pages. */
  onOpenPage: (page: HomePageId) => void;
  /** Called after this home's cloud relay enrollment is removed (navigates back). */
  onCloudRelayRemoved?: () => void;
  /** Open one of this home's share links as a page of its own. */
  onOpenShare?: (key: string, title: string) => void;
}

export function HomeDetailView({
  home: homeProp,
  developerMode,
  sections,
  cloudManaged,
  pages,
  page,
  onOpenPage,
  onCloudRelayRemoved,
  onOpenShare,
}: HomeDetailViewProps) {
  const { phone } = useSettingsLayout();
  // Keep the detail view fresh so relayLastSeenAt / relayConnected reflect the
  // live server state instead of a frozen snapshot taken at settings-open time.
  const { data: liveHomes, refetch: refetchHomes } = useHomes();
  useEffect(() => {
    const id = setInterval(() => { refetchHomes(); }, 15_000);
    return () => clearInterval(id);
  }, [refetchHomes]);
  const live = liveHomes?.find(h => h.id === homeProp.id);
  // Merge rather than swap. `useHomes` is typed against the native bridge's
  // HomeKitHome, whose `role` is a bare string and which has no `ownerEmail`
  // at all — taking its object wholesale both widened the role and dropped the
  // home owner off the overview. The poll only needs to win on the fields that
  // actually go stale, which are the relay's.
  const home: HomeKitHome = live ? { ...homeProp, ...live, role: homeProp.role } : homeProp;
  const isOwner = !home.role || home.role === 'owner';
  const isShared = !isOwner;
  const isAdmin = !home.role || home.role === 'owner' || home.role === 'admin';
  const { user } = useAuth();
  // A shared home names its owner; your own does not, because it is you.
  const ownerEmail = home.ownerEmail || (isOwner ? user?.email : undefined);

  const badges = (home.isPrimary || isShared) ? (
    <>
      {home.isPrimary && <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-medium">Primary</Badge>}
      {isShared && <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-medium">Shared</Badge>}
    </>
  ) : undefined;

  if (page === null) {
    return (
      <div className="space-y-5" data-testid="home-settings" data-home-id={home.id} data-home-page="menu">
        {badges && <div className="flex flex-wrap items-center gap-1.5">{badges}</div>}
        <HomeMenu home={home} pages={pages} cloudManaged={cloudManaged} onOpen={onOpenPage} />
        {/* The way out is the last thing in the home's menu, after everything
            the home has — where it was on the page this replaces. */}
        <RemoveFromCloudRelay home={home} onRemoved={onCloudRelayRemoved} />
      </div>
    );
  }

  // A page that is not offered for this home shows the Overview instead: a
  // search result is about "a home", and Apple Home can be switched off for
  // one while its page is open.
  const current = resolveHomePage(page, pages);
  const overview = current === 'overview';

  // "Maple Road › Sharing": the home is the way back to its Overview. The
  // Overview is titled with the home's own name and needs no way back.
  const breadcrumb = overview ? undefined : (
    <span className="inline-flex min-w-0 items-center gap-1">
      <button type="button" onClick={() => onOpenPage('overview')} className="hover:text-foreground hover:underline">
        {home.name}
      </button>
      <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{HOME_PAGE_LABEL[current]}</span>
    </span>
  );

  const renderPage = () => {
    switch (current) {
      case 'overview':
        return (
          <>
            <HomeOverviewSection home={home} developerMode={developerMode} />
            {/* On a phone the way out is at the foot of the home's menu. */}
            {!phone && <RemoveFromCloudRelay home={home} onRemoved={onCloudRelayRemoved} />}
          </>
        );
      case 'sharing':
        return (
          <>
            {sections.includes('members') && (
              <div data-home-section="members">
                <HomeMembers homeId={home.id} homeName={home.name} ownerEmail={ownerEmail} layout="settings-group" />
              </div>
            )}
            {/* The links into this home, right under the people in it. */}
            {onOpenShare && <HomeShareLinks home={home} onOpen={onOpenShare} />}
          </>
        );
      // A feature's page is that feature: its rows in one card, under the
      // page's title. No group heading, which would only say the title again.
      case 'analytics':
        return <SettingsCard><HomeHistorySettings home={home} isAdmin={isAdmin} /></SettingsCard>;
      case 'cameras':
        return <SettingsCard><HomeCamerasSection home={home} isAdmin={isAdmin} cloudManaged={cloudManaged} /></SettingsCard>;
      case 'notifications':
        return <SettingsCard><HomeNotificationsSection home={home} /></SettingsCard>;
      case 'mqtt':
        return <SettingsCard><HomeMQTTSection home={home} isAdmin={isAdmin} /></SettingsCard>;
      case 'appleHome':
        return null;
    }
  };

  return (
    <div className="space-y-6" data-testid="home-settings" data-home-id={home.id} data-home-page={current}>
      {current === 'appleHome' ? (
        // Draws its own header: the connection's state and its menu sit
        // beside the title, and only it knows them.
        <HomeAppleHomeSection home={home} breadcrumb={breadcrumb} />
      ) : (
        <>
          <SettingsPageHeader
            title={overview ? home.name : HOME_PAGE_LABEL[current]}
            badges={overview ? badges : current === 'mqtt' ? <DevBadge /> : undefined}
            breadcrumb={breadcrumb}
          />
          {renderPage()}
        </>
      )}
    </div>
  );
}
