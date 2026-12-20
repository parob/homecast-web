import { describe, it, expect, beforeEach } from 'vitest';
import { __resetTransits, noteCharacteristic } from '@/lib/transit';
import type { HomeKitAccessory, HomeKitScene } from '@/lib/graphql/types';
import {
  defaultSceneStyle, parseSceneActions, sceneActionsComplete, sceneMatch, sceneSummary,
  sceneTargets, sceneWrites, snapshotActions, valuesMatch, withCurrentValues,
} from '../scene-state';

const char = (characteristicType: string, value: unknown, extra: Record<string, unknown> = {}) => ({
  id: `C-${characteristicType}`, characteristicType, value, isReadable: true, isWritable: true,
  validValues: null, minValue: null, maxValue: null, stepValue: null, ...extra,
});

function accessory(id: string, serviceType: string, chars: ReturnType<typeof char>[], extra: Record<string, unknown> = {}) {
  return {
    id, name: id, homeId: 'H', category: serviceType, isReachable: true, roomId: 'R1', roomName: 'Living Room',
    services: [{ id: `S-${id}`, name: id, serviceType, characteristics: chars }],
    ...extra,
  } as unknown as HomeKitAccessory;
}

const lamp = (id: string, on: boolean, brightness = 50, extra = {}) => accessory(id, 'lightbulb', [
  char('power_state', on),
  char('brightness', brightness, { minValue: 0, maxValue: 100, stepValue: 1 }),
], extra);
const blind = (id: string, position: number) => accessory(id, 'window_covering', [
  char('target_position', position, { minValue: 0, maxValue: 100, stepValue: 1 }),
]);
const lock = (id: string, state: number) => accessory(id, 'lock', [
  char('lock_target_state', state, { validValues: [0, 1], minValue: 0, maxValue: 1, stepValue: 1 }),
]);

function scene(actions: unknown[], extra: Partial<HomeKitScene> = {}): HomeKitScene {
  return { id: 'SCENE', name: 'Movie Night', actionCount: actions.length, actions: JSON.stringify(actions), ...extra } as HomeKitScene;
}
const act = (accessoryId: string, characteristicType: string, targetValue: unknown) =>
  ({ accessoryId, accessoryName: accessoryId, characteristicType, targetValue: JSON.stringify(targetValue) });

describe('parseSceneActions', () => {
  it('reads the JSON string the cloud sends and the array Community sends', () => {
    const raw = [act('A', 'brightness', 20)];
    expect(parseSceneActions(scene(raw))[0].targetValue).toBe(20);
    expect(parseSceneActions({ ...scene(raw), actions: raw } as unknown as HomeKitScene)[0].targetValue).toBe(20);
  });

  it('answers with nothing rather than throwing on a scene with no actions or bad JSON', () => {
    expect(parseSceneActions(null)).toEqual([]);
    expect(parseSceneActions({ id: 'S', name: 'n', actionCount: 2, actions: '{not json' } as HomeKitScene)).toEqual([]);
  });
});

describe('sceneActionsComplete', () => {
  it('is false for a relay that sends only a count, and for a partial list', () => {
    expect(sceneActionsComplete({ id: 'S', name: 'n', actionCount: 3 } as HomeKitScene)).toBe(false);
    expect(sceneActionsComplete(scene([act('A', 'brightness', 20)], { actionCount: 2 }))).toBe(false);
    expect(sceneActionsComplete(scene([act('A', 'brightness', 20)]))).toBe(true);
  });
});

describe('valuesMatch', () => {
  it('reads 1 and true as the same answer', () => {
    expect(valuesMatch(true, 1)).toBe(true);
    expect(valuesMatch(false, 1)).toBe(false);
  });

  it('forgives a ranged value one percent of its range', () => {
    const brightness = { type: 'brightness', label: 'Brightness', kind: 'range' as const, min: 0, max: 100, step: 1 };
    expect(valuesMatch(20, 21, brightness)).toBe(true);
    expect(valuesMatch(20, 23, brightness)).toBe(false);
  });

  it('does not forgive an enum', () => {
    const mode = { type: 'heating_cooling_target', label: 'Mode', kind: 'enum' as const };
    expect(valuesMatch(1, 2, mode)).toBe(false);
  });

  it('cannot tell without a reading, which is not the same as no', () => {
    expect(valuesMatch(20, null)).toBeNull();
    expect(valuesMatch(20, undefined)).toBeNull();
  });
});

