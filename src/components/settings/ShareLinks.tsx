import { useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@apollo/client/react';
import { useAuth } from '@/contexts/AuthContext';
import { GET_MY_SHARED_ENTITIES, GET_CACHED_HOMES } from '@/lib/graphql/queries';
import type {
  SharedEntityType,
  GetMySharedEntitiesResponse,
  GetCachedHomesResponse,
  HomeRole,
} from '@/lib/graphql/types';
import { isCommunity } from '@/lib/config';
import { buildMemberRows, summariseMembers } from '@/lib/home-members';
import { HOME_PAGE_LABEL, canManageHome } from '@/lib/home-settings-sections';
import { SETTINGS_PAGE_META } from '@/lib/settings-nav';
import { cn } from '@/lib/utils';
import {
  ChevronRight,
  DoorClosed,
  Folder,
  Home as HomeIcon,
  Layers,
  Lightbulb,
  Loader2,
  Users,
} from 'lucide-react';
import { useHomeMembers } from '@/components/home-members/useHomeMembers';
import { ShareEditor, type ShareScope } from '@/components/shared/ShareDialog';
import { SettingsGroup, SettingsPageHeader, SettingsRow, useSettingsLayout } from './kit';
import {
  SHARED_TYPE_LABELS,
  buildSharingGroups,
  collectSharedItems,
  shareAccessLabel,
  shareRowDetail,
  shareRowTitle,
  type SharedItem,
  type SharingGroup,
  type SharingHome,
} from './sharing-list';

/**
 * Share links, where they belong.
 *
 * There used to be a Sharing page that listed every home's people and every
 * link in one place. Both are a home's: its people are the People group on its
 * page, and its links are listed right under them. What spans homes — a link
 * to a collection, or one whose home cannot be told — is listed on Account,
 * the one page that is about every home at once.
 *
 * A link opens its own page, as a home does from the rail: the Share dialog's
 * editor, drawn as Settings groups, under a breadcrumb back to where it came
 * from. Which link is open is the shell's to hold, so the phone's bar can name
 * it and step back from it.
 */

const ENTITY_ICONS: Record<SharedEntityType, typeof Folder> = {
  collection: Folder,
  collection_group: Layers,
  room: DoorClosed,
  room_group: Layers,
  accessory_group: Layers,
  home: HomeIcon,
  accessory: Lightbulb,
};

const isHomeGroup = (group: SharingGroup) => group.key.startsWith('home:');

/**
 * Every link this account has handed out, grouped by the home it is in, from
 * the cache the rest of Settings already fills.
 */
export function useShareLinks({ skip = false }: { skip?: boolean } = {}) {
  const { data, loading, refetch } = useQuery<GetMySharedEntitiesResponse>(
    GET_MY_SHARED_ENTITIES,
    { fetchPolicy: 'cache-and-network', skip },
  );
  const { data: homesData } = useQuery<GetCachedHomesResponse>(
    GET_CACHED_HOMES,
    { fetchPolicy: 'cache-first', skip },
  );
  const homes: SharingHome[] = useMemo(() => homesData?.cachedHomes ?? [], [homesData]);
  const items = useMemo(() => collectSharedItems(data?.mySharedEntities ?? []), [data]);
  // People are a home's, and only an owner or admin is given the list. Not in
  // Community, where roles belong to the relay rather than to a home.
  const groups = useMemo(
    () => buildSharingGroups(items, homes, home => !isCommunity && canManageHome(home.role)),
    [items, homes],
  );
  return { groups, homes, loading: loading && !data, refetch };
}

/** A link found in the list, with the home it is listed under. */
interface FoundLink {
  item: SharedItem;
  /** The home it is listed under, or null for a collection or an unplaced share. */
  homeName: string | null;
  /** That home's people, when they can be managed here. */
  peopleHome: SharingHome | null;
}

function findLink(key: string, groups: SharingGroup[]): FoundLink | null {
  for (const group of groups) {
    const item = group.items.find(i => i.key === key);
    if (item) return { item, homeName: isHomeGroup(group) ? group.heading : null, peopleHome: group.peopleHome };
  }
  return null;
}

/**
 * What a link's page is called: its own name, or — for a home share that
 * carries none — the home it is listed under. Never the bare type word: a page
 * titled "Home" says nothing about which one.
 */
const linkName = (item: SharedItem, homeName: string | null) =>
  item.entityName?.trim()
  || (item.entityType === 'home' && homeName)
  || SHARED_TYPE_LABELS[item.entityType];

/**
 * What the way there is called — the phone's bar, the last breadcrumb. A link
 * to the whole home, opened from that home's page, would otherwise read
 * "My Home › My Home".
 */
const LINK_TO_HOME = 'Share link';

function IconTile({ icon: Icon }: { icon: typeof Folder }) {
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground" aria-hidden="true">
      <Icon className="h-4 w-4" />
    </span>
  );
}

