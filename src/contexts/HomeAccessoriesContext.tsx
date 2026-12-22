import { createContext, useContext, useMemo } from 'react';
import type { HomeKitAccessory, HomeKitServiceGroup } from '@/lib/graphql/types';
import { accessoryRowControl } from '@/components/actions/catalog';
import { groupSceneMembers } from '@/lib/scene-member-groups';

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
export interface HomeAccessories {
  accessories: readonly HomeKitAccessory[];
  /**
   * The accessory groups. The dashboard shows a group as one tile in place of
   * its members, and the camera's rows listed every light in it one by one
   * instead (Rob, 2026-12-06: "they're all individual lights rather than the
   * accessory group for the lights").
   */
  groups: readonly HomeKitServiceGroup[];
  /** A whole group, in one request, as its tile switches it. */
  onGroupToggle?: (groupId: string, next: boolean, homeId?: string) => void;
}

const NONE: HomeAccessories = { accessories: [], groups: [] };
const HomeAccessoriesContext = createContext<HomeAccessories>(NONE);
export const HomeAccessoriesProvider = HomeAccessoriesContext.Provider;

const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** One row under the picture: an accessory, or a group standing for its members. */
export type RoomRow =
  | { kind: 'accessory'; accessory: HomeKitAccessory }
  | {
      kind: 'group';
      group: HomeKitServiceGroup;
      /** Its members in this room that a row can work: what opening the row lists. */
      members: HomeKitAccessory[];
      /** All of its members, in any room: what its own control counts and switches. */
      everyMember: HomeKitAccessory[];
    };

/**
 * What is in the camera's room that can be worked from a row — lights,
 * switches, locks, blinds — up to `limit` rows. Not other cameras, and not
 * itself.
 *
 * Arranged as a scene's sheet arranges its accessories
 * (`groupSceneMembers`): each group holding any of them is one row, then the
 * accessories no group holds. A group counts once against the limit, however
 * many of its members are here.
 */
export function useRoomRows(camera: HomeKitAccessory, enabled: boolean, limit = 4): {
  rows: RoomRow[];
  onGroupToggle?: HomeAccessories['onGroupToggle'];
} {
  const { accessories: all, groups, onGroupToggle } = useContext(HomeAccessoriesContext);
  const rows = useMemo(() => {
    if (!enabled) return [];
    const room = (a: HomeKitAccessory) => (a as { roomId?: string | null }).roomId ?? null;
    const home = all.filter(a => same(a.homeId, camera.homeId));
    const here = home
      .filter(a => a.id !== camera.id)
      .filter(a => (room(camera) && room(a) ? same(room(a), room(camera)) : same(a.roomName, camera.roomName)))
      .filter(a => !a.camera?.snapshot && !a.camera?.stream)
      .filter(a => accessoryRowControl(a) !== null);
    // A group with no home of its own is judged by its members, which are
    // only ever looked for in the camera's home.
    const homeGroups = groups.filter(g => !g.homeId || same(g.homeId, camera.homeId));
    const { sections, loose } = groupSceneMembers(here.map(a => ({ accessoryId: a.id, accessory: a })), homeGroups);
    const byId = new Map(homeGroups.map(g => [g.id, g]));
    const grouped: RoomRow[] = sections.map(({ group, members }) => {
      const full = byId.get(group.id)!;
      const ids = new Set(full.accessoryIds.map(id => id.toLowerCase()));
      return {
        kind: 'group',
        group: full,
        members: members.map(m => m.accessory),
        everyMember: home.filter(a => ids.has(a.id.toLowerCase())),
      };
    });
    return [...grouped, ...loose.map((m): RoomRow => ({ kind: 'accessory', accessory: m.accessory }))].slice(0, limit);
  }, [all, groups, camera, enabled, limit]);
  return { rows, onGroupToggle };
}

/** The home's cameras that have a picture, the given one among them. */
export function useHomeCameras(camera: HomeKitAccessory): HomeKitAccessory[] {
  const { accessories } = useContext(HomeAccessoriesContext);
  return useMemo(() => {
    const cameras = accessories.filter(a => same(a.homeId, camera.homeId) && (a.camera?.snapshot === true || a.camera?.stream === true));
    return cameras.some(a => a.id === camera.id) ? cameras : [camera, ...cameras];
  }, [accessories, camera]);
}
