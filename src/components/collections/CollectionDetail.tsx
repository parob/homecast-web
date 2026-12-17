import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery } from '@apollo/client/react';
import { UPDATE_COLLECTION } from '@/lib/graphql/mutations';
import { GET_STORED_ENTITIES } from '@/lib/graphql/queries';
import type {
  Collection,
  CollectionItem,
  CollectionPayload,
  GetStoredEntitiesResponse,
  UpdateCollectionResponse,
  HomeKitAccessory,
  HomeKitRoom,
  HomeKitServiceGroup,
  RoomLayoutData,
} from '@/lib/graphql/types';
import { useHomes, useAccessoriesForHomes, updateAccessoryCharacteristicInCache, markGroupPendingUpdate, setServiceGroupsInCache, normalizeAccessories } from '@/hooks/useHomeKitData';
import { trackWrite, accessoryKey, groupKey } from '@/lib/pending-writes';
import { NoDeviceConnected } from '@/components/shared/NoDeviceConnected';
import { ErrorWithTrace } from '@/components/shared/ErrorWithTrace';
import { serverConnection } from '@/server/connection';
import { isRelayCapable } from '@/native/homekit-bridge';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useAccessoryUpdates } from '@/hooks/useAccessoryUpdates';
import { parseCollectionPayload } from '@/lib/graphql/types';
import {
  layoutCollection,
  accessoriesShown,
  describeItemCount,
  isRoomItem,
  roomIdsOf,
  sameId,
  toggleRoomItem,
  type CollectionEntry,
  type CollectionTile,
  type PickableRoom,
} from '@/lib/collection-items';
import { AccessoryPicker } from '@/components/AccessoryPicker';
import { ShareDialog } from '@/components/shared/ShareDialog';
import { EditActionButton } from '@/components/shared/EditActions';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { MasonryGrid } from '@/components/MasonryGrid';
import { AreaSummary } from '@/components/summary';
import { ExpandedOverlay } from '@/components/shared/ExpandedOverlay';
import { Button } from '@/components/ui/button';
import { isOn as isPowerOn } from '@/components/widgets/shared/powerState';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Folder,
  Loader2,
  Plus,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { toast } from 'sonner';
import { AccessoryWidget } from '@/components/widgets';
import { ServiceGroupWidget } from '@/components/widgets/ServiceGroupWidget';
import { SortableItem } from '@/components/shared/SortableItem';
import { useIsMobile } from '@/hooks/use-mobile';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  DragOverlay,
  MeasuringStrategy,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  rectSortingStrategy,
} from '@dnd-kit/sortable';
import { useLayoutEdit } from '@/contexts/LayoutEditContext';
import { LIFT_DELAY_IDLE, LIFT_DELAY_EDITING } from '@/lib/long-press';
import { isHomeUnserved } from '@/server/home-serving';
import { useHomeServingVersion } from '@/hooks/useHomeServing';

// Measuring configuration to reduce layout measurements during drag
const measuringConfig = {
  droppable: {
    strategy: MeasuringStrategy.BeforeDragging,
  },
};

/** What the ⋯ item and the empty page's button say: what the picker adds. */
export const ADD_TO_COLLECTION_LABEL = 'Add Rooms & Accessories';

interface CollectionDetailProps {
  collection: Collection;
  onBack: () => void;
  onUpdate: (updatedCollection?: Collection) => void;
  compactMode: boolean;
  onCompactModeChange: (compact: boolean) => void;
  layoutMode: 'grid' | 'masonry';
  onRefresh: () => void;
  onSettingsOpen: () => void;
  collectionItemOrder: Record<string, string[]>;
  onSaveItemOrder: (collectionId: string, order: string[]) => void;
  hideAccessoryCounts: boolean;
  /** The dashboard's "hide info accessories" setting; a room here follows it. */
  hideInfoDevices?: boolean;
  // Controlled state for the picker (lifted to parent: the ⋯ menu opens it)
  addItemsOpen: boolean;
  onAddItemsOpenChange: (open: boolean) => void;
  // Accessory control handlers
  onToggle: (accessoryId: string, characteristicType: string, currentValue: boolean) => void;
  onSlider: (accessoryId: string, characteristicType: string, value: number) => void;
  /** Generic characteristic write — needed by accessories whose value isn't a number. */
  onSetValue?: (accessoryId: string, characteristicType: string, value: unknown) => void;
  getEffectiveValue: (accessoryId: string, characteristicType: string, serverValue: any) => any;
  // Free plan filtering — only show these accessories in the picker
  includedAccessoryIds?: string[] | null;
  // Styling
  isDarkBackground?: boolean;
  iconStyle?: 'standard' | 'colourful';
  // Whether running on a touch-primary device (affects drag sensor type)
  isTouchDevice?: boolean;
  // Edit mode (wiggle animation)
  editMode?: boolean;
  // Called when drag state changes (for parent scroll disable)
  onDragActiveChange?: (isDragging: boolean) => void;
  developerMode?: boolean;
}

/** The sortable id of a single item: its accessory id, or `sg-<group id>`. */
const entryId = (entry: CollectionEntry): string =>
  entry.type === 'serviceGroup' ? `sg-${entry.serviceGroup.id}` : entry.item.accessory_id!;

