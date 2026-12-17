// Pure tree-building logic for the MQTT browser — no React, unit-testable.
//
// Topics follow homecast/{home}/{room}/{accessory}; service groups publish a
// retained {group}/members JSON array of member slugs. Members are resolved
// by their last path segment because older relays publish short slugs.

export interface TopicMessage { payload: string; timestamp: number; updates: number; }

export type MqttRowType = 'home' | 'room' | 'group' | 'accessory';

export interface GroupBucket {
  topic: string;
  payload: TopicMessage;
  memberTopics: Array<[string, TopicMessage]>;
}

export interface RoomBucket {
  slug: string;
  plain: Array<[string, TopicMessage]>;
  groups: GroupBucket[];
}

export interface HomeBucket {
  slug: string;
  rooms: RoomBucket[];
  // Topics with no room segment (homecast/<home>/...) — plain + group variants
  plain: Array<[string, TopicMessage]>;
  groups: GroupBucket[];
  allTopicCount: number;
}

/**
 * Map each topic's last path segment to its full topic. First match wins,
 * mirroring the previous `Object.keys(messages).find(t => t.endsWith(...))`
 * scans; collisions between duplicate accessory slugs resolve identically.
 */
export function buildSlugToTopicMap(messages: Record<string, TopicMessage>): Map<string, string> {
  const map = new Map<string, string>();
  for (const topic of Object.keys(messages)) {
    const idx = topic.lastIndexOf('/');
    if (idx < 0) continue;
    const short = topic.slice(idx + 1);
    if (!map.has(short)) map.set(short, topic);
  }
  return map;
}

/** Resolve a member slug (short or full) to the live topic it refers to. */
export function resolveMemberTopic(memberSlug: string, slugToTopic: Map<string, string>): string | undefined {
  const short = memberSlug.split('/').pop();
  if (!short) return undefined;
  return slugToTopic.get(short);
}

/** All topics that are members of some group — hidden from plain lists. */
export function buildMemberTopicSet(
  groupMembers: Record<string, string[]>,
  slugToTopic: Map<string, string>,
): Set<string> {
  const set = new Set<string>();
  for (const [groupTopic, members] of Object.entries(groupMembers)) {
    for (const memberSlug of members) {
      const full = resolveMemberTopic(memberSlug, slugToTopic);
      if (full && full !== groupTopic) set.add(full);
    }
  }
  return set;
}

/** Reverse lookup: the group a topic belongs to, if any. */
export function findGroupForTopic(
  topic: string,
  groupMembers: Record<string, string[]>,
  slugToTopic: Map<string, string>,
): string | undefined {
  for (const [groupTopic, members] of Object.entries(groupMembers)) {
    if (groupTopic === topic) continue;
    if (members.some(m => resolveMemberTopic(m, slugToTopic) === topic)) return groupTopic;
  }
  return undefined;
}

export function rowTypeForTopic(topic: string, groupMembers: Record<string, string[]>): MqttRowType {
  if (groupMembers[topic]) return 'group';
  const parts = topic.split('/');
  if (parts[0] === 'homecast' && parts.length === 3 && parts[2] === 'status') return 'home';
  return 'accessory';
}

/**
 * The payload to display/control for a topic. Groups prefer their own
 * aggregated retained payload (any-member-on semantics); the placeholder `{}`
 * published before an older relay sends real group state falls back to the
 * first member with content.
 */
export function getEffectivePayload(
  topic: string,
  payload: string,
  groupMembers: Record<string, string[]>,
  slugToTopic: Map<string, string>,
  messages: Record<string, TopicMessage>,
): string {
  if (!groupMembers[topic]) return payload;
  try {
    const p = JSON.parse(payload);
    if (p && Object.keys(p).length > 0 && !p.members) return payload;
  } catch { /* placeholder or unparsable — try members */ }
  for (const memberSlug of groupMembers[topic] || []) {
    const mt = resolveMemberTopic(memberSlug, slugToTopic);
    if (mt && messages[mt]?.payload) {
      try {
        const p = JSON.parse(messages[mt].payload);
        if (Object.keys(p).length > 0 && !p.members) return messages[mt].payload;
      } catch { /* skip */ }
    }
  }
  return payload;
}

