import { toast } from 'sonner';
import { reserveTile } from '@/lib/apple-home/tile-retry';
import { APPLE_HOME_UPDATE_EVENT } from '@/server/websocket';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from '@apollo/client/react';
import type { VirtualAccessoryDefinition } from '@/automation/types/automation';
import { listChanged, listVersion, readAppleHome, readTile, shouldAnnounce, type AppleHomeWire } from '@/lib/apple-home/info';
import { canShowInAppleHome } from '@/lib/apple-home/things';
import type { AppleHomeInfo, TileDefinition } from '@/lib/apple-home/types';
import type { TileDraft } from '@/lib/apple-home/tiles';
import {
  BEGIN_APPLE_HOME, DELETE_TILE, REMOVE_APPLE_HOME, SAVE_TILE, SAVE_VIRTUAL_ACCESSORY,
} from '@/lib/graphql/mutations';
import { GET_APPLE_HOME, TILES, VIRTUAL_ACCESSORIES } from '@/lib/graphql/queries';
import { HomeKit, isLocalCapable, isRelayCapable } from '@/native/homekit-bridge';
import { invalidateHomeKitCache } from '@/hooks/useHomeKitData';
import { invalidateCommunityAccessories } from '@/server/connection';

/** While a home is being added, or its hub is awaited, the page keeps up closely. */
const WATCHING_MS = 3_000;
const RESTING_MS = 20_000;

async function refreshAfterWrite(refetch: () => Promise<unknown>): Promise<boolean> {
  try {
    const result = await refetch();
    if (result && typeof result === 'object' && 'error' in result && result.error) throw result.error;
    return true;
  } catch {
    toast.info('Change saved. Refresh to see the latest tiles.');
    return false;
  }
}

/** Keep the same create ID until its outcome is known. Never retry a write just
 * because the subsequent read failed. Analytics and dashboard use this path. */
export function useTileWriter(homeId: string | undefined, refetch: () => Promise<unknown>) {
  const [saveTile, state] = useMutation(SAVE_TILE);
  const creates = useRef(new Map<string, string>());
  const pending = useRef(false);
  const writeTile = useCallback(async (tile: TileDraft): Promise<string | null> => {
    if (!homeId) return 'No home.';
    if (pending.current) return 'Still saving the previous change.';
    const { updatedAt, ...definition } = tile;
    const data = JSON.stringify(definition);
    const key = JSON.stringify([homeId, data]);
    pending.current = true;
    try {
      const retry = tile.id ? undefined : await reserveTile(homeId, data, creates.current.get(key));
      const tileId = tile.id ?? retry?.id;
      if (retry) creates.current.set(key, retry.id);
      await saveTile({ variables: {
        homeId, tileId, data, expectedUpdatedAt: tile.id ? updatedAt : 'new',
      } });
      retry?.confirm();
      creates.current.delete(key);
      await refreshAfterWrite(refetch);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : 'Could not save it.';
    } finally {
      pending.current = false;
    }
  }, [homeId, saveTile, refetch]);
  return { writeTile, loading: !!state?.loading };
}

interface StoredRow { entityId: string; dataJson: string; updatedAt?: string }

/** The room and the name of each stored thing, as one comparable line. */
function whereAndWhat(rows: StoredRow[] | undefined): string {
  return JSON.stringify((rows ?? []).map((row) => {
    try {
      const definition = JSON.parse(row.dataJson) as { name?: unknown; roomId?: unknown };
      return [row.entityId, definition.name ?? null, definition.roomId ?? null];
    } catch {
      return [row.entityId];
    }
  }));
}

/**
 * A home's Apple Home connection.
 *
 * Not offered (an older server, the feature off, a home the person cannot
 * reach) reads as `available: false`, and callers render nothing.
 */
