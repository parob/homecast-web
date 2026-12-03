import { useState, useMemo, useCallback, useRef, memo } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Check,
  Search,
  Loader2,
  Lightbulb,
  Power,
  Plug,
  Fan,
  Thermometer,
  Lock,
  DoorClosed,
  Activity,
  Video,
  Bell,
  Speaker,
  Droplets,
  Droplet,
  Wind,
  Shield,
  Blinds,
  CircleDot,
  Warehouse,
  Sun,
  AlertTriangle,
  Disc,
  Flower2,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { getPrimaryServiceType } from '@/components/widgets';
import { getRoomIcon } from '@/components/widgets/roomIcons';
import { getDisplayName } from '@/lib/graphql/types';
import type { HomeKitAccessory, HomeKitHome, HomeKitServiceGroup } from '@/lib/graphql/types';
import { sameId, type PickableRoom } from '@/lib/collection-items';
import { createFuse, fuseSearch } from '@/lib/fuzzySearch';
import { TEXT_SCALE_BASE_PX } from '@/lib/text-scale';

// Both live in components/widgets/serviceIcons.ts now — the tab bar needs them
// too, and it should not have to import this list to get them.
import { getAccessoryIcon } from '@/components/widgets/serviceIcons';
export { getAccessoryIcon };

// Category display order
const CATEGORY_ORDER = [
  'Lights', 'Switches', 'Climate', 'Fans', 'Blinds & Shades',
  'Security', 'Doors', 'Sensors', 'Cameras', 'Audio',
  'Water', 'Buttons & Remotes', 'Bridges & Hubs', 'Other'
];

function getAccessoryCategory(accessory: HomeKitAccessory): string {
  const category = accessory.category?.toLowerCase() || '';
  const serviceTypes = (accessory.services || []).map(s => s.serviceType.toLowerCase());

  if (category === 'bridge' || category === 'range extender') return 'Bridges & Hubs';
  if (serviceTypes.some(s => s.includes('sensor') || s.includes('contact'))) return 'Sensors';
  if (serviceTypes.some(s => s.includes('lock') || s.includes('security'))) return 'Security';
  if (serviceTypes.some(s => s === 'lightbulb')) return 'Lights';
  if (serviceTypes.some(s => (s.includes('switch') && !s.includes('programmable')) || s.includes('outlet'))) return 'Switches';
  if (serviceTypes.some(s => s.includes('thermostat') || s.includes('heater') || s.includes('cooler'))) return 'Climate';
  if (serviceTypes.some(s => s.includes('blind') || s.includes('window') || s.includes('covering'))) return 'Blinds & Shades';
  if (serviceTypes.some(s => s.includes('fan'))) return 'Fans';
  if (serviceTypes.some(s => s.includes('garage') || s.includes('door'))) return 'Doors';
  if (serviceTypes.some(s => s.includes('camera') || s.includes('doorbell'))) return 'Cameras';
  if (serviceTypes.some(s => s.includes('speaker') || s.includes('microphone'))) return 'Audio';
  if (serviceTypes.some(s => s.includes('valve') || s.includes('irrigation') || s.includes('faucet'))) return 'Water';
  if (serviceTypes.some(s => s.includes('button') || s.includes('programmable'))) return 'Buttons & Remotes';
  return 'Other';
}

// --- Memoized row components ---

/**
 * The height of one row, and it has to be the row's *real* height.
 *
 * The list is virtualized: every row is absolutely positioned at a multiple of
 * this number. A row taller than its slot is therefore drawn over the top of
 * the row below it — invisible until something paints a background (hover, or
 * a tap highlight), at which point it clips the previous row's subtitle
 * mid-glyph. That was parob/homecast-cloud#121.
 *
 * So it is derived from the row's own box rather than written out as a pixel
 * count. Each term below is a class on {@link AccessoryRow} / {@link
 * ServiceGroupRow}; change one and change the term with it.
 *
 * It is measured off {@link TEXT_SCALE_BASE_PX}, not a literal 60, because the
 * root font size is the thing every rem here resolves against and it has moved
 * before — the stale 44 was a 16px-root number, and wrong even then (the row
 * was 48px). `--text-scale` deliberately does not enter into it: it multiplies
 * font sizes only, and these line boxes are fixed rem (see lib/text-scale.ts).
 */
