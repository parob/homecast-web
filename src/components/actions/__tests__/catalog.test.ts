import { describe, it, expect, beforeEach } from 'vitest';
import { __resetTransits, noteCharacteristic } from '@/lib/transit';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { deriveHomeActions, homeActionMembers, isOn, HOME_ACTION_ORDER } from '../catalog';

type Char = { characteristicType: string; value: unknown; isWritable?: boolean };

function acc(id: string, services: Array<{ serviceType: string; characteristics: Char[] }>): HomeKitAccessory {
  return {
    id,
    name: id,
    roomName: 'Room',
    category: 'other',
    isReachable: true,
    services: services.map((s, i) => ({
      id: `${id}-svc-${i}`,
      name: s.serviceType,
      serviceType: s.serviceType,
      characteristics: s.characteristics.map((c, j) => ({
        id: `${id}-char-${i}-${j}`,
        characteristicType: c.characteristicType,
        value: c.value,
        isReadable: true,
        isWritable: c.isWritable ?? true,
      })),
    })),
  } as HomeKitAccessory;
}

const light = (id: string, on: unknown, charName = 'power_state') =>
  acc(id, [{ serviceType: 'lightbulb', characteristics: [{ characteristicType: charName, value: on }] }]);

/** manufacturer/model live on accessory_information and decide position semantics. */
function blind(id: string, currentPosition: number, manufacturer: string): HomeKitAccessory {
  return acc(id, [
    { serviceType: 'accessory_information', characteristics: [
      { characteristicType: 'manufacturer', value: manufacturer },
      { characteristicType: 'model', value: 'Shade' },
    ] },
    { serviceType: 'window_covering', characteristics: [
      { characteristicType: 'current_position', value: currentPosition },
      { characteristicType: 'target_position', value: currentPosition },
    ] },
  ]);
}

const lock = (id: string, currentState: number) =>
  acc(id, [{ serviceType: 'lock', characteristics: [
    { characteristicType: 'lock_current_state', value: currentState },
    { characteristicType: 'lock_target_state', value: currentState === 1 },
  ] }]);

const find = (list: ReturnType<typeof deriveHomeActions>, id: string) => list.find(a => a.id === id);
const writesOf = (list: ReturnType<typeof deriveHomeActions>, id: string) =>
  find(list, id)?.steps.flatMap(s => s.writes) ?? [];

describe('isOn', () => {
  it('accepts every encoding a device might report', () => {
    for (const v of [true, 1, '1', 'true']) expect(isOn(v)).toBe(true);
    for (const v of [false, 0, '0', 'false', null, undefined, '']) expect(isOn(v)).toBe(false);
  });
});

describe('deriveHomeActions — lights', () => {
  it('offers "off" while any light is on, and writes only the ones that are on', () => {
    const actions = deriveHomeActions([light('a', true), light('b', false), light('c', true)]);
    const lights = find(actions, 'lights')!;

    expect(lights.turningOn).toBe(false);
    // The label names the set now, not the press: the toggle owns the direction
    // and a title that flipped under it would describe the wrong half.
    expect(lights.label).toBe('All lights');
    expect(lights.subtitle).toBe('2 of 3 on');
    expect(lights.disabled).toBe(false);

    const writes = writesOf(actions, 'lights');
    expect(writes.map(w => w.accessoryId).sort()).toEqual(['a', 'c']);
    expect(writes.every(w => w.value === false)).toBe(true);
    expect(writes.every(w => w.characteristicType === 'power_state')).toBe(true);
  });

  it('flips to "on" only once every light is off', () => {
    const actions = deriveHomeActions([light('a', false), light('b', false)]);
    const lights = find(actions, 'lights')!;
    expect(lights.turningOn).toBe(true);
    expect(lights.label).toBe('All lights');
    expect(lights.subtitle).toBe('All off');
    expect(writesOf(actions, 'lights').every(w => w.value === true)).toBe(true);
  });

  it('gives a running label that follows the same direction as the label', () => {
    expect(find(deriveHomeActions([light('a', true)]), 'lights')!.runningLabel)
      .toBe('Turning off');
    expect(find(deriveHomeActions([light('a', false)]), 'lights')!.runningLabel)
      .toBe('Turning on');
  });

  it('canonicalises an `on`-reporting light but remembers the reported name', () => {
    const writes = writesOf(deriveHomeActions([light('a', true, 'on')]), 'lights');
    expect(writes[0].characteristicType).toBe('power_state');
    expect(writes[0].reportedCharacteristicType).toBe('on');
  });

  it('includes an unreachable light rather than quietly leaving it on', () => {
    // isReachable goes stale often, and "all lights off" that skips devices is
    // worse than one that tries and reports the failures.
    const offline = { ...light('a', true), isReachable: false };
    const writes = writesOf(deriveHomeActions([offline, light('b', true)]), 'lights');
    expect(writes.map(w => w.accessoryId).sort()).toEqual(['a', 'b']);
  });

  it('skips a light whose power characteristic is read-only', () => {
    const readOnly = acc('a', [{ serviceType: 'lightbulb', characteristics: [
      { characteristicType: 'power_state', value: true, isWritable: false },
    ] }]);
    expect(find(deriveHomeActions([readOnly]), 'lights')).toBeUndefined();
  });
});

