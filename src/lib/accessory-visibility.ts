/**
 * Whether an accessory is hidden.
 *
 * Accessory visibility is stored per room — on that room's layout — and read by
 * the home view (a section per room), the room's own view, a share link and the
 * Mac menu bar. For a while the home view and the room view kept separate
 * lists, so "Hide from Home" and "Hide from Room" were two different things a
 * tile's menu could mean. Hide now means hidden everywhere.
 *
 * This is `lib/room-visibility.ts` applied to the other entity, and it keeps
 * that module's rule: the stored state and "drop it right now" are different
 * questions, because Edit reveals hidden things and the answer to the second
 * flips while the first must not.
 *
 * Pure and here so it is testable without a Dashboard.
 */

/** The visibility half of `RoomLayoutData` that concerns accessories. */
export interface AccessoryVisibility {
  /** Accessories hidden in this room, everywhere it is shown. */
  hiddenAccessories?: string[];
  /**
   * Written alongside `hiddenAccessories`, always equal to it, for readers of
   * the old split: a Community Mac on an older bundled web build, and the
   * cloud's own hide tool (`homes_extras.apply_hidden`), which writes both.
   */
  hiddenAccessoriesHome?: string[];
  hiddenAccessoriesRoom?: string[];
}

/**
 * The accessories hidden in this room.
 *
 * The union of every list a layout may carry, which is the migration: what was
 * hidden from one surface under the old split is hidden now, on all of them.
 */
export function hiddenAccessoriesOf(visibility: AccessoryVisibility | undefined): string[] {
  const all = [
    ...(visibility?.hiddenAccessories ?? []),
    ...(visibility?.hiddenAccessoriesHome ?? []),
    ...(visibility?.hiddenAccessoriesRoom ?? []),
  ];
  return [...new Set(all)];
}

/** The stored state: is this accessory hidden? */
export function isAccessoryHiddenIn(
  visibility: AccessoryVisibility | undefined,
  accessoryId: string,
): boolean {
  return hiddenAccessoriesOf(visibility).includes(accessoryId);
}

/** Hide an accessory everywhere, or bring it back everywhere. */
export function toggleAccessoryHidden(
  visibility: AccessoryVisibility | undefined,
  accessoryId: string,
): Required<AccessoryVisibility> {
  const current = hiddenAccessoriesOf(visibility);
  const next = current.includes(accessoryId)
    ? current.filter(id => id !== accessoryId)
    : [...current, accessoryId];
  return { hiddenAccessories: next, hiddenAccessoriesHome: [...next], hiddenAccessoriesRoom: [...next] };
}

/** The stored state, given an already-resolved list. */
export function isAccessoryHidden(
  hiddenAccessories: string[] | undefined,
  accessoryId: string,
): boolean {
  return hiddenAccessories?.includes(accessoryId) ?? false;
}

/** Should the view drop it right now? Not while hidden things are on show. */
export function shouldFilterAccessoryOut(
  hiddenAccessories: string[] | undefined,
  accessoryId: string,
  reveal: boolean,
): boolean {
  if (reveal) return false;
  return isAccessoryHidden(hiddenAccessories, accessoryId);
}
