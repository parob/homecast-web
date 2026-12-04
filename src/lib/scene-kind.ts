/**
 * A scene that controls one kind of accessory, read and written as one.
 *
 * Rob, 2026-12-04: "scenes should also be using these large widgets when the
 * scene only controls things that are the same type". So a scene whose
 * accessories are all lights opens as a light's panel working on all of them —
 * the tall control sets every light, the reading counts them — and the same for
 * fans, blinds, locks and thermostats. This module is the arithmetic: which
 * kind a set is, what it reads as together, and the writes that set all of it
 * to one value. Pure, so the sheet only draws and the rules are tested here.
 *
 * Writes go out one accessory at a time through the dashboard's own writer, so
 * each one is optimistic and tracked exactly as a tile's would be.
 */
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { getCharacteristic, getPrimaryServiceType } from '@/components/widgets/types';
import { fromOpenness, toOpenness } from '@/components/widgets/shared/coveringStatus';
import { isOn } from '@/components/widgets/shared/powerState';
import { isWritable, positionLogicFor, powerChar } from '@/components/actions/catalog';

/** Either accessory type: the GraphQL one differs only in `category` being optional. */
type Accessory = Omit<HomeKitAccessory, 'category'> & { category?: string };
const as = (a: Accessory) => a as HomeKitAccessory;

export type SceneKind = 'light' | 'fan' | 'blinds' | 'lock' | 'climate';

/** One characteristic write. */
export interface Write {
  accessoryId: string;
  characteristicType: string;
  value: unknown;
}

const KIND_OF: Record<string, SceneKind> = {
  lightbulb: 'light',
  fan: 'fan',
  window_covering: 'blinds',
  lock: 'lock',
  thermostat: 'climate',
  heater_cooler: 'climate',
};

export function kindOf(accessory: Accessory): SceneKind | null {
  return KIND_OF[getPrimaryServiceType(as(accessory)) ?? ''] ?? null;
}

/**
 * The one kind every accessory in the set is, or null when they mix — or when
 * there are none, since an empty set is nothing's panel.
 */
export function sceneKindOf(accessories: Accessory[]): SceneKind | null {
  if (accessories.length === 0) return null;
  const first = kindOf(accessories[0]);
  if (!first) return null;
  return accessories.every(a => kindOf(a) === first) ? first : null;
}

const num = (v: unknown): number | null => {
  const n = Number(v);
  return v === null || v === undefined || Number.isNaN(n) ? null : n;
};

/* ---------- Lights and fans ---------- */

const LEVEL: Record<'light' | 'fan', string> = { light: 'brightness', fan: 'rotation_speed' };

/** On is on, whatever the characteristic: `active` counts 1, `on` counts true. */
function powerValue(type: string, next: boolean): unknown {
  return type === 'active' ? (next ? 1 : 0) : next;
}

export interface LevelReading {
  on: number;
  total: number;
  /** The average level of the ones that are on and have a level; null when none do. */
  level: number | null;
  /** At least one can be set to a level, so the tall control is worth showing. */
  dimmable: boolean;
}

export function levelOf(kind: 'light' | 'fan', accessories: Accessory[]): LevelReading {
  let on = 0;
  const levels: number[] = [];
  let dimmable = false;
  for (const a of accessories) {
    const power = powerChar(as(a));
    const lit = !!power && isOn(power.value);
    if (lit) on++;
    const level = getCharacteristic(as(a), LEVEL[kind]);
    if (isWritable(level)) dimmable = true;
    const value = num(level?.value);
    if (lit && value !== null) levels.push(value);
  }
  return {
    on,
    total: accessories.length,
    level: levels.length ? Math.round(levels.reduce((x, y) => x + y, 0) / levels.length) : null,
    dimmable,
  };
}