describe('deriveHomeActions — service-type priority', () => {
  it('puts a light that also exposes a switch service in Lights only, written once', () => {
    const hybrid = acc('a', [
      { serviceType: 'switch', characteristics: [{ characteristicType: 'power_state', value: true }] },
      { serviceType: 'lightbulb', characteristics: [{ characteristicType: 'power_state', value: true }] },
    ]);
    const actions = deriveHomeActions([hybrid]);

    expect(writesOf(actions, 'lights').map(w => w.accessoryId)).toEqual(['a']);
    expect(find(actions, 'switches')).toBeUndefined();
    // and exactly one write reaches it overall, ignoring the everything-off duplicate bucket
    expect(writesOf(actions, 'lights')).toHaveLength(1);
  });
});

describe('deriveHomeActions — blinds', () => {
  beforeEach(() => { __resetTransits(); });

  it('closes a mixed-vendor pair in opposite raw directions', () => {
    // Lutron counts 0 = closed; most other hardware counts 0 = open.
    const actions = deriveHomeActions([blind('lutron', 80, 'Lutron'), blind('aqara', 20, 'Aqara')]);
    const blinds = find(actions, 'blinds')!;

    expect(blinds.turningOn).toBe(false);
    expect(blinds.label).toBe('Close all blinds');

    const writes = writesOf(actions, 'blinds');
    expect(writes.find(w => w.accessoryId === 'lutron')!.value).toBe(0);
    expect(writes.find(w => w.accessoryId === 'aqara')!.value).toBe(100);
  });

  it('goes by where the blinds are heading, once they have been told', () => {
    // Half a minute after "Close all blinds" every blind is still open and on
    // its way down. Reading where they were, the card went on counting them
    // open and offered to close them again — the order they were already obeying.
    // Told to close (raw 100 on a blind that counts coverage) from where each
    // stood, as the cache hears it — the move in flight is what makes a blind
    // "on its way", never what it has stored about moving.
    const closing = (id: string, coverage: number) => {
      noteCharacteristic(id, 'target_position', 100, type => (type === 'position_state' ? 2 : coverage));
      return acc(id, [
        { serviceType: 'window_covering', characteristics: [
          { characteristicType: 'current_position', value: coverage },
          { characteristicType: 'target_position', value: 100 },
          { characteristicType: 'position_state', value: 2 },
        ] },
      ]);
    };
    const blinds = find(deriveHomeActions([closing('a', 20), closing('b', 55)]), 'blinds')!;

    expect(blinds.subtitle).toBe('2 closing');
    // The press worth having now is the one that turns them round.
    expect(blinds.label).toBe('Open all blinds');
    expect(blinds.turningOn).toBe(true);
    expect(blinds.targetCount).toBe(2);
  });

  it('gives each blind\'s row the reading its own tile shows', () => {
    noteCharacteristic('a', 'target_position', 100, type => (type === 'position_state' ? 2 : 45));
    const closing = acc('a', [
      { serviceType: 'window_covering', characteristics: [
        { characteristicType: 'current_position', value: 45 },
        { characteristicType: 'target_position', value: 100 },
        { characteristicType: 'position_state', value: 2 },
      ] },
    ]);
    const [row] = homeActionMembers('blinds', [closing]);
    expect(row.covering).toMatchObject({ openness: 55, target: 0, moving: true, opening: false, headingKnown: true });
    // On its way down, the row's own button offers Open, as the tile's does.
    expect(row.control).toMatchObject({ kind: 'set', label: 'Open', value: 0 });
  });

  it('opens both in opposite raw directions when everything is shut', () => {
    const actions = deriveHomeActions([blind('lutron', 0, 'Lutron'), blind('aqara', 100, 'Aqara')]);
    const blinds = find(actions, 'blinds')!;

    expect(blinds.turningOn).toBe(true);
    expect(blinds.label).toBe('Open all blinds');
    expect(blinds.subtitle).toBe('All closed');

    const writes = writesOf(actions, 'blinds');
    expect(writes.find(w => w.accessoryId === 'lutron')!.value).toBe(100);
    expect(writes.find(w => w.accessoryId === 'aqara')!.value).toBe(0);
  });
});

