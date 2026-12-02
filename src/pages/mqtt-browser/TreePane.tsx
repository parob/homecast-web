import { ChevronDown, ChevronRight, Home } from 'lucide-react';
import { cn } from '@/lib/utils';
import { StateSummary, TopicPath, FreshTime, AccessoryTypeIcon, type PathContext } from './helpers';
import {
  TreeRow, AvailabilityDot, ROW_GRID, CELL_TOPIC, CELL_STATE, CELL_UPDATES, CELL_LAST, SELECTED_ROW, indentStyle,
} from './TreeRow';
import { buildHomeSections, countHome, formatCounts } from './topic-tree';
import type { HomeBucket, RoomBucket, GroupBucket, HomeSection, TopicMessage } from './topic-tree';
import type { DeviceInfo } from './widget-adapter';

/** A home the account has, as its header needs it. `relay` is the cloud
 *  route's presentation — MQTT never rides on this device's Local Mode. */
export interface TreeHome {
  id: string;
  name: string;
  slug: string;
  mqttEnabled?: boolean;
  relay: { label: string; tone?: string; dotClass?: string; pulse?: boolean };
}

// Shared context threaded through the section components — cheaper than
// ten individual props at every level.
interface TreeCtx {
  groupByRoom: boolean;
  openHomes: Set<string>;
  openRooms: Set<string>; // keyed `${homeSlug}/${roomSlug}`
  openGroups: Set<string>; // keyed by group topic
  onToggleHome: (slug: string) => void;
  onToggleRoom: (key: string) => void;
  onToggleGroup: (topic: string) => void;
  selectedTopic: string | null;
  onSelect: (topic: string) => void;
  availability: Record<string, string>;
  deviceInfo: Record<string, DeviceInfo>;
  groupMembers: Record<string, string[]>;
  getEffectivePayload: (topic: string, payload: string) => string;
}

// Headers put their summary where a leaf puts its state, and let it run under
// the two number columns — a header has no update count or time of its own.
const CELL_SUMMARY = 'col-start-2 row-start-1 sm:col-span-3 flex items-center gap-2 min-w-0 text-[12px] text-muted-foreground';
const TOGGLE = 'flex min-w-0 items-center gap-2 text-left';
const Chevron = ({ open }: { open: boolean }) => {
  const Icon = open ? ChevronDown : ChevronRight;
  return <Icon aria-hidden="true" className="h-3 w-3 shrink-0 text-muted-foreground" />;
};

function LeafRows({ entries, depth, known, full, ctx }: { entries: Array<[string, TopicMessage]>; depth: number; known: PathContext; full?: boolean; ctx: TreeCtx }) {
  return (
    <>
      {entries.map(([topic, m]) => (
        <TreeRow
          key={topic}
          topic={topic}
          message={m}
          effectivePayload={ctx.getEffectivePayload(topic, m.payload)}
          availability={ctx.availability[topic]}
          info={ctx.deviceInfo[topic]}
          depth={depth}
          known={known}
          full={full}
          selected={ctx.selectedTopic === topic}
          onSelect={ctx.onSelect}
        />
      ))}
    </>
  );
}

// Group node: the chevron toggles member visibility, clicking anywhere else
// on the row selects the group for the inspector. Members stay visible while
// other topics are inspected — tree state and selection are decoupled.
function GroupNode({ g, depth, known, ctx }: { g: GroupBucket; depth: number; known: PathContext; ctx: TreeCtx }) {
  const ep = ctx.getEffectivePayload(g.topic, g.payload.payload);
  const isOpen = ctx.openGroups.has(g.topic);
  const selected = ctx.selectedTopic === g.topic;
  const slug = g.topic.split('/').pop() || g.topic;
  const members = g.memberTopics.length;
  return (
    <>
      <div
        data-mqtt-row
        onClick={() => ctx.onSelect(g.topic)}
        className={cn(ROW_GRID, 'cursor-pointer hover:bg-muted/50', selected && SELECTED_ROW)}
        style={indentStyle(depth)}
      >
        <div className={CELL_TOPIC}>
          <button
            type="button"
            aria-expanded={isOpen}
            aria-label={`${isOpen ? 'Hide' : 'Show'} members of ${slug}`}
            onClick={(e) => { e.stopPropagation(); ctx.onToggleGroup(g.topic); }}
            className="-m-1.5 shrink-0 rounded p-1.5 hover:bg-muted"
          >
            <Chevron open={isOpen} />
          </button>
          <AvailabilityDot availability={ctx.availability[g.topic]} />
          <AccessoryTypeIcon payload={ep} />
          <button
            type="button"
            data-mqtt-topic-name
            aria-current={selected ? 'true' : undefined}
            title={g.topic}
            className={cn('min-w-0 truncate text-left font-mono text-[12px]', selected && 'font-semibold')}
          >
            <TopicPath topic={g.topic} known={known} />
          </button>
          {/* The name keeps its room; in a narrow column it is this note that gives way. */}
          <span className="min-w-0 shrink-[999] truncate text-[11px] text-muted-foreground">
            group · {members} {members === 1 ? 'member' : 'members'}
          </span>
        </div>
        <div className={CELL_STATE}><StateSummary payload={ep} /></div>
        <div className={CELL_UPDATES}>{g.payload.updates > 0 ? g.payload.updates : '—'}</div>
        <div className={CELL_LAST}><FreshTime timestamp={g.payload.timestamp} /></div>
      </div>
      {isOpen && <LeafRows entries={g.memberTopics} depth={depth + 1} known={known} ctx={ctx} />}
    </>
  );
}