const Chevron = () => <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />;

/** One group of link rows; each row opens that link's page. */
function LinkGroup({ title, id, description, links, showMembers, onOpen, inHome = false }: {
  title: string;
  id: string;
  description?: string;
  links: FoundLink[];
  /** Count members on a row — only where no People group beside it already says who they are. */
  showMembers: (link: FoundLink) => boolean;
  onOpen: (key: string, title: string) => void;
  /** Listed on a home's own page, where a link to the home is "Share link" in the bar. */
  inHome?: boolean;
}) {
  const { phone } = useSettingsLayout();
  return (
    <div data-testid="share-links">
      <SettingsGroup title={title} id={id} description={description}>
        {links.map(link => {
          const { item, homeName } = link;
          const access = shareAccessLabel(item);
          const accessPill = (
            <span className={cn(
              'whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium',
              access === 'Off' ? 'bg-muted text-muted-foreground' : 'bg-primary/10 text-primary',
            )}>
              {access}
            </span>
          );
          return (
            <SettingsRow
              key={item.key}
              leading={<IconTile icon={ENTITY_ICONS[item.entityType] ?? Folder} />}
              title={shareRowTitle(item, homeName)}
              description={(
                <>
                  {phone && <span className="mb-1 mt-0.5 block">{accessPill}</span>}
                  {shareRowDetail(item, { homeName, includeMembers: showMembers(link) })}
                </>
              )}
              control={phone ? <Chevron /> : <>{accessPill}<Chevron /></>}
              onClick={() => onOpen(item.key, inHome && item.entityType === 'home' ? LINK_TO_HOME : linkName(item, homeName))}
              testId="share-link-row"
            />
          );
        })}
      </SettingsGroup>
    </div>
  );
}

const LINKS_INFO = 'Anyone with a link can open what it shares, without an account. A passcode opens it with its own access and schedule. To make one, use Share on a home, room or accessory.';

/**
 * A home's share links, on its page under People. Nothing at all when the
 * home has none: Share on the home, a room or an accessory is where one is
 * made, and an empty card here would only say so again.
 */
export function HomeShareLinks({ home, onOpen }: {
  home: { id: string; name: string };
  onOpen: (key: string, title: string) => void;
}) {
  const { groups } = useShareLinks();
  const group = groups.find(g => g.key === `home:${home.name}`);
  if (!group || group.items.length === 0) return null;
  const links = group.items.map(item => ({ item, homeName: home.name, peopleHome: group.peopleHome }));
  return (
    <LinkGroup
      title="Share links"
      id="links"
      description={LINKS_INFO}
      links={links}
      // The People group above lists the members; a row need not count them.
      showMembers={() => !group.peopleHome && !isCommunity}
      onOpen={onOpen}
      inHome
    />
  );
}

/**
 * The links that are not one home's: collections, which can hold accessories
 * from several homes, and any share whose home cannot be told. They are on
 * Account: they are the person's, not any one home's.
 */
export function CrossHomeShareLinks({ onOpen }: { onOpen: (key: string, title: string) => void }) {
  const { groups } = useShareLinks();
  const collections = groups.find(g => g.key === 'collections')?.items ?? [];
  const other = groups.find(g => g.key === 'other')?.items ?? [];
  const asLinks = (items: SharedItem[]) => items.map(item => ({ item, homeName: null, peopleHome: null }));
  return (
    <>
      {collections.length > 0 && (
        <LinkGroup
          title="Collection links"
          id="collection-links"
          description="Links to collections, which can hold accessories from more than one home. Anyone with a link can open it without an account."
          links={asLinks(collections)}
          showMembers={() => !isCommunity}
          onOpen={onOpen}
        />
      )}
      {other.length > 0 && (
        <LinkGroup
          title="Other links"
          id="other-links"
          description="Links whose home Homecast can no longer find."
          links={asLinks(other)}
          showMembers={() => !isCommunity}
          onOpen={onOpen}
        />
      )}
    </>
  );
}

/**
 * Where a link's people are: one row, opening its home's People group. A link
 * is to one thing, but people are invited to a whole home — so for anything
 * smaller the heading says that, rather than the editor carrying a second
 * copy of the list.
 */