describe('deriveHomeActions — locks', () => {
  it('is one-way: locks what is open and never emits an unlock', () => {
    const actions = deriveHomeActions([lock('a', 0), lock('b', 1)]);
    const locks = find(actions, 'locks')!;

    expect(locks.label).toBe('Lock up');
    expect(locks.subtitle).toBe('1 of 2 unlocked');
    const writes = writesOf(actions, 'locks');
    expect(writes.map(w => w.accessoryId)).toEqual(['a']);
    expect(writes.every(w => w.value === true)).toBe(true);
  });

  it('stays present but disabled once everything is locked', () => {
    const locks = find(deriveHomeActions([lock('a', 1), lock('b', 1)]), 'locks')!;
    expect(locks.disabled).toBe(true);
    expect(locks.subtitle).toBe('All locked');
    expect(locks.steps.flatMap(s => s.writes)).toHaveLength(0);
  });

  it('treats a jammed lock as not locked', () => {
    const locks = find(deriveHomeActions([lock('a', 2)]), 'locks')!;
    expect(locks.disabled).toBe(false);
    expect(locks.subtitle).toBe('1 of 1 unlocked');
  });
});

describe('deriveHomeActions — climate', () => {
  it('turns a thermostat off through heating_cooling_target', () => {
    const thermostat = acc('t', [{ serviceType: 'thermostat', characteristics: [
      { characteristicType: 'heating_cooling_target', value: 1 },
    ] }]);
    const writes = writesOf(deriveHomeActions([thermostat]), 'climate-off');
    expect(writes).toEqual([expect.objectContaining({
      accessoryId: 't', characteristicType: 'heating_cooling_target', value: 0, previousValue: 1,
    })]);
  });

  it('turns a heater/cooler off through active', () => {
    const hc = acc('h', [{ serviceType: 'heater_cooler', characteristics: [
      { characteristicType: 'active', value: true },
    ] }]);
    const writes = writesOf(deriveHomeActions([hc]), 'climate-off');
    expect(writes).toEqual([expect.objectContaining({
      accessoryId: 'h', characteristicType: 'active', value: false,
    })]);
  });

  it('is disabled when everything is already off', () => {
    const thermostat = acc('t', [{ serviceType: 'thermostat', characteristics: [
      { characteristicType: 'heating_cooling_target', value: 0 },
    ] }]);
    const climate = find(deriveHomeActions([thermostat]), 'climate-off')!;
    expect(climate.disabled).toBe(true);
    expect(climate.subtitle).toBe('All off');
  });
});

