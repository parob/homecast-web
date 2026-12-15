import { describe, expect, it } from 'vitest';
import {
  buildSharingGroups,
  collectSharedItems,
  shareAccessLabel,
  shareRowDetail,
  shareRowTitle,
  sharingLinkCount,
  type SharedItem,
  type SharingHome,
} from '../sharing-list';

const HALL = 'AAAAAAAA-0000-0000-0000-000000000001';
const BEACH = 'BBBBBBBB-0000-0000-0000-000000000002';

const HOMES: SharingHome[] = [
  { id: HALL, name: 'County Hall', role: 'owner' },
  { id: BEACH, name: 'Beach House', role: 'owner' },
];

const row = (over: Record<string, unknown>) => ({
  id: 'a1', entityType: 'room', entityId: 'ROOM-1', entityName: 'Kitchen',
  accessType: 'public', role: 'view', homeId: null, ...over,
}) as Parameters<typeof collectSharedItems>[0][number];

const item = (over: Partial<SharedItem>): SharedItem => ({
  key: 'room-ROOM-1', entityType: 'room', entityId: 'ROOM-1', entityName: 'Kitchen',
  homeId: HALL, accessEntries: [], ...over,
});

const canManage = (home: SharingHome) => home.role === 'owner' || home.role === 'admin';

describe('collectSharedItems', () => {
  it('leaves accepted and pending invitations to People, even with a different stable ID', () => {
    const invite = row({ entityType: 'home', entityId: 'stable-id', homeId: 'stable-id', accessType: 'member' });
    expect(collectSharedItems([invite, { ...invite, id: 'pending', accessSchedule: 'awaiting_signup' }])).toEqual([]);
    const link = row({ ...invite, id: 'link', accessType: 'public' });
    const items = collectSharedItems([invite, link]);
    expect(items).toHaveLength(1);
    expect(items[0].accessEntries.map(entry => entry.id)).toEqual(['link']);
  });

  it('folds every way into one thing into one item', () => {
    const items = collectSharedItems([
      row({ id: 'a1', accessType: 'public' }),
      row({ id: 'a2', accessType: 'passcode', name: 'Cleaner' }),
      row({ id: 'a3', entityType: 'accessory', entityId: 'ACC-1', entityName: 'Porch Light' }),
    ]);
    expect(items.map(i => i.key)).toEqual(['room-ROOM-1', 'accessory-ACC-1']);
    expect(items[0].accessEntries.map(a => a.id)).toEqual(['a1', 'a2']);
  });

  it('takes the home from whichever row has one — an older row may predate it', () => {
    const [kitchen] = collectSharedItems([
      row({ id: 'a1', homeId: null }),
      row({ id: 'a2', accessType: 'passcode', homeId: HALL }),
    ]);
    expect(kitchen.homeId).toBe(HALL);
  });
});

const entries = (...types: [string, string, string?][]) =>
  types.map(([accessType, role, name], i) => ({ id: `e${i}`, accessType, role, name: name ?? null }));

describe('shareRowTitle', () => {
  it('names a share for what it opens', () => {
    expect(shareRowTitle({ entityType: 'room', entityName: 'Kitchen' }, 'County Hall')).toBe('Kitchen');
  });

  it('names a home share after the home, even when the share has no name of its own', () => {
    expect(shareRowTitle({ entityType: 'home', entityName: 'County Hall' }, null)).toBe('County Hall');
    expect(shareRowTitle({ entityType: 'home', entityName: null }, 'County Hall')).toBe('County Hall');
  });

  it('falls back to the kind of thing when nothing better is known', () => {
    expect(shareRowTitle({ entityType: 'room_group', entityName: null }, null)).toBe('Room group');
  });
});

describe('shareAccessLabel', () => {
  it('says who the link opens for, in a few words', () => {
    expect(shareAccessLabel(item({ accessEntries: entries(['public', 'view']) }))).toBe('Anyone can view');
    expect(shareAccessLabel(item({ accessEntries: entries(['public', 'control'], ['passcode', 'view']) }))).toBe('Anyone can control');
    expect(shareAccessLabel(item({ accessEntries: entries(['passcode', 'control']) }))).toBe('Passcode only');
    expect(shareAccessLabel(item({ accessEntries: [] }))).toBe('Off');
  });
});