const ROW_PADDING_Y_REM = 0.375; // py-1.5, top and bottom
const ROW_TITLE_LINE_REM = 1.25; // text-sm line box
const ROW_SUBTITLE_LINE_REM = 1; // text-xs line box
export const ROW_HEIGHT_REM =
  ROW_PADDING_Y_REM * 2 + ROW_TITLE_LINE_REM + ROW_SUBTITLE_LINE_REM;
const ROW_HEIGHT = ROW_HEIGHT_REM * TEXT_SCALE_BASE_PX;

/**
 * The second line of a row. Where rooms are offered too, it leads with what
 * the row is — "Room", "Accessory", "Group" — since one tap adds a room and
 * everything in it, and another adds one thing; elsewhere it is where the
 * accessory is and what kind it is, as it always was.
 */
function subtitle(parts: Array<string | undefined | false>): string {
  return parts.filter(Boolean).join(' · ');
}

const AccessoryRow = memo(function AccessoryRow({
  accessory,
  isSelected,
  isDisabled,
  icon: Icon,
  displayName,
  homeName,
  kindFirst,
  onToggle,
}: {
  accessory: HomeKitAccessory;
  isSelected: boolean;
  isDisabled: boolean;
  icon: LucideIcon;
  displayName: string;
  homeName?: string;
  kindFirst?: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <button
      onClick={() => !isDisabled && onToggle(accessory.id)}
      disabled={isDisabled}
      className={`w-full flex items-center gap-3 pl-4 pr-3 py-1.5 rounded-md text-left text-sm transition-colors ${isDisabled ? 'opacity-40 cursor-not-allowed' : 'hover:bg-muted'}`}
    >
      <div className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 ${isSelected ? 'bg-primary border-primary' : 'border-muted-foreground'}`}>
        {isSelected && <Check className="h-3 w-3 text-primary-foreground" />}
      </div>
      <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="truncate">{displayName}</div>
        <div className="text-xs text-muted-foreground truncate">
          {kindFirst
            ? subtitle([homeName, 'Accessory', accessory.roomName])
            : subtitle([homeName, accessory.roomName, accessory.category])}
        </div>
      </div>
    </button>
  );
});

const RoomRow = memo(function RoomRow({
  room,
  isSelected,
  homeName,
  onToggle,
}: {
  room: PickableRoom;
  isSelected: boolean;
  homeName?: string;
  onToggle: (room: PickableRoom) => void;
}) {
  const Icon = getRoomIcon(room.name);
  return (
    <button
      onClick={() => onToggle(room)}
      data-testid="picker-room"
      className="w-full flex items-center gap-3 pl-4 pr-3 py-1.5 rounded-md text-left text-sm transition-colors hover:bg-muted"
    >
      <div className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 ${isSelected ? 'bg-primary border-primary' : 'border-muted-foreground'}`}>
        {isSelected && <Check className="h-3 w-3 text-primary-foreground" />}
      </div>
      <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="truncate">{room.name}</div>
        <div className="text-xs text-muted-foreground truncate">
          {subtitle([homeName, 'Room', 'follows what\'s in it'])}
        </div>
      </div>
    </button>
  );
});