describe('deriveHomeActions — security', () => {
  beforeEach(() => { __resetTransits(); });

  const system = (id: string, current: number, target: number = current) =>
    acc(id, [{ serviceType: 'security_system', characteristics: [
      { characteristicType: 'security_system_current_state', value: current, isWritable: false },
      { characteristicType: 'security_system_target_state', value: target },
    ] }]);
  /** The alarm told to change, the way the cache hears it: before the value lands. */
  const tell = (id: string, target: number, current: number) =>
    noteCharacteristic(id, 'security_system_target_state', target, type => (
      type === 'security_system_current_state' ? current : undefined
    ));

  it('arms to Away when everything is disarmed, and confirms', () => {
    const actions = deriveHomeActions([system('a', 3)]);
    const security = find(actions, 'security')!;
    expect(security.turningOn).toBe(true);
    expect(security.label).toBe('Arm security');
    expect(security.subtitle).toBe('Disarmed');
    expect(security.confirm).toBeTruthy();
    expect(writesOf(actions, 'security')[0].value).toBe(1);
  });

  it('disarms when any system is armed, and confirms', () => {
    const actions = deriveHomeActions([system('a', 1), system('b', 3)]);
    const security = find(actions, 'security')!;
    expect(security.turningOn).toBe(false);
    expect(security.label).toBe('Disarm security');
    expect(security.subtitle).toBe('1 of 2 armed');
    expect(security.confirm).toBeTruthy();
    expect(writesOf(actions, 'security').map(w => w.accessoryId)).toEqual(['a']);
    expect(writesOf(actions, 'security')[0].value).toBe(3);
  });

  it('offers Disarm for a triggered system, not Arm', () => {
    const actions = deriveHomeActions([system('a', 4)]);
    const security = find(actions, 'security')!;
    expect(security.label).toBe('Disarm security');
    expect(security.subtitle).toBe('Triggered');
  });

  it('arms an alarm that holds an order to arm it never acted on', () => {
    // Seen 2026-12-20: target Away, state Disarmed, for days. The
    // writes were chosen by target, so there were none: a disabled card, and a
    // sheet reading "Already armed" over a row that said "Disarmed".
    const stuck = [system('a', 3, 1)];
    const actions = deriveHomeActions(stuck);
    const security = find(actions, 'security')!;
    expect(security.label).toBe('Arm security');
    expect(security.subtitle).toBe('Disarmed');
    expect(security.disabled).toBe(false);
    expect(writesOf(actions, 'security')).toMatchObject([{ accessoryId: 'a', value: 1 }]);
    expect(homeActionMembers('security', stuck)[0].state).toBe('Disarmed');
  });

  it('disarms an alarm that was armed somewhere its target never heard of', () => {
    // The same fault the other way round: armed at its own keypad.
    const actions = deriveHomeActions([system('a', 1, 3)]);
    const security = find(actions, 'security')!;
    expect(security.label).toBe('Disarm security');
    expect(security.subtitle).toBe('Armed');
    expect(writesOf(actions, 'security')).toMatchObject([{ accessoryId: 'a', value: 3 }]);
  });

  it('never has nothing to do', () => {
    // Every combination of what an alarm is and what it was told: the press
    // always writes to at least one, so the sheet never says "Already armed".
    for (const current of [0, 1, 2, 3, 4]) {
      for (const target of [0, 1, 2, 3]) {
        const security = find(deriveHomeActions([system('a', current, target)]), 'security')!;
        expect(security.disabled, `${current}/${target}`).toBe(false);
        expect(security.turningOn, `${current}/${target}`).toBe(current === 3);
      }
    }
  });

  it('says an alarm is arming while it counts down, and offers to call it off', () => {
    tell('a', 1, 3);
    const arming = [system('a', 3, 1)];
    const actions = deriveHomeActions(arming);
    const security = find(actions, 'security')!;
    expect(security.subtitle).toBe('Arming');
    // Not told to arm a second time: the press on offer is the other one.
    expect(security.label).toBe('Disarm security');
    expect(writesOf(actions, 'security')).toMatchObject([{ accessoryId: 'a', value: 3 }]);
    expect(homeActionMembers('security', arming)[0].state).toBe('Arming…');
  });

  it('counts the ones on their way when there are several', () => {
    tell('a', 1, 3);
    tell('b', 1, 3);
    const security = find(deriveHomeActions([system('a', 3, 1), system('b', 3, 1), system('c', 3)]), 'security')!;
    expect(security.subtitle).toBe('2 arming');
    // The third is told nothing by Disarm: it is already there.
    expect(security.steps.flatMap(s => s.writes).map(w => w.accessoryId)).toEqual(['a', 'b']);
  });

  it('says an alarm is disarming, and leaves it alone', () => {
    tell('a', 3, 1);
    const actions = deriveHomeActions([system('a', 1, 3), system('b', 1)]);
    const security = find(actions, 'security')!;
    expect(security.label).toBe('Disarm security');
    expect(writesOf(actions, 'security').map(w => w.accessoryId)).toEqual(['b']);
    expect(homeActionMembers('security', [system('a', 1, 3)])[0].state).toBe('Disarming…');
  });
});

