/**
 * The Sharing page's list: what is in it, in what order, and what each row
 * says about itself.
 *
 * Pure and apart from the component for the same reason
 * `shared-entity-groups.ts` is: the rules are easy to state and easy to get
 * wrong in JSX. A share is several access rows (a public link, each passcode,
 * each member), the page shows one row per *thing shared*, and a home has a
 * People row whether or not anything in it has a link.
 */

import type { SharedEntityType } from '@/lib/graphql/types';
import { summariseOutstandingInvites } from '@/lib/home-members';
import { groupSharedEntitiesByHome, type HomeLike } from './shared-entity-groups';

export interface SharedAccessEntry {
  id: string;
  accessType: string;
  role: string;
  name?: string | null;
  accessSchedule?: string | null;
  createdAt?: string | null;
}

/** One thing that has been shared, with every way into it. */
export interface SharedItem {
  /** `${entityType}-${entityId}` — one row per entity however many ways in it has. */
  key: string;
  entityType: SharedEntityType;
  entityId: string;
  entityName?: string | null;
  homeId: string | null;
  accessEntries: SharedAccessEntry[];
}

interface AccessRowLike extends SharedAccessEntry {
  entityType: SharedEntityType;
  entityId: string;
  entityName?: string | null;
  homeId?: string | null;
}

/** Fold the server's access rows into one item per shared thing, in first-seen order. */
export function collectSharedItems(rows: AccessRowLike[]): SharedItem[] {
  const byKey = new Map<string, SharedItem>();
  for (const row of rows) {
    const key = `${row.entityType}-${row.entityId}`;
    let item = byKey.get(key);
    if (!item) {
      item = {
        key,
        entityType: row.entityType,
        entityId: row.entityId,
        entityName: row.entityName,
        homeId: row.homeId ?? null,
        accessEntries: [],
      };
      byKey.set(key, item);
    }
    // One entity, several access rows — an older row may predate homeId being
    // recorded, so take the first that has one rather than the first overall.
    if (!item.homeId && row.homeId) item.homeId = row.homeId;
    if (!item.entityName && row.entityName) item.entityName = row.entityName;
    item.accessEntries.push({
      id: row.id,
      accessType: row.accessType,
      role: row.role,
      name: row.name,
      accessSchedule: row.accessSchedule,
      createdAt: row.createdAt,
    });
  }
  return [...byKey.values()];
}

/** What kind of thing a share is, as a word on screen. Retired kinds still list, so they can be removed. */
export const SHARED_TYPE_LABELS: Record<SharedEntityType, string> = {
  home: 'Home',
  room: 'Room',
  room_group: 'Room group',
  accessory: 'Accessory',
  accessory_group: 'Accessory group',
  collection: 'Collection',
  collection_group: 'Collection group',
};

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * A share's row on the Sharing page, under the "Share links" heading.
 *
 * Named for what it opens — the home's name for a home, the room's for a room
 * — because the heading already says these are links. "Link to the whole
 * home" said it twice and still read awkwardly; "Whole home" alone did not say
 * which home once rows stopped sitting under a home's heading.
 */
export function shareRowTitle(
  item: Pick<SharedItem, 'entityType' | 'entityName'>,
  homeName: string | null,
): string {
  return item.entityName?.trim()
    || (item.entityType === 'home' ? homeName : null)
    || SHARED_TYPE_LABELS[item.entityType];
}

/** Who the link itself opens for, in two or three words — the row's at-a-glance answer. */
export function shareAccessLabel(item: Pick<SharedItem, 'accessEntries'>): string {
  const link = item.accessEntries.find(a => a.accessType === 'public');
  if (link?.role === 'control') return 'Anyone can control';
  if (link) return 'Anyone can view';
  if (item.accessEntries.some(a => a.accessType === 'passcode')) return 'Passcode only';
  return 'Off';
}

/**
 * The line under a share's name: what it is and where, then any other way in
 * — passcodes by count (their names and schedules are on the share's page),
 * people it was shared with by account, and members where no People row says
 * so.
 */