describe('sceneMatch', () => {
  const movie = scene([
    act('LAMP', 'power_state', true), act('LAMP', 'brightness', 20), act('BLIND', 'target_position', 0),
  ]);

  it('is on when every accessory is at its value', () => {
    expect(sceneMatch(movie, [lamp('LAMP', true, 20), blind('BLIND', 0)]))
      .toEqual({ total: 3, matching: 3, known: true, active: true, arriving: false });
  });

  it('is not on while one is elsewhere, and says how many are there', () => {
    const match = sceneMatch(movie, [lamp('LAMP', true, 20), blind('BLIND', 100)]);
    expect(match.active).toBe(false);
    expect(match.matching).toBe(2);
  });

  it('resolves an accessory whatever the case of its id', () => {
    expect(sceneMatch(scene([act('lamp', 'brightness', 20)]), [lamp('LAMP', true, 20)]).active).toBe(true);
  });

  it('matches power under whichever name the accessory reports it', () => {
    const onLamp = accessory('LAMP', 'lightbulb', [char('on', true)]);
    expect(sceneMatch(scene([act('LAMP', 'power_state', true)]), [onLamp]).active).toBe(true);
  });

  it('claims nothing about a scene it only holds part of', () => {
    const partial = scene([act('LAMP', 'brightness', 20)], { actionCount: 4 });
    expect(sceneMatch(partial, [lamp('LAMP', true, 20)])).toMatchObject({ known: false, active: false });
  });

  it('claims nothing when an action names an accessory that is not in the home', () => {
    expect(sceneMatch(scene([act('GHOST', 'brightness', 20)]), [])).toMatchObject({ known: false, active: false });
  });

  it('does not call an unreachable accessory already there', () => {
    const offline = lamp('LAMP', true, 20, { isReachable: false });
    expect(sceneMatch(scene([act('LAMP', 'brightness', 20)]), [offline]).active).toBe(false);
  });
});

describe('sceneTargets', () => {
  it('names the accessory, the property and the value in words', () => {
    const [row] = sceneTargets(scene([act('LAMP', 'brightness', 20)]), [lamp('LAMP', true, 20)]);
    expect(row).toMatchObject({ label: 'Brightness', targetText: '20%', matches: true, roomName: 'Living Room' });
  });

  it('falls back to the name the relay sent when the accessory is unknown', () => {
    const [row] = sceneTargets(scene([{ ...act('GHOST', 'power_state', false), accessoryName: 'Old Lamp' }]), []);
    expect(row.name).toBe('Old Lamp');
    expect(row.matches).toBeNull();
  });
});

describe('sceneSummary', () => {
  it('names up to two kinds, most numerous first', () => {
    const s = scene([act('L1', 'power_state', true), act('L2', 'power_state', true), act('B1', 'target_position', 0)]);
    expect(sceneSummary(s, [lamp('L1', true), lamp('L2', true), blind('B1', 0)])).toBe('2 lights, 1 blind');
  });

  it('counts an accessory once however many of its properties are set', () => {
    const s = scene([act('L1', 'power_state', true), act('L1', 'brightness', 20)]);
    expect(sceneSummary(s, [lamp('L1', true)])).toBe('1 light');
  });

  it('gives a plain count past two kinds', () => {
    const s = scene([act('L1', 'power_state', true), act('B1', 'target_position', 0), act('K1', 'lock_target_state', 1)]);
    expect(sceneSummary(s, [lamp('L1', true), blind('B1', 0), lock('K1', 1)])).toBe('3 accessories');
  });

  it('falls back to the action count when the relay sends no actions', () => {
    expect(sceneSummary({ id: 'S', name: 'n', actionCount: 4 } as HomeKitScene, [])).toBe('4 actions');
    expect(sceneSummary({ id: 'S', name: 'n', actionCount: 1 } as HomeKitScene, [])).toBe('1 action');
  });
});

