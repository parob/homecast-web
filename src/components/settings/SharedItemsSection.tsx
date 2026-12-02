import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@apollo/client/react';
import { useAuth } from '@/contexts/AuthContext';
import { GET_MY_SHARED_ENTITIES, GET_CACHED_HOMES } from '@/lib/graphql/queries';
import type {
  EntityType,
  GetMySharedEntitiesResponse,
  GetCachedHomesResponse,
  HomeRole,
} from '@/lib/graphql/types';
import { isCommunity } from '@/lib/config';
import { buildMemberRows, summariseMembers } from '@/lib/home-members';
import { canManageHome } from '@/lib/home-settings-sections';
import { SETTINGS_PAGE_META } from '@/lib/settings-nav';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  ChevronRight,
  DoorClosed,
  Folder,
  Home as HomeIcon,
  Layers,
  Lightbulb,
  Loader2,
  Share2,
  Users,
} from 'lucide-react';
import { HomeMembers } from '@/components/home-members/HomeMembers';
import { useHomeMembers } from '@/components/home-members/useHomeMembers';
import { ShareEditor, type ShareScope } from '@/components/shared/ShareDialog';
import { SettingsCard, SettingsGroup, SettingsPageHeader, SettingsRow, useSettingsLayout } from './kit';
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

const ENTITY_ICONS: Record<EntityType, typeof Folder> = {
  collection: Folder,
  collection_group: Layers,
  room: DoorClosed,
  room_group: Layers,
  accessory_group: Layers,
  home: HomeIcon,
  accessory: Lightbulb,
};

type Selection =
  | { kind: 'people'; home: SharingHome }
  | {
      kind: 'item';
      item: SharedItem;
      /** The home it is listed under, or null for a collection or an unplaced share. */
      homeName: string | null;
      /** That home's People page, when it has one — where the editor sends you for members. */
      peopleHome: SharingHome | null;
    };

const isHomeGroup = (group: SharingGroup) => group.key.startsWith('home:');

const itemSelection = (group: SharingGroup, item: SharedItem): Selection => ({
  kind: 'item',
  item,
  homeName: isHomeGroup(group) ? group.heading : null,
  peopleHome: group.peopleHome,
});

const peopleKey = (home: SharingHome) => `people:${home.id}`;
const itemKey = (item: SharedItem) => `item:${item.key}`;
const selectionKey = (s: Selection) => (s.kind === 'people' ? peopleKey(s.home) : itemKey(s.item));

const peopleTitle = (home: SharingHome) => `People in ${home.name}`;
/**
 * What a share's page is called: its own name, or — for a home share that
 * carries none — the home it is listed under. Never the bare type word: a page
 * titled "Home" says nothing about which one.
 */
const itemName = (item: SharedItem, homeName: string | null) =>
  item.entityName?.trim()
  || (item.entityType === 'home' && homeName)
  || SHARED_TYPE_LABELS[item.entityType];
const selectionTitle = (s: Selection) => (s.kind === 'people' ? peopleTitle(s.home) : itemName(s.item, s.homeName));

/** Find what a key names in the list as it now stands. */
function resolveSelection(key: string, groups: SharingGroup[]): Selection | null {
  for (const group of groups) {
    if (group.peopleHome && key === peopleKey(group.peopleHome)) return { kind: 'people', home: group.peopleHome };
    for (const item of group.items) {
      if (key === itemKey(item)) return itemSelection(group, item);
    }
  }
  return null;
}

function IconTile({ icon: Icon }: { icon: typeof Folder }) {
  return (
    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground" aria-hidden="true">
      <Icon className="h-4 w-4" />
    </span>
  );
}

const Chevron = () => <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />;

/**
 * A home's People row. Its own component because the summary is that home's
 * member list, fetched through a hook — one per home, and it shares the cache
 * entry the members list itself reads, so opening the page costs nothing more.
 */
function PeopleRow({ home, selfEmail, onClick, title = 'People' }: {
  home: SharingHome;
  selfEmail?: string | null;
  onClick: () => void;
  title?: string;
}) {
  const { members, loading, error } = useHomeMembers(home.id);
  const ownerEmail = home.ownerEmail || selfEmail;
  const summary = summariseMembers(buildMemberRows({ members, ownerEmail, selfEmail }));
  const detail = error
    ? 'Couldn\'t be loaded'
    : loading && members.length === 0
      ? 'Loading…'
      : summary ?? 'Only you';
  return (
    <SettingsRow
      leading={<IconTile icon={Users} />}
      title={title}
      description={detail}
      control={<Chevron />}
      onClick={onClick}
      testId="sharing-people-row"
    />
  );
}

