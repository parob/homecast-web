// Sun conditions: a stretch that runs past midnight, and a home nobody has located.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConditionEvaluator, LOCATION_UNKNOWN } from './ConditionEvaluator';
import { TriggerManager } from './TriggerManager';
import { StateStore } from '../state/StateStore';
import { getNextSunEvent, sunTimesOnDay } from '../state/SunCalculator';
import type { Condition, ConditionBlock, SunCondition, TriggerData } from '../types/automation';

// At London's latitude, and at the longitude of whatever time zone the tests run
// in, so that noon by the clock is noon by the sun (try TZ=America/Los_Angeles).
const HOME = { latitude: 51.5074, longitude: -new Date(2026, 2, 15).getTimezoneOffset() / 4 };
const trigger: TriggerData = { triggerId: 't', triggerType: 'time', timestamp: 0 };
const night: SunCondition = { type: 'sun', id: 'c', after: 'sunset', before: 'sunrise' };
const and = (...conditions: (Condition | ConditionBlock)[]): ConditionBlock => ({ operator: 'and', conditions });

let evaluator: ConditionEvaluator;
beforeEach(() => {
  vi.useFakeTimers();
  evaluator = new ConditionEvaluator(new StateStore());
});
afterEach(() => vi.useRealTimers());

const at = (hour: number, minute = 0) => new Date(2026, 2, 15, hour, minute);
const holds = (condition: SunCondition, when: Date) => {
  vi.setSystemTime(when);
  return evaluator.evaluate(and(condition), trigger);
};
/** Sunrise and sunset on the test day, `day` days on. */
const sun = (day = 0) => sunTimesOnDay(at(12), day, HOME.latitude, HOME.longitude);
const MINUTE = 60_000;

describe('after sunset and before sunrise', () => {
  beforeEach(() => evaluator.setLocation(HOME.latitude, HOME.longitude));

  it.each([[22, true], [3, true], [12, false], [0, true]])('at %i:00 is %s', (hour, expected) => {
    expect(holds(night, at(hour))).toBe(expected);
  });

  it('starts at sunset and ends at sunrise, to the millisecond', () => {
    const { sunset, sunrise } = sun();
    expect(holds(night, new Date(sunset.getTime() - 1))).toBe(false);
    expect(holds(night, sunset)).toBe(true);
    expect(holds(night, new Date(sunrise.getTime() - 1))).toBe(true);
    expect(holds(night, sunrise)).toBe(false);
  });

  it('moves both edges by their offsets', () => {
    const moved: SunCondition = { ...night, afterOffset: { minutes: -30 }, beforeOffset: { minutes: 45 } };
    const start = sun().sunset.getTime() - 30 * MINUTE;
    const end = sun().sunrise.getTime() + 45 * MINUTE;
    expect(holds(moved, new Date(start - 1))).toBe(false);
    expect(holds(moved, new Date(start))).toBe(true);
    expect(holds(moved, new Date(end - 1))).toBe(true);
    expect(holds(moved, new Date(end))).toBe(false);
  });

  it('holds past midnight when the offset itself crosses it', () => {
    const late: SunCondition = { ...night, afterOffset: { hours: 8 } }; // about 02:00
    expect(holds(late, at(23))).toBe(false);
    expect(holds(late, at(1))).toBe(false);
    expect(holds(late, at(3))).toBe(true);
  });
});

describe('the other stretches', () => {
  beforeEach(() => evaluator.setLocation(HOME.latitude, HOME.longitude));

  it('after sunrise and before sunset is the day', () => {
    const day: SunCondition = { type: 'sun', id: 'c', after: 'sunrise', before: 'sunset' };
    expect([3, 12, 22].map((h) => holds(day, at(h)))).toEqual([false, true, false]);
  });

  it('two offsets of one event is the time between them', () => {
    const evening: SunCondition = { type: 'sun', id: 'c', after: 'sunset', before: 'sunset', beforeOffset: { hours: 2 } };
    expect(holds(evening, new Date(sun().sunset.getTime() + 60 * MINUTE))).toBe(true);
    expect(holds(evening, new Date(sun().sunset.getTime() + 180 * MINUTE))).toBe(false);
  });

  it('one edge is the rest of today, as before', () => {
    const after: SunCondition = { type: 'sun', id: 'c', after: 'sunset' };
    const before: SunCondition = { type: 'sun', id: 'c', before: 'sunrise' };
    expect([3, 12, 22].map((h) => holds(after, at(h)))).toEqual([false, false, true]);
    expect([3, 12, 22].map((h) => holds(before, at(h)))).toEqual([true, false, false]);
  });
});

describe('a home whose location is not known', () => {
  const evaluate = (block: ConditionBlock) => {
    vi.setSystemTime(at(22));
    return evaluator.evaluateDetailed(block, trigger);
  };

  it('does not pass, and says why', () => {
    const detail = evaluate(and(night));
    expect(detail).toMatchObject({ passed: false, undecided: true });
    expect(detail.children?.[0].error).toBe(LOCATION_UNKNOWN);
  });

  it('does not pass by being negated', () => {
    expect(evaluate({ operator: 'not', conditions: [night] })).toMatchObject({ passed: false, undecided: true });
    expect(evaluate(and({ operator: 'not', conditions: [night] }))).toMatchObject({ passed: false, undecided: true });
  });

  it('does not matter where another condition settles it', () => {
    const yes: Condition = { type: 'template', id: 'y', expression: 'true' };
    const no: Condition = { type: 'template', id: 'n', expression: 'false' };
    const either = evaluate({ operator: 'or', conditions: [night, yes] });
    expect(either.passed).toBe(true);
    expect(either.undecided).toBeUndefined();
    const both = evaluate(and(night, no));
    expect(both.passed).toBe(false);
    expect(both.undecided).toBeUndefined();
  });

  it('schedules no sun trigger until the location arrives', () => {
    vi.setSystemTime(at(10));
    const manager = new TriggerManager(new StateStore());
    manager.initialize();
    const fired = vi.fn();
    manager.registerTriggers('a', [{ type: 'sun', id: 't', event: 'sunset' }], fired);
    vi.advanceTimersByTime(48 * 60 * MINUTE);
    expect(fired).not.toHaveBeenCalled();

    manager.setLocation(HOME.latitude, HOME.longitude);
    vi.advanceTimersByTime(24 * 60 * MINUTE);
    expect(fired).toHaveBeenCalledTimes(1);
    manager.teardown();
  });
});

describe('where the sun does not set', () => {
  it('has no next sunset, and the condition cannot be decided', () => {
    vi.setSystemTime(new Date(2026, 5, 21, 12));
    expect(getNextSunEvent('sunset', 78.2, 15.6)).toBeUndefined();
    evaluator.setLocation(78.2, 15.6);
    expect(evaluator.evaluateDetailed(and(night), trigger)).toMatchObject({ passed: false, undecided: true });
  });
});