export function useAppleHome(homeId: string | undefined, options: { skip?: boolean } = {}) {
  const skip = options.skip || !homeId;
  const { data, refetch, startPolling, stopPolling, loading } = useQuery<{ appleHome: AppleHomeWire | null }>(GET_APPLE_HOME, {
    variables: { homeId },
    skip,
    fetchPolicy: 'cache-and-network',
    // An older server does not know the field. That is not an error to show.
    errorPolicy: 'ignore',
  });
  const [beginMutation, { loading: beginning }] = useMutation<{ beginAppleHome: AppleHomeWire }>(BEGIN_APPLE_HOME);
  const [removeMutation, { loading: removing }] = useMutation(REMOVE_APPLE_HOME);

  const info: AppleHomeInfo = useMemo(() => readAppleHome(data?.appleHome), [data]);

  // Told at once when the relay reports a change, so "connected" does not
  // wait for the next poll. The polling stays: a page that missed the message
  // (a socket that was reconnecting) must still catch up.
  useEffect(() => {
    if (skip) return undefined;
    const again = () => { void refetch(); };
    window.addEventListener(APPLE_HOME_UPDATE_EVENT, again);
    return () => window.removeEventListener(APPLE_HOME_UPDATE_EVENT, again);
  }, [skip, refetch]);

  const watching = info.state === 'adding' || info.state === 'waiting_for_hub';
  useEffect(() => {
    if (skip || !info.available) return undefined;
    startPolling(watching ? WATCHING_MS : RESTING_MS);
    return () => stopPolling();
  }, [skip, info.available, watching, startPolling, stopPolling]);

  /** Start adding the home, or carry on. Resolves with why not, or null. */
  const begin = useCallback(async (): Promise<string | null> => {
    if (!homeId) return 'No home.';
    try {
      await beginMutation({ variables: { homeId } });
      await refetch();
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : 'Could not start.';
    }
  }, [homeId, beginMutation, refetch]);

  const remove = useCallback(async (): Promise<string | null> => {
    if (!homeId) return 'No home.';
    try {
      await removeMutation({ variables: { homeId } });
      await refetch();
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : 'Could not remove it.';
    }
  }, [homeId, removeMutation, refetch]);

  return { info, begin, remove, refetch, loading: loading && !data, busy: beginning || removing };
}

/**
 * Homecast's own things in a home, and the switch on each that shows it in
 * Apple Home. The switch is part of the thing's own definition, so flipping
 * it saves the thing: there is no separate list to keep in step.
 */
export function useAppleHomeThings(homeId: string | undefined, options: { skip?: boolean } = {}) {
  const skip = options.skip || !homeId;
  const accessoriesQuery = useQuery<{ virtualAccessories: StoredRow[] }>(VIRTUAL_ACCESSORIES, {
    variables: { homeId }, skip, fetchPolicy: 'cache-and-network', errorPolicy: 'ignore',
  });
  const tilesQuery = useQuery<{ tiles: StoredRow[] }>(TILES, {
    variables: { homeId }, skip, fetchPolicy: 'cache-and-network', errorPolicy: 'ignore',
  });
  const [saveAccessory] = useMutation(SAVE_VIRTUAL_ACCESSORY);
  const { writeTile } = useTileWriter(homeId, tilesQuery.refetch);
  const [deleteTileMutation] = useMutation(DELETE_TILE);

  // The server follows Apple Home: a thing moved or renamed in the Home app is
  // moved or renamed here, and the server says only that something changed.
  // So both lists are read again, and where a virtual accessory's room or name
  // is no longer what it was, the home's accessories are too, because that is
  // where the dashboard takes a virtual accessory's room and name from. Not
  // every time: the same message says the hub came or went, which is often.
  const refetchAccessories = accessoriesQuery.refetch;
  const refetchTiles = tilesQuery.refetch;
  // Where each virtual accessory is and what it is called, as last read.
  const placed = useRef<string | null>(null);
  placed.current = accessoriesQuery.data ? whereAndWhat(accessoriesQuery.data.virtualAccessories) : placed.current;
  useEffect(() => {
    if (skip) return undefined;
    const again = () => {
      const before = placed.current;
      void refetchTiles().catch(() => undefined);
      void refetchAccessories().then((answer) => {
        if (!answer.data) return;
        if (before !== null && before !== whereAndWhat(answer.data.virtualAccessories)) {
          invalidateCommunityAccessories();
          invalidateHomeKitCache('accessories', { prefix: true });
        }
      }).catch(() => undefined);
    };
    window.addEventListener(APPLE_HOME_UPDATE_EVENT, again);
    return () => window.removeEventListener(APPLE_HOME_UPDATE_EVENT, again);
  }, [skip, refetchAccessories, refetchTiles]);

  const accessories = useMemo(() => {
    const list: VirtualAccessoryDefinition[] = [];
    for (const row of accessoriesQuery.data?.virtualAccessories ?? []) {
      try {
        const definition = JSON.parse(row.dataJson) as VirtualAccessoryDefinition;
        if (definition && typeof definition === 'object') list.push({ ...definition, id: definition.id ?? row.entityId });
      } catch {
        // A row that does not parse is not something to offer.
      }
    }
    return list;
  }, [accessoriesQuery.data]);

  const tiles = useMemo(() => {
    const list: TileDefinition[] = [];
    for (const row of tilesQuery.data?.tiles ?? []) {
      const tile = readTile(row.dataJson, row.entityId);
      if (tile) list.push({ ...tile, updatedAt: row.updatedAt });
    }
    return list;
  }, [tilesQuery.data]);

  /** The accessories Apple Home has something for. The rest are never offered the switch. */
  const showable = useMemo(() => accessories.filter(canShowInAppleHome), [accessories]);

  const setAccessoryShown = useCallback(async (accessory: VirtualAccessoryDefinition, shown: boolean) => {
    if (!homeId) return;
    // The stored definition also carries the running value (`currentState`),
    // which the server keeps when a definition without one is saved.
    await saveAccessory({
      variables: { homeId, accessoryId: accessory.id, data: JSON.stringify({ ...accessory, appleHome: shown }) },
    });
    await accessoriesQuery.refetch();
  }, [homeId, saveAccessory, accessoriesQuery]);

  const setTileShown = useCallback(async (tile: TileDefinition, shown: boolean) => {
    const problem = await writeTile({ ...tile, appleHome: shown });
    if (problem) toast.error(problem);
  }, [writeTile]);

  const deleteTile = useCallback(async (tileId: string, expectedUpdatedAt?: string): Promise<string | null> => {
    if (!homeId) return 'No home.';
    try {
      await deleteTileMutation({ variables: { tileId, homeId, expectedUpdatedAt } });
    } catch (error) {
      return error instanceof Error ? error.message : 'Could not delete it.';
    }
    await refreshAfterWrite(refetchTiles);
    return null;
  }, [homeId, deleteTileMutation, refetchTiles]);

  const shownCount = tiles.filter((tile) => tile.appleHome).length + showable.filter((accessory) => accessory.appleHome).length;

  return {
    tiles, accessories: showable, shownCount, setAccessoryShown, setTileShown, saveTile: writeTile, deleteTile,
    /** The tiles have been asked for and answered, so "no tiles" is known and not just not yet heard. */
    loaded: !!tilesQuery.data,
  };
}

