import { describe, expect, it } from 'vitest';
import {
  accessSummary, appCan, displayAddress, homeCount, parseHomePermissions, reachedHomes, shortDate, usedWords,
} from '../connected-apps';

const HOMES = [
  { id: 'h1', name: 'Maple Road' },
  { id: 'h1-cloud', name: 'Maple Road' },
  { id: 'h2', name: 'The Cabin' },
  { id: 'h3', name: "Mum & Dad's" },
];
const NOW = new Date('2026-12-10T12:00:00Z');

describe('parseHomePermissions', () => {
  it('reads the stored map', () => {
    expect(parseHomePermissions('{"h1":"control","h2":"view"}')).toEqual({ h1: 'control', h2: 'view' });
  });

  it('is nothing for anything it cannot read', () => {
    for (const raw of [null, undefined, '', 'not json', '[]', '"x"', 'null']) expect(parseHomePermissions(raw)).toEqual({});
  });

  it('drops a role it does not know', () => {
    expect(parseHomePermissions('{"h1":"admin","h2":"view"}')).toEqual({ h2: 'view' });
  });
});

describe('reachedHomes', () => {
  it('names the homes, counting two copies of one home once', () => {
    expect(reachedHomes({ h1: 'control', 'h1-cloud': 'control', h2: 'view' }, HOMES)).toEqual([
      { name: 'Maple Road', role: 'control' },
      { name: 'The Cabin', role: 'view' },
    ]);
  });

  it('takes the role that allows more where the copies disagree, whichever comes first', () => {
    expect(reachedHomes({ h1: 'view', 'h1-cloud': 'control' }, HOMES)).toEqual([{ name: 'Maple Road', role: 'control' }]);
    expect(reachedHomes({ h1: 'control', 'h1-cloud': 'view' }, HOMES)).toEqual([{ name: 'Maple Road', role: 'control' }]);
  });

  it('leaves out a home the account no longer has', () => {
    expect(reachedHomes({ gone: 'control' }, HOMES)).toEqual([]);
  });
});

describe('accessSummary', () => {
  const total = homeCount(HOMES);
  const reach = (permissions: Record<string, 'view' | 'control'>) => reachedHomes(permissions, HOMES);

  it('counts homes by name', () => {
    expect(total).toBe(3);
  });

  it('is Full access only for every home with control of each', () => {
    expect(accessSummary(reach({ h1: 'control', h2: 'control', h3: 'control' }), total)).toBe('Full access');
  });

  it('is View only for every home, looking only', () => {
    expect(accessSummary(reach({ h1: 'view', h2: 'view', h3: 'view' }), total)).toBe('View only');
  });

  it('says All homes when the roles are mixed', () => {
    expect(accessSummary(reach({ h1: 'control', h2: 'view', h3: 'view' }), total)).toBe('All homes');
  });

  it('counts when it is some of them', () => {
    expect(accessSummary(reach({ h1: 'control', h2: 'view' }), total)).toBe('2 of 3 homes');
    expect(accessSummary(reach({ h2: 'view' }), total)).toBe('1 of 3 homes');
  });

  it('says so when it reaches none', () => {
    expect(accessSummary([], total)).toBe('No homes');
    expect(accessSummary([], 0)).toBe('No homes');
  });
});

describe('appCan', () => {
  it('sees with any home, and controls with control of one', () => {
    expect(appCan([])).toEqual({ see: false, control: false });
    expect(appCan([{ name: 'A', role: 'view' }])).toEqual({ see: true, control: false });
    expect(appCan([{ name: 'A', role: 'view' }, { name: 'B', role: 'control' }])).toEqual({ see: true, control: true });
  });
});

describe('dates', () => {
  it('leaves the year off this year and keeps it for another', () => {
    expect(shortDate('2026-12-02T09:00:00Z', NOW, 'en-GB')).toBe('2 Dec');
    expect(shortDate('2025-08-10T09:00:00Z', NOW, 'en-GB')).toBe('10 Aug 2025');
  });

  it('follows the locale, whichever way round it writes a date', () => {
    expect(shortDate('2026-12-02T09:00:00Z', NOW, 'en-US')).toBe('Dec 2');
  });

  it('is nothing for no date or a broken one', () => {
    expect(shortDate(null, NOW)).toBeNull();
    expect(shortDate('never', NOW)).toBeNull();
  });

  it('says used, or never used', () => {
    expect(usedWords('2026-12-02T09:00:00Z', NOW, 'en-GB')).toBe('used 2 Dec');
    expect(usedWords(null, NOW)).toBe('never used');
  });
});

describe('displayAddress', () => {
  it('drops the scheme and nothing else', () => {
    expect(displayAddress('https://api.homecast.cloud/mcp')).toBe('api.homecast.cloud/mcp');
    expect(displayAddress('mqtt.homecast.cloud:8883')).toBe('mqtt.homecast.cloud:8883');
    expect(displayAddress('http://192.168.1.5:5656/rest')).toBe('192.168.1.5:5656/rest');
  });
});
