/**
 * The seam between Homecast and the tile engine: a home as plain data.
 *
 * A tile's program is handed the home as the engine's `HomeSnapshot`. This is
 * where everything the dashboard knows about a home is turned into one:
 * every accessory, in plain words, with its readings under plain names
 * (`on`, `temperature`, `open`, `locked`; a virtual accessory's `value`, a
 * timer's `timer` and `ends`, a date's `at`) and under the names HomeKit gives
 * them as well, so a program can ask for anything an accessory reports.
 *
 * Pure: the accessories and rooms are handed in.
 */
import type { AccessorySnapshot, HomeSnapshot } from '@/tile-engine';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { readValue } from '@/lib/apple-home/summaries';

export interface SnapshotRoom { id: string; name: string }

/** What an accessory is, by the service that says most about it. First match wins. */
const KINDS: readonly [service: string, kind: string][] = [
  ['lightbulb', 'light'], ['lock', 'lock'], ['lock_mechanism', 'lock'], ['garage_door', 'garage'], ['garage_door_opener', 'garage'], ['window_covering', 'blind'], ['door', 'door'], ['window', 'window'],
  ['thermostat', 'thermostat'], ['heater_cooler', 'thermostat'], ['fan', 'fan'], ['fanv2', 'fan'], ['air_purifier', 'purifier'],
  ['television', 'tv'], ['speaker', 'speaker'], ['security_system', 'alarm'], ['doorbell', 'doorbell'], ['outlet', 'outlet'], ['switch', 'switch'],
  ['contact_sensor', 'contact'], ['motion_sensor', 'sensor'], ['occupancy_sensor', 'sensor'], ['temperature_sensor', 'sensor'], ['humidity_sensor', 'sensor'],
  ['leak_sensor', 'sensor'], ['smoke_sensor', 'sensor'], ['air_quality_sensor', 'sensor'], ['light_sensor', 'sensor'],
];

type Value = string | number | boolean | null;
const truthy = (value: unknown) => value === true || value === 1;
const scalar = (value: unknown): Value | undefined =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : undefined;

/** The plain names, each worked out from what HomeKit reports. Absent where the accessory has no such thing. */
function plain(raw: Record<string, Value>): Record<string, Value> {
  const first = (...names: string[]) => names.map((name) => raw[name]).find((value) => value !== undefined && value !== null);
  const out: Record<string, Value> = {};
  const on = first('power_state', 'on', 'active');
  if (on !== undefined) out.on = truthy(on);
  const temperature = first('current_temperature');
  if (typeof temperature === 'number') out.temperature = temperature;
  const humidity = first('relative_humidity', 'current_relative_humidity');
  if (typeof humidity === 'number') out.humidity = humidity;
  const battery = first('battery_level');
  if (typeof battery === 'number') out.battery = battery;
  const position = first('current_position');
  if (typeof position === 'number') out.position = position;
  // A contact sensor says 1 when the contact is broken; a garage door says 0 when open, 2 while opening.
  const contact = first('contact_state', 'contact_sensor_state');
  const door = first('current_door_state');
  if (contact !== undefined) out.open = truthy(contact);
  else if (door !== undefined) out.open = door === 0 || door === 2;
  const lock = first('lock_current_state');
  if (lock !== undefined) out.locked = lock === 1 || lock === true;
  const motion = first('motion_detected', 'occupancy_detected');
  if (motion !== undefined) out.motion = truthy(motion);
  const leak = first('leak_detected');
  if (leak !== undefined) out.leak = truthy(leak);
  const smoke = first('smoke_detected', 'carbon_monoxide_detected');
  if (smoke !== undefined) out.smoke = truthy(smoke);
  const says = first('status_low_battery');
  if (says !== undefined || typeof battery === 'number') out.low_battery = truthy(says) || (typeof battery === 'number' && battery < 20);
  const value = first('virtual_number', 'virtual_count', 'virtual_mode', 'virtual_text', 'virtual_value', 'virtual_datetime');
  if (value !== undefined) out.value = value;
  // A date is also the moment it names, where it names one: "2026-12-25" or "2026-12-25T07:30",
  // read in this device's own time as the home wrote it. A time alone ("07:30") is no moment.
  const date = first('virtual_datetime');
  if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(date)) {
    const at = new Date(date.length === 10 ? date + 'T00:00' : date).getTime();
    if (Number.isFinite(at)) out.at = at;
  }
  const timer = first('virtual_timer');
  if (typeof timer === 'string') out.timer = timer;
  return out;
}

/**
 * What a virtual timer carries beside its state: when a running one ends, when it last ran
 * out, and how long it runs for. All in milliseconds, each present only where the home says.
 */
function timing(accessory: HomeKitAccessory): Record<string, Value> {
  const held = accessory as HomeKitAccessory & { virtualEndsAt?: unknown; virtualFinishedAt?: unknown; virtualDurationMs?: unknown };
  const out: Record<string, Value> = {};
  if (typeof held.virtualEndsAt === 'number') out.ends = held.virtualEndsAt;
  if (typeof held.virtualFinishedAt === 'number') out.finished = held.virtualFinishedAt;
  if (typeof held.virtualDurationMs === 'number') out.duration = held.virtualDurationMs;
  return out;
}

function kindOf(accessory: HomeKitAccessory): string {
  const published = accessory as HomeKitAccessory & { isVirtual?: boolean; virtualType?: string };
  if (published.isVirtual || published.virtualType) return 'virtual';
  const services = new Set((accessory.services ?? []).map((service) => service.serviceType?.toLowerCase()));
  for (const [service, kind] of KINDS) if (services.has(service)) return kind;
  return (accessory.category || 'accessory').toLowerCase();
}

export function accessorySnapshot(accessory: HomeKitAccessory, roomName?: string): AccessorySnapshot {
  const raw: Record<string, Value> = {};
  for (const service of accessory.services ?? []) {
    if (service.serviceType?.toLowerCase() === 'accessory_information') continue;
    for (const characteristic of service.characteristics ?? []) {
      const value = scalar(readValue(characteristic.value));
      // The first service to report a thing is the one that is about it.
      if (value !== undefined && raw[characteristic.characteristicType] === undefined) raw[characteristic.characteristicType] = value;
    }
  }
  const room = accessory.roomName ?? roomName;
  return {
    id: accessory.id,
    name: accessory.name,
    kind: kindOf(accessory),
    ...(accessory.roomId ? { roomId: accessory.roomId } : {}),
    ...(room ? { room } : {}),
    reachable: accessory.isReachable !== false,
    readings: { ...raw, ...plain(raw), ...(raw.virtual_timer !== undefined ? timing(accessory) : {}) },
  };
}

/** A home as a program is handed it. A tile's own stand-in in a room is not an accessory and is left out. */
export function homeSnapshot(name: string, accessories: readonly HomeKitAccessory[], rooms: readonly SnapshotRoom[]): HomeSnapshot {
  const roomNames = new Map(rooms.map((room) => [room.id.toLowerCase(), room.name]));
  return {
    name,
    rooms: rooms.map((room) => ({ id: room.id, name: room.name })),
    accessories: accessories
      .filter((accessory) => !(accessory as { homecastTile?: unknown }).homecastTile)
      .map((accessory) => accessorySnapshot(accessory, accessory.roomId ? roomNames.get(accessory.roomId.toLowerCase()) : undefined)),
  };
}
