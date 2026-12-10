import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import type { HomeKitAccessory } from '@/lib/graphql/types';
import {
  TRANSIT_CHARACTERISTICS,
  TRANSIT_PAIRS,
  getLastTransitEnd,
  getTransit,
  getTransitsVersion,
  noteCharacteristic,
  subscribeToTransit,
  subscribeToTransits,
  type Transit,
  type TransitEnd,
} from '@/lib/transit';

const noopUnsubscribe = () => {};
const none = () => null;
const zero = () => 0;

/**
 * The move one accessory is making, or null — the same answer for every
 * surface that shows it.
 *
 * Read by the widget rather than passed down, for the reason `usePendingWrite`
 * is: a prop would have to be threaded through every widget and then added to
 * `AccessoryWidget`'s hand-written memo comparator, which silently ignores what
 * it does not list. A store subscription re-renders through `memo` regardless.
 *
 * The snapshot is the registry's own object, which keeps its identity until
 * the move changes, so `useSyncExternalStore` does not re-render for nothing.
 */
export function useTransit(accessoryId: string | null | undefined, targetType: string): Transit | null {
  const subscribe = useCallback(
    (onChange: () => void) => (accessoryId ? subscribeToTransit(accessoryId, onChange) : noopUnsubscribe),
    [accessoryId],
  );
  const snapshot = useCallback(
    () => (accessoryId ? getTransit(accessoryId, targetType) : null),
    [accessoryId, targetType],
  );
  return useSyncExternalStore(subscribe, snapshot, none);
}

/** How this accessory's last move ended, for a surface that reacts to one being withdrawn. */
export function useLastTransitEnd(
  accessoryId: string | null | undefined,
  targetType: string,
): { reason: TransitEnd; at: number } | null {
  const subscribe = useCallback(
    (onChange: () => void) => (accessoryId ? subscribeToTransit(accessoryId, onChange) : noopUnsubscribe),
    [accessoryId],
  );
  const snapshot = useCallback(
    () => (accessoryId ? getLastTransitEnd(accessoryId, targetType) : null),
    [accessoryId, targetType],
  );
  return useSyncExternalStore(subscribe, snapshot, none);
}

/**
 * Re-render whenever any accessory's move changes.
 *
 * For a surface that draws many at once — a group tile, a scene's sheet, the
 * scene cards — and reads each with `getTransit` as it goes. Returns a number
 * that changes with every change, to key a memo on.
 */
export function useTransitsVersion(): number {
  return useSyncExternalStore(subscribeToTransits, getTransitsVersion, zero);
}

/**
 * Tell the account of moves in flight about an accessory this surface built
 * for itself rather than read from the cache.
 *
 * Almost nothing needs this: every value on its way into the cache is heard
 * there (`updateAccessoryCharacteristicInCache`). The MQTT browser is the
 * exception — it draws the real widgets over an accessory made from a topic's
 * payload, which never passes the cache, so without this a blind told to close
 * from its inspector read as standing still until the broker said otherwise.
 *
 * Each render's values are compared with the last and the differences reported
 * one at a time, each against what was held before it — the same order of
 * events the cache gives.
 */
export function useTransitFeed(accessory: HomeKitAccessory | null | undefined): void {
  const held = useRef<{ id: string; values: Map<string, unknown> } | null>(null);
  useEffect(() => {
    if (!accessory) { held.current = null; return; }
    const values = new Map<string, unknown>();
    for (const service of accessory.services || []) {
      for (const characteristic of service.characteristics || []) {
        if (TRANSIT_CHARACTERISTICS.has(characteristic.characteristicType)) {
          values.set(characteristic.characteristicType, characteristic.value);
        }
      }
    }
    const before = held.current?.id === accessory.id ? held.current.values : null;
    if (before) {
      // The order first, then what the accessory did about it.
      const targetsFirst = [...values].sort(([a], [b]) => Number(b in TRANSIT_PAIRS) - Number(a in TRANSIT_PAIRS));
      for (const [type, value] of targetsFirst) {
        if (before.get(type) === value) continue;
        noteCharacteristic(accessory.id, type, value, t => before.get(t));
        before.set(type, value);
      }
    }
    held.current = { id: accessory.id, values };
  }, [accessory]);
}