describe('defaultSceneStyle', () => {
  it('follows the built-in type Apple Home gives a scene', () => {
    expect(defaultSceneStyle(scene([], { actionSetType: 'HMActionSetTypeSleep' }), [])).toEqual({ icon: 'moon', color: 'indigo' });
    expect(defaultSceneStyle(scene([], { actionSetType: 'HMActionSetTypeWakeUp' }), []).icon).toBe('sunrise');
  });

  it('follows what the scene controls when it is all one kind', () => {
    expect(defaultSceneStyle(scene([act('L1', 'power_state', true)]), [lamp('L1', true)])).toEqual({ icon: 'lightbulb', color: 'yellow' });
    expect(defaultSceneStyle(scene([act('B1', 'target_position', 0)]), [blind('B1', 0)]).icon).toBe('blinds');
  });

  it('stays the neutral bolt for a mixed scene, and never reads the name', () => {
    const mixed = scene([act('L1', 'power_state', true), act('B1', 'target_position', 0)], { name: 'Good Night Moon' });
    expect(defaultSceneStyle(mixed, [lamp('L1', true), blind('B1', 0)])).toEqual({ icon: 'bolt', color: 'amber' });
  });
});

describe('snapshotActions', () => {
  it('captures what is on, with its brightness, and nothing that is off', () => {
    const actions = snapshotActions([lamp('ON', true, 35), lamp('OFF', false, 80), blind('B', 100)]);
    expect(actions).toEqual([
      { accessoryId: 'ON', characteristicType: 'power_state', targetValue: true },
      { accessoryId: 'ON', characteristicType: 'brightness', targetValue: 35 },
    ]);
  });

  it('leaves out an accessory that cannot answer', () => {
    expect(snapshotActions([lamp('GONE', true, 35, { isReachable: false })])).toEqual([]);
  });

  it('leaves out a virtual accessory, which Apple Home has nowhere to save', () => {
    // On, reachable and writable — and still not something an Apple Home scene
    // can hold. Decided by the flag, so a real switch that happens to share its
    // name or type is unaffected.
    const virtual = lamp('V', true, 35, { isVirtual: true });
    expect(snapshotActions([virtual, lamp('REAL', true, 35)]).map(a => a.accessoryId)).toEqual(['REAL', 'REAL']);
  });
});

describe('withCurrentValues', () => {
  it('resets each action to what its accessory is doing now', () => {
    const next = withCurrentValues(
      [{ accessoryId: 'L', characteristicType: 'brightness', targetValue: 100 },
       { accessoryId: 'L', characteristicType: 'power_state', targetValue: false }],
      [lamp('L', true, 35)],
    );
    expect(next.map(a => a.targetValue)).toEqual([35, true]);
  });

  it('keeps the value it had when there is no reading', () => {
    const before = [{ accessoryId: 'GHOST', characteristicType: 'brightness', targetValue: 60 }];
    expect(withCurrentValues(before, [])).toEqual(before);
  });
});

describe('sceneWrites', () => {
  it('turns actions into writes addressed by the canonical name, remembering the old value', () => {
    const [write] = sceneWrites([{ accessoryId: 'l', characteristicType: 'brightness', targetValue: 20 }], [lamp('L', true, 35)]);
    expect(write).toMatchObject({ accessoryId: 'L', characteristicType: 'brightness', value: 20, previousValue: 35, reachable: true });
  });

  it('skips an action with nowhere to go', () => {
    expect(sceneWrites([{ accessoryId: 'GHOST', characteristicType: 'brightness', targetValue: 20 }], [])).toEqual([]);
  });
});