/** Everything on or off. Only what is not there already. */
export function powerWrites(accessories: Accessory[], next: boolean): Write[] {
  const writes: Write[] = [];
  for (const a of accessories) {
    const power = powerChar(as(a));
    if (!power || !isWritable(power) || isOn(power.value) === next) continue;
    writes.push({ accessoryId: a.id, characteristicType: power.type, value: powerValue(power.type, next) });
  }
  return writes;
}

/**
 * Every one at this level. Zero is off. Above zero, one that is off is turned
 * on as well — a level sent to a light that is off does not reliably light it —
 * and one that cannot dim is simply turned on.
 */
export function levelWrites(kind: 'light' | 'fan', accessories: Accessory[], level: number): Write[] {
  if (level <= 0) return powerWrites(accessories, false);
  const writes: Write[] = [];
  for (const a of accessories) {
    const power = powerChar(as(a));
    if (power && isWritable(power) && !isOn(power.value)) {
      writes.push({ accessoryId: a.id, characteristicType: power.type, value: powerValue(power.type, true) });
    }
    const target = getCharacteristic(as(a), LEVEL[kind]);
    if (isWritable(target) && num(target!.value) !== level) {
      writes.push({ accessoryId: a.id, characteristicType: target!.type, value: level });
    }
  }
  return writes;
}

/* ---------- Blinds ---------- */

export interface BlindsReading {
  /** Fully closed. Anything off the stop is not, as the Blinds scene counts it. */
  closed: number;
  total: number;
  /** How much of the windows they cover, on average, 0–100. */
  coverage: number;
  /** The ones part-way, with how far closed — for "Bedroom is 40% closed". */
  partial: Array<{ accessoryId: string; name: string; closed: number }>;
}

function opennessOf(a: Accessory): number | null {
  const current = getCharacteristic(as(a), 'current_position');
  const target = getCharacteristic(as(a), 'target_position');
  const raw = num(current?.value ?? target?.value);
  return raw === null ? null : toOpenness(raw, positionLogicFor(as(a)));
}

export function blindsOf(accessories: Accessory[], nameOf: (a: Accessory) => string): BlindsReading {
  let closed = 0;
  const covers: number[] = [];
  const partial: BlindsReading['partial'] = [];
  for (const a of accessories) {
    const openness = opennessOf(a);
    if (openness === null) continue;
    const cover = Math.round(100 - openness);
    covers.push(cover);
    if (openness <= 1) closed++;
    else if (openness < 99) partial.push({ accessoryId: a.id, name: nameOf(a), closed: cover });
  }
  return {
    closed,
    total: accessories.length,
    coverage: covers.length ? Math.round(covers.reduce((x, y) => x + y, 0) / covers.length) : 0,
    partial,
  };
}

/** Every blind to this openness, in each one's own direction. Not the ones already there. */
export function blindsWrites(accessories: Accessory[], openness: number): Write[] {
  const writes: Write[] = [];
  for (const a of accessories) {
    const target = getCharacteristic(as(a), 'target_position');
    if (!isWritable(target)) continue;
    const now = opennessOf(a);
    if (now !== null && Math.abs(now - openness) <= 1) continue;
    writes.push({ accessoryId: a.id, characteristicType: target!.type, value: fromOpenness(openness, positionLogicFor(as(a))) });
  }
  return writes;
}

/* ---------- Locks ---------- */

const isLocked = (a: Accessory) => Number(getCharacteristic(as(a), 'lock_current_state')?.value) === 1;

export function locksOf(accessories: Accessory[]): { unlocked: number; total: number } {
  return { unlocked: accessories.filter(a => !isLocked(a)).length, total: accessories.length };
}

/** Lock everything that is not locked. */
export function lockWrites(accessories: Accessory[]): Write[] {
  const writes: Write[] = [];
  for (const a of accessories) {
    const target = getCharacteristic(as(a), 'lock_target_state');
    if (!isWritable(target) || isLocked(a)) continue;
    writes.push({ accessoryId: a.id, characteristicType: target!.type, value: 1 });
  }
  return writes;
}