describe('shareRowDetail', () => {
  it('says what a share is and where, then counts its passcodes', () => {
    expect(shareRowDetail(
      item({ accessEntries: entries(['passcode', 'view', 'A'], ['passcode', 'control', 'B']) }),
      { homeName: 'County Hall' },
    )).toBe('Room in County Hall · 2 passcodes');
    expect(shareRowDetail(
      item({ entityType: 'home', accessEntries: entries(['public', 'view']) }),
      { homeName: 'County Hall' },
    )).toBe('Whole home');
  });

  it('says what a share is when its home is not known', () => {
    expect(shareRowDetail(
      item({ entityType: 'collection', accessEntries: entries(['user', 'view']) }),
      { homeName: null },
    )).toBe('Collection · Shared with 1 person');
  });

});

describe('buildSharingGroups', () => {
  it('counts only actual links to this home, including ones using its stable Homecast ID', () => {
    const homes = [{ ...HOMES[0], hcId: 'Stable' }, HOMES[1]];
    const groups = buildSharingGroups([
      item({ entityType: 'home', key: 'home-STABLE', entityId: 'STABLE', homeId: null }),
      item({ homeId: 'stable' }),
      item({ entityType: 'collection', homeId: null }),
      item({ homeId: 'unknown' }),
    ], homes, canManage);
    expect(groups[0].items.map(i => i.entityType)).toEqual(['home', 'room']);
    expect(sharingLinkCount(groups, 'County Hall')).toBe(2);
    expect(sharingLinkCount(groups, 'Beach House')).toBe(0);
  });

  it('lists a home whose people can be managed even when nothing in it is shared', () => {
    const groups = buildSharingGroups([item({})], HOMES, canManage);
    expect(groups.map(g => g.heading)).toEqual(['County Hall', 'Beach House']);
    expect(groups[1].items).toEqual([]);
    expect(groups[1].peopleHome?.id).toBe(BEACH);
  });

  it('leaves out a home with neither shares nor people to manage', () => {
    const groups = buildSharingGroups([item({})], HOMES, () => false);
    expect(groups.map(g => g.heading)).toEqual(['County Hall']);
    expect(groups[0].peopleHome).toBeNull();
  });

  it('puts the home itself before the things inside it', () => {
    const groups = buildSharingGroups([
      item({}),
      item({ key: `home-${HALL}`, entityType: 'home', entityId: HALL.toLowerCase(), entityName: 'County Hall', homeId: null }),
    ], HOMES, canManage);
    expect(groups[0].items.map(i => i.entityType)).toEqual(['home', 'room']);
  });

  it('gathers collections under their own heading, after the homes', () => {
    const groups = buildSharingGroups([
      item({ key: 'collection-C1', entityType: 'collection', entityId: 'C1', entityName: 'Evening Lights', homeId: null }),
      // A collection group's home_id is a collection id, never a home.
      item({ key: 'collection_group-G1', entityType: 'collection_group', entityId: 'G1', entityName: 'Lamps', homeId: 'C1' }),
      item({}),
    ], HOMES, canManage);
    expect(groups.map(g => g.heading)).toEqual(['County Hall', 'Beach House', 'Collections']);
    expect(groups[2].items.map(i => i.entityName)).toEqual(['Evening Lights', 'Lamps']);
  });

  it('files a share whose home cannot be resolved under Other, never under a raw id', () => {
    const lost = item({ key: 'room-ROOM-9', entityId: 'ROOM-9', homeId: 'FFFFFFFF-0000-0000-0000-00000000000F' });
    expect(buildSharingGroups([lost, item({})], HOMES, canManage).map(g => g.heading))
      .toEqual(['County Hall', 'Beach House', 'Other']);
    // Alone, "Other" would be a heading with nothing to be other than.
    expect(buildSharingGroups([lost], [], canManage).map(g => g.heading)).toEqual([null]);
  });

  it('gives one heading to a home listed under two ids, with people from the copy that can be managed', () => {
    const relayCopy = { id: 'CCCCCCCC-0000-0000-0000-000000000003', name: 'County Hall', role: 'control' };
    const groups = buildSharingGroups([item({})], [relayCopy, ...HOMES], canManage);
    expect(groups.filter(g => g.heading === 'County Hall')).toHaveLength(1);
    expect(groups[0].peopleHome?.id).toBe(HALL);
  });
});
