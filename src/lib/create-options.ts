/**
 * What the dashboard's Create chooser offers.
 *
 * The top-right menu used to carry a separate entry for each thing you could
 * make — Create Scene, Add Room Group, Add Accessory — while automations were
 * created from inside their own dialog. That is one entry now, "Create", and
 * this is the list behind it: the same on the home and room menus, on every
 * platform, including the iOS native bar, which shows a single item and gets
 * the chooser as an ordinary dialog.
 *
 * A leaf on purpose — no React, no icons — so the gate can be tested without a
 * DOM. The chooser supplies the icons, the dashboard the actions.
 */

export type CreateOptionId = 'automation' | 'scene' | 'collection' | 'virtual-accessory' | 'tile';

/**
 * Top to bottom. What people make most comes first.
 *
 * There is one kind of group you make yourself, and it is a collection: Room
 * Group was a fifth choice here until a collection could hold whole rooms.
 */
export const CREATE_OPTION_ORDER: CreateOptionId[] = [
  'automation',
  'scene',
  'collection',
  'virtual-accessory',
  'tile',
];

export const CREATE_OPTION_META: Record<CreateOptionId, { label: string; description: string }> = {
  automation: {
    label: 'Automation',
    description: 'Make things happen on their own, in Apple Home or with Homecast',
  },
  scene: {
    label: 'Scene',
    description: 'Set several accessories at once with one tap',
  },
  // The one thing here that does not belong to the home you are looking at: a
  // collection is yours, and can hold whole rooms and single accessories from
  // every home. It used to be made from a "+" beside a "Collections" heading
  // that every account carried in its left menu, empty, whether or not it had
  // ever made one.
  collection: {
    label: 'Collection',
    description: 'Your own page of rooms and accessories, from any home',
  },
  'virtual-accessory': {
    label: 'Virtual Accessory',
    description: 'A switch, counter, timer or value that lives in Homecast',
  },
  tile: {
    label: 'Tile',
    description: 'Readings and states drawn as one picture, in a room',
  },
};

export interface CreateOptionFlags {
  /** A member with the View role. They can look, not change the home. */
  isViewOnly: boolean;
  /** Tiles can be made in this home, by this person. Absent means no. */
  tilesOffered?: boolean;
}

/**
 * The options this person is offered, in order.
 *
 * A scene is written to Apple Home, so a view-only member is not offered one —
 * the menu item this replaces made the same call. A tile is offered only where
 * one can be made, because its editor is not there to say otherwise. The others
 * were offered to everyone before and still are: their own dialogs say what a
 * person cannot do.
 */
export function visibleCreateOptions({ isViewOnly, tilesOffered = false }: CreateOptionFlags): CreateOptionId[] {
  return CREATE_OPTION_ORDER.filter(id => (id === 'scene' ? !isViewOnly : id === 'tile' ? tilesOffered : true));
}
