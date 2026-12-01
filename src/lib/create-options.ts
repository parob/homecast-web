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

export type CreateOptionId = 'automation' | 'scene' | 'room-group' | 'virtual-accessory';

/** Top to bottom. What people make most comes first. */
export const CREATE_OPTION_ORDER: CreateOptionId[] = [
  'automation',
  'scene',
  'room-group',
  'virtual-accessory',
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
  'room-group': {
    label: 'Room Group',
    description: 'Show several rooms together as one',
  },
  'virtual-accessory': {
    label: 'Virtual Accessory',
    description: 'A switch, counter, timer or value that lives in Homecast',
  },
};

export interface CreateOptionFlags {
  /** A member with the View role. They can look, not change the home. */
  isViewOnly: boolean;
}

/**
 * The options this person is offered, in order.
 *
 * A scene is written to Apple Home, so a view-only member is not offered one —
 * the menu item this replaces made the same call. The others were offered to
 * everyone before and still are: their own dialogs say what a person cannot do.
 */
export function visibleCreateOptions({ isViewOnly }: CreateOptionFlags): CreateOptionId[] {
  return CREATE_OPTION_ORDER.filter(id => (id === 'scene' ? !isViewOnly : true));
}