const SHARE_NOUN: Record<EntityType, string> = {
  home: 'home',
  room: 'room',
  room_group: 'group of rooms',
  accessory: 'accessory',
  accessory_group: 'group of accessories',
  collection: 'collection',
  collection_group: 'group',
};

/**
 * Where a share's people are: one row, the same as the People row on the
 * list, opening the same page. A link is to one thing, but people are invited
 * to a whole home — so for anything smaller the heading says that, in a few
 * words, rather than the editor carrying a second copy of the list.
 */
function HomePeopleGroup({ home, entityType, onOpen }: {
  home: SharingHome;
  entityType: EntityType;
  onOpen: () => void;
}) {
  const { user } = useAuth();
  return (
    <SettingsGroup
      title="People"
      description={entityType === 'home' ? undefined : `Invited to all of ${home.name}, not to one ${SHARE_NOUN[entityType]}.`}
    >
      <PeopleRow home={home} selfEmail={user?.email} onClick={onOpen} title={`Members of ${home.name}`} />
    </SettingsGroup>
  );
}

/**
 * Settings → Sharing.
 *
 * Two questions, one page: who is in each home, and which links are out. Each
 * home heads its own people and its own shared things, and a row opens that
 * thing's own page — the way a home opens from Homes, with the same
 * breadcrumb on a desktop and the same back button on a phone.
 *
 * It used to be a list with an editor beside it. That put a second sidebar
 * inside a dialog that already has one, and on a phone a second back button
 * under the dialog's own.
 *
 * Which item is open is the shell's to hold (`openKey`), like which home is,
 * so the dialog's bar can name it and go back from it.
 */
