import { useEffect, useRef } from 'react';
import { Badge } from '@/components/ui/badge';
import { ChevronRight } from 'lucide-react';
import { useHomes } from '@/hooks/useHomeKitData';
import { homeSettingsGroups, type HomeFeatureId, type HomeSettingsSectionId } from '@/lib/home-settings-sections';
import type { HomeKitHome } from '@/lib/graphql/types';
import { HomeHistorySettings } from './HistorySection';
import { HomeOverviewSection } from './home/HomeOverviewSection';
import { HomeNotificationsSection } from './home/HomeNotificationsSection';
import { HomeMQTTSection } from './home/HomeMQTTSection';
import { HomeCamerasSection } from './home/HomeCamerasSection';
import { HomeAppleHomeSection } from './home/HomeAppleHomeSection';
import { RemoveFromCloudRelay, useCloudEnrollment } from './home/RemoveFromCloudRelay';
import { HomeMembers } from '@/components/home-members/HomeMembers';
import { HomeShareLinks } from './ShareLinks';
import { useAuth } from '@/contexts/AuthContext';
import { isCommunity } from '@/lib/config';
import { DevBadge, SettingsGroup, SettingsPageHeader, useSettingsLayout } from './kit';

/**
 * One home's settings, on one page.
 *
 * Four parts, in the order someone asks about a home: is it working
 * (Connection), who has it (People, and the links handed out to it), what it
 * does (Features for this home), and the one way out (Remove). Each used to be a block with a look of its
 * own — a card here, a bare switch there, a heading in a third style — so the
 * page read as six small screens stacked up. They are groups of the same rows
 * now, and the chips under the title jump to each.
 *
 * The container keeps what every group shares: one live `home` object, polled
 * here rather than in each of them so the poll can't be duplicated.
 */

interface HomeDetailViewProps {
  home: HomeKitHome;
  developerMode?: boolean;
  /** What this home offers, from `visibleHomeSettingsSections`. */
  sections: HomeSettingsSectionId[];
  /** `isCloudManagedHome` — only these homes can turn cameras on. */
  cloudManaged: boolean;
  /** Called after this home's cloud relay enrollment is removed (navigates back). */
  onCloudRelayRemoved?: () => void;
  /** Back to the list of homes — the breadcrumb's first step. */
  onBack?: () => void;
  /** Open one of this home's share links as a page of its own. */
  onOpenShare?: (key: string, title: string) => void;
}

const CHIP = 'rounded-full border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground';

export function HomeDetailView({
  home: homeProp,
  developerMode,
  sections,
  cloudManaged,
  onCloudRelayRemoved,
  onBack,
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

  const groups = homeSettingsGroups(sections);
  // Remove exists only for whoever holds this home's cloud relay enrolment. The
  // group asks for itself; this is the same question, so the chip that jumps to
  // it is not offered when there is nothing to jump to.
  const removable = !!useCloudEnrollment(home);

  const root = useRef<HTMLDivElement>(null);
  const jumpTo = (group: string) => {
    root.current?.querySelector(`[data-settings-group="${group}"]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const chips: { id: string; label: string }[] = [
    { id: 'connection', label: isCommunity ? 'About' : 'Connection' },
    ...(groups.people ? [{ id: 'people', label: 'People' }] : []),
    { id: 'features', label: 'Features' },
    ...(removable ? [{ id: 'remove', label: 'Remove' }] : []),
  ];

  // One small group per feature, under its own name. They were rows of one
  // card titled "Features for this home", which put four unrelated things —
  // and their sub-settings, at two depths of indent — in a single block.
  const renderFeature = (feature: HomeFeatureId) => {
    switch (feature) {
      case 'analytics':
        return (
          <SettingsGroup key={feature} title="Analytics">
            <HomeHistorySettings home={home} isAdmin={isAdmin} />
          </SettingsGroup>
        );
      case 'cameras':
        return (
          <SettingsGroup key={feature} title="Cameras">
            <HomeCamerasSection home={home} isAdmin={isAdmin} cloudManaged={cloudManaged} />
          </SettingsGroup>
        );
      case 'appleHome':
        // Brings its own group, so that it can be absent altogether.
        return <HomeAppleHomeSection key={feature} home={home} />;
      case 'notifications':
        return (
          <SettingsGroup key={feature} title="Notifications">
            <HomeNotificationsSection home={home} />
          </SettingsGroup>
        );
      case 'mqtt':
        return (
          <SettingsGroup key={feature} title="MQTT" badge={<DevBadge />}>
            <HomeMQTTSection home={home} isAdmin={isAdmin} />
          </SettingsGroup>
        );
    }
  };

  const badges = (home.isPrimary || isShared) ? (
    <>
      {home.isPrimary && <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-medium">Primary</Badge>}
      {isShared && <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-medium">Shared</Badge>}
    </>
  ) : undefined;

  return (
    <div ref={root} className="space-y-6" data-testid="home-settings" data-home-id={home.id}>
      <SettingsPageHeader
        title={home.name}
        badges={badges}
        breadcrumb={(
          <span className="inline-flex items-center gap-1">
            {onBack
              ? <button type="button" onClick={onBack} className="hover:text-foreground hover:underline">Homes</button>
              : <span>Homes</span>}
            <ChevronRight className="h-3 w-3" aria-hidden="true" />
            <span className="min-w-0 break-words">{home.name}</span>
          </span>
        )}
        // The chips are for a long page beside a rail. On a phone the page is
        // one thumb-scroll and its own bar already says where you are.
        actions={!phone && chips.length > 1 ? (
          <nav aria-label="On this page" className="flex flex-wrap gap-1.5">
            {chips.map(chip => (
              <button key={chip.id} type="button" className={CHIP} onClick={() => jumpTo(chip.id)}>{chip.label}</button>
            ))}
          </nav>
        ) : undefined}
      />

      <HomeOverviewSection home={home} developerMode={developerMode} />

      {groups.people && (
        <div data-home-section="members">
          <HomeMembers homeId={home.id} homeName={home.name} ownerEmail={ownerEmail} layout="settings-group" />
        </div>
      )}

      {/* The links into this home, right under the people in it: what the
          Sharing page used to list for it. */}
      {onOpenShare && <HomeShareLinks home={home} onOpen={onOpenShare} />}

      {/* No card of its own: the chips' "Features" lands on the first of them. */}
      {groups.features.length > 0 && (
        <section id="features" data-settings-group="features" className="scroll-mt-4 space-y-6">
          {groups.features.map(renderFeature)}
        </section>
      )}

      <RemoveFromCloudRelay home={home} onRemoved={onCloudRelayRemoved} />
    </div>
  );
}
