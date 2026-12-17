import { describe, it, expect } from 'vitest';
import {
  isRoomHidden,
  shouldFilterRoomOut,
  orderRoomsHiddenLast,
  orderMenuTreeHiddenLast,
  hiddenRoomsOf,
  isRoomHiddenIn,
  toggleRoomHidden,
} from '../room-visibility';

const HIDDEN = ['C7577A45-CD64-408E-9D4B-7BC55F899F4F'];
const AUTOMATIONS = { id: 'C7577A45-CD64-408E-9D4B-7BC55F899F4F', name: 'Automations' };
const KITCHEN = { id: 'AAAA1111-0000-0000-0000-000000000000', name: 'Kitchen' };

describe('a hidden room stays hidden even while it is on show', () => {
  it('is still hidden when hidden things are being shown', () => {
    // The whole bug: Edit Layout reveals hidden rooms, and the one function
    // that answered "is it hidden" started saying no the moment it appeared —
    // so it sorted with the visible rooms and offered to Hide it again.
    expect(isRoomHidden(HIDDEN, AUTOMATIONS.id)).toBe(true);
    expect(shouldFilterRoomOut(HIDDEN, AUTOMATIONS.id, true)).toBe(false);
  });

  it('is dropped from the view when hidden things are not being shown', () => {
    expect(shouldFilterRoomOut(HIDDEN, AUTOMATIONS.id, false)).toBe(true);
  });

  it('leaves a room nobody hid alone, either way', () => {
    expect(isRoomHidden(HIDDEN, KITCHEN.id)).toBe(false);
    expect(shouldFilterRoomOut(HIDDEN, KITCHEN.id, false)).toBe(false);
  });

  it('treats a home that has never hidden anything as all-visible', () => {
    expect(isRoomHidden(undefined, AUTOMATIONS.id)).toBe(false);
    expect(shouldFilterRoomOut(undefined, AUTOMATIONS.id, false)).toBe(false);
  });
});

describe('where a revealed room sits', () => {
  it('drops hidden rooms entirely while they are not on show', () => {
    expect(orderRoomsHiddenLast([AUTOMATIONS, KITCHEN], HIDDEN, false).map(r => r.name))
      .toEqual(['Kitchen']);
  });

  it('puts a revealed room last, not wherever it used to sit', () => {
    // Reported against a real home: "Automations" is hidden but still appears
    // at the top in edit mode. It sorted first because it was first.
    expect(orderRoomsHiddenLast([AUTOMATIONS, KITCHEN], HIDDEN, true).map(r => r.name))
      .toEqual(['Kitchen', 'Automations']);
  });

  it('keeps the visible rooms in their own order', () => {
    const rooms = [KITCHEN, AUTOMATIONS, { id: 'B', name: 'Bedroom' }];
    expect(orderRoomsHiddenLast(rooms, HIDDEN, true).map(r => r.name))
      .toEqual(['Kitchen', 'Bedroom', 'Automations']);
  });
});

describe('when a hidden room comes back', () => {
  it('comes back on the reveal, whatever drove it', () => {
    // Rooms reveal at the lift, not at the drop. Hidden *tiles* have to wait —
    // they land inside the grid being dragged — but a revealed room appends a
    // section below everything, so nothing above it moves.
    expect(orderRoomsHiddenLast([AUTOMATIONS, KITCHEN], HIDDEN, true).map(r => r.name))
      .toEqual(['Kitchen', 'Automations']);
  });

  it('is absent until something reveals it', () => {
    expect(orderRoomsHiddenLast([AUTOMATIONS, KITCHEN], HIDDEN, false).map(r => r.name))
      .toEqual(['Kitchen']);
  });
});

