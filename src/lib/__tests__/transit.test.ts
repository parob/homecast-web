import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  SETTLE_MS, TRANSIT_PAIRS,
  __resetTransits, endTransit, getLastTransitEnd, getTransit, getTransitsVersion,
  noteCharacteristic, subscribeToTransit, subscribeToTransits,
} from '../transit';

// HomeKit position_state, of the raw position.
const DECREASING = 0;
const INCREASING = 1;
const STOPPED = 2;

/**
 * One accessory's values, fed the way the cache feeds them: each value is
 * heard BEFORE it lands, so the registry reads what was held a moment ago.
 */
function accessory(id: string, initial: Record<string, unknown>) {
  const held: Record<string, unknown> = { ...initial };
  return {
    set(type: string, value: unknown) {
      noteCharacteristic(id, type, value, t => held[t]);
      held[type] = value;
    },
    transit: (type = 'target_position') => getTransit(id, type),
    end: (type = 'target_position') => getLastTransitEnd(id, type)?.reason ?? null,
  };
}

const blind = (current: number, extra: Record<string, unknown> = { position_state: STOPPED }) =>
  accessory('BLIND', { current_position: current, target_position: current, ...extra });

beforeEach(() => { vi.useFakeTimers(); __resetTransits(); });
afterEach(() => { vi.useRealTimers(); });

describe('a move being asked for', () => {
  it('begins the moment a target is set somewhere the accessory is not', () => {
    const b = blind(0);
    b.set('target_position', 100);
    expect(b.transit()).toMatchObject({ target: 100, from: 0, previousTarget: 0, started: false });
  });

  it('is nothing when the accessory is already there', () => {
    const b = blind(100);
    b.set('target_position', 100);
    expect(b.transit()).toBeNull();
    // A percent off is there: blinds settle short and bridges round.
    b.set('target_position', 99);
    expect(b.transit()).toBeNull();
  });

  it('is heard whoever asked — the id may differ in case between them', () => {
    noteCharacteristic('ABC-1', 'target_position', 100, t => (t === 'current_position' ? 0 : STOPPED));
    expect(getTransit('abc-1', 'target_position')).not.toBeNull();
  });

  it('keeps its starting point when the same order is said again', () => {
    const b = blind(0);
    b.set('target_position', 100);
    const first = b.transit();
    b.set('current_position', 30);
    // The relay echoing our write back, or a second report of it.
    b.set('target_position', 100);
    expect(b.transit()?.from).toBe(0);
    expect(b.transit()?.startedAt).toBe(first?.startedAt);
  });

  it('reads every encoding of a value: numbers, booleans, and both as strings', () => {
    const lock = accessory('LOCK', { lock_current_state: '0', lock_target_state: 'false' });
    lock.set('lock_target_state', true);
    expect(lock.transit('lock_target_state')).toMatchObject({ target: 1, from: 0 });
    lock.set('lock_current_state', '1');
    expect(lock.transit('lock_target_state')).toBeNull();
  });

  it('ignores a characteristic that is not a move at all', () => {
    const light = accessory('LIGHT', { power_state: false, brightness: 10 });
    light.set('brightness', 80);
    light.set('power_state', true);
    expect(getTransitsVersion()).toBe(0);
  });
});

