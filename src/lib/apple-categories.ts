import type { HomeKitAccessory } from '@/lib/graphql/types';
import { lightsOnCount } from '@/components/actions/catalog';
import { resolveWidgetType, type WidgetType } from '@/components/widgets/resolve-widget-type';

/**
 * Apple Home's categories: the chips along the top of the home, the rows in its
 * side menu, and a page for each.
 *
 * Decided by the widget an accessory resolves to, so a category can never
 * disagree with the tile it lists. Apple's fifth, Energy, is a forecast for the
 * local grid rather than anything an accessory reports, so it is not here.
 */
export const APPLE_CATEGORIES = ['climate', 'lights', 'security', 'speakers'] as const;
export type AppleCategory = typeof APPLE_CATEGORIES[number];

export const APPLE_CATEGORY_LABELS: Record<AppleCategory, string> = {
  climate: 'Climate',
  lights: 'Lights',
  security: 'Security',
  speakers: 'Speakers & TVs',
};

/** The pages behind the home's headings and chips: a category, or one of its two rows on its own. */
export type AppleView = AppleCategory | 'scenes' | 'cameras';
export const APPLE_VIEW_LABELS: Record<AppleView, string> = { ...APPLE_CATEGORY_LABELS, scenes: 'Scenes', cameras: 'Cameras' };
export function isAppleView(value: unknown): value is AppleView {
  return typeof value === 'string' && Object.keys(APPLE_VIEW_LABELS).includes(value);
}

/** The side menu's order, which is not the chips'. */
export const APPLE_MENU_CATEGORIES: readonly AppleCategory[] = ['climate', 'lights', 'speakers', 'security'];

export function isAppleCategory(value: unknown): value is AppleCategory {
  return APPLE_CATEGORIES.includes(value as AppleCategory);
}

const BY_WIDGET: Partial<Record<WidgetType, AppleCategory>> = {
  thermostat: 'climate', fan: 'climate', air_purifier: 'climate', humidifier: 'climate', window_covering: 'climate',
  lightbulb: 'lights',
  lock: 'security', security_system: 'security', garage_door: 'security', door_window: 'security',
  contact_sensor: 'security', motion_sensor: 'security', smoke_alarm: 'security', camera: 'security', doorbell: 'security',
  speaker: 'speakers',
};
const CLIMATE_SENSORS = new Set(['temperature_sensor', 'humidity_sensor', 'air_quality_sensor', 'carbon_dioxide_sensor']);

type Accessory = Pick<HomeKitAccessory, 'category' | 'services' | 'isReachable' | 'camera'>;

export function appleCategoryOf(accessory: Accessory): AppleCategory | null {
  const { widgetType, sensorType } = resolveWidgetType({
    category: accessory.category ?? undefined,
    serviceTypes: (accessory.services ?? []).map(s => s.serviceType),
    camera: accessory.camera ? { snapshot: !!accessory.camera.snapshot, stream: !!accessory.camera.stream } : undefined,
  });
  if (widgetType === 'sensor' || widgetType === 'multi_sensor' || widgetType === 'motion_sensor') {
    if (sensorType) return CLIMATE_SENSORS.has(sensorType) ? 'climate' : 'security';
    const reads = values(accessory, 'current_temperature').length + values(accessory, 'current_relative_humidity').length;
    if (widgetType !== 'motion_sensor') return reads > 0 ? 'climate' : 'security';
  }
  return BY_WIDGET[widgetType] ?? null;
}

function values(accessory: Accessory, type: string): unknown[] {
  return (accessory.services ?? []).flatMap(s => s.characteristics ?? [])
    .filter(c => c.characteristicType === type && c.value !== null && c.value !== undefined)
    .map(c => {
      if (typeof c.value !== 'string') return c.value;
      try { return JSON.parse(c.value); } catch { return c.value; }
    });
}

const ALARM = ['Home', 'Away', 'Night', 'Off', 'Triggered'];

export interface AppleChip { category: AppleCategory; label: string; value?: string }

/**
 * The chips a home shows and what each says, in Apple's words. A category with
 * nothing in it has no chip.
 *
 * @param temperature formats degrees Celsius in the person's own unit, without the degree sign.
 */
export function appleChips(accessories: readonly Accessory[], temperature: (celsius: number) => string): AppleChip[] {
  const by = new Map<AppleCategory, Accessory[]>();
  for (const accessory of accessories) {
    const category = appleCategoryOf(accessory);
    if (category) by.set(category, [...(by.get(category) ?? []), accessory]);
  }
  return APPLE_CATEGORIES.filter(c => by.has(c)).map(category => ({
    category,
    label: APPLE_CATEGORY_LABELS[category],
    // The scene beside the chip says how many lights are on too, so both count
    // the whole home by one rule rather than only what is filed under Lights.
    value: chipValue(category, (category === 'lights' ? accessories : by.get(category) ?? []).filter(a => a.isReachable !== false), temperature),
  }));
}

function chipValue(category: AppleCategory, accessories: Accessory[], temperature: (c: number) => string): string | undefined {
  switch (category) {
    case 'climate': {
      const temps = accessories.flatMap(a => values(a, 'current_temperature')).map(Number).filter(Number.isFinite);
      if (!temps.length) return undefined;
      const low = temperature(Math.min(...temps));
      const high = temperature(Math.max(...temps));
      return low === high ? `${low}°` : `${low}–${high}°`;
    }
    case 'lights': {
      const on = lightsOnCount(accessories as Parameters<typeof lightsOnCount>[0]);
      return on ? `${on} On` : 'All Off';
    }
    case 'security': {
      const alarm = accessories.flatMap(a => values(a, 'security_system_current_state'))[0];
      if (alarm !== undefined) return ALARM[Number(alarm)];
      const locks = accessories.flatMap(a => values(a, 'lock_current_state')).map(Number);
      if (locks.length) {
        const open = locks.filter(state => state !== 1).length;
        return open ? `${open} Unlocked` : 'Locked';
      }
      return undefined;
    }
    case 'speakers': {
      const playing = accessories.filter(a => values(a, 'current_media_state').some(v => Number(v) === 0)).length;
      return playing ? `${playing} Playing` : 'None Playing';
    }
  }
}