function RoomSection({ r, homeSlug, depth, homeKnown, ctx }: { r: RoomBucket; homeSlug: string; depth: number; homeKnown: PathContext; ctx: TreeCtx }) {
  const known: PathContext = { ...homeKnown, room: r.slug || undefined };
  const body = (inner: number) => (
    <>
      {r.groups.map(g => <GroupNode key={g.topic} g={g} depth={inner} known={known} ctx={ctx} />)}
      <LeafRows entries={r.plain} depth={inner} known={known} ctx={ctx} />
    </>
  );
  if (!r.slug) return body(depth);
  const roomKey = `${homeSlug}/${r.slug}`;
  const isOpen = ctx.openRooms.has(roomKey);
  return (
    <>
      <div
        onClick={() => ctx.onToggleRoom(roomKey)}
        className={cn(ROW_GRID, 'cursor-pointer hover:bg-muted/50')}
        style={indentStyle(depth)}
      >
        <div className={CELL_TOPIC}>
          <button type="button" aria-expanded={isOpen} className={TOGGLE}>
            <Chevron open={isOpen} />
            <span className="truncate font-mono text-[12px] font-semibold">{r.slug}</span>
          </button>
        </div>
        <div className={CELL_SUMMARY}>
          <span className="truncate">{formatCounts({ accessories: r.plain.length, groups: r.groups.length })}</span>
        </div>
      </div>
      {isOpen && body(depth + 1)}
    </>
  );
}

function HomeBody({ h, depth, ctx }: { h: HomeBucket; depth: number; ctx: TreeCtx }) {
  // Only a home header names the home; at depth 0 there is none.
  const known: PathContext = depth > 0 && h.slug ? { home: h.slug } : {};
  return (
    <>
      {/* Groups first, then loose accessories, then rooms */}
      {h.groups.map(g => <GroupNode key={g.topic} g={g} depth={depth} known={known} ctx={ctx} />)}
      <LeafRows entries={h.plain} depth={depth} known={known} ctx={ctx} />
      {ctx.groupByRoom && h.rooms.map(r => <RoomSection key={r.slug || '_noroom'} r={r} homeSlug={h.slug} depth={depth} homeKnown={known} ctx={ctx} />)}
    </>
  );
}

const TONE_TEXT: Record<string, string> = {
  ok: 'text-foreground',
  warn: 'text-amber-700 dark:text-amber-400',
  bad: 'text-red-700 dark:text-red-400',
};

/** The home's standing, and the way into its details. This is what the row of
 *  home chips above the list used to be. */
function HomeStatus({ home, selected, onSelect }: { home: TreeHome; selected: boolean; onSelect: (id: string) => void }) {
  const off = !home.mqttEnabled;
  const text = off ? 'MQTT off' : home.relay.label;
  return (
    <button
      type="button"
      aria-label={`${home.name}: ${text}`}
      aria-pressed={selected}
      // The relay's standing either way: it is what MQTT would ride on.
      title={home.relay.label}
      onClick={(e) => { e.stopPropagation(); onSelect(home.id); }}
      className={cn(
        '-mx-1.5 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded px-1.5 py-0.5 hover:bg-muted',
        off ? 'text-muted-foreground' : TONE_TEXT[home.relay.tone ?? ''] ?? 'text-muted-foreground',
        selected && 'bg-primary/10',
      )}
    >
      {!off && <span aria-hidden="true" className={cn('h-1.5 w-1.5 shrink-0 rounded-full', home.relay.dotClass, home.relay.pulse && 'animate-pulse')} />}
      {text}
    </button>
  );
}