describe('seeing it start', () => {
  it('counts as started once the accessory says it is moving', () => {
    const b = blind(0);
    b.set('target_position', 100);
    b.set('position_state', INCREASING);
    expect(b.transit()?.started).toBe(true);
  });

  it('counts as started once the reading leaves where it was', () => {
    // Plenty of blinds publish no position_state; the reading moving is all there is.
    const b = blind(0, {});
    b.set('target_position', 100);
    b.set('current_position', 1);
    expect(b.transit()?.started).toBe(false); // settling slop, not a journey
    b.set('current_position', 8);
    expect(b.transit()?.started).toBe(true);
  });

  it('is started from the first when the accessory is turned round mid-journey', () => {
    const b = blind(0);
    b.set('target_position', 100);
    b.set('position_state', INCREASING);
    b.set('current_position', 50);
    b.set('target_position', 0);
    expect(b.transit()).toMatchObject({ target: 0, started: true });
    // Which way it was going is not which way it will go.
    expect(b.transit()?.activity).toBeNull();
  });

  it('does not take a stored "moving" for a start', () => {
    // An Eve MotionBlinds halted mid-journey goes on reporting "closing" for as
    // long as it stands there. Told to move again, it has not started.
    const b = blind(60, { position_state: DECREASING });
    b.set('target_position', 100);
    expect(b.transit()).toMatchObject({ started: false, activity: null });
  });

  it('keeps what the accessory says about moving, as it says it', () => {
    const b = blind(0);
    b.set('target_position', 100);
    expect(b.transit()?.activity).toBeNull();
    b.set('position_state', INCREASING);
    expect(b.transit()?.activity).toBe(INCREASING);
    b.set('position_state', STOPPED);
    expect(b.transit()?.activity).toBe(STOPPED);
  });

  it('takes a stale Stopped before the motor turns as nothing at all', () => {
    const b = blind(0);
    b.set('target_position', 100);
    b.set('position_state', STOPPED);
    vi.advanceTimersByTime(SETTLE_MS + 100);
    expect(b.transit()).not.toBeNull();
  });
});

describe('knowing it is over', () => {
  it('ends on arrival', () => {
    const b = blind(0);
    b.set('target_position', 100);
    b.set('position_state', INCREASING);
    b.set('current_position', 60);
    expect(b.transit()).not.toBeNull();
    b.set('current_position', 99);
    expect(b.transit()).toBeNull();
    expect(b.end()).toBe('arrived');
  });

  it('ends when the accessory stops short and says nothing more', () => {
    const b = blind(0);
    b.set('target_position', 100);
    b.set('position_state', INCREASING);
    b.set('current_position', 40);
    b.set('position_state', STOPPED);
    expect(b.transit()).not.toBeNull();
    vi.advanceTimersByTime(SETTLE_MS + 1);
    expect(b.transit()).toBeNull();
    expect(b.end()).toBe('stopped');
  });

  it('survives a bridge that says Stopped between its position reports', () => {
    const b = blind(0);
    b.set('target_position', 100);
    b.set('position_state', INCREASING);
    for (const position of [20, 40, 60, 80]) {
      b.set('position_state', STOPPED);
      vi.advanceTimersByTime(SETTLE_MS - 500);
      b.set('current_position', position);
      expect(b.transit()).not.toBeNull();
    }
    b.set('current_position', 100);
    expect(b.end()).toBe('arrived');
  });

  it('gives a move its full time whether or not it has been seen to start', () => {
    // A blind that reports nothing on the way has not "failed to start" — it
    // is half-way down. One limit for both.
    const b = blind(0);
    b.set('target_position', 100);
    vi.advanceTimersByTime(TRANSIT_PAIRS.target_position.maxMs - 1);
    expect(b.transit()).not.toBeNull();
    vi.advanceTimersByTime(2);
    expect(b.transit()).toBeNull();
    expect(b.end()).toBe('expired');
  });

  it('ends the moment the accessory is told to hold, whatever it says afterwards', () => {
    const b = blind(100, { position_state: STOPPED, hold_position: false });
    b.set('target_position', 0);
    b.set('position_state', DECREASING);
    b.set('hold_position', true);
    expect(b.transit()).toBeNull();
    expect(b.end()).toBe('stopped');
    // Where it halted, reported afterwards — with "closing" still stored.
    b.set('current_position', 60);
    expect(b.transit()).toBeNull();
  });

  it('is called off when the person stops it', () => {
    const b = blind(0, {});
    b.set('target_position', 100);
    endTransit('BLIND', 'target_position');
    expect(b.transit()).toBeNull();
    expect(b.end()).toBe('stopped');
  });
});