/* ---------- Thermostats and air conditioners ---------- */

export type ClimateMode = 'off' | 'heat' | 'cool' | 'auto';
const HEATER_COOLER_INDEX: Record<Exclude<ClimateMode, 'off'>, number> = { auto: 0, heat: 1, cool: 2 };
const THERMOSTAT_INDEX: Record<ClimateMode, number> = { off: 0, heat: 1, cool: 2, auto: 3 };
const ORDER: ClimateMode[] = ['off', 'heat', 'cool', 'auto'];

function climateState(a: Accessory): { mode: ClimateMode; offers: ClimateMode[] } {
  const accessory = as(a);
  if (getPrimaryServiceType(accessory) === 'heater_cooler') {
    const active = getCharacteristic(accessory, 'active');
    const target = getCharacteristic(accessory, 'target_heater_cooler_state');
    const valid = target?.characteristic?.validValues?.map(Number);
    const offers: ClimateMode[] = ['off', ...(['heat', 'cool', 'auto'] as const).filter(m => !valid?.length || valid.includes(HEATER_COOLER_INDEX[m]))];
    const running = active ? isOn(active.value) : true;
    const index = num(target?.value) ?? 0;
    const mode = !running ? 'off' : index === 1 ? 'heat' : index === 2 ? 'cool' : 'auto';
    return { mode, offers };
  }
  const target = getCharacteristic(accessory, 'heating_cooling_target');
  const valid = target?.characteristic?.validValues?.map(Number);
  const offers = ORDER.filter(m => !valid?.length || valid.includes(THERMOSTAT_INDEX[m]));
  const index = num(target?.value) ?? 0;
  return { mode: ORDER[index] ?? 'off', offers };
}

export interface ClimateReading {
  running: number;
  total: number;
  /** The room, when there is one unit: its panel's reading, as the thermostat's own. */
  now: number | null;
  /** The mode they are all in, or null when they differ. */
  mode: ClimateMode | null;
  /** The modes any of them can take, in the panel's order. */
  offers: ClimateMode[];
}

export function climateOf(accessories: Accessory[]): ClimateReading {
  const states = accessories.map(climateState);
  const modes = new Set(states.map(s => s.mode));
  const offered = new Set(states.flatMap(s => s.offers));
  return {
    running: states.filter(s => s.mode !== 'off').length,
    total: accessories.length,
    now: accessories.length === 1 ? num(getCharacteristic(as(accessories[0]), 'current_temperature')?.value) : null,
    mode: modes.size === 1 ? [...modes][0] : null,
    offers: ORDER.filter(m => offered.has(m)),
  };
}

/** Every unit to this mode — the ones that can take it, and not the ones already in it. */
export function climateWrites(accessories: Accessory[], mode: ClimateMode): Write[] {
  const writes: Write[] = [];
  for (const a of accessories) {
    const accessory = as(a);
    const state = climateState(a);
    if (state.mode === mode || !state.offers.includes(mode)) continue;
    if (getPrimaryServiceType(accessory) === 'heater_cooler') {
      const active = getCharacteristic(accessory, 'active');
      if (mode === 'off') {
        if (isWritable(active)) writes.push({ accessoryId: a.id, characteristicType: active!.type, value: 0 });
        continue;
      }
      if (state.mode === 'off' && isWritable(active)) writes.push({ accessoryId: a.id, characteristicType: active!.type, value: 1 });
      const target = getCharacteristic(accessory, 'target_heater_cooler_state');
      if (isWritable(target)) writes.push({ accessoryId: a.id, characteristicType: target!.type, value: HEATER_COOLER_INDEX[mode] });
      continue;
    }
    const target = getCharacteristic(accessory, 'heating_cooling_target');
    if (isWritable(target)) writes.push({ accessoryId: a.id, characteristicType: target!.type, value: THERMOSTAT_INDEX[mode] });
  }
  return writes;
}