function HomeSectionView({ section, selectedHomeId, onSelectHome, ctx }: {
  section: HomeSection<TreeHome>;
  selectedHomeId: string | null;
  onSelectHome: (id: string) => void;
  ctx: TreeCtx;
}) {
  const { slug, home, bucket } = section;
  const isOpen = !!bucket && ctx.openHomes.has(slug);
  const counts = bucket ? formatCounts(countHome(bucket)) : home?.mqttEnabled ? 'No topics yet' : '';
  const title = (
    <>
      <Home aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      {home && <span className="truncate text-[13px] font-semibold">{home.name}</span>}
      <span className={cn('truncate font-mono text-[12px]', home ? 'text-muted-foreground' : 'font-semibold')}>{slug}</span>
    </>
  );
  return (
    <>
      <div
        data-mqtt-home={slug}
        onClick={bucket ? () => ctx.onToggleHome(slug) : undefined}
        className={cn(ROW_GRID, 'bg-muted/30', bucket && 'cursor-pointer hover:bg-muted/50', !bucket && 'text-muted-foreground')}
        style={indentStyle(0)}
      >
        <div className={CELL_TOPIC}>
          {bucket
            ? <button type="button" aria-expanded={isOpen} className={TOGGLE}><Chevron open={isOpen} />{title}</button>
            // Nothing to open — no chevron, and its slot kept so names line up.
            : <span className={TOGGLE}><span aria-hidden="true" className="w-3 shrink-0" />{title}</span>}
        </div>
        <div className={CELL_SUMMARY}>
          {home && <HomeStatus home={home} selected={selectedHomeId === home.id} onSelect={onSelectHome} />}
          {counts && <span className="hidden truncate sm:inline">{counts}</span>}
        </div>
      </div>
      {isOpen && bucket && <HomeBody h={bucket} depth={1} ctx={ctx} />}
    </>
  );
}

function ColumnHeader() {
  return (
    <div
      aria-hidden="true"
      className="sticky top-0 z-[1] hidden grid-cols-[minmax(0,5fr)_minmax(0,7fr)_56px_84px] items-center gap-x-4 border-b border-border/60 bg-background py-1.5 pl-4 pr-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground sm:grid"
    >
      <span>Topic</span><span>State</span><span className="text-right">Updates</span><span className="text-right">Last</span>
    </div>
  );
}

interface TreePaneProps extends TreeCtx {
  tree: HomeBucket[];
  groupByHome: boolean;
  /**
   * With every grouping off: every topic, one row each, fully qualified and in
   * topic order — a plain MQTT topic list. Groups do not nest their members
   * here; a member is a topic like any other.
   */
  flatTopics?: Array<[string, TopicMessage]>;
  /** The account's homes. Each gets a header when grouping by home, whether or
   *  not it has published anything. */
  homes?: TreeHome[];
  /** A search is narrowing the list: homes with no matching topic are left out. */
  filtering?: boolean;
  selectedHomeId?: string | null;
  onSelectHome?: (id: string) => void;
}

export function TreePane({ tree, groupByHome, flatTopics, homes = [], filtering = false, selectedHomeId = null, onSelectHome = () => {}, ...ctx }: TreePaneProps) {
  if (flatTopics) {
    return (
      <div className="min-w-0">
        <ColumnHeader />
        <LeafRows entries={flatTopics} depth={0} known={{}} full ctx={ctx} />
      </div>
    );
  }
  if (!groupByHome) {
    return (
      <div className="min-w-0">
        <ColumnHeader />
        {tree.map(h => <HomeBody key={h.slug || '_flat'} h={h} depth={0} ctx={ctx} />)}
      </div>
    );
  }
  return (
    <div className="min-w-0">
      <ColumnHeader />
      {buildHomeSections(tree, homes, { filtering }).map(section => (
        section.slug
          ? <HomeSectionView key={section.slug} section={section} selectedHomeId={selectedHomeId} onSelectHome={onSelectHome} ctx={ctx} />
          : section.bucket && <HomeBody key="_flat" h={section.bucket} depth={0} ctx={ctx} />
      ))}
    </div>
  );
}
