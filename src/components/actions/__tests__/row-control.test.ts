/**
 * What a tap on one accessory's row in a scene's sheet does: a switch for its
 * power, a word for a lock or a blind, nothing where one tap means nothing.
 */
import { describe, it, expect } from 'vitest';
import { accessoryRowControl, homeActionMembers } from '../catalog';
import type { HomeKitAccessory } from '@/native/homekit-bridge';

function acc(id: string, serviceType: string, chars: Array<[string, unknown, boolean?]>): HomeKitAccessory {
  return {
    id, name: id, category: 'Other', isReachable: true, homeId: 'home-1', roomName: 'Hall',
    services: [{
      id: `${id}-s`, name: id, serviceType,
      characteristics: chars.map(([type, value, writable = true]) => ({
        id: `${id}-${type}`, characteristicType: type, value: JSON.stringify(value), isReadable: true, isWritable: writable,
      })),
    }],
  } as unknown as HomeKitAccessory;
}

describe('accessoryRowControl', () => {
  it('gives anything with power its own switch, named for the characteristic it reports', () => {
    expect(accessoryRowControl(acc('lamp', 'lightbulb', [['power_state', true]])))
      .toEqual({ kind: 'power', characteristicType: 'power_state', on: true });
    expect(accessoryRowControl(acc('fan', 'fan', [['active', 0]])))
      .toEqual({ kind: 'power', characteristicType: 'active', on: false });
  });

  it('names a lock by what a press would do', () => {
    expect(accessoryRowControl(acc('door', 'lock', [['lock_current_state', 1], ['lock_target_state', 1]])))
      .toMatchObject({ kind: 'set', label: 'Unlock', characteristicType: 'lock_target_state', value: 0 });
    // Jammed or unknown is not locked: the press offered is Lock.
    expect(accessoryRowControl(acc('door', 'lock', [['lock_current_state', 2], ['lock_target_state', 1]])))
      .toMatchObject({ label: 'Lock', value: 1 });
  });

  it('opens a closed blind and closes an open one, in the hardware\'s own numbers', () => {
    // Most hardware counts 0 as fully open, so 100 is closed and the value
    // written to open it is 0 — the same per-accessory reading the Blinds
    // scene uses (see coveringStatus).
    expect(accessoryRowControl(acc('blind', 'window_covering', [['current_position', 100], ['target_position', 100]])))
      .toMatchObject({ kind: 'set', label: 'Open', characteristicType: 'target_position', value: 0 });
    expect(accessoryRowControl(acc('blind', 'window_covering', [['current_position', 40], ['target_position', 40]])))
      .toMatchObject({ label: 'Close', value: 100 });
  });

  it('offers nothing where a single tap has no sensible meaning, or nothing can be written', () => {
    expect(accessoryRowControl(acc('t', 'thermostat', [['target_heating_cooling_state', 1]]))).toBeNull();
    expect(accessoryRowControl(acc('alarm', 'security_system', [['security_system_target_state', 3]]))).toBeNull();
    expect(accessoryRowControl(acc('lamp', 'lightbulb', [['power_state', true, false]]))).toBeNull();
    expect(accessoryRowControl(null)).toBeNull();
  });

  it('is what each member of a Homecast scene carries', () => {
    const [member] = homeActionMembers('lights', [acc('lamp', 'lightbulb', [['power_state', false]])]);
    expect(member.control).toEqual({ kind: 'power', characteristicType: 'power_state', on: false });
  });
});
