/**
 * Two questions about a hidden room that are easy to confuse, and one answer
 * that cannot serve both.
 *
 * `isHidden` is the stored state. `shouldFilterOut` is whether the view should
 * drop it *as it stands* — false while hidden things are being shown, which is
 * what Edit turns on.
 *
 * They were one function, returning the second. Everything that needed the
 * first got a wrong answer at exactly the moment it mattered: entering Edit
 * revealed the room, which flipped the filter to "not hidden", so the room
 * sorted to the top with every other room and its heading offered to Hide a
 * room that was already hidden. The bug only appeared in the one mode where you
 * could see it.
 *
 * Pure and here so the distinction is testable without a Dashboard.
 */

/** The visibility half of `HomeLayoutData` that concerns rooms. */
export interface RoomVisibility {
  /** Rooms hidden — from the left menu, the home view and a share link alike. */
  hiddenRooms?: string[];
  /**
   * Written alongside `hiddenRooms`, always equal to it. These were separate
   * decisions for a while — hidden from the home view, hidden from the left
   * menu — and a room could be hidden from one and not the other, which three
   * menu items of nearly the same name could not make clear. Hide now means
   * hidden everywhere. Both keys are still written so a Community Mac running
   * an older bundled web build, which reads them, agrees.
   */
  hiddenRoomsHome?: string[];
  hiddenRoomsMenu?: string[];
}

/**
 * The rooms hidden in this home.
 *
 * The union of every list a layout may carry, which is the migration: a room
 * that was hidden from one surface under the old split is hidden now, on all
 * of them. Nothing is rewritten until something is toggled.
 */
export function hiddenRoomsOf(visibility: RoomVisibility | undefined): string[] {
  const all = [
    ...(visibility?.hiddenRooms ?? []),
    ...(visibility?.hiddenRoomsHome ?? []),
    ...(visibility?.hiddenRoomsMenu ?? []),
  ];
  return [...new Set(all)];
}

/** The stored state: is this room hidden? */
export function isRoomHiddenIn(visibility: RoomVisibility | undefined, roomId: string): boolean {
  return hiddenRoomsOf(visibility).includes(roomId);
}

/**
 * Hide a room everywhere, or bring it back everywhere, returning the new lists.
 *
 * All three keys get the same list, so whichever a reader looks at, it agrees.
 */
export function toggleRoomHidden(
  visibility: RoomVisibility | undefined,
  roomId: string,
): Required<RoomVisibility> {
  const current = hiddenRoomsOf(visibility);
  const next = current.includes(roomId) ? current.filter(id => id !== roomId) : [...current, roomId];
  return { hiddenRooms: next, hiddenRoomsHome: [...next], hiddenRoomsMenu: [...next] };
}

/** The stored state: has this room been hidden, given an already-resolved list? */
export function isRoomHidden(hiddenRooms: string[] | undefined, roomId: string): boolean {
  return hiddenRooms?.includes(roomId) ?? false;
}

/** Should the view drop it right now? Not while hidden things are on show. */
export function shouldFilterRoomOut(
  hiddenRooms: string[] | undefined,
  roomId: string,
  reveal: boolean,
): boolean {
  if (reveal) return false;
  return isRoomHidden(hiddenRooms, roomId);
}

/**
 * Visible rooms first, hidden ones last — and only once they are on show.
 *
 * Last rather than in place so revealing them never reorders the rooms you
 * actually use, which is what `getOrderedItems` already does with hidden tiles.
 */
export function orderRoomsHiddenLast<T extends { id: string }>(
  rooms: T[],
  hiddenRooms: string[] | undefined,
  reveal: boolean,
): T[] {
  const hidden = (r: T) => isRoomHidden(hiddenRooms, r.id);
  if (!reveal) return rooms.filter(r => !hidden(r));
  return [...rooms.filter(r => !hidden(r)), ...rooms.filter(hidden)];
}

/**
 * The same rule, for the left menu — which is a tree, not a list.
 *
 * Only top-level rooms move. A room nested inside a room group keeps its place
 * in that group: the sidebar has never filtered group children by hidden state,
 * and quietly starting to would be a second behaviour change riding along.
 * Room groups themselves never move.
 */
export function orderMenuTreeHiddenLast<T extends { id: string; type: string }>(
  items: T[],
  hiddenRooms: string[] | undefined,
  reveal: boolean,
): T[] {
  const hidden = (i: T) => i.type === 'room' && isRoomHidden(hiddenRooms, i.id);
  if (!reveal) return items.filter(i => !hidden(i));
  return [...items.filter(i => !hidden(i)), ...items.filter(hidden)];
}
