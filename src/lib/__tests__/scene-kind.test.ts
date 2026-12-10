import { describe, it, expect, beforeEach } from 'vitest';
import { __resetTransits, noteCharacteristic } from '@/lib/transit';
import {
  blindsOf, blindsWrites, climateOf, climateWrites, levelOf, levelWrites, lockWrites, locksOf, powerWrites, sceneKindOf,
} from '../scene-kind';

type Char = [type: string, value: unknown, extra?: Record<string, unknown>];

function acc(id: string, serviceType: string, chars: Char[], name = id) {
  return {
    id, name, category: 'Other', isReachable: true,
    services: [{
      id: `${id}:svc`, name, serviceType,
      characteristics: chars.map(([type, value, extra]) => ({
        id: `${id}:${type}`, characteristicType: type, value, isReadable: true, isWritable: true, ...extra,
      })),
    }],
  } as never;
}

const light = (id: string, on: boolean, brightness?: number) =>
  acc(id, 'lightbulb', [['power_state', on], ...(brightness === undefined ? [] : [['brightness', brightness] as Char])]);
/** Most blinds count 0 as open: raw is how far down. */
const blind = (id: string, raw: number, name = id) => acc(id, 'window_covering', [['current_position', raw], ['target_position', raw]], name);
const lock = (id: string, locked: boolean) => acc(id, 'lock', [['lock_current_state', locked ? 1 : 0], ['lock_target_state', locked ? 1 : 0]]);
const ac = (id: string, active: 0 | 1, mode: 0 | 1 | 2, valid = [0, 1, 2]) =>
  acc(id, 'heater_cooler', [['active', active], ['target_heater_cooler_state', mode, { validValues: valid }], ['current_temperature', 24]]);
const thermostat = (id: string, mode: number, valid?: number[]) =>
  acc(id, 'thermostat', [['heating_cooling_target', mode, valid ? { validValues: valid } : {}], ['current_temperature', 19.5]]);

describe('which kind a scene is', () => {
  it('is the one kind every accessory is', () => {
    expect(sceneKindOf([light('a', true), light('b', false)])).toBe('light');
    expect(sceneKindOf([blind('a', 0)])).toBe('blinds');
    // A thermostat and an air conditioner are both a climate panel.
    expect(sceneKindOf([ac('a', 1, 2), thermostat('b', 1)])).toBe('climate');
  });

  it('is none when they mix, or there are none', () => {
    expect(sceneKindOf([light('a', true), lock('b', true)])).toBeNull();
    expect(sceneKindOf([])).toBeNull();
    expect(sceneKindOf([acc('s', 'switch', [['power_state', true]])])).toBeNull();
  });
});

describe('lights and fans together', () => {
  it('count the ones on and average their level', () => {
    expect(levelOf('light', [light('a', true, 80), light('b', true, 40), light('c', false, 100)]))
      .toEqual({ on: 2, total: 3, level: 60, dimmable: true });
  });

  it('turn the off ones on when set to a level, and set every level', () => {
    expect(levelWrites('light', [light('a', true, 80), light('b', false, 20)], 50)).toEqual([
      { accessoryId: 'a', characteristicType: 'brightness', value: 50 },
      { accessoryId: 'b', characteristicType: 'power_state', value: true },
      { accessoryId: 'b', characteristicType: 'brightness', value: 50 },
    ]);
  });

  it('read zero as off, and write only what changes', () => {
    expect(levelWrites('light', [light('a', true, 80), light('b', false, 20)], 0))
      .toEqual([{ accessoryId: 'a', characteristicType: 'power_state', value: false }]);
    expect(powerWrites([light('a', true), light('b', false)], true))
      .toEqual([{ accessoryId: 'b', characteristicType: 'power_state', value: true }]);
  });

  it('switch a fan that counts on as 1 with 1, not true', () => {
    const fan = acc('f', 'fan', [['active', 0], ['rotation_speed', 0]]);
    expect(powerWrites([fan], true)).toEqual([{ accessoryId: 'f', characteristicType: 'active', value: 1 }]);
  });
});

