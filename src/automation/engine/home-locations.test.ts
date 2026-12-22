import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HomeLocations } from '../state/HomeLocations';
import { StateStore } from '../state/StateStore';
import { ConditionEvaluator, LOCATION_UNKNOWN } from './ConditionEvaluator';
import { TriggerManager } from './TriggerManager';
import type { ConditionBlock, Trigger, TriggerData } from '../types/automation';

const LONDON = { latitude: 51.51, longitude: -0.13 };
const NEW_YORK = { latitude: 40.71, longitude: -74.01 };
const entry = (homeId: string, place: { latitude: number; longitude: number } | null) =>
  ({ homeIds: [homeId], latitude: place?.latitude ?? null, longitude: place?.longitude ?? null });

describe('where a home is', () => {
  it('is where its owner said, then where a relay at home is, and is otherwise not known', () => {
    const places = new HomeLocations();
    expect(places.get('A')).toBeUndefined();
    places.setHere(NEW_YORK.latitude, NEW_YORK.longitude);
    places.setHomes([entry('a', LONDON)]);
    expect(places.get('A')).toEqual(LONDON);
    expect(places.get('b')).toEqual(NEW_YORK);
    places.setRelayAtHome(false);
    expect(places.get('b')).toBeUndefined();
    expect(places.get('a')).toEqual(LONDON);
    places.setHomes([entry('A', null)]);
    expect(places.get('a')).toBeUndefined();
  });

  it('is unknown, not 0,0, for a relay elsewhere that finds out where it is afterwards', () => {
    const places = new HomeLocations();
    places.setRelayAtHome(false);
    places.setHere(NEW_YORK.latitude, NEW_YORK.longitude);
    expect(places.get('a')).toBeUndefined();
  });
});

describe('sunset at each home', () => {
  // 18:00 in London and 13:00 in New York, on a December day.
  beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-22T18:00:00Z') }));
  afterEach(() => vi.useRealTimers());

  const afterSunset = { operator: 'and', conditions: [{ id: 'c', type: 'sun', after: 'sunset' }] } as unknown as ConditionBlock;
  const sunset = [{ id: 't', type: 'sun', event: 'sunset' }] as unknown as Trigger[];
  const data = { triggerId: 't', triggerType: 'sun', timestamp: 0 } as TriggerData;

  it('decides a condition by the sun of the home it is for', () => {
    const places = new HomeLocations();
    places.setHomes([entry('uk', LONDON), entry('us', NEW_YORK), entry('unset', null)]);
    const conditions = new ConditionEvaluator(new StateStore(), places);
    const at = (home: string) => conditions.evaluateDetailed(afterSunset, data, undefined, undefined, home);
    expect(at('UK').passed).toBe(true);
    expect(at('us').passed).toBe(false);
    expect(at('us').undecided).toBeUndefined();
    expect(at('unset').children?.[0].error).toBe(LOCATION_UNKNOWN);
  });

  it('fires at that home\'s sunset, and follows a location set or taken back later', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const places = new HomeLocations();
    const triggers = new TriggerManager(new StateStore(), undefined, places);
    const fired = vi.fn();
    triggers.registerTriggers('auto', sunset, fired, 'us');
    vi.advanceTimersByTime(6 * 60 * 60_000);
    expect(fired).not.toHaveBeenCalled();

    vi.setSystemTime(new Date('2026-12-23T18:00:00Z'));
    places.setHomes([entry('us', NEW_YORK)]);
    vi.advanceTimersByTime(3 * 60 * 60_000); // 16:00 there; sunset is about 16:32
    expect(fired).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60 * 60_000);
    expect(fired).toHaveBeenCalledTimes(1);

    places.setHomes([entry('us', null)]);
    vi.advanceTimersByTime(48 * 60 * 60_000);
    expect(fired).toHaveBeenCalledTimes(1);
  });
});