/**
 * Build the home → room → group/accessory tree. `topics` must already be
 * search-filtered and member-free (see buildMemberTopicSet); group member
 * rows are pulled from the full messages map so they always render under
 * their group — including members that live in a different room.
 */
export function buildTopicTree(
  topics: Array<[string, TopicMessage]>,
  groupMembers: Record<string, string[]>,
  slugToTopic: Map<string, string>,
  messages: Record<string, TopicMessage>,
  opts: { groupByHome: boolean; groupByRoom: boolean; groupByGroup?: boolean },
): HomeBucket[] {
  const buildGroup = (topic: string, payload: TopicMessage): GroupBucket => {
    const memberTopics: Array<[string, TopicMessage]> = [];
    for (const memberSlug of groupMembers[topic] || []) {
      const full = resolveMemberTopic(memberSlug, slugToTopic);
      if (full && messages[full]) memberTopics.push([full, messages[full]]);
    }
    return { topic, payload, memberTopics };
  };

  const byHome = new Map<string, HomeBucket>();
  const ensureHome = (slug: string) => {
    if (!byHome.has(slug)) byHome.set(slug, { slug, rooms: [], plain: [], groups: [], allTopicCount: 0 });
    return byHome.get(slug)!;
  };
  const ensureRoom = (h: HomeBucket, slug: string) => {
    let r = h.rooms.find(r => r.slug === slug);
    if (!r) { r = { slug, plain: [], groups: [] }; h.rooms.push(r); }
    return r;
  };

  for (const entry of topics) {
    const [topic, msg] = entry;
    const p = topic.split('/');
    const isHomecast = p[0] === 'homecast';
    const homeSlug = opts.groupByHome && isHomecast && p.length >= 2 ? p[1] : '';
    const roomSlug = opts.groupByRoom && isHomecast && p.length >= 4 ? p[2] : '';
    // With groups off the caller has already dropped the group topics and kept
    // their members; anything that slips through is drawn as a plain row.
    const isGroup = opts.groupByGroup !== false && !!groupMembers[topic];

    const h = ensureHome(homeSlug);
    h.allTopicCount += 1;

    if (opts.groupByRoom && roomSlug) {
      const r = ensureRoom(h, roomSlug);
      if (isGroup) r.groups.push(buildGroup(topic, msg));
      else r.plain.push(entry);
    } else {
      // No room segment — park at the home level
      if (isGroup) h.groups.push(buildGroup(topic, msg));
      else h.plain.push(entry);
    }
  }

  const arr = Array.from(byHome.values());
  arr.sort((a, b) => (!a.slug ? 1 : !b.slug ? -1 : a.slug.localeCompare(b.slug)));
  for (const h of arr) {
    h.rooms.sort((a, b) => (!a.slug ? 1 : !b.slug ? -1 : a.slug.localeCompare(b.slug)));
    for (const r of h.rooms) r.groups.sort((a, b) => a.topic.localeCompare(b.topic));
    h.groups.sort((a, b) => a.topic.localeCompare(b.topic));
  }
  return arr;
}

/** What a home or room header says it holds. */
export interface SectionCounts { rooms: number; accessories: number; groups: number }

/**
 * Accessories under a home, counting each once: the loose ones, the ones in
 * rooms, and the ones nested under a group (a member is hidden from the plain
 * lists, and can sit in more than one group).
 */
export function countHome(h: HomeBucket): SectionCounts {
  const accessories = new Set<string>();
  const groups = [...h.groups, ...h.rooms.flatMap(r => r.groups)];
  for (const [topic] of h.plain) accessories.add(topic);
  for (const r of h.rooms) for (const [topic] of r.plain) accessories.add(topic);
  for (const g of groups) for (const [topic] of g.memberTopics) accessories.add(topic);
  return { rooms: h.rooms.filter(r => r.slug).length, accessories: accessories.size, groups: groups.length };
}