describe('deriveHomeActions — everything off', () => {
  const fan = (id: string, on: boolean) =>
    acc(id, [{ serviceType: 'fan', characteristics: [{ characteristicType: 'active', value: on }] }]);
  const outlet = (id: string, on: boolean) =>
    acc(id, [{ serviceType: 'outlet', characteristics: [{ characteristicType: 'power_state', value: on }] }]);

  it('covers lights, fans, switches and outlets but never locks, blinds or security', () => {
    const actions = deriveHomeActions([
      light('l', true), fan('f', true), outlet('o', true),
      lock('k', 0), blind('b', 80, 'Lutron'),
    ]);
    const ids = writesOf(actions, 'everything-off').map(w => w.accessoryId).sort();
    expect(ids).toEqual(['f', 'l', 'o']);
  });

  it('stays present but disabled when nothing is on, rather than vanishing mid-press', () => {
    const everything = find(deriveHomeActions([light('l', false), fan('f', false)]), 'everything-off')!;
    expect(everything.disabled).toBe(true);
    expect(everything.subtitle).toBe('All off');
  });
});

describe('deriveHomeActions — shape', () => {
  it('returns nothing for a home of sensors only', () => {
    const sensor = acc('s', [{ serviceType: 'motion_sensor', characteristics: [
      { characteristicType: 'motion_detected', value: true, isWritable: false },
    ] }]);
    expect(deriveHomeActions([sensor])).toEqual([]);
  });

  it('returns nothing for an empty home', () => {
    expect(deriveHomeActions([])).toEqual([]);
  });

  it('emits actions in catalog order', () => {
    const actions = deriveHomeActions([light('l', true), lock('k', 0), blind('b', 80, 'Lutron')]);
    const order = actions.map(a => a.id);
    expect(order).toEqual([...HOME_ACTION_ORDER].filter(id => order.includes(id)));
  });
});

