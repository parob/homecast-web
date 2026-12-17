/**
 * Which of Homecast's own things are shown in Apple Home, and as what.
 *
 * Pure: given the virtual accessories and tiles a relay holds, it answers
 * what the bridge should declare. The relay calls it whenever either changes.
 */

import type { VirtualAccessoryDefinition } from '@/automation/types/automation';
import type { AppleHomeThing, TileDefinition } from './types';

/**
 * How a virtual accessory appears in Apple Home, or null if Apple Home has
 * nothing that fits. A switch nobody may flip by hand is shown as a sensor:
 * Apple Home has no read-only switch, and offering one that then refuses
 * every tap is worse than not offering it.
 */
export function appleHomeKind(accessory: VirtualAccessoryDefinition): AppleHomeThing['kind'] | null {
  switch (accessory.type) {
    case 'input_boolean':
      return accessory.controllable === false ? 'sensor' : 'switch';
    case 'input_select':
      return accessory.options.length >= 2 ? 'mode' : null;
    case 'input_number':
      return accessory.max > accessory.min ? 'number' : null;
    default:
      // Text, a date, a timer, a count: Apple Home has no accessory for these.
      return null;
  }
}

/** Whether the "Show in Apple Home" switch is offered for this accessory at all. */
export function canShowInAppleHome(accessory: VirtualAccessoryDefinition): boolean {
  return appleHomeKind(accessory) !== null;
}

function sameHome(a: string | undefined, b: string): boolean {
  // Home ids are UUIDs, and the relay, the dashboard and the server each spell
  // them in a different case.
  return (a ?? '').toUpperCase() === b.toUpperCase();
}

/** The value a virtual accessory holds, in the shape the bridge takes for its kind. */
export function appleHomeValue(accessory: VirtualAccessoryDefinition, state: unknown): unknown {
  switch (accessory.type) {
    case 'input_boolean':
      return state === true || state === 'on';
    case 'input_select': {
      const index = accessory.options.indexOf(String(state ?? ''));
      return index >= 0 ? index : 0;
    }
    case 'input_number': {
      const value = typeof state === 'number' ? state : Number(state);
      return Number.isFinite(value) ? value : accessory.min;
    }
    default:
      return undefined;
  }
}

/**
 * What a change made in the Apple Home app means for the virtual accessory:
 * the value to write to it. The bridge reports a switch as a boolean, a mode
 * as the index of the choice, and a number in the accessory's own range.
 */
export function valueFromAppleHome(accessory: VirtualAccessoryDefinition, value: unknown): unknown {
  switch (accessory.type) {
    case 'input_boolean':
      return value === true || value === 1;
    case 'input_select':
      return typeof value === 'number' ? accessory.options[value] : undefined;
    case 'input_number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
      // Apple Home's slider moves in hundredths of the range; the accessory
      // moves in its own steps.
      const step = accessory.step > 0 ? accessory.step : 1;
      const snapped = accessory.min + Math.round((value - accessory.min) / step) * step;
      return Math.min(accessory.max, Math.max(accessory.min, Number(snapped.toFixed(6))));
    }
    default:
      return undefined;
  }
}

/**
 * Everything a home's bridge should declare: its tiles first, then its
 * virtual accessories, each in the order it was given. A thing leaves Apple
 * Home by no longer being in this list.
 */
export function thingsToShow(
  homeId: string,
  tiles: TileDefinition[],
  accessories: VirtualAccessoryDefinition[],
  states: Record<string, unknown>,
): AppleHomeThing[] {
  const things: AppleHomeThing[] = [];
  for (const tile of tiles) {
    if (!tile.appleHome || !sameHome(tile.homeId, homeId)) continue;
    things.push({ id: tile.id, name: tile.name, kind: 'tile', live: true });
  }
  for (const accessory of accessories) {
    if (!accessory.appleHome || !sameHome(accessory.homeId, homeId)) continue;
    const kind = appleHomeKind(accessory);
    if (!kind) continue;
    const thing: AppleHomeThing = {
      id: accessory.id, name: accessory.name, kind,
      value: appleHomeValue(accessory, states[accessory.id]),
    };
    if (accessory.type === 'input_select') thing.choices = accessory.options;
    if (accessory.type === 'input_number') {
      thing.minimum = accessory.min;
      thing.maximum = accessory.max;
    }
    things.push(thing);
  }
  return things;
}