export function CollectionDetail({
  collection,
  onUpdate,
  compactMode,
  layoutMode,
  collectionItemOrder,
  onSaveItemOrder,
  hideAccessoryCounts,
  hideInfoDevices,
  addItemsOpen,
  onAddItemsOpenChange,
  onToggle,
  onSlider,
  onSetValue,
  getEffectiveValue,
  includedAccessoryIds,
  isDarkBackground,
  iconStyle = 'standard',
  isTouchDevice,
  editMode,
  onDragActiveChange,
  developerMode,
}: CollectionDetailProps) {
  const servingVersion = useHomeServingVersion();
  const [payload, setPayload] = useState<CollectionPayload>(() => parseCollectionPayload(collection.payload));
  const [removeStaleDialogOpen, setRemoveStaleDialogOpen] = useState(false);

  // Click-to-expand state (same pattern as Dashboard)
  const [expandedWidgetId, setExpandedWidgetId] = useState<string | null>(null);
  const collapseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Drag state (single items only — a room's tiles follow the room's own order)
  const [activeId, setActiveId] = useState<string | null>(null);

  // Apple Home groups of every home this collection draws from
  const [allServiceGroups, setAllServiceGroups] = useState<HomeKitServiceGroup[]>([]);

  // Sharing state for individual accessories and service groups
  const [shareAccessory, setShareAccessory] = useState<{ accessory: HomeKitAccessory; homeId: string } | null>(null);
  const [shareServiceGroup, setShareServiceGroup] = useState<{ group: HomeKitServiceGroup; homeId: string } | null>(null);

  const isMobile = useIsMobile();

  // Click-to-expand handlers (same as Dashboard)
  const handleWidgetClick = useCallback((widgetId: string) => {
    // See Dashboard: compact tiles are expanded by this wrapper, not by the
    // card, so gating the card alone left them opening while editing.
    if (editMode) return;
    setExpandedWidgetId(prev => prev === widgetId ? null : widgetId);
  }, [editMode]);

  const cancelCollapseTimeout = useCallback(() => {
    if (collapseTimeoutRef.current) {
      clearTimeout(collapseTimeoutRef.current);
      collapseTimeoutRef.current = null;
    }
  }, []);

  const handleWidgetMouseLeave = useCallback(() => {
    collapseTimeoutRef.current = setTimeout(() => {
      setExpandedWidgetId(null);
    }, 100);
  }, []);

  const collapseExpandedWidget = useCallback(() => {
    cancelCollapseTimeout();
    setExpandedWidgetId(null);
  }, [cancelCollapseTimeout]);

  // Sync payload state when the collection changes from outside
  useEffect(() => {
    setPayload(parseCollectionPayload(collection.payload));
  }, [collection.payload]);

  // Reset dialog states only when switching to a different collection
  useEffect(() => {
    onAddItemsOpenChange(false);
    setRemoveStaleDialogOpen(false);
    setExpandedWidgetId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collection.id]);

  const [updateCollection] = useMutation<UpdateCollectionResponse>(UPDATE_COLLECTION);

  // The homes whose Apple Home groups this page needs: those holding a group
  // item, and those holding a room — a room draws its groups as one tile each.
  const groupHomesKey = useMemo(() => [...new Set(
    payload.items
      .filter(item => item.service_group_id || item.room_id)
      .map(item => item.home_id)
      .filter(Boolean),
  )].sort().join(','), [payload.items]);

  useEffect(() => {
    const homeIds = groupHomesKey ? groupHomesKey.split(',') : [];
    if (homeIds.length === 0) {
      setAllServiceGroups([]);
      return;
    }
    let cancelled = false;
    Promise.all(
      homeIds.map(homeId =>
        serverConnection.request<{ serviceGroups: HomeKitServiceGroup[] }>('serviceGroups.list', { homeId })
          .then(result => ({ homeId, serviceGroups: result.serviceGroups || [] }))
          .catch(() => ({ homeId, serviceGroups: [] as HomeKitServiceGroup[] }))
      )
    ).then(results => {
      if (cancelled) return;
      const groups: HomeKitServiceGroup[] = [];
      for (const { homeId, serviceGroups } of results) {
        // Also set in global cache so updates can find them
        setServiceGroupsInCache(homeId, serviceGroups);
        groups.push(...serviceGroups.map(group => ({ ...group, homeId: group.homeId ?? homeId })));
      }
      setAllServiceGroups(groups);
    });
    return () => { cancelled = true; };
  }, [groupHomesKey]);

  // Subscribe to real-time accessory/service group updates (updates the cache
  // so widgets reflect state changes from broadcasts)
  useAccessoryUpdates(null, null);

  // Subscribe to this collection's updates (browser mode only). Each room it
  // holds is subscribed to as a room as well: what is in a room changes
  // without the collection changing, and the room scope is the one that
  // follows it.
  const roomScopeKey = useMemo(
    () => payload.items.filter(isRoomItem).map(item => item.room_id!).sort().join(','),
    [payload.items],
  );
  const { isConnected: isWebSocketConnected } = useWebSocket();
  useEffect(() => {
    // Don't subscribe if we're the relay (Mac app) or not connected
    if (isRelayCapable() || !isWebSocketConnected) {
      return;
    }
    const scopes = [
      { type: 'collection' as const, id: collection.id },
      ...(roomScopeKey ? roomScopeKey.split(',') : []).map(id => ({ type: 'room' as const, id })),
    ];
    serverConnection.subscribeToScopes(scopes);
    return () => {
      serverConnection.unsubscribeFromScopes(scopes);
    };
  }, [collection.id, roomScopeKey, isWebSocketConnected]);

  // Saved room layouts — the hidden accessories and order a room's own page
  // uses. The dashboard has already asked for these; this reads its answer.
  const { data: roomLayoutsData } = useQuery<GetStoredEntitiesResponse>(GET_STORED_ENTITIES, {
    variables: { entityType: 'room' },
    fetchPolicy: 'cache-first',
  });
  const roomLayouts = useMemo(() => {
    const map = new Map<string, RoomLayoutData>();
    for (const entity of roomLayoutsData?.storedEntities ?? []) {
      if (entity.entityType !== 'room' || !entity.layoutJson) continue;
      try {
        map.set(entity.entityId, JSON.parse(entity.layoutJson) as RoomLayoutData);
      } catch {
        // An unreadable layout hides nothing.
      }
    }
    return map;
  }, [roomLayoutsData]);

  // DnD sensors — mirror DraggableGrid pattern (pointer for desktop, touch for iOS edit mode)
  const { beginLift, endLift } = useLayoutEdit();

  const pointerSensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 8 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );
  const touchSensors = useSensors(
    useSensor(TouchSensor, {
      // Longer before Edit Layout is running than after — see lib/long-press.ts.
      activationConstraint: {
        delay: editMode ? LIFT_DELAY_EDITING : LIFT_DELAY_IDLE,
        tolerance: 5,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );
  // Always draggable, on both. On touch the long press that starts a drag is
  // also how Edit Layout is entered, so there is nothing left to gate it behind
  // — and swapping in an empty sensor list mid-gesture was never safe anyway.
  const activeSensors = isTouchDevice ? touchSensors : pointerSensors;

  // Fetch homes for the picker via relay hooks
  const { data: homesData, loading: homesLoading } = useHomes();

  const homes = homesData ?? [];

  // Extract unique homeIds from collection items - fetch only accessories for homes in this collection
  const collectionHomeIds = useMemo(() => {
    const homeIds = new Set<string>();
    for (const item of payload.items) {
      if (item.home_id) {
        homeIds.add(item.home_id);
      }
    }
    return Array.from(homeIds);
  }, [payload.items]);

  // Detect which homes in this collection have offline or stale relays
  const { staleHomeIds, offlineHomeIds } = useMemo(() => {
    if (homesLoading) return { staleHomeIds: new Set<string>(), offlineHomeIds: new Set<string>() };
    const stale = new Set<string>();
    const offline = new Set<string>();
    const homeMap = new Map(homes.map(h => [h.id, h]));
    for (const homeId of collectionHomeIds) {
      const home = homeMap.get(homeId);
      if (!home) {
        // Home ID not in current homes list — UUID has changed (e.g. HomeKit architecture migration)
        stale.add(homeId);
      } else if (isHomeUnserved(home.id)) {
        // The serving fact says nothing may serve this home right now
        offline.add(homeId);
      }
    }
    return { staleHomeIds: stale, offlineHomeIds: offline };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- servingVersion is the store's change signal
  }, [homes, homesLoading, collectionHomeIds, servingVersion]);

  // Fetch accessories for only the homes in this collection (uses cache for real-time updates)
  const { data: accessoriesData, loading: accessoriesLoading, error: accessoriesError } = useAccessoriesForHomes(collectionHomeIds);
  const accessories = useMemo(() => accessoriesData ?? [], [accessoriesData]);

  // Everything the picker offers: every home's rooms, groups and accessories.
  const [allPickerServiceGroups, setAllPickerServiceGroups] = useState<Array<{ group: HomeKitServiceGroup; homeId: string }>>([]);
  const [allPickerAccessories, setAllPickerAccessories] = useState<HomeKitAccessory[]>([]);
  const [allPickerRooms, setAllPickerRooms] = useState<PickableRoom[]>([]);
  const [allPickerAccessoriesLoading, setAllPickerAccessoriesLoading] = useState(false);
  // Use stable key for homes to avoid re-running effect on reference changes
  const homesKey = homes.map(h => h.id).join(',');

  // Fetch all accessories and rooms when the picker is open
  useEffect(() => {
    if (!addItemsOpen) {
      return;
    }
    if (homes.length === 0) {
      setAllPickerAccessories([]);
      setAllPickerRooms([]);
      return;
    }
    let cancelled = false;
    setAllPickerAccessoriesLoading(true);
    Promise.all(
      homes.map(home => Promise.all([
        serverConnection.request<{ accessories: HomeKitAccessory[] }>('accessories.list', { homeId: home.id, includeValues: true })
          .then(result => normalizeAccessories(result.accessories || []))
          .catch(() => [] as HomeKitAccessory[]),
        serverConnection.request<{ rooms: HomeKitRoom[] }>('rooms.list', { homeId: home.id })
          .then(result => (result.rooms || []).map(room => ({ id: room.id, name: room.name, homeId: home.id, homeName: home.name })))
          .catch(() => [] as PickableRoom[]),
      ]))
    ).then(results => {
      if (cancelled) return;
      const combined: HomeKitAccessory[] = [];
      const roomList: PickableRoom[] = [];
      for (const [accs, homeRooms] of results) {
        combined.push(...accs);
        roomList.push(...homeRooms);
      }
      setAllPickerAccessories(combined);
      setAllPickerRooms(roomList);
      setAllPickerAccessoriesLoading(false);
    });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addItemsOpen, homesKey]);

  useEffect(() => {
    if (!addItemsOpen) return;
    if (homes.length === 0) {
      setAllPickerServiceGroups([]);
      return;
    }
    let cancelled = false;
    // Fetch service groups for each home via relay
    Promise.all(
      homes.map(home =>
        serverConnection.request<{ serviceGroups: HomeKitServiceGroup[] }>('serviceGroups.list', { homeId: home.id })
          .then(result => ({ homeId: home.id, groups: result.serviceGroups || [] }))
          .catch(() => ({ homeId: home.id, groups: [] }))
      )
    ).then(results => {
      if (cancelled) return;
      const combined: Array<{ group: HomeKitServiceGroup; homeId: string }> = [];
      for (const { homeId, groups } of results) {
        // Also set in global cache so updates can find them
        setServiceGroupsInCache(homeId, groups);
        for (const group of groups) {
          combined.push({ group, homeId });
        }
      }
      setAllPickerServiceGroups(combined);
    });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addItemsOpen, homesKey]);

  // Free plan filtering — only show allowed accessories/groups in the picker and collection view
  // null = no limit (standard plan), [] = free plan with no selection (show nothing), [...ids] = free plan with selection
  const isFreeFiltered = includedAccessoryIds !== null && includedAccessoryIds !== undefined;
  const includedSet = useMemo(() =>
    isFreeFiltered && includedAccessoryIds!.length > 0 ? new Set(includedAccessoryIds) : null,
    [isFreeFiltered, includedAccessoryIds]
  );

  const filteredPickerAccessories = useMemo(() => {
    if (!isFreeFiltered) return allPickerAccessories;
    if (!includedSet) return []; // Free plan with no selection — show nothing
    return allPickerAccessories.filter(a => includedSet.has(a.id));
  }, [allPickerAccessories, includedSet, isFreeFiltered]);

  // Service groups for picker (filter to groups whose accessories are all allowed)
  const pickerServiceGroups = useMemo(() => {
    const groups = allPickerServiceGroups.map(({ group }) => group);
    if (!isFreeFiltered) return groups;
    if (!includedSet) return []; // Free plan with no selection — show nothing
    return groups.filter(g => g.accessoryIds.some(id => includedSet.has(id)));
  }, [allPickerServiceGroups, includedSet, isFreeFiltered]);

  // Rooms for the picker. On the free plan, only a room holding something it
  // may show — the rest would add a heading with nothing under it.
  const pickerRooms = useMemo(() => {
    if (!isFreeFiltered) return allPickerRooms;
    const withIncluded = new Set(filteredPickerAccessories.map(a => sameId(a.roomId)));
    return allPickerRooms.filter(room => withIncluded.has(sameId(room.id)));
  }, [allPickerRooms, filteredPickerAccessories, isFreeFiltered]);

  // Map to get home ID for a service group in the picker
  const serviceGroupHomeMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const { group, homeId } of allPickerServiceGroups) {
      map.set(group.id, homeId);
    }
    return map;
  }, [allPickerServiceGroups]);
  const isLoading = homesLoading || accessoriesLoading;

  // Home name lookup (with fallback from stored home_name for stale IDs)
  const homeNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const home of homes) {
      map.set(home.id, home.name);
    }
    // Fallback: use stored home_name from collection items for stale home IDs
    for (const item of payload.items) {
      if (item.home_name && !map.has(item.home_id)) {
        map.set(item.home_id, item.home_name);
      }
    }
    return map;
  }, [homes, payload.items]);
  const getHomeName = useCallback((homeId?: string) => homeId ? homeNameMap.get(homeId) : undefined, [homeNameMap]);

  // Offline/stale relay stats for banner
  const unavailableHomeIds = useMemo(() => {
    const set = new Set<string>();
    offlineHomeIds.forEach(id => set.add(id));
    staleHomeIds.forEach(id => set.add(id));
    return set;
  }, [offlineHomeIds, staleHomeIds]);
  const unavailableItems = useMemo(() =>
    payload.items.filter(i => unavailableHomeIds.has(i.home_id)),
    [payload.items, unavailableHomeIds]
  );
  const allItemsOffline = unavailableItems.length > 0 && unavailableItems.length === payload.items.length;
  const hasStaleHomes = staleHomeIds.size > 0;
  // Only stale items are removable — an offline relay's accessories come back on reconnect
  const staleItems = useMemo(() =>
    payload.items.filter(i => staleHomeIds.has(i.home_id)),
    [payload.items, staleHomeIds]
  );
  const staleItemCount = staleItems.length;
  const offlineHomeNames = useMemo(() =>
    [...unavailableHomeIds].map(id => homeNameMap.get(id)).filter(Boolean) as string[],
    [unavailableHomeIds, homeNameMap]
  );

  // Currently chosen accessories, groups and rooms (for the picker's checks)
  const selectedAccessoryIds = useMemo(() =>
    new Set(payload.items.filter(i => i.accessory_id && !i.room_id).map(i => i.accessory_id!)),
    [payload.items]
  );
  const selectedServiceGroupIds = useMemo(() =>
    new Set(payload.items.filter(i => i.service_group_id && !i.room_id).map(i => i.service_group_id!)),
    [payload.items]
  );
  const selectedRoomIds = useMemo(() => roomIdsOf(payload.items), [payload.items]);

  // What the page shows: single items first, then a section per room.
  const visibleAccessories = useMemo(() => {
    if (!isFreeFiltered) return accessories;
    if (!includedSet) return [];
    return accessories.filter(a => includedSet.has(a.id));
  }, [accessories, includedSet, isFreeFiltered]);

  const layout = useMemo(() => layoutCollection({
    items: payload.items,
    accessories: visibleAccessories,
    serviceGroups: allServiceGroups,
    roomLayouts,
    itemOrder: collectionItemOrder[collection.id],
    hideInfoDevices,
  }), [payload.items, visibleAccessories, allServiceGroups, roomLayouts, collectionItemOrder, collection.id, hideInfoDevices]);

  // Homes whose accessories have arrived.
  const homesAnswered = useMemo(() => new Set(accessories.map(a => sameId(a.homeId))), [accessories]);

  // Two rooms of the same name from different homes are told apart by home.
  const duplicateRoomNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const room of layout.rooms) counts.set(room.name, (counts.get(room.name) ?? 0) + 1);
    return new Set([...counts].filter(([, n]) => n > 1).map(([name]) => name));
  }, [layout.rooms]);

  // Save payload to backend
  const savePayload = async (newPayload: CollectionPayload) => {
    try {
      const result = await updateCollection({
        variables: {
          collectionId: collection.id,
          payload: JSON.stringify(newPayload),
        },
      });
      if (result.data?.updateCollection) {
        onUpdate(result.data.updateCollection);
        return true;
      }
      toast.error('Failed to update');
      return false;
    } catch {
      toast.error('Failed to update collection');
      return false;
    }
  };

  // Picker toggles change the local payload; it is saved when the picker closes.
  const toggleAccessory = (accessoryId: string) => {
    let newItems: CollectionItem[];
    if (selectedAccessoryIds.has(accessoryId)) {
      newItems = payload.items.filter(i => i.room_id || i.accessory_id !== accessoryId);
    } else {
      // Look up homeId from picker accessories
      const acc = allPickerAccessories.find(a => a.id === accessoryId);
      const homeId = acc?.homeId || '';
      const homeName = homeId ? homeNameMap.get(homeId) : undefined;
      newItems = [...payload.items, { home_id: homeId, accessory_id: accessoryId, ...(homeName && { home_name: homeName }) }];
    }
    setPayload({ ...payload, items: newItems });
  };

  const toggleServiceGroup = (groupId: string) => {
    let newItems: CollectionItem[];
    if (selectedServiceGroupIds.has(groupId)) {
      newItems = payload.items.filter(i => i.room_id || i.service_group_id !== groupId);
    } else {
      // Look up homeId from service group map
      const homeId = serviceGroupHomeMap.get(groupId) || '';
      const homeName = homeId ? homeNameMap.get(homeId) : undefined;
      newItems = [...payload.items, { home_id: homeId, service_group_id: groupId, ...(homeName && { home_name: homeName }) }];
    }
    setPayload({ ...payload, items: newItems });
  };

  const toggleRoom = (room: PickableRoom) => {
    setPayload({ ...payload, items: toggleRoomItem(payload.items, room) });
  };

  const removeAccessory = (accessoryId: string) => {
    const newPayload = { ...payload, items: payload.items.filter(i => i.room_id || i.accessory_id !== accessoryId) };
    setPayload(newPayload);
    savePayload(newPayload);
  };

  const removeServiceGroup = (serviceGroupId: string) => {
    const newPayload = { ...payload, items: payload.items.filter(i => i.room_id || i.service_group_id !== serviceGroupId) };
    setPayload(newPayload);
    savePayload(newPayload);
  };

  const removeRoom = (roomId: string) => {
    const key = sameId(roomId);
    const newPayload = { ...payload, items: payload.items.filter(i => !(isRoomItem(i) && sameId(i.room_id) === key)) };
    setPayload(newPayload);
    savePayload(newPayload);
  };

  // Drop every item pointing at a home that no longer exists (stale home IDs)
  const removeStaleItems = async () => {
    const removed = describeItemCount(staleItems, 'unavailable');
    const newPayload = { ...payload, items: payload.items.filter(i => !staleHomeIds.has(i.home_id)) };
    setRemoveStaleDialogOpen(false);
    setPayload(newPayload);
    if (await savePayload(newPayload)) {
      toast.success(`Removed ${removed}`);
    }
  };

  // Service group control utilities
  const getAccessoriesInServiceGroup = useCallback((group: HomeKitServiceGroup) => {
    return accessories.filter(a => group.accessoryIds.includes(a.id));
  }, [accessories]);

  const isServiceGroupOn = useCallback((group: HomeKitServiceGroup) => {
    const groupAccessories = getAccessoriesInServiceGroup(group);
    return groupAccessories.some(accessory => {
      for (const service of accessory.services || []) {
        for (const char of service.characteristics || []) {
          if (char.characteristicType === 'on' || char.characteristicType === 'power_state') {
            if (isPowerOn(char.value)) return true;
          }
        }
      }
      return false;
    });
  }, [getAccessoriesInServiceGroup]);

  const handleServiceGroupToggle = useCallback(async (group: HomeKitServiceGroup, homeId: string) => {
    const isOn = isServiceGroupOn(group);
    const newValue = !isOn;

    // Optimistic update - update all accessories in the group
    // `false` for isServerUpdate: these are our own writes, and running them
    // through the stale-echo guard let a pending mark from elsewhere swallow
    // them outright. markGroupPendingUpdate to match the Dashboard's handler.
    markGroupPendingUpdate(group.id, 'power_state', newValue);
    for (const accessoryId of group.accessoryIds) {
      updateAccessoryCharacteristicInCache(homeId, accessoryId, 'power_state', newValue, false);
    }

    try {
      // Use relay WebSocket for proper broadcast handling
      await trackWrite(
        [groupKey(group.id), ...group.accessoryIds.map(accessoryKey)],
        serverConnection.request('serviceGroup.set', {
          homeId,
          groupId: group.id,
          characteristicType: 'power_state',
          value: newValue,
        }),
      );
    } catch {
      toast.error('Failed to control group');
      // Revert optimistic update on error
      for (const accessoryId of group.accessoryIds) {
        updateAccessoryCharacteristicInCache(homeId, accessoryId, 'power_state', isOn, false);
      }
    }
  }, [isServiceGroupOn]);

  const handleServiceGroupSlider = useCallback(async (group: HomeKitServiceGroup, homeId: string, characteristicType: string, value: number) => {
    // Optimistic update - update all accessories in the group
    markGroupPendingUpdate(group.id, characteristicType, value);
    for (const accessoryId of group.accessoryIds) {
      updateAccessoryCharacteristicInCache(homeId, accessoryId, characteristicType, value, false);
    }

    try {
      // Use relay WebSocket for proper broadcast handling
      await trackWrite(
        [groupKey(group.id), ...group.accessoryIds.map(accessoryKey)],
        serverConnection.request('serviceGroup.set', {
          homeId,
          groupId: group.id,
          characteristicType,
          value,
        }),
      );
    } catch {
      toast.error('Failed to control group');
    }
  }, []);

  // Handle drag start
  const handleDragStart = useCallback((event: DragStartEvent) => {
    setActiveId(event.active.id as string);
    onDragActiveChange?.(true);
    beginLift?.();
  }, [onDragActiveChange, beginLift]);

  // A cancelled drag never reaches handleDragEnd, so without this the overlay
  // stays up and — now that a drag can be what turned Edit Layout on — the
  // deferred tidy-up never runs.
  const handleDragCancel = useCallback(() => {
    setActiveId(null);
    onDragActiveChange?.(false);
    endLift?.();
  }, [onDragActiveChange, endLift]);

  const singleIds = useMemo(() => layout.singles.map(entryId), [layout.singles]);

  // Reorder the single items
  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event;
    setActiveId(null);
    onDragActiveChange?.(false);
    endLift?.();

    if (!over || active.id === over.id) return;
    const oldIndex = singleIds.indexOf(active.id as string);
    const newIndex = singleIds.indexOf(over.id as string);
    if (oldIndex !== -1 && newIndex !== -1 && oldIndex !== newIndex) {
      onSaveItemOrder(collection.id, arrayMove(singleIds, oldIndex, newIndex));
    }
  }, [singleIds, collection.id, onSaveItemOrder, onDragActiveChange, endLift]);

  // The single item being dragged, for the DragOverlay
  const activeEntry = useMemo(
    () => (activeId ? layout.singles.find(entry => entryId(entry) === activeId) ?? null : null),
    [activeId, layout.singles],
  );

  // Grid classes matching Dashboard
  const gridClassName = compactMode
    ? 'gap-2 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6'
    : 'gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';
  const masonry = layoutMode === 'masonry' && !compactMode && !isMobile;

  /**
   * One accessory tile, with the compact view's click-to-expand overlay.
   *
   * A single item says where it lives, since it can come from any room of any
   * home; a tile under a room's heading does not repeat it.
   */
  const renderAccessory = (accessory: HomeKitAccessory, expandKey: string, onRemove?: () => void, underRoom = false) => {
    const isExpanded = expandedWidgetId === expandKey;
    const shared = {
      editMode,
      onSetValue,
      homeName: getHomeName(accessory.homeId),
      accessory,
      onToggle,
      onSlider,
      getEffectiveValue,
      disableTooltip: activeId !== null,
      onRemove,
      removeLabel: onRemove ? 'Remove from Collection' : undefined,
      onShare: accessory.homeId ? () => setShareAccessory({ accessory, homeId: accessory.homeId! }) : undefined,
      locationSubtitle: underRoom ? undefined : [getHomeName(accessory.homeId), accessory.roomName].filter(Boolean).join(' · '),
      iconStyle,
    };
    return (
      <div
        className={`relative ${compactMode ? 'cursor-pointer' : ''}`}
        onClick={compactMode ? () => handleWidgetClick(expandKey) : undefined}
        onMouseLeave={compactMode ? handleWidgetMouseLeave : undefined}
      >
        <AccessoryWidget {...shared} compact={compactMode} />
        {compactMode && (
          <ExpandedOverlay
            isExpanded={isExpanded}
            onClose={collapseExpandedWidget}
            onMouseEnter={cancelCollapseTimeout}
          >
            <AccessoryWidget {...shared} compact={false} expanded onFinishEditing={collapseExpandedWidget} />
          </ExpandedOverlay>
        )}
      </div>
    );
  };

  /** One Apple Home group tile. Under a room's heading it does not repeat where it is, either. */
  const renderServiceGroup = (serviceGroup: HomeKitServiceGroup, homeId: string, onRemove?: () => void, underRoom = false) => {
    const groupAccessories = getAccessoriesInServiceGroup(serviceGroup);
    const groupRoomName = groupAccessories[0]?.roomName;
    return (
      <div>
        <ServiceGroupWidget
          editMode={editMode}
          group={serviceGroup}
          accessories={groupAccessories}
          compact={compactMode}
          homeName={getHomeName(homeId)}
          roomName={groupRoomName}
          locationSubtitle={underRoom ? undefined : [getHomeName(homeId), groupRoomName].filter(Boolean).join(' · ')}
          onToggle={() => handleServiceGroupToggle(serviceGroup, homeId)}
          onSlider={(charType, value) => handleServiceGroupSlider(serviceGroup, homeId, charType, value)}
          onAccessoryToggle={onToggle}
          onAccessorySlider={onSlider}
          getEffectiveValue={getEffectiveValue}
          disableTooltip={!!activeId}
          onRemove={onRemove}
          removeLabel={onRemove ? 'Remove from Collection' : undefined}
          onShare={() => setShareServiceGroup({ group: serviceGroup, homeId })}
          onShareAccessory={(member) => setShareAccessory({ accessory: member, homeId: member.homeId || homeId })}
          iconStyle={iconStyle}
        />
      </div>
    );
  };

  const grid = (children: React.ReactNode) => (
    <MasonryGrid
      enabled={masonry}
      compact={compactMode}
      minColumnWidth={290}
      className={masonry ? '' : `grid items-start ${gridClassName}`}
    >
      {children}
    </MasonryGrid>
  );

  const headingClass = `text-sm font-semibold ${isDarkBackground ? 'text-white/70' : 'text-muted-foreground/70'}`;

  // The status row reads everything the page shows, rooms included.
  const summaryAccessories = useMemo(
    () => accessoriesShown(layout, getAccessoriesInServiceGroup),
    [layout, getAccessoriesInServiceGroup],
  );

  // Show loading state while fetching accessories
  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // Show error state if accessories fetch failed
  if (accessoriesError) {
    const isNoDevice = accessoriesError.message?.toLowerCase().includes('no relay') ||
                       accessoriesError.message?.toLowerCase().includes('no_device');

    if (isNoDevice) {
      return <NoDeviceConnected variant="inline" />;
    }

    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <p className="text-destructive font-medium mb-2">Failed to load accessories</p>
        <p className="text-sm text-muted-foreground max-w-md">
          {accessoriesError.message}
        </p>
      </div>
    );
  }

  const unavailableLabel = describeItemCount(unavailableItems);
  const staleLabel = describeItemCount(staleItems, 'unavailable');

  return (
    <>
      <div className="space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 min-h-[28px] sm:min-h-[32px]">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <h2 className={`text-base font-bold truncate ${isDarkBackground ? 'text-white' : 'text-muted-foreground'}`}>
              {collection.name}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* The picker — opened from ⋯ or the empty page */}
            <Dialog open={addItemsOpen} onOpenChange={(open) => {
              if (!open) {
                // Save any pending changes when the picker closes
                savePayload(payload);
              }
              onAddItemsOpenChange(open);
            }}>
              <DialogContent className="max-w-[95%] sm:max-w-[500px] max-h-[85vh] flex flex-col p-0 gap-0" data-testid="collection-picker" onOpenAutoFocus={(e) => e.preventDefault()}>
                <div className="px-4 pt-4 pr-12 shrink-0">
                  <DialogTitle className="text-base truncate">{collection.name}</DialogTitle>
                  <DialogDescription className="text-xs">Add whole rooms, or single accessories, from any home.</DialogDescription>
                </div>
                <AccessoryPicker
                  accessories={filteredPickerAccessories}
                  homes={homes}
                  selectedIds={selectedAccessoryIds}
                  onToggle={toggleAccessory}
                  loading={allPickerAccessoriesLoading}
                  serviceGroups={pickerServiceGroups}
                  selectedServiceGroupIds={selectedServiceGroupIds}
                  onToggleServiceGroup={toggleServiceGroup}
                  serviceGroupHomeMap={serviceGroupHomeMap}
                  rooms={pickerRooms}
                  selectedRoomIds={selectedRoomIds}
                  onToggleRoom={toggleRoom}
                />
              </DialogContent>
            </Dialog>
          </div>
        </div>

        {/* Area Summary - aggregated sensor readings */}
        <AreaSummary
          accessories={summaryAccessories}
          isDarkBackground={isDarkBackground}
        />

        {/* Relay offline/stale banner — full or partial */}
        {allItemsOffline && payload.items.length > 0 ? (
          <ErrorWithTrace
            title={hasStaleHomes ? "Home not connected" : "Relay offline"}
            message={hasStaleHomes
              ? "No relay is serving their home right now. They come back when it reconnects."
              : "Back when the relay reconnects."}
            className={isDarkBackground ? "bg-black/30 border-white/20" : ""}
            isDarkBackground={isDarkBackground}
            actions={staleItemCount > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                className={`gap-1.5 ${isDarkBackground ? 'bg-white/10 text-white hover:bg-white/20 hover:text-white active:bg-white/25' : 'bg-muted/40 text-muted-foreground hover:bg-muted/60 hover:text-foreground active:bg-muted/80'}`}
                onClick={() => setRemoveStaleDialogOpen(true)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove {staleLabel}
              </Button>
            ) : undefined}
          />
        ) : unavailableHomeIds.size > 0 && (
          <div className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm ${isDarkBackground ? 'bg-white/10 border border-white/10' : 'bg-amber-500/10 border border-amber-500/20'}`}>
            <WifiOff className={`h-4 w-4 shrink-0 ${isDarkBackground ? 'text-amber-400' : 'text-amber-500'}`} />
            <span className={`min-w-0 ${isDarkBackground ? 'text-white/70' : 'text-muted-foreground'}`}>
              {unavailableLabel} unavailable
              {hasStaleHomes
                ? ' — no connected relay serves that home right now'
                : offlineHomeNames.length > 0
                  ? ` — ${offlineHomeNames.join(' and ')} ${offlineHomeNames.length === 1 ? 'relay' : 'relays'} offline`
                  : ' — relay offline'}
            </span>
            {staleItemCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className={`h-6 px-2 ml-auto shrink-0 gap-1 text-xs ${isDarkBackground ? 'bg-white/10 text-white/80 hover:bg-white/20 hover:text-white active:bg-white/25' : 'bg-muted/40 text-muted-foreground hover:bg-muted/60 hover:text-foreground active:bg-muted/80'}`}
                onClick={() => setRemoveStaleDialogOpen(true)}
              >
                <Trash2 className="h-3 w-3" />
                Remove
              </Button>
            )}
          </div>
        )}

        {/* Content */}
        {payload.items.length === 0 ? (
          <div className={`rounded-2xl border border-dashed p-8 text-center ${isDarkBackground ? 'bg-black/30 backdrop-blur-xl border-white/20' : 'bg-background/80 backdrop-blur-sm'}`}>
            <Folder className={`mx-auto h-12 w-12 ${isDarkBackground ? 'text-white/50' : 'text-muted-foreground/50'}`} />
            <h3 className={`mt-4 mb-4 text-lg font-medium ${isDarkBackground ? 'text-white' : ''}`}>Nothing here yet</h3>
            <Button
              variant="ghost"
              size="sm"
              className={`h-7 px-3 gap-1.5 ${isDarkBackground ? 'text-white/70 bg-white/10 hover:bg-white/20' : 'text-muted-foreground bg-muted/40 hover:bg-muted/60'}`}
              onClick={() => onAddItemsOpenChange(true)}
            >
              <Plus className="h-3 w-3" />
              {ADD_TO_COLLECTION_LABEL}
            </Button>
          </div>
        ) : (
          <div className={compactMode ? 'space-y-4' : 'space-y-6'}>
            {/* Single accessories and groups first, without a heading — drag to arrange */}
            {layout.singles.length > 0 && (
              <DndContext
                sensors={activeSensors}
                collisionDetection={closestCenter}
                onDragStart={handleDragStart}
                onDragEnd={handleDragEnd}
                onDragCancel={handleDragCancel}
                measuring={measuringConfig}
              >
                <SortableContext items={singleIds} strategy={rectSortingStrategy}>
                  {grid(layout.singles.map(entry => (
                    <SortableItem key={entryId(entry)} id={entryId(entry)}>
                      {entry.type === 'serviceGroup'
                        ? renderServiceGroup(entry.serviceGroup, entry.item.home_id, () => removeServiceGroup(entry.serviceGroup.id))
                        : renderAccessory(entry.accessory, entry.item.accessory_id!, () => removeAccessory(entry.item.accessory_id!))}
                    </SortableItem>
                  )))}
                </SortableContext>
                {/* Drag overlay portaled to document.body — prevents scroll offset issues */}
                {createPortal(
                  <DragOverlay>
                    {activeEntry && (
                      <div className="relative cursor-grabbing">
                        {activeEntry.type === 'serviceGroup'
                          ? renderServiceGroup(activeEntry.serviceGroup, activeEntry.item.home_id)
                          : renderAccessory(activeEntry.accessory, `drag-${activeEntry.accessory.id}`)}
                      </div>
                    )}
                  </DragOverlay>,
                  document.body
                )}
              </DndContext>
            )}

            {/* A section per room, headed by its name, holding what is in it now */}
            {layout.rooms.map(room => {
              const homeName = getHomeName(room.homeId) || room.item.home_name;
              const showHome = duplicateRoomNames.has(room.name) && homeName;
              return (
                <section key={room.key} className={compactMode ? 'space-y-2' : 'space-y-3'} data-testid="collection-room-section">
                  <div className="flex items-center gap-2">
                    <p className={`min-w-0 truncate ${headingClass}`}>
                      {room.name}
                      {showHome && <span className="font-normal opacity-70"> · {homeName}</span>}
                      {!hideAccessoryCounts && room.tiles.length > 0 && ` (${room.tiles.length})`}
                    </p>
                    {editMode && (
                      <span className="-my-0.5 ml-auto shrink-0">
                        <EditActionButton
                          size="tile"
                          label="Remove"
                          ariaLabel={`Remove ${room.name} from ${collection.name}`}
                          onClick={() => removeRoom(room.roomId)}
                        />
                      </span>
                    )}
                  </div>
                  {room.tiles.length === 0 ? (
                    // Only once its home has answered: before that, an empty
                    // room and one still on its way look the same.
                    unavailableHomeIds.has(room.homeId) || !homesAnswered.has(sameId(room.homeId)) ? null : (
                      <p className={`text-sm ${isDarkBackground ? 'text-white/50' : 'text-muted-foreground/60'}`}>No accessories</p>
                    )
                  ) : grid(room.tiles.map((tile: CollectionTile) => (
                    tile.type === 'serviceGroup' ? (
                      <div key={`sg-${tile.serviceGroup.id}`}>{renderServiceGroup(tile.serviceGroup, room.homeId, undefined, true)}</div>
                    ) : (
                      <div key={tile.accessory.id}>{renderAccessory(tile.accessory, `${room.key}:${tile.accessory.id}`, undefined, true)}</div>
                    )
                  )))}
                </section>
              );
            })}
          </div>
        )}
      </div>

      {/* Share Dialog for Accessory */}
      {shareAccessory && (
        <ShareDialog
          entityType="accessory"
          entityId={shareAccessory.accessory.id}
          entityName={shareAccessory.accessory.name}
          homeId={shareAccessory.homeId}
          open={!!shareAccessory}
          onOpenChange={(open) => !open && setShareAccessory(null)}
          availableCharacteristics={shareAccessory.accessory.services?.flatMap(s => s.characteristics?.map(c => c.characteristicType) || []) || []}
          developerMode={developerMode}
        />
      )}

      {/* Share Dialog for Service Group (Accessory Group) */}
      {shareServiceGroup && (
        <ShareDialog
          entityType="accessory_group"
          entityId={shareServiceGroup.group.id}
          entityName={shareServiceGroup.group.name}
          homeId={shareServiceGroup.homeId}
          open={!!shareServiceGroup}
          onOpenChange={(open) => !open && setShareServiceGroup(null)}
          availableCharacteristics={
            accessories
              .filter(a => shareServiceGroup.group.accessoryIds.includes(a.id))
              .flatMap(a => a.services?.flatMap(s => s.characteristics?.map(c => c.characteristicType) || []) || [])
          }
          developerMode={developerMode}
        />
      )}

      {/* Remove Unavailable Items Confirmation */}
      <AlertDialog open={removeStaleDialogOpen} onOpenChange={setRemoveStaleDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Remove {staleLabel}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {staleItemCount === 1
                ? 'It comes back by itself when its relay reconnects. Removing it is permanent.'
                : 'They come back by themselves when their relay reconnects. Removing them is permanent.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={removeStaleItems}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
