import React, { useState, useEffect, useMemo } from 'react';
import { useQuery } from '@apollo/client/react';
import { GET_COLLECTIONS } from '@/lib/graphql/queries';
import { cn } from '@/lib/utils';
import type { GetCollectionsResponse, Collection } from '@/lib/graphql/types';
import { parseCollectionPayload } from '@/lib/graphql/types';
import { collectionCountLabel } from '@/lib/collection-items';
import { CreateCollectionDialog } from './CreateCollectionDialog';
import { Button } from '@/components/ui/button';
import { Plus, Folder, Loader2 } from 'lucide-react';
import { RowEditActions } from '@/components/shared/EditActions';
import type { PinnedTab } from '@/lib/pinned-tabs';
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
  onSelect: () => void;
  /** Present when this collection may be pinned (phone, in Edit). */
  pinTab?: PinnedTab;
  isDarkBackground?: boolean;
  dragDisabled?: boolean;
  editMode?: boolean;
  hideAccessoryCounts?: boolean;
}

const SortableCollectionItem: React.FC<SortableCollectionItemProps> = ({
  collection,
  isSelected,
  onSelect,
  pinTab,
  isDarkBackground,
  dragDisabled,
  editMode,
  hideAccessoryCounts,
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

  const items = parseCollectionPayload(collection.payload).items;
  const roomsOnly = items.length > 0 && items.every(item => !!item.room_id);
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
            ? `text-white ${isSelected ? 'bg-white/20' : 'hover:bg-white/10'}`
            : `${isSelected ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`
        }`}
      >
        <Folder className="h-4 w-4" />
        <span className="flex-1 truncate font-semibold">{collection.name}</span>
        {/* "3 rooms" for a collection of rooms, else how many things it holds.
            "3 rooms" says what the collection is, not how big it is, so it
            shows whether or not counts do (they are off, and no longer a
            setting); a plain number follows the counts. */}
        {!editMode && (!hideAccessoryCounts || roomsOnly) && (
          <span data-testid="collection-count" className={`text-xs ${
            isDarkBackground
              ? 'text-white/70'
              : isSelected ? 'text-primary-foreground/70' : 'text-muted-foreground'
          }`}>
            {collectionCountLabel(items)}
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

  // No right-click menu. Everything it held — Share, Add Rooms & Accessories,
  // Rename, Delete, Background — is about the collection, and is in ⋯ once you
  // open it: the left menu is for getting around.
  return buttonContent;
};

interface CollectionListProps {
  selectedId?: string | null;
  onSelect: (collection: Collection | null) => void;
  /** A collection was just made here (after it has been selected). */
  onCreated?: (collection: Collection) => void;
  onLoadFromUrl?: (collection: Collection) => void;
  /** Called with refetch function on mount */
  onRefetchReady?: (refetch: () => Promise<void>) => void;
  /** Called when loading state changes */
  onLoadingChange?: (loading: boolean) => void;
  /** Whether to hide accessory counts */
  hideAccessoryCounts?: boolean;
  /** Callback when collections are reordered */
  onReorder?: (collectionIds: string[]) => void;
  /** Whether the background is dark (for light text mode) */
  isDarkBackground?: boolean;
  /** Whether drag-and-drop reordering is disabled */
  dragDisabled?: boolean;
  /** Use touch-friendly sensors (long-press to drag) */
  touchMode?: boolean;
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

export function CollectionList({ selectedId, onSelect, onCreated, onLoadFromUrl, onRefetchReady, onLoadingChange, hideAccessoryCounts, onReorder, isDarkBackground, dragDisabled, touchMode, editMode, pinTabFor, showWhenEmpty }: CollectionListProps) {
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
          {editMode ? null : (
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
                      onSelect={() => onSelect(collection)}
                      pinTab={pinTabFor?.(collection)}
                      isDarkBackground={isDarkBackground}
                      dragDisabled={dragDisabled}
                      editMode={editMode}
                      hideAccessoryCounts={hideAccessoryCounts}
                    />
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
          onCreated?.(collection);
        }}
      />
    </>
  );
}

export { type Collection };