describe('an accessory that takes time to get there', () => {
  beforeEach(() => { __resetTransits(); });

  /** A blind with a reading of where it is, apart from where it has been told to go. */
  const travelling = (id: string, current: number, target: number, positionState = 2, extra: Record<string, unknown> = {}) =>
    accessory(id, 'window_covering', [
      char('current_position', current, { isWritable: false }),
      char('target_position', target, { minValue: 0, maxValue: 100, stepValue: 1 }),
      char('position_state', positionState, { isWritable: false }),
    ], extra);
  const bolt = (id: string, current: number, target: number) => accessory(id, 'lock', [
    char('lock_current_state', current, { isWritable: false }),
    char('lock_target_state', target, { validValues: [0, 1], minValue: 0, maxValue: 1, stepValue: 1 }),
  ]);
  const shut = scene([act('BLIND', 'target_position', 100)]);

  /** The blind told to go to raw 100 from raw 40, as the cache hears it. */
  const tell = () => noteCharacteristic('BLIND', 'target_position', 100, type => (type === 'current_position' ? 40 : 2));

  it('is not on because a blind has been told to go — only once it is there', () => {
    // The regression: target_position changes the instant the scene is pressed
    // and the blind takes half a minute to follow. Matching the target lit the
    // scene before anything had moved.
    tell();
    const told = sceneMatch(shut, [travelling('BLIND', 40, 100, 1)]);
    expect(told.active).toBe(false);
    expect(told.arriving).toBe(true);

    expect(sceneMatch(shut, [travelling('BLIND', 100, 100)])).toMatchObject({ active: true, arriving: false });
  });

  it('is not on its way for a blind that only says it is moving', () => {
    // Halted short of the scene's value and still reporting "closing": told,
    // not there, and not getting there either.
    expect(sceneMatch(shut, [travelling('BLIND', 40, 100, 1)])).toMatchObject({ active: false, arriving: false });
  });

  it('is on once the blind is there, though nobody told us it was sent', () => {
    // A scene run through the relay: HomeKit reports no new target, so the one
    // we hold is an old one. The blind being where the scene puts it is enough.
    expect(sceneMatch(shut, [travelling('BLIND', 100, 0)]).active).toBe(true);
  });

  it('is on its way from the press, before the motor turns', () => {
    noteCharacteristic('BLIND', 'target_position', 100, type => (type === 'current_position' ? 40 : 2));
    expect(sceneMatch(shut, [travelling('BLIND', 40, 100)]).arriving).toBe(true);
  });

  it('is neither on nor on its way for a blind left short with nothing moving', () => {
    expect(sceneMatch(shut, [travelling('BLIND', 40, 100)])).toMatchObject({ active: false, arriving: false });
  });

  it('is not on its way while anything it names is simply elsewhere', () => {
    const both = scene([act('BLIND', 'target_position', 100), act('LAMP', 'power_state', true)]);
    tell();
    expect(sceneMatch(both, [travelling('BLIND', 40, 100, 1), lamp('LAMP', false)]).arriving).toBe(false);
    expect(sceneMatch(both, [travelling('BLIND', 40, 100, 1), lamp('LAMP', true)]).arriving).toBe(true);
  });

  it('holds a lock to its bolt, not to what it was told', () => {
    const lockUp = scene([act('DOOR', 'lock_target_state', 1)]);
    expect(sceneMatch(lockUp, [bolt('DOOR', 0, 1)]).active).toBe(false);
    expect(sceneMatch(lockUp, [bolt('DOOR', 1, 1)]).active).toBe(true);
  });

  it('holds an alarm to what it is, not to what it was told', () => {
    // An alarm told to arm that never did keeps Away as its target for good.
    const siren = (current: number, target: number) => accessory('ALARM', 'security_system', [
      char('security_system_current_state', current, { isWritable: false }),
      char('security_system_target_state', target, { validValues: [0, 1, 2, 3], minValue: 0, maxValue: 3, stepValue: 1 }),
    ]);
    const away = scene([act('ALARM', 'security_system_target_state', 1)]);
    expect(sceneMatch(away, [siren(3, 1)])).toMatchObject({ active: false, arriving: false });
    expect(sceneMatch(away, [siren(1, 1)]).active).toBe(true);
    // Armed somewhere the target never heard of.
    expect(sceneMatch(away, [siren(1, 3)]).active).toBe(true);

    noteCharacteristic('ALARM', 'security_system_target_state', 1, type => (type === 'security_system_current_state' ? 3 : 3));
    expect(sceneMatch(away, [siren(3, 1)])).toMatchObject({ active: false, arriving: true });
  });

  it('says what the scene sets a blind to in the blind\'s own direction', () => {
    // Most blinds count how far down they are, so 100 is closed; a Lutron
    // counts openness, so the same number is open. The tile already knows.
    expect(sceneTargets(shut, [travelling('BLIND', 0, 0)])[0].targetText).toBe('Closed');
    const lutron = accessory('BLIND', 'window_covering', [
      char('manufacturer', 'Lutron', { isWritable: false }),
      char('current_position', 0, { isWritable: false }),
      char('target_position', 0, { minValue: 0, maxValue: 100, stepValue: 1 }),
    ]);
    expect(sceneTargets(shut, [lutron])[0].targetText).toBe('Open');
    expect(sceneTargets(scene([act('BLIND', 'target_position', 30)]), [travelling('BLIND', 0, 0)])[0].targetText).toBe('30% closed');
  });
});
