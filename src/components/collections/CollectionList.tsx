import React, { useState, useEffect, useMemo } from 'react';
import { useQuery } from '@apollo/client/react';
import { GET_COLLECTIONS } from '@/lib/graphql/queries';
import { cn } from '@/lib/utils';
import type { GetCollectionsResponse, Collection, CollectionGroup } from '@/lib/graphql/types';
import { parseCollectionPayload } from '@/lib/graphql/types';
import { CreateCollectionDialog } from './CreateCollectionDialog';
import { Button } from '@/components/ui/button';
import { Plus, Folder, Loader2, Layers, Pencil, Trash2, FolderPlus, Share2, ImageIcon } from 'lucide-react';
import { RowEditActions } from '@/components/shared/EditActions';
import { PinTabMenuItem } from '@/components/shared/PinTabMenuItem';
import type { PinnedTab } from '@/lib/pinned-tabs';
import { AnimatedCollapse } from '@/components/ui/animated-collapse';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  ContextMenuSeparator,
} from '@/components/ui/context-menu';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  DragEndEvent,
  DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useLayoutEdit } from '@/contexts/LayoutEditContext';
import { LIFT_DELAY_IDLE, LIFT_DELAY_EDITING } from '@/lib/long-press';

interface SortableCollectionItemProps {
  collection: Collection;
  isSelected: boolean;
  hasSelectedChild?: boolean;
  onSelect: () => void;
  onShare?: () => void;
  onSelectAccessories?: () => void;
  onCreateGroup?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  onBackgroundSettings?: () => void;
  /** Present when this collection may be pinned; the menu item handles the rest. */
  pinTab?: PinnedTab;
  isDarkBackground?: boolean;
  dragDisabled?: boolean;
  disableContextMenu?: boolean;
  editMode?: boolean;
  hideAccessoryCounts?: boolean;
  children?: React.ReactNode;
}

