import { useMemo, useCallback } from 'react';
import { useQuery, useMutation, useApolloClient } from '@apollo/client/react';
import { GET_STORED_ENTITY_LAYOUT } from '@/lib/graphql/queries';
import { UPDATE_STORED_ENTITY_LAYOUT } from '@/lib/graphql/mutations';
import type {
  GetStoredEntityLayoutResponse,
  UpdateStoredEntityLayoutResponse,
  BackgroundSettings,
} from '@/lib/graphql/types';
import type { SummarySectionId, HomeActionId, HomeActionExclusions } from '@/lib/summary-sections';
import type { StoredSceneStyles } from '@/lib/scene-style';
import type { WidgetSizeMap } from '@/lib/widget-sizes';

/**
 * Hook to get and update entity layout configuration.
 *
 * @param entityType - Type of entity ('home', 'room', 'collection', 'collection_group')
 * @param entityId - ID of the entity
 * @returns Layout data and setter function
 */
export function useEntityLayout<T extends object>(
  entityType: string,
  entityId: string | null | undefined
) {
  const client = useApolloClient();

  const { data, loading, refetch } = useQuery<GetStoredEntityLayoutResponse>(
    GET_STORED_ENTITY_LAYOUT,
    {
      variables: { entityType, entityId },
      skip: !entityId,
      fetchPolicy: 'cache-first', // Use cache to prevent repeated network calls
      nextFetchPolicy: 'cache-first',
    }
  );

  const [updateLayoutMutation] = useMutation<UpdateStoredEntityLayoutResponse>(
    UPDATE_STORED_ENTITY_LAYOUT
  );

  // Helper to update cache for a specific entity
  const updateCache = useCallback((targetEntityType: string, targetEntityId: string, newLayoutJson: string) => {
    // Read existing cache data to preserve fields like id, parentId, dataJson
    let existingData: any = null;
    try {
      existingData = client.readQuery({
        query: GET_STORED_ENTITY_LAYOUT,
        variables: { entityType: targetEntityType, entityId: targetEntityId },
      });
    } catch {
      // No existing data in cache
    }

    client.writeQuery({
      query: GET_STORED_ENTITY_LAYOUT,
      variables: { entityType: targetEntityType, entityId: targetEntityId },
      data: {
        storedEntityLayout: {
          __typename: 'StoredEntityLayout',
          id: existingData?.storedEntityLayout?.id || `temp-${targetEntityType}-${targetEntityId}`,
          entityType: targetEntityType,
          entityId: targetEntityId,
          parentId: existingData?.storedEntityLayout?.parentId || null,
          dataJson: existingData?.storedEntityLayout?.dataJson || null,
          layoutJson: newLayoutJson,
          updatedAt: new Date().toISOString(),
        }
      }
    });
  }, [client]);

  // Use the raw JSON string as dependency to ensure re-parsing when it changes
  const layoutJson = data?.storedEntityLayout?.layoutJson;

  const layout = useMemo((): T | null => {
    if (!layoutJson) return null;
    try {
      return JSON.parse(layoutJson) as T;
    } catch {
      return null;
    }
  }, [layoutJson]);

  const setLayout = useCallback(async (newLayout: T) => {
    if (!entityId) return;
    const newLayoutJson = JSON.stringify(newLayout);
    // Update cache first for instant UI update (optimistic)
    updateCache(entityType, entityId, newLayoutJson);
    // Then persist to server
    await updateLayoutMutation({
      variables: {
        entityType,
        entityId,
        layoutJson: newLayoutJson
      }
    });
  }, [entityType, entityId, updateLayoutMutation, updateCache]);

  const updateLayout = useCallback(async (updater: (prev: T | null) => T) => {
    if (!entityId) return;
    const newLayout = updater(layout);
    await setLayout(newLayout);
  }, [entityId, layout, setLayout]);

  // Save layout for a specific entity (useful when the ID might differ from the hook's entityId)
  const saveLayoutForEntity = useCallback(async (targetEntityId: string, newLayout: T) => {
    const newLayoutJson = JSON.stringify(newLayout);
    // Update cache first for instant UI update (optimistic)
    updateCache(entityType, targetEntityId, newLayoutJson);
    // Then persist to server
    await updateLayoutMutation({
      variables: {
        entityType,
        entityId: targetEntityId,
        layoutJson: newLayoutJson
      }
    });
  }, [entityType, updateLayoutMutation, updateCache]);

  return {
    layout,
    layoutJson, // Raw JSON string for dependency tracking
    loading,
    setLayout,
    updateLayout,
    saveLayoutForEntity,
    refetch,
  };
}