export function shareRowDetail(
  item: Pick<SharedItem, 'entityType' | 'accessEntries'>,
  { homeName, includeMembers }: { homeName: string | null; includeMembers: boolean },
): string {
  const parts: string[] = [];
  if (item.entityType === 'home') parts.push('Whole home');
  else parts.push(homeName ? `${SHARED_TYPE_LABELS[item.entityType]} in ${homeName}` : SHARED_TYPE_LABELS[item.entityType]);

  const passcodes = item.accessEntries.filter(a => a.accessType === 'passcode').length;
  const users = item.accessEntries.filter(a => a.accessType === 'user').length;
  const members = item.accessEntries.filter(a => a.accessType === 'member');
  if (passcodes > 0) parts.push(count(passcodes, 'passcode', 'passcodes'));
  if (users > 0) parts.push(`Shared with ${count(users, 'person', 'people')}`);
  if (includeMembers && members.length > 0) {
    parts.push(count(members.length, 'member', 'members'));
    const outstanding = summariseOutstandingInvites(members);
    if (outstanding) parts.push(`${outstanding.count} pending`);
  }
  return parts.join(' · ');
}

export interface SharingHome extends HomeLike {
  role?: string | null;
  ownerEmail?: string | null;
}

export interface SharingGroup {
  key: string;
  /** Null only when the whole list is one group nobody could attribute. */
  heading: string | null;
  /** The home whose members the People row opens, when there is one to open. */
  peopleHome: SharingHome | null;
  items: SharedItem[];
}

const COLLECTION_TYPES: ReadonlySet<SharedEntityType> = new Set<SharedEntityType>(['collection', 'collection_group']);

/**
 * The list, grouped: each home (in the app's own order), then Collections,
 * then whatever could not be placed.
 *
 * A home appears when something in it is shared **or** when its people can be
 * managed here — "who can get into my homes" is the question the page answers,
 * and a home nobody has a link to is still a home somebody may be a member of.
 *
 * `canShowPeople` decides the second half: it is the caller's to judge (owner
 * or admin, and not Community, where roles are global).
 */
export function buildSharingGroups(
  items: SharedItem[],
  homes: SharingHome[],
  canShowPeople: (home: SharingHome) => boolean,
): SharingGroup[] {
  const grouped = groupSharedEntitiesByHome(items, homes);
  const byName = new Map(grouped.filter(g => g.homeName !== null).map(g => [g.homeName as string, g]));

  const groups: SharingGroup[] = [];
  const seen = new Set<string>();
  for (const home of homes) {
    if (seen.has(home.name)) continue;
    seen.add(home.name);
    // The same physical home can be listed under two ids (an owned copy and a
    // cloud-relay copy). One heading, and the People row goes to whichever
    // copy can actually be managed.
    const peopleHome = homes.find(h => h.name === home.name && canShowPeople(h)) ?? null;
    const entities = byName.get(home.name)?.entities ?? [];
    if (entities.length === 0 && !peopleHome) continue;
    // The home itself first: it is the widest share under this heading.
    const ordered = [
      ...entities.filter(e => e.entityType === 'home'),
      ...entities.filter(e => e.entityType !== 'home'),
    ];
    groups.push({ key: `home:${home.name}`, heading: home.name, peopleHome, items: ordered });
  }
  for (const [name, group] of byName) {
    if (!seen.has(name)) groups.push({ key: `home:${name}`, heading: name, peopleHome: null, items: group.entities });
  }

  const orphans = grouped.find(g => g.homeName === null)?.entities ?? [];
  const collections = orphans.filter(e => COLLECTION_TYPES.has(e.entityType));
  const unplaced = orphans.filter(e => !COLLECTION_TYPES.has(e.entityType));
  if (collections.length > 0) {
    groups.push({ key: 'collections', heading: 'Collections', peopleHome: null, items: collections });
  }
  if (unplaced.length > 0) {
    // Shares whose home could not be resolved. A lone "Other" over the whole
    // list would be a heading that says nothing, so it only appears when there
    // is something for it to be other than.
    groups.push({ key: 'other', heading: groups.length > 0 ? 'Other' : null, peopleHome: null, items: unplaced });
  }
  return groups;
}

/** Include account-wide links without assigning them to a particular home. */
export function sharingLinkCount(groups: SharingGroup[], name: string): number {
  return groups.reduce((count, group) => (
    group.key === `home:${name}` || group.key === 'collections' || group.key === 'other'
      ? count + group.items.length : count
  ), 0);
}
