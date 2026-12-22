// The two names HomeKit answers to, and which one everything else should use.
//
// The native bridge accepts several names for the same characteristic but only
// ever *reports* one of them. `CharacteristicMapper.swift` writes this down
// explicitly: the forward map prefers the shorter name ("on" over
// "power_state"), while the reverse map is pinned to "power_state" so events
// don't come back named differently between launches.
//
// That asymmetry is fine until something compares the two. It cost us the
// automation engine: a client turning on a light announced `on`, HomeKit's
// observer reported `power_state`, and a trigger watching one never saw the
// other — so automations fired from Apple Home and silently did nothing when
// driven from Homecast.
//
// One table, so the write side and the read side cannot drift apart again.

import { doorNumber } from './garage-door';

/**
 * Simple/short property name → the canonical name HomeKit events carry.
 *
 * Mirrors `CharacteristicMapper.characteristicMap` on the native side and the
 * cloud server's automation SIMPLE_TO_CHAR. Keep all three in step.
 */
export const SIMPLE_TO_CHAR: Record<string, string> = {
  on: 'power_state',
  active: 'active',
  status_active: 'status_active',
  brightness: 'brightness',
  hue: 'hue',
  saturation: 'saturation',
  color_temp: 'color_temperature',
  current_temp: 'current_temperature',
  heat_target: 'heating_threshold',
  cool_target: 'cooling_threshold',
  target_temp: 'target_temperature',
  locked: 'lock_current_state',
  lock_target: 'lock_target_state',
  alarm_state: 'security_system_current_state',
  alarm_target: 'security_system_target_state',
  door_state: 'current_door_state',
  door_target: 'target_door_state',
  obstruction: 'obstruction_detected',
  motion: 'motion_detected',
  contact: 'contact_state',
  battery: 'battery_level',
  low_battery: 'status_low_battery',
  volume: 'volume',
  mute: 'mute',
  speed: 'rotation_speed',
  target: 'target_position',
  hvac_mode: 'target_heater_cooler_state',
  hvac_state: 'current_heater_cooler_state',
};

/**
 * Every characteristic name the bridge reports is snake_case — all 130 keys of
 * `CharacteristicMapper.characteristicMap`, and every virtual_* name — so a
 * camelCase spelling can only have come from somewhere that camelCases on the
 * way out. The cloud GraphQL layer does exactly that: its MCP surface advertises
 * `virtualMode` and `filterByHome`, so an agent reading it reasonably writes
 * `relativeHumidity`, which then matches no event and no profile.
 *
 * A name already in snake_case has no capitals, so this leaves it alone.
 */
export function snakeCaseProp(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

/**
 * The name a HomeKit event would use for this characteristic.
 *
 * Anything already canonical passes through untouched, so this is safe to apply
 * to a name of unknown provenance — which is the point, since the caller
 * usually cannot tell which side of the bridge a name came from.
 */
export function canonicalCharacteristic(characteristicType: string): string {
  const alias = SIMPLE_TO_CHAR[characteristicType];
  if (alias) return alias;
  const snake = snakeCaseProp(characteristicType);
  return SIMPLE_TO_CHAR[snake] ?? snake;
}

/**
 * Simple names `state.set` accepts that the Mac app's native `setState` cannot
 * resolve in builds up to and including Mac 1.2.6 (build 80):
 * `CharacteristicMapper.simpleNameMap` only gained them in homecast#77, after
 * that release. The full characteristic name has always resolved, so rename on
 * the way in. Values need no conversion.
 *
 * Without this a thermostat setpoint written over REST, MCP or Home Assistant
 * reached the relay and failed there as "characteristic not found".
 */
const NATIVE_STATE_RENAMES: Record<string, string> = {
  target_temp: 'target_temperature',
};

type StateTree = Record<string, Record<string, Record<string, unknown>>>;

/**
 * A `state.set` tree with every property spelled so any native build resolves it.
 *
 * A garage door goes as HomeKit's own name and number, which native has taken
 * for longer than it has known the short name. Throws for a door_target that is
 * neither "open" nor "closed", so nothing downstream has to guess.
 */
export function nativeStateTree(state: StateTree): StateTree {
  const out: StateTree = {};
  for (const [room, accessories] of Object.entries(state)) {
    if (!accessories || typeof accessories !== 'object') {
      out[room] = accessories;
      continue;
    }
    out[room] = {};
    for (const [accessory, props] of Object.entries(accessories)) {
      if (!props || typeof props !== 'object') {
        out[room][accessory] = props;
        continue;
      }
      const renamed: Record<string, unknown> = {};
      for (const [prop, value] of Object.entries(props)) {
        if (prop === 'door_target') {
          if (value == null) continue;
          try {
            renamed.target_door_state = doorNumber(prop, value);
          } catch (e) {
            throw new Error(`${room}/${accessory}.${prop}: ${(e as Error).message}`);
          }
          continue;
        }
        renamed[NATIVE_STATE_RENAMES[prop] ?? prop] = value;
      }
      out[room][accessory] = renamed;
    }
  }
  return out;
}