const ServiceGroupRow = memo(function ServiceGroupRow({
  group,
  isSelected,
  isDisabled,
  homeName,
  roomLabel,
  memberCount,
  kindFirst,
  onToggle,
}: {
  group: HomeKitServiceGroup;
  isSelected: boolean;
  isDisabled: boolean;
  homeName?: string;
  roomLabel?: string;
  memberCount: number;
  kindFirst?: boolean;
  onToggle: (id: string) => void;
}) {
  return (
    <button
      onClick={() => !isDisabled && onToggle(group.id)}
      disabled={isDisabled}
      className={`w-full flex items-center gap-3 pl-4 pr-3 py-1.5 rounded-md text-left text-sm transition-colors ${isDisabled ? 'opacity-40 cursor-not-allowed' : 'hover:bg-muted'}`}
    >
      <div className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 ${isSelected ? 'bg-primary border-primary' : 'border-muted-foreground'}`}>
        {isSelected && <Check className="h-3 w-3 text-primary-foreground" />}
      </div>
      <Users className="h-4 w-4 text-muted-foreground shrink-0" />
      <div className="flex-1 min-w-0">
        <div className="truncate">{group.name}</div>
        <div className="text-xs text-muted-foreground truncate">
          {kindFirst
            ? subtitle([homeName, 'Group', roomLabel])
            : subtitle([homeName, roomLabel, `Group of ${memberCount}`])}
        </div>
      </div>
    </button>
  );
});

// --- Main component ---

export interface AccessoryPickerProps {
  accessories: HomeKitAccessory[];
  homes: HomeKitHome[];
  selectedIds: Set<string>;
  onToggle: (accessoryId: string) => void;
  limit?: number;
  usedSlots?: number;
  loading?: boolean;
  serviceGroups?: HomeKitServiceGroup[];
  selectedServiceGroupIds?: Set<string>;
  onToggleServiceGroup?: (groupId: string) => void;
  serviceGroupHomeMap?: Map<string, string>;
  /**
   * Also list accessories that belong to a service group. Off by default: where
   * a group tile stands in for its members (dashboard, collections) showing
   * both would double them up. Pickers that target one device — automation
   * triggers and actions — need the members, or a grouped device is unreachable.
   */
  showGroupedAccessories?: boolean;
  /**
   * Whole rooms to offer as well, listed first. A collection takes these: a
   * room in a collection follows whatever is in it. Rows then say what they
   * are ("Room", "Accessory") before where they are.
   */
  rooms?: PickableRoom[];
  /** Rooms already chosen, by id in any shape. */
  selectedRoomIds?: Set<string>;
  onToggleRoom?: (room: PickableRoom) => void;
}

export function AccessoryPicker({
  accessories,
  homes,
  selectedIds,
  onToggle,
  limit,
  usedSlots,
  loading,
  serviceGroups = [],
  selectedServiceGroupIds,
  onToggleServiceGroup,
  serviceGroupHomeMap,
  showGroupedAccessories = false,
  rooms,
  selectedRoomIds,
  onToggleRoom,
}: AccessoryPickerProps) {
  const offersRooms = !!rooms && !!onToggleRoom;
  const [searchQuery, setSearchQuery] = useState('');
  const [filterHome, setFilterHome] = useState<string>('all');
  const [filterRoom, setFilterRoom] = useState<string>('all');
  const [filterType, setFilterType] = useState<string>('all');

  // Home name lookup (used for filtering and display)
  const homeNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const home of homes ?? []) {
      map.set(home.id, home.name);
    }
    return map;
  }, [homes]);
  const getHomeName = useCallback((homeId?: string) => homeId ? homeNameMap.get(homeId) : undefined, [homeNameMap]);

  /**
   * Only offer homes the list can actually show. Callers often pass every home
   * the user owns alongside a single home's accessories (the automation editor
   * does), which left a filter whose only useful setting was the one already in
   * effect and whose other settings emptied the list.
   */
  const availableHomes = useMemo(() => {
    const present = new Set([
      ...accessories.map(a => a.homeId),
      ...(rooms ?? []).map(r => r.homeId),
    ].filter(Boolean));
    return (homes ?? []).filter(h => present.has(h.id));
  }, [homes, accessories, rooms]);
  // With nothing to choose between, the Home filter is noise — drop it and let
  // Room filter directly (it's otherwise gated on picking a home first).
  const singleHome = availableHomes.length <= 1;

  // Reset room filter when home changes
  const handleHomeChange = (value: string) => {
    setFilterHome(value);
    setFilterRoom('all');
  };

  // Get unique rooms for selected home
  const availableRooms = useMemo(() => {
    const roomMap = new Map<string, string>();
    for (const acc of accessories) {
      if (acc.roomId && acc.roomName) {
        if (filterHome === 'all' || acc.homeId === filterHome) {
          roomMap.set(acc.roomId, acc.roomName);
        }
      }
    }
    for (const room of rooms ?? []) {
      if (filterHome === 'all' || room.homeId === filterHome) roomMap.set(room.id, room.name);
    }
    return Array.from(roomMap.entries()).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [accessories, rooms, filterHome]);

  // Get unique types/categories
  const availableTypes = useMemo(() => {
    const types = new Set<string>();
    for (const acc of accessories) {
      types.add(getAccessoryCategory(acc));
    }
    return Array.from(types).sort((a, b) => {
      const aIdx = CATEGORY_ORDER.indexOf(a);
      const bIdx = CATEGORY_ORDER.indexOf(b);
      return aIdx - bIdx;
    });
  }, [accessories]);

  // Filter accessories by dropdown criteria, then fuzzy text search
  const dropdownFiltered = useMemo(() => {
    return accessories.filter(a => {
      if (filterHome !== 'all' && a.homeId !== filterHome) return false;
      if (filterRoom !== 'all' && a.roomId !== filterRoom) return false;
      if (filterType !== 'all' && getAccessoryCategory(a) !== filterType) return false;
      return true;
    });
  }, [accessories, filterHome, filterRoom, filterType]);

  const searchableAccessories = useMemo(() =>
    dropdownFiltered.map(a => ({
      ...a,
      _searchText: `${a.name} ${a.roomName || ''} ${getHomeName(a.homeId) || ''}`,
    })),
    [dropdownFiltered, getHomeName]
  );

  const accessoryFuse = useMemo(
    () => createFuse(searchableAccessories, ['_searchText']),
    [searchableAccessories]
  );

  const filteredAccessories = useMemo(() => {
    if (!searchQuery) return dropdownFiltered;
    return fuseSearch(accessoryFuse, searchQuery);
  }, [accessoryFuse, searchQuery, dropdownFiltered]);

  // Rooms: by name and home. A room has no type, so a type filter leaves none.
  const searchableRooms = useMemo(() =>
    (rooms ?? []).map(room => ({
      ...room,
      _searchText: `${room.name} ${getHomeName(room.homeId) || room.homeName || ''}`,
    })),
    [rooms, getHomeName]
  );
  const roomFuse = useMemo(() => createFuse(searchableRooms, ['_searchText']), [searchableRooms]);
  const filteredRooms = useMemo(() => {
    if (!offersRooms || filterType !== 'all') return [] as PickableRoom[];
    let list: PickableRoom[] = searchQuery ? fuseSearch(roomFuse, searchQuery) : (rooms ?? []);
    if (filterHome !== 'all') list = list.filter(room => room.homeId === filterHome);
    if (filterRoom !== 'all') list = list.filter(room => sameId(room.id) === sameId(filterRoom));
    return list;
  }, [offersRooms, rooms, roomFuse, searchQuery, filterHome, filterRoom, filterType]);

  /**
   * A HomeKit service group carries no home, room or type of its own — only
   * member ids. Resolve them so a group can be filtered and labelled like the
   * accessories it stands in for; without this the three filters silently
   * skipped every group row.
   */
  const groupMeta = useMemo(() => {
    const byId = new Map(accessories.map(a => [a.id, a]));
    const serviceOwner = new Map<string, HomeKitAccessory>();
    for (const acc of accessories) {
      for (const svc of acc.services ?? []) serviceOwner.set(svc.id, acc);
    }
    const map = new Map<string, {
      members: HomeKitAccessory[];
      homeId?: string;
      roomIds: Set<string>;
      roomLabel?: string;
      category?: string;
    }>();
    for (const group of serviceGroups) {
      const members = new Map<string, HomeKitAccessory>();
      for (const id of group.accessoryIds ?? []) {
        const acc = byId.get(id);
        if (acc) members.set(acc.id, acc);
      }
      for (const sid of group.serviceIds ?? []) {
        const acc = serviceOwner.get(sid);
        if (acc) members.set(acc.id, acc);
      }
      const list = [...members.values()];
      const roomNames = new Set(list.map(m => m.roomName).filter(Boolean) as string[]);
      const categories = new Set(list.map(getAccessoryCategory));
      map.set(group.id, {
        members: list,
        homeId: serviceGroupHomeMap?.get(group.id) ?? group.homeId ?? list[0]?.homeId,
        roomIds: new Set(list.map(m => m.roomId).filter(Boolean) as string[]),
        roomLabel: roomNames.size === 1 ? [...roomNames][0] : roomNames.size > 1 ? `${roomNames.size} rooms` : undefined,
        // Only a uniform group has a type; a mixed one shouldn't vanish under a filter
        category: categories.size === 1 ? [...categories][0] : undefined,
      });
    }
    return map;
  }, [serviceGroups, accessories, serviceGroupHomeMap]);

  // Filter service groups (fuzzy text search)
  const searchableGroups = useMemo(() =>
    serviceGroups.map(group => {
      const meta = groupMeta.get(group.id);
      const homeName = getHomeName(meta?.homeId) || '';
      return { ...group, _searchText: `${group.name} ${meta?.roomLabel ?? ''} ${homeName}` };
    }),
    [serviceGroups, groupMeta, getHomeName]
  );

  const groupFuse = useMemo(
    () => createFuse(searchableGroups, ['_searchText']),
    [searchableGroups]
  );

  const filteredServiceGroups = useMemo(() => {
    let groups = searchQuery ? fuseSearch(groupFuse, searchQuery) : serviceGroups;
    // Hide empty service groups
    groups = groups.filter(g => g.accessoryIds.length > 0);
    if (filterHome !== 'all') {
      groups = groups.filter(g => groupMeta.get(g.id)?.homeId === filterHome);
    }
    // A group belongs to a room if any member does
    if (filterRoom !== 'all') {
      groups = groups.filter(g => groupMeta.get(g.id)?.roomIds.has(filterRoom));
    }
    // Mixed groups have no single type — leave them in rather than hide them
    if (filterType !== 'all') {
      groups = groups.filter(g => {
        const category = groupMeta.get(g.id)?.category;
        return category === undefined || category === filterType;
      });
    }
    return groups;
  }, [groupFuse, searchQuery, serviceGroups, filterHome, filterRoom, filterType, groupMeta]);

  // Exclude accessories that belong to any service group — they're selectable
  // only via the group row.
  const groupedAccessoryIds = useMemo(() => {
    const ids = new Set<string>();
    for (const group of serviceGroups) {
      for (const id of group.accessoryIds ?? []) ids.add(id);
      for (const member of groupMeta.get(group.id)?.members ?? []) ids.add(member.id);
    }
    return ids;
  }, [serviceGroups, groupMeta]);

  const dedupedAccessories = useMemo(() => {
    if (showGroupedAccessories) return filteredAccessories;
    return filteredAccessories.filter(acc => !groupedAccessoryIds.has(acc.id));
  }, [filteredAccessories, groupedAccessoryIds, showGroupedAccessories]);

  const limitReached = limit !== undefined && (usedSlots ?? selectedIds.size) >= limit;

  // Pre-compute icons and display names (stable unless accessories change)
  const accessoryMeta = useMemo(() => {
    const map = new Map<string, { icon: LucideIcon; displayName: string }>();
    for (const acc of accessories) {
      map.set(acc.id, {
        icon: getAccessoryIcon(acc),
        displayName: getDisplayName(acc.name, acc.roomName),
      });
    }
    return map;
  }, [accessories]);

  // Combine service groups + accessories into a single virtual list
  type VirtualItem =
    | { type: 'room'; data: PickableRoom }
    | { type: 'group'; data: HomeKitServiceGroup }
    | { type: 'accessory'; data: HomeKitAccessory };
  const virtualItems = useMemo<VirtualItem[]>(() => {
    const items: VirtualItem[] = [];
    for (const room of filteredRooms) {
      items.push({ type: 'room', data: room });
    }
    for (const group of filteredServiceGroups) {
      items.push({ type: 'group', data: group });
    }
    for (const accessory of dedupedAccessories) {
      items.push({ type: 'accessory', data: accessory });
    }
    return items;
  }, [filteredRooms, filteredServiceGroups, dedupedAccessories]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: virtualItems.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 5,
  });

  const handleGroupToggle = useCallback((id: string) => {
    onToggleServiceGroup?.(id);
  }, [onToggleServiceGroup]);

  return (
    <div className="flex flex-col min-h-0 overflow-hidden">
      <div className="space-y-3 border-b shrink-0">
        <div className="relative px-3 pr-[48px] pt-3">
          <Search className="absolute left-[22px] top-[22px] h-4 w-4 text-muted-foreground" />
          <Input
            placeholder={offersRooms ? 'Search rooms & accessories...' : 'Search accessories...'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-8 h-9"
            autoFocus={false}
          />
        </div>
        <div className="flex gap-2 px-3 pb-3">
          {!singleHome && (
            <Select value={filterHome} onValueChange={handleHomeChange}>
              <SelectTrigger className="h-8 text-xs flex-1">
                <SelectValue placeholder="All Homes" />
              </SelectTrigger>
              <SelectContent style={{ zIndex: 10100 }}>
                <SelectItem value="all">All Homes</SelectItem>
                {availableHomes.map(home => (
                  <SelectItem key={home.id} value={home.id}>{home.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Select value={filterRoom} onValueChange={setFilterRoom} disabled={!singleHome && filterHome === 'all'}>
            <SelectTrigger className="h-8 text-xs flex-1">
              <SelectValue placeholder="All Rooms" />
            </SelectTrigger>
            <SelectContent style={{ zIndex: 10100 }}>
              <SelectItem value="all">All Rooms</SelectItem>
              {availableRooms.map(room => (
                <SelectItem key={room.id} value={room.id}>{room.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={filterType} onValueChange={setFilterType}>
            <SelectTrigger className="h-8 text-xs flex-1">
              <SelectValue placeholder="All Types" />
            </SelectTrigger>
            <SelectContent style={{ zIndex: 10100 }}>
              <SelectItem value="all">All Types</SelectItem>
              {availableTypes.map(type => (
                <SelectItem key={type} value={type}>{type}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-scroll">
        {loading ? (
          <div className="p-4 flex items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : virtualItems.length === 0 ? (
          <div className="p-4 text-center text-sm text-muted-foreground">
            {offersRooms ? 'Nothing found' : 'No accessories found'}
          </div>
        ) : (
          <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((vItem) => {
              const item = virtualItems[vItem.index];
              if (item.type === 'room') {
                const room = item.data;
                return (
                  <div
                    key={`room-${room.id}`}
                    style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: ROW_HEIGHT, transform: `translateY(${vItem.start}px)` }}
                  >
                    <RoomRow
                      room={room}
                      isSelected={selectedRoomIds?.has(sameId(room.id)) ?? false}
                      homeName={singleHome ? undefined : (getHomeName(room.homeId) || room.homeName)}
                      onToggle={onToggleRoom!}
                    />
                  </div>
                );
              }
              if (item.type === 'group') {
                const group = item.data;
                const isSelected = selectedServiceGroupIds?.has(group.id) ?? false;
                const meta = groupMeta.get(group.id);
                const homeName = meta?.homeId ? homeNameMap.get(meta.homeId) : undefined;
                return (
                  <div
                    key={`group-${group.id}`}
                    style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: ROW_HEIGHT, transform: `translateY(${vItem.start}px)` }}
                  >
                    <ServiceGroupRow
                      group={group}
                      isSelected={isSelected}
                      isDisabled={!isSelected && limitReached}
                      homeName={singleHome ? undefined : homeName}
                      roomLabel={meta?.roomLabel}
                      memberCount={meta?.members.length ?? group.accessoryIds.length}
                      kindFirst={offersRooms}
                      onToggle={handleGroupToggle}
                    />
                  </div>
                );
              }
              const accessory = item.data;
              const isSelected = selectedIds.has(accessory.id);
              const isDisabled = !isSelected && limitReached;
              const meta = accessoryMeta.get(accessory.id);
              return (
                <div
                  key={accessory.id}
                  style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: ROW_HEIGHT, transform: `translateY(${vItem.start}px)` }}
                >
                  <AccessoryRow
                    accessory={accessory}
                    isSelected={isSelected}
                    isDisabled={isDisabled}
                    icon={meta?.icon ?? CircleDot}
                    displayName={meta?.displayName ?? accessory.name}
                    homeName={singleHome ? undefined : homeNameMap.get(accessory.homeId || '')}
                    kindFirst={offersRooms}
                    onToggle={onToggle}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className="p-2 border-t text-xs text-muted-foreground text-center shrink-0">
        {filteredRooms.length > 0 && `${filteredRooms.length} ${filteredRooms.length === 1 ? 'room' : 'rooms'} · `}
        {filteredServiceGroups.length > 0 && `${filteredServiceGroups.length} ${filteredServiceGroups.length === 1 ? 'group' : 'groups'} · `}
        {dedupedAccessories.length} accessories
        {limit !== undefined
          ? ` · ${usedSlots ?? selectedIds.size} / ${limit} selected${limitReached ? ' · Maximum reached' : ''}`
          : (selectedIds.size > 0 || (selectedServiceGroupIds?.size ?? 0) > 0 || (offersRooms && (selectedRoomIds?.size ?? 0) > 0))
            ? ` · ${selectedIds.size + (selectedServiceGroupIds?.size ?? 0) + (offersRooms ? (selectedRoomIds?.size ?? 0) : 0)} selected`
            : ''
        }
      </div>
    </div>
  );
}