// Shared layout data type with background support
export interface HomeLayoutData {
  roomOrder?: string[];
  /**
   * Arrangement of the Scenes section's cards, as prefixed keys
   * (`action:lights`, `scene:<uuid>`). See lib/home-cards.ts — the two kinds
   * share no id space, and a key that no longer resolves is skipped rather
   * than pruned, because a shortcut comes and goes with the home's contents.
   */
  sceneCardOrder?: string[];
  /** Display placement only; absent infers from scene targets, null means whole home. */
  sceneRooms?: Record<string, string | null>;
  /** Mixed device/scene order for the Whole home shelf and ungrouped view. */
  dashboardItemOrder?: Record<string, string[]>;
  /**
   * Icon and colour per Apple Home scene, by scene id. Homecast's own — Apple
   * Home stores neither. Absent means the default the scene's contents
   * suggest. See lib/scene-style.ts.
   */
  sceneStyles?: StoredSceneStyles;
  /**
   * Accessories left out of a Homecast scene, per scene id. Absent means the
   * scene covers everything of its kind. See lib/summary-sections.ts.
   */
  actionExclusions?: HomeActionExclusions;
  /** The one-time card introducing Homecast scenes has been dismissed. */
  scenesIntroDismissed?: boolean;
  /**
   * Arrangement of the Automations section's cards, as prefixed keys
   * (`hk:<uuid>`, `hc:<id>`). See lib/automation-cards.ts — HomeKit's engine
   * and Homecast's share no id space, and a key that no longer resolves is
   * skipped rather than pruned, because the Homecast half is only fetched once
   * the section is open.
   */
  automationCardOrder?: string[];
  /**
   * How big each widget is drawn, keyed by the same ids `itemOrder` uses
   * (accessory id, `group-<id>`). Absent means Regular, so this needed no
   * migration and a home that has never used it carries no map at all.
   * See lib/widget-sizes.ts — per home rather than per room context, because
   * how big a camera is worth showing is a fact about the camera.
   */
  widgetSizes?: WidgetSizeMap;
  visibility?: {
    /**
     * The single pre-split hidden-rooms list. Still written, as the
     * intersection of the two below, for bundled web builds that predate the
     * split; still the fallback when neither per-surface key exists, which is
     * what makes the split need no migration. See lib/room-visibility.ts.
     */
    hiddenRooms?: string[];
    /** Rooms hidden from the home view. Absent = inherit `hiddenRooms`. */
    hiddenRoomsHome?: string[];
    /** Rooms hidden from the left menu. Absent = inherit `hiddenRooms`. */
    hiddenRoomsMenu?: string[];
    /** Summary-row pills turned off for this home. Absent = all shown. */
    hiddenSummarySections?: SummarySectionId[];
    /** Individual Actions turned off for this home. Absent = all shown. */
    hiddenActions?: HomeActionId[];
    /** Individual Apple Home scenes turned off for this home, by scene id. */
    hiddenScenes?: string[];
    /** Individual automations turned off for this home, by prefixed key. */
    hiddenAutomations?: string[];
  };
  background?: BackgroundSettings;
}

export interface RoomLayoutData {
  itemOrder?: string[];
  visibility?: {
    hiddenGroups?: string[];
    /**
     * The single pre-split hidden-accessories list. Still written, as the
     * intersection of the two below, for bundled web builds that predate the
     * split; still the fallback when neither per-surface key exists, which is
     * what makes the split need no migration. See lib/accessory-visibility.ts.
     */
    hiddenAccessories?: string[];
    /** Accessories hidden from the home view. Absent = inherit `hiddenAccessories`. */
    hiddenAccessoriesHome?: string[];
    /** Accessories hidden from this room's own view. Absent = inherit `hiddenAccessories`. */
    hiddenAccessoriesRoom?: string[];
  };
  expandedGroups?: string[];
  background?: BackgroundSettings;
}

export interface CollectionLayoutData {
  compactMode?: boolean;
  iconStyle?: string;
  background?: BackgroundSettings;
}

export interface CollectionGroupLayoutData {
  background?: BackgroundSettings;
  iconStyle?: string;
}

/**
 * Hook for home layout with typed interface.
 */
export function useHomeLayout(homeId: string | null | undefined) {
  return useEntityLayout<HomeLayoutData>('home', homeId);
}

/**
 * Hook for room layout with typed interface.
 */
export function useRoomLayout(roomId: string | null | undefined) {
  return useEntityLayout<RoomLayoutData>('room', roomId);
}

/**
 * Hook for collection layout with typed interface.
 */
export function useCollectionLayout(collectionId: string | null | undefined) {
  return useEntityLayout<CollectionLayoutData>('collection', collectionId);
}

/**
 * Hook for collection group layout with typed interface.
 */
export function useCollectionGroupLayout(groupId: string | null | undefined) {
  return useEntityLayout<CollectionGroupLayoutData>('collection_group', groupId);
}

export interface RoomGroupLayoutData {
  roomOrder?: string[];
  background?: BackgroundSettings;
}

/**
 * Hook for room group layout with typed interface.
 */
export function useRoomGroupLayout(groupId: string | null | undefined) {
  return useEntityLayout<RoomGroupLayoutData>('room_group', groupId);
}
