import { createContext, useContext, useMemo } from 'react';
import type { HomeKitAccessory } from '@/lib/graphql/types';
import { accessoryRowControl } from '@/components/actions/catalog';

/**
 * Every accessory the dashboard knows, for the one place a widget needs to see
 * past itself: a camera's view lists what is in the same room (Rob, 2026-12-04,
 * design A — "the lock and light at the door underneath"), so you can see who
 * is there and let them in without closing the picture.
 *
 * A context rather than a prop: twenty-odd widgets forward WidgetProps, and
 * only the camera reads this. Absent — a shared link, a collection — it is
 * empty, and the view simply lists nothing.
 */
const HomeAccessoriesContext = createContext<readonly HomeKitAccessory[]>([]);
export const HomeAccessoriesProvider = HomeAccessoriesContext.Provider;

const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/**
 * The accessories in the camera's room that can be worked from a row — lights,
 * switches, locks, blinds — up to `limit`. Not other cameras, and not itself.
 */
export function useRoomAccessories(camera: HomeKitAccessory, enabled: boolean, limit = 4): HomeKitAccessory[] {
  const all = useContext(HomeAccessoriesContext);
  return useMemo(() => {
    if (!enabled) return [];
    const room = (a: HomeKitAccessory) => (a as { roomId?: string | null }).roomId ?? null;
    return all
      .filter(a => a.id !== camera.id && same(a.homeId, camera.homeId))
      .filter(a => (room(camera) && room(a) ? same(room(a), room(camera)) : same(a.roomName, camera.roomName)))
      .filter(a => !a.camera?.snapshot && !a.camera?.stream)
      .filter(a => accessoryRowControl(a) !== null)
      .slice(0, limit);
  }, [all, camera, enabled, limit]);
}