describe('hiding a room hides it everywhere', () => {
  const K = KITCHEN.id;

  it('hides it from a clean slate, in every list a reader might look at', () => {
    const next = toggleRoomHidden(undefined, K);
    expect(next.hiddenRooms).toEqual([K]);
    expect(next.hiddenRoomsHome).toEqual([K]);
    expect(next.hiddenRoomsMenu).toEqual([K]);
    expect(isRoomHiddenIn(next, K)).toBe(true);
  });

  it('brings it back everywhere', () => {
    const hidden = toggleRoomHidden(undefined, K);
    const shown = toggleRoomHidden(hidden, K);
    expect(isRoomHiddenIn(shown, K)).toBe(false);
    expect(shown).toEqual({ hiddenRooms: [], hiddenRoomsHome: [], hiddenRoomsMenu: [] });
  });

  it('leaves other hidden rooms alone', () => {
    const both = toggleRoomHidden(toggleRoomHidden(undefined, K), AUTOMATIONS.id);
    const one = toggleRoomHidden(both, K);
    expect(hiddenRoomsOf(one)).toEqual([AUTOMATIONS.id]);
  });
});

describe('a layout written while home and menu were hidden separately', () => {
  // The migration is the read: hidden anywhere is hidden now.
  it('counts a room hidden from the home view only as hidden', () => {
    expect(isRoomHiddenIn({ hiddenRoomsHome: [KITCHEN.id], hiddenRoomsMenu: [] }, KITCHEN.id)).toBe(true);
  });

  it('counts a room hidden from the menu only as hidden', () => {
    expect(isRoomHiddenIn({ hiddenRoomsHome: [], hiddenRoomsMenu: [KITCHEN.id] }, KITCHEN.id)).toBe(true);
  });

  it('counts the single list from before the split', () => {
    expect(isRoomHiddenIn({ hiddenRooms: HIDDEN }, AUTOMATIONS.id)).toBe(true);
  });

  it('brings a half-hidden room back everywhere in one toggle', () => {
    const next = toggleRoomHidden({ hiddenRoomsHome: [KITCHEN.id], hiddenRoomsMenu: [] }, KITCHEN.id);
    expect(isRoomHiddenIn(next, KITCHEN.id)).toBe(false);
    expect(next.hiddenRoomsHome).toEqual([]);
  });

  it('lists each room once however many lists name it', () => {
    expect(hiddenRoomsOf({ hiddenRooms: [KITCHEN.id], hiddenRoomsHome: [KITCHEN.id], hiddenRoomsMenu: [KITCHEN.id] })).toEqual([KITCHEN.id]);
  });

  it('treats a home that has never hidden anything as all-visible', () => {
    expect(hiddenRoomsOf(undefined)).toEqual([]);
    expect(isRoomHiddenIn({}, KITCHEN.id)).toBe(false);
  });
});

describe('where a room hidden from the menu sits in the menu', () => {
  // "A room hidden from the menu will be at the bottom of the menu when in
  // editing mode" — the same rule the home view already uses, but the menu is a
  // tree of rooms and room groups rather than a flat list.
  const GROUP = { id: 'room-group-1', type: 'roomGroup' };
  const tree = [
    { id: AUTOMATIONS.id, type: 'room' },
    GROUP,
    { id: KITCHEN.id, type: 'room' },
  ];

  it('drops it from the menu until edit mode reveals it', () => {
    expect(orderMenuTreeHiddenLast(tree, HIDDEN, false).map(i => i.id))
      .toEqual([GROUP.id, KITCHEN.id]);
  });

  it('puts it last, below the room groups, once revealed', () => {
    expect(orderMenuTreeHiddenLast(tree, HIDDEN, true).map(i => i.id))
      .toEqual([GROUP.id, KITCHEN.id, AUTOMATIONS.id]);
  });

  it('never moves a room group, whatever its id collides with', () => {
    const hiddenGroupId = [GROUP.id];
    expect(orderMenuTreeHiddenLast(tree, hiddenGroupId, false).map(i => i.id))
      .toEqual([AUTOMATIONS.id, GROUP.id, KITCHEN.id]);
  });

  it('leaves a menu with nothing hidden exactly as it was', () => {
    expect(orderMenuTreeHiddenLast(tree, undefined, true)).toEqual(tree);
  });
});