const SortableCollectionItem: React.FC<SortableCollectionItemProps> = ({
  collection,
  isSelected,
  hasSelectedChild,
  onSelect,
  onShare,
  onSelectAccessories,
  onCreateGroup,
  onRename,
  onDelete,
  onBackgroundSettings,
  pinTab,
  isDarkBackground,
  dragDisabled,
  disableContextMenu,
  editMode,
  hideAccessoryCounts,
  children,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: collection.id, disabled: dragDisabled });

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const collectionWiggleOffset = editMode ? { '--wiggle-offset': `${(collection.id.charCodeAt(0) % 5) * 0.05}deg` } as React.CSSProperties : undefined;

  const buttonContent = (
    <div ref={setNodeRef} style={style} className="relative cursor-pointer" onClick={onSelect}>
      <div className={editMode ? 'wiggle' : ''} style={collectionWiggleOffset}>
      <button
        {...attributes}
        {...listeners}
        onClick={(e) => { e.stopPropagation(); onSelect(); }}
        className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${isDragging ? 'cursor-grabbing' : ''} ${editMode && pinTab ? 'pr-8' : ''} ${
          isDarkBackground
            ? `text-white ${hasSelectedChild ? 'bg-white/10' : isSelected ? 'bg-white/20' : 'hover:bg-white/10'}`
            : `${hasSelectedChild ? 'bg-muted' : isSelected ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`
        }`}
      >
        <Folder className="h-4 w-4" />
        <span className="flex-1 truncate font-semibold">{collection.name}</span>
        {!editMode && !hideAccessoryCounts && (
          <span className={`text-xs ${
            isDarkBackground
              ? 'text-white/70'
              : isSelected && !hasSelectedChild ? 'text-primary-foreground/70' : 'text-muted-foreground'
          }`}>
            {parseCollectionPayload(collection.payload).items.length}
          </span>
        )}
      </button>
      </div>
      {/* A collection isn't hideable, so pin is the only action it offers. */}
      {/* Only the light branch fills with `bg-primary` — on a dark background a
          selected collection is `bg-white/20`, which the badge still reads on. */}
      <RowEditActions
        visible={!!(editMode && pinTab)}
        action={null}
        tab={pinTab}
      />
    </div>
  );

  if (disableContextMenu) return (
    <div>
      {buttonContent}
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
      <div onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );

  return (
    <div>
      <ContextMenu>
        <ContextMenuTrigger asChild>
          {buttonContent}
        </ContextMenuTrigger>
        <ContextMenuContent>
          <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
            {collection.name}
          </div>
          {onShare && (
            <ContextMenuItem onClick={onShare}>
              <Share2 className="h-4 w-4 mr-2" />
              Share Collection
            </ContextMenuItem>
          )}
          {pinTab && <PinTabMenuItem tab={pinTab} />}
          {onSelectAccessories && (
            <ContextMenuItem onClick={onSelectAccessories}>
              <Plus className="h-4 w-4 mr-2" />
              Select Accessories
            </ContextMenuItem>
          )}
          {onCreateGroup && (
            <ContextMenuItem onClick={onCreateGroup}>
              <FolderPlus className="h-4 w-4 mr-2" />
              Create Group
            </ContextMenuItem>
          )}
          {onRename && (
            <ContextMenuItem onClick={onRename}>
              <Pencil className="h-4 w-4 mr-2" />
              Rename Collection
            </ContextMenuItem>
          )}
          {onDelete && (
            <ContextMenuItem onClick={onDelete} className="text-destructive focus:text-destructive">
              <Trash2 className="h-4 w-4 mr-2" />
              Delete Collection
            </ContextMenuItem>
          )}
          {onBackgroundSettings && (
            <ContextMenuItem onClick={onBackgroundSettings}>
              <ImageIcon className="h-4 w-4 mr-2" />
              Set Collection Background
            </ContextMenuItem>
          )}
        </ContextMenuContent>
      </ContextMenu>
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
      <div onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
};

interface CollectionListProps {
  selectedId?: string | null;
  onSelect: (collection: Collection | null) => void;
  onLoadFromUrl?: (collection: Collection) => void;
  /** Called with refetch function on mount */
  onRefetchReady?: (refetch: () => Promise<void>) => void;
  /** Called when loading state changes */
  onLoadingChange?: (loading: boolean) => void;
  /** Groups to display under the selected collection */
  groups?: CollectionGroup[];
  /** Currently selected group ID */
  selectedGroupId?: string | null;
  /** Callback when a group is selected */
  onGroupSelect?: (groupId: string) => void;
  /** Map of group ID to item count */
  groupItemCounts?: Record<string, number>;
  /** Whether to hide accessory counts */
  hideAccessoryCounts?: boolean;
  /** Content to render for groups (for drag-and-drop support) */
  groupsContent?: React.ReactNode;
  /** Whether the groups section is expanded (for toggle support) */
  groupsExpanded?: boolean;
  /** Callback when share is requested for a collection */
  onShare?: (collection: Collection) => void;
  /** Callback when select accessories is requested for a collection */
  onSelectAccessories?: (collection: Collection) => void;
  /** Callback when rename is requested for a collection */
  onRename?: (collection: Collection) => void;
  /** Callback when delete is requested for a collection */
  onDelete?: (collection: Collection) => void;
  /** Callback when collections are reordered */
  onReorder?: (collectionIds: string[]) => void;
  /** Callback when create group is requested */
  onCreateGroup?: () => void;
  /** Callback when background settings is requested for a collection */
  onBackgroundSettings?: (collection: Collection) => void;
  /** Whether the background is dark (for light text mode) */
  isDarkBackground?: boolean;
  /** Whether drag-and-drop reordering is disabled */
  dragDisabled?: boolean;
  /** Use touch-friendly sensors (long-press to drag) */
  touchMode?: boolean;
  /** Disable context menus on items (for iOS edit mode) */
  disableContextMenu?: boolean;
  /** Whether edit mode is active (enables wiggle animation) */
  editMode?: boolean;
  /** Builds the pin descriptor for a collection; omit to hide the pin item. */
  pinTabFor?: (collection: Collection) => PinnedTab;
  /**
   * Draw the heading even with nothing under it. Off by default: an account
   * with no collections gets no "Collections" heading at all, and makes its
   * first one from Create in the top-right menu. The tour turns this on so the
   * step that points here has something to point at.
   */
  showWhenEmpty?: boolean;
}

export function CollectionList({ selectedId, onSelect, onLoadFromUrl, onRefetchReady, onLoadingChange, groups, selectedGroupId, onGroupSelect, groupItemCounts, hideAccessoryCounts, groupsContent, groupsExpanded = true, onShare, onSelectAccessories, onRename, onDelete, onReorder, onCreateGroup, onBackgroundSettings, isDarkBackground, dragDisabled, touchMode, disableContextMenu, editMode, pinTabFor, showWhenEmpty }: CollectionListProps) {
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [loadedFromUrl, setLoadedFromUrl] = useState(false);
  const [isRefetching, setIsRefetching] = useState(false);
  const [localOrder, setLocalOrder] = useState<string[] | null>(null);
  const [draggingCollectionId, setDraggingCollectionId] = useState<string | null>(null);

  const { editMode: liftEditMode, beginLift, endLift } = useLayoutEdit();

  const pointerSensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );
  // TouchSensor, not a PointerSensor with a delay: iOS Safari can fire
  // pointercancel before the delay elapses, and native touch events do not
  // race that way. Every other grid in the app already does it this way.
  //
  // The delay is longer before Edit Layout is running than after, because that
  // first hold enters a mode — see lib/long-press.ts.
  const touchSensors = useSensors(
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: liftEditMode ? LIFT_DELAY_EDITING : LIFT_DELAY_IDLE,
        tolerance: 5,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );
  const disabledSensors = useSensors();
  const sensors = touchMode ? touchSensors : pointerSensors;

  const { data, loading, refetch } = useQuery<GetCollectionsResponse>(GET_COLLECTIONS, {
    fetchPolicy: 'cache-and-network',
  });

  // Expose refetch function to parent
  useEffect(() => {
    if (onRefetchReady) {
      onRefetchReady(async () => {
        setIsRefetching(true);
        try {
          await refetch();
        } finally {
          setIsRefetching(false);
        }
      });
    }
  }, [onRefetchReady, refetch]);

  // Notify parent of loading state changes
  useEffect(() => {
    onLoadingChange?.(loading || isRefetching);
  }, [loading, isRefetching, onLoadingChange]);

  const serverCollections = data?.collections ?? [];

  // Sort collections by local order if available
  const collections = useMemo(() => {
    if (!localOrder) return serverCollections;
    const orderMap = new Map(localOrder.map((id, index) => [id, index]));
    return [...serverCollections].sort((a, b) => {
      const aIndex = orderMap.get(a.id) ?? Infinity;
      const bIndex = orderMap.get(b.id) ?? Infinity;
      return aIndex - bIndex;
    });
  }, [serverCollections, localOrder]);

  // When collections load and we have a selectedId from URL, notify parent with full collection object
  // Uses onLoadFromUrl to avoid triggering URL updates (since URL is already set)
  useEffect(() => {
    if (selectedId && collections.length > 0 && !loadedFromUrl) {
      const collection = collections.find(c => c.id === selectedId);
      if (collection) {
        setLoadedFromUrl(true);
        // Use onLoadFromUrl if provided, otherwise fall back to onSelect
        if (onLoadFromUrl) {
          onLoadFromUrl(collection);
        } else {
          onSelect(collection);
        }
      }
    }
  }, [selectedId, collections, loadedFromUrl, onLoadFromUrl, onSelect]);

  // Reset loadedFromUrl when selectedId is cleared
  useEffect(() => {
    if (!selectedId) {
      setLoadedFromUrl(false);
    }
  }, [selectedId]);

  const hasGroups = groups && groups.length > 0;

  const handleDragStart = (event: DragStartEvent) => {
    setDraggingCollectionId(event.active.id as string);
    beginLift?.();
  };

  const handleDragCancel = () => {
    setDraggingCollectionId(null);
    endLift?.();
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setDraggingCollectionId(null);
    endLift?.();
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = collections.findIndex(c => c.id === active.id);
    const newIndex = collections.findIndex(c => c.id === over.id);

    if (oldIndex === -1 || newIndex === -1) return;

    const newOrder = [...collections];
    const [removed] = newOrder.splice(oldIndex, 1);
    newOrder.splice(newIndex, 0, removed);

    const newOrderIds = newOrder.map(c => c.id);
    setLocalOrder(newOrderIds);
    onReorder?.(newOrderIds);
  };

  // Nothing to list, so nothing to head. Five of the accounts measured on
  // 2026-12-01 had ever made a collection; every one of the others carried an
  // empty heading and a "+" in its left menu. The dialog below stays mounted
  // either way, so creating the first one still lands here.
  const hideSection = collections.length === 0 && !showWhenEmpty;

  return (
    <>
      {!hideSection && (
      <div className="mb-6" data-testid="collections-section">
        <div className="flex items-center justify-between mb-3">
          <h3 className={cn("text-xs font-semibold", isDarkBackground ? "text-white/70" : "text-muted-foreground")}>
            Collections
          </h3>
          {/* Creating is not arranging. While Edit Layout is running the "+"
              would add a collection to the very list you are rearranging, so it
              steps out of the way until you are done. */}
          {editMode ? null : selectedId && onCreateGroup ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn("h-5 w-5", isDarkBackground && "!bg-transparent text-white hover:!bg-white/10 hover:text-white")}
                >
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setCreateDialogOpen(true)}>
                  <FolderPlus className="h-4 w-4 mr-2" />
                  Create Collection
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <div className="px-2 py-1.5 text-xs font-medium text-muted-foreground">
                  {collections.find(c => c.id === selectedId)?.name || 'Collection'}
                </div>
                <DropdownMenuItem onClick={onCreateGroup}>
                  <Layers className="h-4 w-4 mr-2" />
                  Create Group
                </DropdownMenuItem>
                {onSelectAccessories && (
                  <DropdownMenuItem onClick={() => {
                    const collection = collections.find(c => c.id === selectedId);
                    if (collection) onSelectAccessories(collection);
                  }}>
                    <Plus className="h-4 w-4 mr-2" />
                    Select Accessories
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              className={cn("h-5 w-5", isDarkBackground && "!bg-transparent text-white hover:!bg-white/10 hover:text-white")}
              onClick={() => setCreateDialogOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>

        {loading && collections.length === 0 ? (
          <div className="flex items-center justify-center py-4">
            <Loader2 className="h-4 w-4 animate-spin" />
          </div>
        ) : collections.length === 0 ? (
          <p className={cn("text-xs px-3", isDarkBackground ? "text-white/50" : "text-muted-foreground")}>No collections</p>
        ) : (
          <DndContext
            sensors={dragDisabled ? disabledSensors : sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDragCancel={handleDragCancel}
          >
            <SortableContext
              items={collections.map(c => c.id)}
              strategy={verticalListSortingStrategy}
            >
              <div className="space-y-1">
                {collections.map((collection) => (
                    <SortableCollectionItem
                      key={collection.id}
                      collection={collection}
                      isSelected={selectedId === collection.id}
                      hasSelectedChild={selectedId === collection.id && selectedGroupId !== null}
                      onSelect={() => onSelect(collection)}
                      onShare={onShare ? () => onShare(collection) : undefined}
                      onSelectAccessories={onSelectAccessories ? () => onSelectAccessories(collection) : undefined}
                      onCreateGroup={onCreateGroup}
                      onRename={onRename ? () => onRename(collection) : undefined}
                      onDelete={onDelete ? () => onDelete(collection) : undefined}
                      onBackgroundSettings={onBackgroundSettings ? () => onBackgroundSettings(collection) : undefined}
                      pinTab={pinTabFor?.(collection)}
                      isDarkBackground={isDarkBackground}
                      dragDisabled={dragDisabled}
                      disableContextMenu={disableContextMenu}
                      editMode={editMode}
                      hideAccessoryCounts={hideAccessoryCounts}
                    >
                    {/* Groups nested under selected collection */}
                    <AnimatedCollapse open={selectedId === collection.id && hasGroups && groupsExpanded}>
                      <div className="ml-2 space-y-1 pt-1">
                        {groupsContent || (groups || []).map((group) => (
                          <button
                            key={group.id}
                            onClick={(e) => { e.stopPropagation(); onGroupSelect?.(group.id); }}
                            className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                              isDarkBackground
                                ? `text-white ${selectedGroupId === group.id ? 'bg-white/20' : 'hover:bg-white/10'}`
                                : `${selectedGroupId === group.id ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`
                            }`}
                          >
                            <Layers className="h-4 w-4" />
                            <span className="flex-1 truncate">{group.name}</span>
                            {!hideAccessoryCounts && (
                              <span className={`text-xs ${
                                isDarkBackground
                                  ? 'text-white/70'
                                  : selectedGroupId === group.id ? 'text-primary-foreground/70' : 'text-muted-foreground'
                              }`}>
                                {groupItemCounts?.[group.id] || 0}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    </AnimatedCollapse>
                    </SortableCollectionItem>
                ))}
              </div>
            </SortableContext>
          </DndContext>
        )}
      </div>
      )}

      <CreateCollectionDialog
        open={createDialogOpen}
        onOpenChange={setCreateDialogOpen}
        onCreated={(collection) => {
          refetch();
          onSelect(collection);
        }}
      />
    </>
  );
}

export { type Collection };