describe('two-way actions carry both directions', () => {
  const toggleOf = (list: ReturnType<typeof deriveHomeActions>, id: string) => find(list, id)!.toggle!;
  const idsOf = (steps: { writes: { accessoryId: string }[] }[]) =>
    steps.flatMap(s => s.writes).map(w => w.accessoryId).sort();

  it('reports mixed, and writes only what each direction would change', () => {
    // `steps` alone could never drive a switch: it holds one direction, the one
    // the catalog chose. A toggle hands that choice to the user, so both have
    // to exist before either is asked for.
    const actions = deriveHomeActions([light('a', true), light('b', false), light('c', true)]);
    const toggle = toggleOf(actions, 'lights');

    expect(toggle.state).toBe('mixed');
    expect(toggle.onCount).toBe(2);
    expect(toggle.total).toBe(3);

    // Only the one that is off needs turning on; only the two that are on need
    // turning off.
    expect(idsOf(toggle.onSteps)).toEqual(['b']);
    expect(idsOf(toggle.offSteps)).toEqual(['a', 'c']);
    expect(toggle.onSteps.flatMap(s => s.writes).every(w => w.value === true)).toBe(true);
    expect(toggle.offSteps.flatMap(s => s.writes).every(w => w.value === false)).toBe(true);
  });

  it('leaves the direction it is already at with nothing to write', () => {
    const allOn = toggleOf(deriveHomeActions([light('a', true), light('b', true)]), 'lights');
    expect(allOn.state).toBe('on');
    expect(allOn.onSteps.flatMap(s => s.writes)).toHaveLength(0);
    expect(idsOf(allOn.offSteps)).toEqual(['a', 'b']);

    const allOff = toggleOf(deriveHomeActions([light('a', false), light('b', false)]), 'lights');
    expect(allOff.state).toBe('off');
    expect(idsOf(allOff.onSteps)).toEqual(['a', 'b']);
    expect(allOff.offSteps.flatMap(s => s.writes)).toHaveLength(0);
  });

  it('is never disabled, because neither end is the end of the road', () => {
    // "All on" used to be nothing-to-do for the next press. A toggle can still
    // go the other way, and dimming would strand the user at that end.
    for (const lights of [[light('a', true)], [light('a', false)]]) {
      expect(find(deriveHomeActions(lights), 'lights')!.disabled).toBe(false);
    }
  });

  it('gives one to every pure power action, and to nothing else', () => {
    const actions = deriveHomeActions([
      light('a', true),
      acc('f', [{ serviceType: 'fan', characteristics: [{ characteristicType: 'power_state', value: false }] }]),
      acc('o', [{ serviceType: 'outlet', characteristics: [{ characteristicType: 'power_state', value: true }] }]),
      blind('b', 0, 'Eve'),
      lock('k', 0),
      acc('t', [{ serviceType: 'thermostat', characteristics: [{ characteristicType: 'heating_cooling_target', value: 1 }] }]),
      acc('s', [{ serviceType: 'security_system', characteristics: [
        { characteristicType: 'security_system_current_state', value: 3 },
        { characteristicType: 'security_system_target_state', value: 3 },
      ] }]),
    ]);

    expect(actions.filter(a => a.toggle).map(a => a.id).sort())
      .toEqual(['fans', 'lights', 'switches']);

    // The rest are one-way by decision, not by omission: "open" is not "on",
    // unlocking every door from a slider is not something we offer, there is no
    // "everything on", and security keeps its confirmation on a deliberate press.
    for (const id of ['blinds', 'locks', 'climate-off', 'security', 'everything-off']) {
      expect(find(actions, id)!.toggle).toBeUndefined();
    }
  });

  it('keeps `steps` as the single next-press direction the tab-bar pin runs', () => {
    // A pinned tab has no switch to read a direction from, so it still runs the
    // catalog's own choice — which must not have moved.
    const actions = deriveHomeActions([light('a', true), light('b', false)]);
    const lights = find(actions, 'lights')!;
    expect(lights.turningOn).toBe(false);
    expect(idsOf(lights.steps)).toEqual(['a']);
    expect(idsOf(lights.steps)).toEqual(idsOf(lights.toggle!.offSteps));
  });
});