describe('a move nobody here asked for', () => {
  it('begins when the accessory says it has started moving', () => {
    // Apple Home, a remote, a scene run through the relay: no target arrives
    // first, or ever.
    const b = accessory('BLIND', { current_position: 100, target_position: 100, position_state: STOPPED });
    b.set('position_state', DECREASING);
    expect(b.transit()).toMatchObject({ target: 100, from: 100, started: true, activity: DECREASING });
  });

  it('does not begin because the accessory repeats what it already said', () => {
    // The stored value said again is not news — and for a halted Eve the
    // stored value is "closing".
    const b = accessory('BLIND', { current_position: 60, target_position: 0, position_state: DECREASING });
    b.set('position_state', DECREASING);
    expect(b.transit()).toBeNull();
  });

  it('does not begin because a position arrives', () => {
    // The one report a halted blind makes: where it stopped.
    const b = accessory('BLIND', { current_position: 100, target_position: 0, position_state: DECREASING });
    b.set('current_position', 60);
    expect(b.transit()).toBeNull();
  });

  it('ends when the accessory says Stopped and nothing more', () => {
    const b = accessory('BLIND', { current_position: 100, target_position: 100, position_state: STOPPED });
    b.set('position_state', DECREASING);
    b.set('current_position', 40);
    b.set('position_state', STOPPED);
    vi.advanceTimersByTime(SETTLE_MS + 1);
    expect(b.transit()).toBeNull();
  });
});

describe('a write that was thrown away', () => {
  it('reads the target being put back as a withdrawal, not as a new order', () => {
    // A rejected write is reverted in the cache: target_position goes back to
    // what it was. That may not be where the blind is — an older target can
    // sit anywhere — and it must not start a journey there.
    const b = accessory('BLIND', { current_position: 40, target_position: 100, position_state: STOPPED });
    b.set('target_position', 0);
    expect(b.transit()?.previousTarget).toBe(100);
    b.set('target_position', 100);
    expect(b.transit()).toBeNull();
    expect(b.end()).toBe('withdrawn');
  });

  it('reads a target set back to where the accessory stands, unstarted, the same way', () => {
    const b = blind(0);
    b.set('target_position', 100);
    b.set('target_position', 0);
    expect(b.end()).toBe('withdrawn');
  });

  it('takes a different target as a new order', () => {
    const b = blind(0);
    b.set('target_position', 100);
    b.set('target_position', 50);
    expect(b.transit()).toMatchObject({ target: 50, previousTarget: 100 });
    expect(b.end()).toBe('replaced');
  });
});

describe('telling whoever is drawing it', () => {
  it('tells one accessory\'s subscribers about that accessory only', () => {
    const mine = vi.fn();
    const other = vi.fn();
    const everyone = vi.fn();
    const off = subscribeToTransit('BLIND', mine);
    subscribeToTransit('OTHER', other);
    subscribeToTransits(everyone);

    const b = blind(0);
    b.set('target_position', 100);      // begins
    b.set('position_state', INCREASING); // starts
    b.set('current_position', 100);      // arrives
    expect(mine).toHaveBeenCalledTimes(3);
    expect(everyone).toHaveBeenCalledTimes(3);
    expect(other).not.toHaveBeenCalled();

    off();
    b.set('target_position', 0);
    expect(mine).toHaveBeenCalledTimes(3);
  });

  it('keeps the same object until the move changes, so nothing re-renders for nothing', () => {
    const b = blind(0);
    b.set('target_position', 100);
    const before = b.transit();
    b.set('current_position', 0);
    expect(b.transit()).toBe(before);
    b.set('position_state', INCREASING);
    expect(b.transit()).not.toBe(before);
  });
});
it('late echo of the old target after a halt', () => {
  const b=blind(100);
  b.set('target_position',0);
  b.set('position_state',DECREASING);
  b.set('current_position',55);
  b.set('hold_position',true);
  expect(b.transit()).toBeNull();
  vi.advanceTimersByTime(2400);
  b.set('target_position',0);
  expect(b.transit()).toBeNull();
});

it('allows a deliberate local repeat and a new external move after a hold', () => {
  const b = blind(100);
  b.set('target_position', 0);
  b.set('hold_position', true);
  noteCharacteristic('BLIND', 'target_position', 0, t => t === 'current_position' ? 55 : 0, true);
  expect(b.transit()).toMatchObject({ target: 0, from: 55 });
  b.set('hold_position', true);
  b.set('position_state', DECREASING);
  expect(b.transit()?.started).toBe(true);
});
