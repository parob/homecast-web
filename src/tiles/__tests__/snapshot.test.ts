import { describe, expect, it } from 'vitest';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { accessorySnapshot, homeSnapshot } from '../snapshot';

const accessory = (over: Partial<HomeKitAccessory> & { chars?: [string, unknown][]; service?: string }): HomeKitAccessory => ({
  id: over.id ?? 'a1', name: over.name ?? 'Thing', category: over.category ?? 'Other', isReachable: over.isReachable ?? true, roomId: over.roomId, roomName: over.roomName,
  services: [
    { serviceType: 'accessory_information', characteristics: [{ characteristicType: 'serial_number', value: 'S1' }] },
    { serviceType: over.service ?? 'switch', characteristics: (over.chars ?? []).map(([characteristicType, value]) => ({ characteristicType, value })) },
  ] as HomeKitAccessory['services'],
});

describe('an accessory, as a tile program is handed it', () => {
  it('reads a light: plain names beside HomeKit\'s own', () => {
    const light = accessorySnapshot(accessory({ name: 'Lamp', service: 'lightbulb', chars: [['power_state', true], ['brightness', 80]] }));
    expect(light).toMatchObject({ name: 'Lamp', kind: 'light', reachable: true, readings: { on: true, power_state: true, brightness: 80 } });
    expect(light.readings.serial_number).toBeUndefined();
  });

  it('reads values the dashboard holds as JSON text', () => {
    const sensor = accessorySnapshot(accessory({ service: 'temperature_sensor', chars: [['current_temperature', '20.5'], ['relative_humidity', '48']] }));
    expect(sensor.kind).toBe('sensor');
    expect(sensor.readings).toMatchObject({ temperature: 20.5, humidity: 48 });
  });

  it('says open, locked and motion in plain words', () => {
    expect(accessorySnapshot(accessory({ service: 'contact_sensor', chars: [['contact_state', 1]] })).readings.open).toBe(true);
    expect(accessorySnapshot(accessory({ service: 'contact_sensor', chars: [['contact_state', 0]] })).readings.open).toBe(false);
    expect(accessorySnapshot(accessory({ service: 'garage_door_opener', chars: [['current_door_state', 0]] })).readings.open).toBe(true);
    expect(accessorySnapshot(accessory({ service: 'garage_door_opener', chars: [['current_door_state', 1]] })).readings.open).toBe(false);
    expect(accessorySnapshot(accessory({ service: 'lock_mechanism', chars: [['lock_current_state', 1]] })).readings.locked).toBe(true);
    expect(accessorySnapshot(accessory({ service: 'lock_mechanism', chars: [['lock_current_state', 0]] })).readings.locked).toBe(false);
    expect(accessorySnapshot(accessory({ service: 'motion_sensor', chars: [['motion_detected', true]] })).readings.motion).toBe(true);
  });

  it('says a leak, smoke and a low battery in plain words', () => {
    expect(accessorySnapshot(accessory({ service: 'leak_sensor', chars: [['leak_detected', 1]] })).readings.leak).toBe(true);
    expect(accessorySnapshot(accessory({ service: 'smoke_sensor', chars: [['smoke_detected', 0]] })).readings.smoke).toBe(false);
    expect(accessorySnapshot(accessory({ chars: [['battery_level', 14]] })).readings).toMatchObject({ battery: 14, low_battery: true });
    expect(accessorySnapshot(accessory({ chars: [['battery_level', 80], ['status_low_battery', 1]] })).readings.low_battery).toBe(true);
    expect(accessorySnapshot(accessory({ chars: [['battery_level', 80]] })).readings.low_battery).toBe(false);
    expect('low_battery' in accessorySnapshot(accessory({ chars: [['power_state', true]] })).readings).toBe(false);
  });

  it('gives no plain name to what an accessory does not have', () => {
    const lamp = accessorySnapshot(accessory({ service: 'lightbulb', chars: [['power_state', false]] }));
    expect(Object.keys(lamp.readings).sort()).toEqual(['on', 'power_state']);
  });

  it('reads a virtual accessory\'s value', () => {
    const counter = accessorySnapshot({ ...accessory({ chars: [['virtual_count', 5]] }), virtualType: 'counter' } as HomeKitAccessory);
    expect(counter).toMatchObject({ kind: 'virtual', readings: { value: 5 } });
  });
});

describe('a home, as a tile program is handed it', () => {
  it('carries its rooms and puts each accessory in one', () => {
    const home = homeSnapshot('County Hall', [accessory({ id: 'a1', roomId: 'r1' }), accessory({ id: 'a2' })], [{ id: 'r1', name: 'Kitchen' }]);
    expect(home.name).toBe('County Hall');
    expect(home.rooms).toEqual([{ id: 'r1', name: 'Kitchen' }]);
    expect(home.accessories.map((a) => [a.id, a.room])).toEqual([['a1', 'Kitchen'], ['a2', undefined]]);
  });

  it('leaves out a tile standing in a room as a card', () => {
    const standIn = { ...accessory({ id: 't1' }), homecastTile: { id: 't1' } } as HomeKitAccessory;
    expect(homeSnapshot('H', [standIn, accessory({ id: 'a1' })], []).accessories.map((a) => a.id)).toEqual(['a1']);
  });

  it('is plain data', () => {
    const home = homeSnapshot('H', [accessory({ chars: [['power_state', true]] })], [{ id: 'r1', name: 'Kitchen' }]);
    expect(JSON.parse(JSON.stringify(home))).toEqual(home);
  });
});