describe('lights that cannot answer stop holding the toggle open', () => {
  // A Hue bulb switched off at the wall is unreachable, not disobedient. It can
  // never report on, so a strict count leaves "All lights" stuck at mixed — and
  // the next press writes only "what needs changing", which is exactly the
  // bulbs that cannot answer. The action then nags, fails, and nags again.
  const light = (id: string, on: boolean, reachable = true) => ({
    id, name: id, isReachable: reachable,
    services: [{
      serviceType: 'lightbulb', name: id,
      characteristics: [{ type: 'on', characteristicType: 'on', value: on, isWritable: true }],
    }],
  } as unknown as Parameters<typeof deriveHomeActions>[0][number]);

  const lights = (a: ReturnType<typeof deriveHomeActions>) => a.find(x => x.id === 'lights')!;

  it('reads as on when the rest are unreachable and enough are on', () => {
    // 8 on, 2 off but unreachable = 80%, over the floor.
    const on = Array.from({ length: 8 }, (_, i) => light(`on${i}`, true));
    const dead = [light('dead1', false, false), light('dead2', false, false)];
    const action = lights(deriveHomeActions([...on, ...dead]));

    expect(action.toggle!.state).toBe('on');
    expect(action.subtitle).toBe('All on');
    expect(action.detail).toBe('8 of 10 on · 2 not responding');
    // and the next press turns the house OFF rather than retrying the dead two
    expect(action.turningOn).toBe(false);
  });

  it('stays mixed when a reachable light is still off', () => {
    // The rule is about accessories that COULD not answer, never about ones
    // that simply have not been asked yet.
    const action = lights(deriveHomeActions([
      light('a', true), light('b', true), light('c', true), light('d', true),
      light('e', true), light('f', true), light('g', true), light('h', true),
      light('off', false),            // reachable and off
      light('dead', false, false),
    ]));

    expect(action.toggle!.state).toBe('mixed');
  });

  it('stays mixed when too few are on to mean it', () => {
    // Twenty on and two hundred unreachable must not read as "All on" — that
    // is a lie with a straight face, and the floor exists to stop it.
    const on = Array.from({ length: 2 }, (_, i) => light(`on${i}`, true));
    const dead = Array.from({ length: 8 }, (_, i) => light(`dead${i}`, false, false));
    const action = lights(deriveHomeActions([...on, ...dead]));

    expect(action.toggle!.state).toBe('mixed');
    expect(action.subtitle).toBe('2 of 10 on');
  });

  it('carries reachability onto the writes, so the executor can tell them apart', () => {
    const action = lights(deriveHomeActions([light('a', false), light('dead', false, false)]));
    const writes = action.steps.flatMap(s => s.writes);

    expect(writes.find(w => w.accessoryId === 'dead')?.reachable).toBe(false);
    expect(writes.find(w => w.accessoryId === 'a')?.reachable).toBe(true);
  });
});

describe('George Street, as production actually reports it', () => {
  // The case that prompted the rule: 131 lights on and 5 Hue lamps switched
  // off at the wall. HomeKit strips every characteristic value from an
  // accessory it cannot read, which is the signal the derived reachability in
  // useHomeKitData keys on — so these arrive with a null value and
  // isReachable false, and must not hold the toggle at mixed.
  const lit = (id: string) => ({
    id, name: id, isReachable: true,
    services: [{ serviceType: 'lightbulb', name: id, characteristics: [
      { type: 'on', characteristicType: 'on', value: true, isWritable: true, isReadable: true },
    ] }],
  });
  // isReachable TRUE on purpose. This is the shape that actually broke it: the
  // Hue bridge still answers for a lamp switched off at the wall, so the
  // derived reachability in useHomeKitData (raw flag OR any live value) comes
  // back true while the power value itself is stripped.
  const stripped = (id: string) => ({
    id, name: id, isReachable: true,
    services: [{ serviceType: 'lightbulb', name: id, characteristics: [
      { type: 'on', characteristicType: 'on', value: null, isWritable: true, isReadable: true },
      // something the bridge still answers for, which is what made it derive
      // as reachable in the first place
      { type: 'status_fault', characteristicType: 'status_fault', value: 0, isReadable: true },
    ] }],
  });

  const strippedAndUnreachable = (id: string) => ({
    id, name: id, isReachable: false,
    services: [{ serviceType: 'lightbulb', name: id, characteristics: [
      { type: 'on', characteristicType: 'on', value: null, isWritable: true, isReadable: true },
    ] }],
  });

  it('131 on and 5 stripped reads as all on, not 131 of 136', () => {
    const action = deriveHomeActions([
      ...Array.from({ length: 131 }, (_, i) => lit(`on${i}`)),
      ...Array.from({ length: 5 }, (_, i) => stripped(`hue${i}`)),
    ] as never).find(a => a.id === 'lights')!;

    expect(action.toggle!.onCount).toBe(131);
    expect(action.toggle!.total).toBe(136);
    expect(action.toggle!.state).toBe('on');
    // The card says the conclusion...
    expect(action.subtitle).toBe('All on');
    // ...and the hover carries the arithmetic behind it.
    expect(action.detail).toBe('131 of 136 on · 5 not responding');
    expect(action.turningOn).toBe(false);
  });

  it('works too when the flag does say unreachable', () => {
    const action = deriveHomeActions([
      ...Array.from({ length: 131 }, (_, i) => lit(`on${i}`)),
      ...Array.from({ length: 5 }, (_, i) => strippedAndUnreachable(`hue${i}`)),
    ] as never).find(a => a.id === 'lights')!;

    expect(action.toggle!.state).toBe('on');
  });

  it('a light that really is off still holds the toggle at mixed', () => {
    // The whole rule turns on being able to tell "said off" from "said
    // nothing". A readable light reporting false is the first, and must keep
    // the toggle honest.
    const off = {
      id: 'off', name: 'off', isReachable: true,
      services: [{ serviceType: 'lightbulb', name: 'off', characteristics: [
        { type: 'on', characteristicType: 'on', value: false, isWritable: true, isReadable: true },
      ] }],
    };
    const action = deriveHomeActions([
      ...Array.from({ length: 131 }, (_, i) => lit(`on${i}`)),
      ...Array.from({ length: 4 }, (_, i) => stripped(`hue${i}`)),
      off,
    ] as never).find(a => a.id === 'lights')!;

    expect(action.toggle!.state).toBe('mixed');
  });
});

