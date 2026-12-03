/**
 * The pinned tab bar: what may be pinned, and how a pin is identified.
 *
 * A leaf on purpose — no React, no lucide, no Apollo. The tab bar, the dashboard
 * and every tile that offers "Pin to Tab Bar" all need the same key function,
 * and none of them should have to import each other to get it.
 * `MAX_PINNED_TABS` lives here for the same reason: it used to live in
 * `components/layout/MobileTabBar.tsx`, which meant anything wanting to render
 * the limit had to import the tab bar to get it.
 *
 * Pins fall into three behaviours, which is the whole design of the bar:
 * navigate somewhere, run something, or open a control for something.
 */

/** Pinned tab bar item (mobile bottom navigation). */
export interface PinnedTab {
  type: PinnedTabType;
  /** Entity id — for `action`, one of the eight `HomeActionId` values. */
  id: string;
  /** Cached for display before data loads, and as the fallback if it never does. */
  name: string;
  /** User-defined label override for tab bar display. */
  customName?: string;
  /**
   * User-chosen glyph, as a key from `lib/tab-icons.ts` — never a component
   * name and never a lucide export, both of which can be renamed out from
   * under a value already sitting in someone's settings blob. Absent, or no
   * longer in the vocabulary, means derive it from the pin's type as before.
   */
  customIcon?: string;
  /** Required for room, action, scene, accessory and serviceGroup. */
  homeId?: string;
}

/**
 * What can be pinned. A group inside a collection could be too, until
 * collections stopped having groups; a stored pin of that retired kind
 * (`collectionGroup`) is dropped as settings load — see `isPinnableType`.
 */
export type PinnedTabType =
  | 'home' | 'room' | 'collection'
  | 'action' | 'scene' | 'accessory' | 'serviceGroup';

/** Everything `pinKey` needs — lets callers key a pin they have not built yet. */
export type PinTarget = Pick<PinnedTab, 'type' | 'id' | 'homeId'>;

export const MAX_PINNED_TABS = 5;

/**
 * Tapping one switches the view. The tab latches "selected" while you are there.
 */
export const NAV_PIN_TYPES = ['home', 'room', 'collection'] as const;

/**
 * Nothing fires straight from the bar any more.
 *
 * A scene or an action used to run on touch, which made the two most
 * consequential things you can pin — "Everything off", "Lock up" — the two
 * easiest to set off by accident, from a row of small targets along the bottom
 * edge of a phone. They open their own card now, the same as an accessory, and
 * the card is what runs them. The confirmation that used to guard the
 * destructive ones is no longer the only thing between a brush of the thumb and
 * the whole house going dark.
 */
export const RUN_PIN_TYPES = [] as const;

/**
 * Tapping one opens its control panel above the bar. Active only while open.
 */
export const POPOVER_PIN_TYPES = ['accessory', 'serviceGroup', 'action', 'scene'] as const;

/** Is this a kind of pin the bar still draws? False for a retired kind still in someone's settings. */
export function isPinnableType(type: string): type is PinnedTabType {
  return (NAV_PIN_TYPES as readonly string[]).includes(type)
    || (POPOVER_PIN_TYPES as readonly string[]).includes(type);
}

export type PinBehaviour = 'navigate' | 'run' | 'popover';

export function pinBehaviour(type: PinnedTabType): PinBehaviour {
  if ((RUN_PIN_TYPES as readonly string[]).includes(type)) return 'run';
  if ((POPOVER_PIN_TYPES as readonly string[]).includes(type)) return 'popover';
  return 'navigate';
}

/**
 * Stable identity for a pin — React key, dnd sortable id, and the basis of
 * every pinned/unpinned comparison.
 *
 * Two details matter and both were wrong in the `${type}-${id}` key this
 * replaces:
 *
 * 1. **The separator is `:`, not `-`.** HomeKit UUIDs and hc_ids are full of
 *    hyphens, so a hyphenated key could not be split back apart unambiguously.
 * 2. **The scope segment.** Action ids are a closed eight-value union
 *    (`HomeActionId`), not UUIDs — so "Lights" pinned in two homes collided on
 *    `action-lights`, and unpinning one unpinned both. Scoping by home fixes
 *    that, and hardens `room` for free.
 *
 * Derived, never persisted: the stored shape is unchanged, so no migration.
 */
export function pinKey(target: PinTarget): string {
  const scope = target.homeId ?? '';
  return `${target.type}:${scope}:${target.id}`;
}

export function samePin(a: PinTarget, b: PinTarget): boolean {
  return pinKey(a) === pinKey(b);
}

/**
 * How a pin's type reads in the settings list. The raw union value leaks
 * camelCase ("serviceGroup").
 */
export const PIN_TYPE_LABELS: Record<PinnedTabType, string> = {
  home: 'Home',
  room: 'Room',
  collection: 'Collection',
  action: 'Homecast scene',
  scene: 'Apple Home scene',
  accessory: 'Accessory',
  serviceGroup: 'Service group',
};
