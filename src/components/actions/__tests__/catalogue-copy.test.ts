import { describe, it, expect } from 'vitest';
import { homeActionPressLabel, homeActionSheetWords } from '../catalogue-copy';
import type { HomeActionId } from '@/lib/summary-sections';

const kinds = (...types: string[]) => types.map(serviceType => ({ serviceType }));

describe('what a scene\'s sheet calls its press', () => {
  it('names the verb, the count and the kind', () => {
    expect(homeActionPressLabel('everything-off', undefined, kinds('lightbulb', 'lightbulb', 'lightbulb'))).toBe('Turn off 3 lights');
    expect(homeActionPressLabel('locks', undefined, kinds('lock'))).toBe('Lock 1 door');
    expect(homeActionPressLabel('climate-off', undefined, kinds('thermostat', 'thermostat'))).toBe('Turn off 2 thermostats');
  });

  it('says "accessories" when they are not all one kind', () => {
    expect(homeActionPressLabel('everything-off', undefined, kinds('lightbulb', 'fan'))).toBe('Turn off 2 accessories');
  });

  it('follows the direction of a scene that can go either way', () => {
    expect(homeActionPressLabel('blinds', false, kinds('window_covering', 'window_covering'))).toBe('Close 2 blinds');
    expect(homeActionPressLabel('blinds', true, kinds('window_covering'))).toBe('Open 1 blind');
    expect(homeActionPressLabel('security', true, kinds('security_system'))).toBe('Arm the alarm');
    expect(homeActionPressLabel('security', false, kinds('security_system'))).toBe('Disarm the alarm');
  });
});

describe('the groups and the nothing-to-do line', () => {
  it('has words for every one-way scene, in its own verb', () => {
    const cases: Array<[HomeActionId, boolean | undefined, string, string, string]> = [
      ['everything-off', undefined, 'Will turn off', 'Already off', 'Everything is already off'],
      ['locks', undefined, 'Will lock', 'Already locked', 'Everything is already locked'],
      ['blinds', false, 'Will close', 'Already closed', 'Every blind is already closed'],
      ['blinds', true, 'Will open', 'Already open', 'Every blind is already open'],
      ['climate-off', undefined, 'Will turn off', 'Already off', 'Heating and cooling are already off'],
      ['security', true, 'Will arm', 'Already armed', 'Already armed'],
    ];
    for (const [id, turningOn, will, already, done] of cases) {
      expect(homeActionSheetWords(id, turningOn)).toMatchObject({ will, already, done });
    }
  });
});
