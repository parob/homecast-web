import type { HomeKitAccessory } from '@/lib/graphql/types';

/**
 * Is this accessory info-only — a bridge, a range extender, or something whose
 * every service is a reading rather than a control?
 *
 * The dashboard drops these when "hide info accessories" is on, and a room in
 * a collection is drawn by the same rule. A camera is never info-only, whatever
 * its services say: it is there to be looked at.
 */
export function isInfoDevice(accessory: HomeKitAccessory): boolean {
  if (accessory.camera?.snapshot || accessory.camera?.stream) return false;
  const category = accessory.category?.toLowerCase() || '';
  if (INFO_CATEGORIES.includes(category)) return true;
  // Check if device has any controllable (non-info-only) services
  const hasControllableService = (accessory.services || []).some(
    s => s.serviceType && !INFO_ONLY_SERVICES.includes(s.serviceType),
  );
  return !hasControllableService;
}

const INFO_CATEGORIES = ['bridge', 'range extender', 'rangeextender'];

// Service types that are info/sensor-only (no user-controllable actions)
const INFO_ONLY_SERVICES = [
  'motion_sensor',
  'temperature_sensor',
  'light_sensor',
  'smoke_sensor',
  'carbon_monoxide_sensor',
  'contact_sensor',
  'leak_sensor',
  'occupancy_sensor',
  'humidity_sensor',
  'air_quality_sensor',
  'stateless_programmable_switch',
  'battery',
  'label',
  'accessory_information',
  'protocol_information',
];