function HomePeopleGroup({ peopleHome, entityType, onOpen }: {
  peopleHome: SharingHome;
  entityType: SharedEntityType;
  onOpen: () => void;
}) {
  const { user } = useAuth();
  const { members, loading, error } = useHomeMembers(peopleHome.id);
  const summary = summariseMembers(buildMemberRows({
    members, ownerEmail: peopleHome.ownerEmail || user?.email, selfEmail: user?.email,
  }));
  const detail = error ? 'Couldn\'t be loaded' : loading && members.length === 0 ? 'Loading…' : summary ?? 'Only you';
  const noun: Record<SharedEntityType, string> = {
    home: 'home', room: 'room', room_group: 'group of rooms', accessory: 'accessory',
    accessory_group: 'group of accessories', collection: 'collection', collection_group: 'group',
  };
  return (
    <SettingsGroup
      title="People"
      description={entityType === 'home' ? undefined : `Invited to all of ${peopleHome.name}, not to one ${noun[entityType]}.`}
    >
      <SettingsRow
        leading={<IconTile icon={Users} />}
        title={`Members of ${peopleHome.name}`}
        description={detail}
        control={<Chevron />}
        onClick={onOpen}
        testId="share-link-people-row"
      />
    </SettingsGroup>
  );
}

/**
 * One link's page: the Share dialog's editor, as Settings groups.
 *
 * `home` is the home it was opened from, for the breadcrumb and the way back;
 * null when it was opened from Account.
 */
export function ShareLinkPage({ linkKey, home, developerMode, onUnresolved }: {
  linkKey: string;
  home: { id: string; name: string } | null;
  developerMode?: boolean;
  /** The key names nothing once the list has loaded: go back to where it was opened from. */
  onUnresolved: () => void;
}) {
  const { user } = useAuth();
  const { navigate } = useSettingsLayout();
  const { groups, homes, loading, refetch } = useShareLinks();

  // A link can drop out of the list while its page is open — turn it off and,
  // with no passcodes, nothing shares the thing any more — and the page must
  // not vanish under the hand that did it, so the last thing found for this
  // key stands in until you leave.
  const lastShown = useRef<FoundLink | null>(null);
  const found = findLink(linkKey, groups)
    ?? (lastShown.current && lastShown.current.item.key === linkKey ? lastShown.current : null);
  if (found) lastShown.current = found;

  const unresolved = !found && !loading;
  useEffect(() => {
    if (unresolved) onUnresolved();
  }, [unresolved]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!found) {
    return (
      <div className="flex items-center justify-center py-12" data-testid="share-link-loading">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const { item, homeName, peopleHome } = found;
  // Only a home share has a role of its own to answer to; for anything inside
  // a home the server decides, as it does from the dashboard.
  const itemHome = item.entityType === 'home'
    ? homes.find(h => h.id.toUpperCase() === item.entityId.toUpperCase()) ?? null
    : null;
  const name = linkName(item, homeName);
  const what = item.entityType === 'home'
    ? 'Whole home'
    : homeName ? `${SHARED_TYPE_LABELS[item.entityType]} in ${homeName}` : SHARED_TYPE_LABELS[item.entityType];

  const crumb = (label: string, go: () => void) => (
    <button type="button" onClick={go} className="hover:text-foreground hover:underline">{label}</button>
  );
  const sep = <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />;
  const breadcrumb = (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-1">
      {home
        ? <>
            {crumb(home.name, () => navigate('homes', { homeId: home.id }))}{sep}
            {crumb(HOME_PAGE_LABEL.sharing, () => navigate('homes', { homeId: home.id, homePage: 'sharing' }))}{sep}
          </>
        : <>{crumb(SETTINGS_PAGE_META.account.label, () => navigate('account'))}{sep}</>}
      <span className="min-w-0 break-words">{home && item.entityType === 'home' ? LINK_TO_HOME : name}</span>
    </span>
  );

  return (
    <div data-testid="share-link-page">
      <ShareEditor
        // A new editor per link: a half-typed passcode belongs to the link it
        // was typed for.
        key={item.key}
        variant="page"
        entityType={item.entityType}
        entityId={item.entityId}
        entityName={name}
        homeId={item.homeId ?? undefined}
        onUpdated={() => { void refetch(); }}
        callerRole={itemHome ? ((itemHome.role as HomeRole | undefined) || 'owner') : undefined}
        ownerEmail={itemHome ? (itemHome.ownerEmail || user?.email || undefined) : undefined}
        developerMode={developerMode}
        header={(scope: ShareScope) => (
          <SettingsPageHeader
            breadcrumb={breadcrumb}
            title={name}
            subtitle={[what, scope.counts].filter(Boolean).join(' · ')}
          />
        )}
        peopleSlot={peopleHome ? (
          <HomePeopleGroup
            peopleHome={peopleHome}
            entityType={item.entityType}
            onOpen={() => navigate('homes', { homeId: home?.id ?? peopleHome.id, homePage: 'sharing' })}
          />
        ) : undefined}
      />
    </div>
  );
}