export function SharedItemsSection({ developerMode, openKey, onOpen }: {
  developerMode?: boolean;
  /** The open item's key, or null for the list. Only read when `onOpen` is given. */
  openKey?: string | null;
  /**
   * Open an item's page (or the list, with null). Without it the page keeps
   * its own selection — a standalone render, or a test.
   */
  onOpen?: (key: string | null, title?: string) => void;
}) {
  const { user } = useAuth();
  const { navigate, phone } = useSettingsLayout();
  const [localKey, setLocalKey] = useState<string | null>(null);
  const key = onOpen ? openKey ?? null : localKey;
  const open = (next: string | null, title?: string) => (onOpen ? onOpen(next, title) : setLocalKey(next));
  const openSelection = (selection: Selection) => open(selectionKey(selection), selectionTitle(selection));

  const { data, loading, refetch } = useQuery<GetMySharedEntitiesResponse>(
    GET_MY_SHARED_ENTITIES,
    { fetchPolicy: 'cache-and-network' },
  );
  const { data: homesData } = useQuery<GetCachedHomesResponse>(
    GET_CACHED_HOMES,
    { fetchPolicy: 'cache-first' },
  );

  const homes: SharingHome[] = useMemo(() => homesData?.cachedHomes ?? [], [homesData]);
  const items = useMemo(() => collectSharedItems(data?.mySharedEntities ?? []), [data]);

  // People are a home's, and only an owner or admin is given the list. Not in
  // Community, where roles belong to the relay rather than to a home.
  const groups = useMemo(
    () => buildSharingGroups(items, homes, home => !isCommunity && canManageHome(home.role)),
    [items, homes],
  );

  // What is open, as the list now has it. An item can drop out of the list
  // while its page is open — turn its link off and, with no passcodes, nothing
  // shares it any more — and the page must not vanish under the hand that did
  // it, so the last thing resolved for this key stands in until you leave.
  const lastShown = useRef<Selection | null>(null);
  const shown = key
    ? resolveSelection(key, groups) ?? (lastShown.current && selectionKey(lastShown.current) === key ? lastShown.current : null)
    : null;
  if (shown) lastShown.current = shown;

  // A key nothing answers to once the list has loaded (a stale selection from
  // an earlier visit) goes back to the list rather than to an empty page.
  const unresolved = !!key && !shown && !loading;
  useEffect(() => {
    if (unresolved) open(null);
  }, [unresolved]); // eslint-disable-line react-hooks/exhaustive-deps

  const header = (
    <SettingsPageHeader title={SETTINGS_PAGE_META.sharing.label} description={SETTINGS_PAGE_META.sharing.description} />
  );

  const breadcrumb = (title: string) => (
    <span className="inline-flex min-w-0 items-center gap-1">
      <button type="button" onClick={() => open(null)} className="hover:text-foreground hover:underline">
        {SETTINGS_PAGE_META.sharing.label}
      </button>
      <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{title}</span>
    </span>
  );

  // ---- A home's people -----------------------------------------------------

  if (shown?.kind === 'people') {
    const home = shown.home;
    return (
      <div className="space-y-6" data-testid="sharing-people">
        <SettingsPageHeader
          breadcrumb={breadcrumb(peopleTitle(home))}
          title={peopleTitle(home)}
          actions={(
            <Button variant="outline" size="sm" onClick={() => navigate('homes', { homeId: home.id })}>
              Open {home.name}
            </Button>
          )}
        />
        <HomeMembers
          homeId={home.id}
          homeName={home.name}
          ownerEmail={home.ownerEmail || user?.email}
          layout="settings-group"
          // This is Sharing already.
          sharingLink={false}
        />
      </div>
    );
  }

  // ---- One shared thing ----------------------------------------------------

  if (shown?.kind === 'item') {
    const { item, homeName, peopleHome } = shown;
    // Only a home share has a role of its own to answer to; for anything
    // inside a home the server decides, as it does from the dashboard.
    const itemHome = item.entityType === 'home'
      ? homes.find(h => h.id.toUpperCase() === item.entityId.toUpperCase()) ?? null
      : null;
    const name = itemName(item, homeName);
    const what = item.entityType === 'home'
      ? 'Whole home'
      : homeName ? `${SHARED_TYPE_LABELS[item.entityType]} in ${homeName}` : SHARED_TYPE_LABELS[item.entityType];

    return (
      <div data-testid="sharing-item">
        <ShareEditor
          // A new editor per item: a half-typed passcode belongs to the item it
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
              breadcrumb={breadcrumb(name)}
              title={name}
              subtitle={[what, scope.counts].filter(Boolean).join(' · ')}
            />
          )}
          peopleSlot={peopleHome ? (
            <HomePeopleGroup
              home={peopleHome}
              entityType={item.entityType}
              onOpen={() => openSelection({ kind: 'people', home: peopleHome })}
            />
          ) : undefined}
        />
      </div>
    );
  }

  // ---- The list ------------------------------------------------------------

  if (loading && groups.length === 0) {
    return (
      <div className="space-y-6" data-testid="sharing-settings">
        {header}
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </div>
    );
  }

  if (groups.length === 0) {
    return (
      <div className="space-y-6" data-testid="sharing-settings">
        {header}
        <SettingsCard>
          <div className="px-6 py-10 text-center">
            <Share2 className="mx-auto mb-3 h-8 w-8 text-muted-foreground/50" />
            <p className="text-sm font-medium">Nothing shared yet</p>
            <p className="mx-auto mt-1 max-w-sm text-xs text-muted-foreground">
              You haven't shared any homes, rooms, collections or accessories. Use Share on
              any of them to make a link.
            </p>
          </div>
        </SettingsCard>
      </div>
    );
  }

  // Two lists, by kind rather than by home: who has an account in each home,
  // and every link handed out. Each link row is named for what it opens, and
  // the heading is what says it is a link.
  const peopleHomes = groups.flatMap(group => (group.peopleHome ? [group.peopleHome] : []));
  const links = groups.flatMap(group => group.items.map(item => ({ group, item })));

  return (
    <div className="space-y-6" data-testid="sharing-settings">
      {header}

      {peopleHomes.length > 0 && (
        <div data-testid="sharing-group">
          <SettingsGroup title="People" description="Members sign in with their own Homecast account and see the whole home.">
            {peopleHomes.map(home => (
              <PeopleRow
                key={home.id}
                home={home}
                title={home.name}
                selfEmail={user?.email}
                onClick={() => openSelection({ kind: 'people', home })}
              />
            ))}
          </SettingsGroup>
        </div>
      )}

      {links.length > 0 && (
        <div data-testid="sharing-group">
          <SettingsGroup
            title="Share links"
            description="Anyone with a link can open what it shares, without an account. A passcode opens it with its own access and schedule."
          >
            {links.map(({ group, item }) => {
              const homeName = isHomeGroup(group) ? group.heading : null;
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
                      {shareRowDetail(item, { homeName, includeMembers: !group.peopleHome && !isCommunity })}
                    </>
                  )}
                  control={phone ? <Chevron /> : <>{accessPill}<Chevron /></>}
                  onClick={() => openSelection(itemSelection(group, item))}
                  testId="sharing-item-row"
                />
              );
            })}
          </SettingsGroup>
        </div>
      )}
    </div>
  );
}