/** Whether this device is the Homecast app on an iPhone or iPad: the only place a home can be added from. */
export function canAddFromThisDevice(): boolean {
  return isLocalCapable() && !isRelayCapable();
}

/** Whether this device can announce a bridge on the network it is on. */
export function canAnnounceFromThisDevice(): boolean {
  return isLocalCapable();
}

/** How long one announcement lasts. A hub that hears it connects within seconds. */
export const ANNOUNCE_SECONDS = 20;
/** Not again for this long: Apple Home needs to hear it once, and a phone that keeps announcing keeps the bridge for itself. */
const ANNOUNCE_REST_MS = 90_000;

/**
 * Help a home's hub find its bridge again, from a device inside the house.
 *
 * A bridge behind the front door cannot announce itself on the home's network.
 * When its hub is not connected, any Homecast app that might be at home says
 * where it is, once, and the hub reconnects within seconds if it hears. A
 * device that is not at home announces to a network with nobody on it who
 * cares, which costs nothing.
 */
export function useAppleHomeAnnouncer(info: AppleHomeInfo): { announce: () => Promise<string | null>; announcing: boolean } {
  const last = useRef(0);
  const announcement = info.announcement;
  // True for as long as this device goes on saying where the bridge is.
  const [announcing, setAnnouncing] = useState(false);
  const quiet = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (quiet.current) clearTimeout(quiet.current); }, []);

  const announce = useCallback(async (): Promise<string | null> => {
    if (!announcement) return 'Nothing to announce.';
    if (!canAnnounceFromThisDevice()) return 'Open Homecast on your iPhone at home.';
    last.current = Date.now();
    const result = await HomeKit.appleHomeAnnounce(announcement, ANNOUNCE_SECONDS);
    if (result.announcing) {
      setAnnouncing(true);
      if (quiet.current) clearTimeout(quiet.current);
      quiet.current = setTimeout(() => setAnnouncing(false), ANNOUNCE_SECONDS * 1000);
    }
    return result.announcing ? null : (result.error ?? 'Could not reach your home hub from this device.');
  }, [announcement]);

  const wanted = shouldAnnounce(info);
  useEffect(() => {
    if (!wanted || !canAnnounceFromThisDevice()) return;
    if (Date.now() - last.current < ANNOUNCE_REST_MS) return;
    void announce();
  }, [wanted, announce]);

  // What is shown changed while the hub is connected: say the new version,
  // once, so the hub reads the list without losing its connection. Not held
  // back by the rest above, which is for a hub that is away.
  const version = listVersion(info);
  const seen = useRef<{ serial: string | null; version: string | null }>({ serial: null, version: null });
  useEffect(() => {
    const serial = info.serial ?? null;
    const was = seen.current.serial === serial ? seen.current.version : null;
    seen.current = { serial, version };
    if (listChanged(was, info) && canAnnounceFromThisDevice()) void announce();
    // `info` is a new object on every poll; the version is what this follows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, info.serial, announce]);

  return { announce, announcing };
}