/** "2 rooms · 9 accessories · 1 group" — zero counts are left out. */
export function formatCounts(c: Partial<SectionCounts>, extra: Array<[number, string, string]> = []): string {
  const parts: Array<[number, string, string]> = [
    [c.rooms ?? 0, 'room', 'rooms'],
    [c.accessories ?? 0, 'accessory', 'accessories'],
    [c.groups ?? 0, 'group', 'groups'],
    ...extra,
  ];
  return parts.filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`).join(' · ');
}

/** One home header in the tree: the account's home, its topics, or both. */
export interface HomeSection<H> {
  slug: string;
  /** The account's record for this slug — absent for a slug only topics name. */
  home?: H;
  /** The topics under this slug — absent for a home that has published none. */
  bucket?: HomeBucket;
}

/**
 * The home headers to draw. The tree alone only knows homes that have
 * published something, so a home with MQTT off, or one whose relay has not
 * published yet, had no row at all and lived in a separate strip of chips.
 * Here every home the account has gets a header, and so does any slug that
 * topics name but the account list does not.
 *
 * While a search is narrowing the list, a home with no matching topic is left
 * out — it is not a match. Homes with MQTT off sort last; the rest by slug.
 */
export function buildHomeSections<H extends { slug: string; mqttEnabled?: boolean }>(
  tree: HomeBucket[],
  homes: H[],
  opts: { filtering: boolean },
): HomeSection<H>[] {
  const bySlug = new Map<string, HomeSection<H>>();
  for (const bucket of tree) bySlug.set(bucket.slug, { slug: bucket.slug, bucket });
  for (const home of homes) {
    const existing = bySlug.get(home.slug);
    if (existing) existing.home = home;
    else if (!opts.filtering) bySlug.set(home.slug, { slug: home.slug, home });
  }
  const rank = (s: HomeSection<H>) => (!s.slug ? 2 : s.home && !s.home.mqttEnabled && !s.bucket ? 1 : 0);
  return [...bySlug.values()].sort((a, b) => rank(a) - rank(b) || a.slug.localeCompare(b.slug));
}

/**
 * The top-level topics to draw for a search, in topic order.
 *
 * With groups on, a member is drawn under its group rather than in the list,
 * so the search has to look through the group: a group is kept when its own
 * topic matches *or* any member's does. It used to test the group's topic
 * alone, so searching for a lamp that sat in a group found nothing at all.
 * With groups off, the group topics are what is left out and a member is an
 * accessory like any other.
 */
export function filterTopics(
  messages: Record<string, TopicMessage>,
  filter: string,
  groupMembers: Record<string, string[]>,
  slugToTopic: Map<string, string>,
  opts: { groupByGroup: boolean },
): Array<[string, TopicMessage]> {
  const needle = filter.toLowerCase();
  const matches = (topic: string) => !needle || topic.toLowerCase().includes(needle);
  const memberTopics = opts.groupByGroup ? buildMemberTopicSet(groupMembers, slugToTopic) : null;
  return Object.entries(messages)
    .filter(([topic]) => {
      const members = groupMembers[topic];
      if (!memberTopics) return !members && matches(topic);
      if (memberTopics.has(topic)) return false;
      if (matches(topic)) return true;
      return !!members?.some(slug => {
        const full = resolveMemberTopic(slug, slugToTopic);
        return !!full && full !== topic && matches(full);
      });
    })
    .sort(([a], [b]) => a.localeCompare(b));
}

/** Which headers are open: homes by slug, rooms by `home/room`, groups by topic. */
export interface OpenSections { homes: Set<string>; rooms: Set<string>; groups: Set<string> }

/**
 * Everything in the tree, open — a search's results are not something to go
 * hunting for under folded headers. `closed` holds what the user has folded
 * since (`home:<slug>`, `room:<home>/<room>`, `group:<topic>`), so a header
 * still answers to its chevron while a search is on.
 */
export function expandAll(tree: HomeBucket[], closed: ReadonlySet<string>): OpenSections {
  const open: OpenSections = { homes: new Set(), rooms: new Set(), groups: new Set() };
  const addGroups = (groups: GroupBucket[]) => {
    for (const g of groups) if (!closed.has(`group:${g.topic}`)) open.groups.add(g.topic);
  };
  for (const h of tree) {
    if (!closed.has(`home:${h.slug}`)) open.homes.add(h.slug);
    addGroups(h.groups);
    for (const r of h.rooms) {
      const key = `${h.slug}/${r.slug}`;
      if (!closed.has(`room:${key}`)) open.rooms.add(key);
      addGroups(r.groups);
    }
  }
  return open;
}