describe('blinds together', () => {
  beforeEach(() => { __resetTransits(); });

  it('count the closed ones and name the one part-way', () => {
    const r = blindsOf([blind('a', 100), blind('b', 40, 'Study Blind'), blind('c', 0)], a => (a as { name: string }).name);
    expect(r.closed).toBe(1);
    expect(r.partial).toEqual([{ accessoryId: 'b', name: 'Study Blind', closed: 40 }]);
    expect(r.coverage).toBe(47);
  });

  /** A blind told to close (raw 100) from raw 60, as the cache hears it. */
  const closing = (id: string) => {
    noteCharacteristic(id, 'target_position', 100, type => (type === 'position_state' ? 2 : 60));
    return acc(id, 'window_covering', [['current_position', 60], ['target_position', 100], ['position_state', 2]]);
  };

  it('know which are on their way, and read them all as one blind', () => {
    const r = blindsOf([blind('a', 100), closing('b'), blind('c', 0)], a => (a as { name: string }).name);
    // On its way is neither closed nor part-way: it is not at rest anywhere.
    expect(r).toMatchObject({ closed: 1, partial: [], moving: 1, opening: 0 });
    expect(r.state).toMatchObject({ moving: true, opening: false });
  });

  it('do not take a blind for moving because it says so and nothing was asked', () => {
    // Halted half-way and still reporting "closing", with its target at the
    // far end: it is part-way and at rest, and closing it is a real order.
    const halted = acc('b', 'window_covering', [['current_position', 60], ['target_position', 100], ['position_state', 1]], 'Living');
    const r = blindsOf([halted], a => (a as { name: string }).name);
    expect(r).toMatchObject({ moving: 0, partial: [{ accessoryId: 'b', name: 'Living', closed: 60 }] });
    expect(blindsWrites([halted], 0)).toEqual([{ accessoryId: 'b', characteristicType: 'target_position', value: 100 }]);
  });

  it('do not tell a blind again that is already on its way there', () => {
    const b = closing('b');
    expect(blindsWrites([b, blind('c', 0)], 0)).toEqual([
      { accessoryId: 'c', characteristicType: 'target_position', value: 100 },
    ]);
    // …but turning it round is a real order.
    expect(blindsWrites([b], 100)).toEqual([
      { accessoryId: 'b', characteristicType: 'target_position', value: 0 },
    ]);
  });

  it('send each blind the position in its own direction, and skip the ones there', () => {
    const lutron = acc('l', 'window_covering', [['current_position', 100], ['target_position', 100], ['manufacturer', 'Lutron']]);
    // Closing: most hardware to 100 (all the way down); Lutron counts openness, so 0.
    expect(blindsWrites([blind('a', 100), blind('b', 40), lutron], 0)).toEqual([
      { accessoryId: 'b', characteristicType: 'target_position', value: 100 },
      { accessoryId: 'l', characteristicType: 'target_position', value: 0 },
    ]);
  });
});

describe('locks together', () => {
  beforeEach(() => { __resetTransits(); });

  it('count the unlocked and lock only those', () => {
    const doors = [lock('front', false), lock('back', true)];
    expect(locksOf(doors)).toMatchObject({ unlocked: 1, total: 2, locking: 0 });
    expect(lockWrites(doors)).toEqual([{ accessoryId: 'front', characteristicType: 'lock_target_state', value: 1 }]);
  });

  it('do not tell a lock to lock that is already on its way there', () => {
    const doors = [lock('front', false), lock('side', false)];
    // The front door has been told, by anything — its own tile, a scene.
    noteCharacteristic('front', 'lock_target_state', true, type => (type === 'lock_current_state' ? 0 : 0));
    expect(locksOf(doors)).toMatchObject({ unlocked: 2, locking: 1 });
    expect(lockWrites(doors)).toEqual([{ accessoryId: 'side', characteristicType: 'lock_target_state', value: 1 }]);
  });

  it('read one lock in the words its own tile uses', () => {
    const door = lock('front', false);
    expect(locksOf([door]).state).toEqual({ locked: false, jammed: false, changing: null });
    noteCharacteristic('front', 'lock_target_state', 1, () => 0);
    expect(locksOf([door]).state).toEqual({ locked: false, jammed: false, changing: 'locking' });
  });
});

describe('thermostats together', () => {
  it('read the mode they share, or none when they differ', () => {
    expect(climateOf([ac('a', 0, 2), thermostat('b', 0)]).mode).toBe('off');
    expect(climateOf([ac('a', 1, 2), thermostat('b', 1)]).mode).toBeNull();
    expect(climateOf([ac('a', 1, 1), thermostat('b', 1)]).running).toBe(2);
  });

  it('offer what any of them can do', () => {
    // A cool-only AC and a heat-only boiler: between them, off, heat and cool.
    expect(climateOf([ac('a', 1, 2, [2]), thermostat('b', 1, [0, 1])]).offers).toEqual(['off', 'heat', 'cool']);
  });

  it('start an air conditioner that is off when given a mode, and set a thermostat by index', () => {
    expect(climateWrites([ac('a', 0, 2), thermostat('b', 0)], 'heat')).toEqual([
      { accessoryId: 'a', characteristicType: 'active', value: 1 },
      { accessoryId: 'a', characteristicType: 'target_heater_cooler_state', value: 1 },
      { accessoryId: 'b', characteristicType: 'heating_cooling_target', value: 1 },
    ]);
  });

  it('turn off with the power on an air conditioner, and skip a unit that cannot take the mode', () => {
    expect(climateWrites([ac('a', 1, 2), thermostat('b', 1)], 'off')).toEqual([
      { accessoryId: 'a', characteristicType: 'active', value: 0 },
      { accessoryId: 'b', characteristicType: 'heating_cooling_target', value: 0 },
    ]);
    expect(climateWrites([thermostat('boiler', 0, [0, 1])], 'cool')).toEqual([]);
  });

  it('read one unit as its room', () => {
    expect(climateOf([thermostat('b', 1)]).now).toBe(19.5);
    expect(climateOf([thermostat('b', 1), thermostat('c', 1)]).now).toBeNull();
  });
});