describe('leaving accessories out of a Homecast scene', () => {
  const home = [light('tank', true), light('desk', true), light('hall', false)];

  it('drops an excluded accessory from the press and from the count', () => {
    const list = deriveHomeActions(home, { lights: ['tank'] });
    expect(find(list, 'lights')?.subtitle).toBe('1 of 2 on');
    expect(find(list, 'lights')?.memberIds).toEqual(['desk', 'hall']);
  });

  it('narrows one scene at a time: All lights says nothing about Everything off', () => {
    const list = deriveHomeActions(home, { lights: ['tank'] });
    expect(writesOf(list, 'everything-off').map(w => w.accessoryId)).toEqual(['tank', 'desk']);
  });

  it('matches the id whatever its case', () => {
    expect(find(deriveHomeActions(home, { lights: ['TANK'] }), 'lights')?.memberIds).toEqual(['desk', 'hall']);
  });

  it('takes the scene away entirely once everything it covers is left out', () => {
    expect(find(deriveHomeActions(home, { lights: ['tank', 'desk', 'hall'] }), 'lights')).toBeUndefined();
  });

  it('ignores an excluded id that no longer resolves', () => {
    expect(find(deriveHomeActions(home, { lights: ['long-gone'] }), 'lights')?.memberIds).toEqual(['tank', 'desk', 'hall']);
  });
});

describe('homeActionMembers', () => {
  it('lists everything a scene could cover, including what was left out', () => {
    const members = homeActionMembers('lights', [light('tank', true), light('desk', false)], { lights: ['tank'] });
    expect(members.map(m => [m.accessoryId, m.state, m.included])).toEqual([
      ['tank', 'On', false],
      ['desk', 'Off', true],
    ]);
  });

  it('speaks each scene\'s own words, and knows when a lock is already done', () => {
    const members = homeActionMembers('locks', [lock('front', 0), lock('back', 1)]);
    expect(members.map(m => [m.state, m.settled])).toEqual([['Unlocked', false], ['Locked', true]]);
  });

  it('counts an accessory that is off as done for Everything off', () => {
    const members = homeActionMembers('everything-off', [light('a', true), light('b', false)]);
    expect(members.map(m => m.settled)).toEqual([false, true]);
  });

  it('uses the builders\' own eligibility: a blind is not a light', () => {
    expect(homeActionMembers('lights', [blind('b', 100, 'Acme')])).toEqual([]);
    expect(homeActionMembers('blinds', [blind('b', 100, 'Acme')])).toHaveLength(1);
  });
});
