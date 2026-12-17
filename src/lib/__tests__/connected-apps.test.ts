import { describe, expect, it } from 'vitest';
import {
  accessSummary, appReach, displayAddress, homeCount, parseHomePermissions, reachCan, reachWords,
  reachedHomes, shortDate, usedWords,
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

describe('appReach', () => {
  // As the server stores them: under the home's stable id, which is not the
  // id this account's list of homes carries.
  const STABLE = JSON.stringify({
    '9F7051E7-7C70-53A6-BCC6-A2878761DC3E': 'control',
    'F9D98C0D-55F1-51A0-9B0C-000000000001': 'control',
    '3C4399F4-B7E7-5697-9866-D15A8C7CCFE5': 'control',
  });

  it('does not call an app with homes it cannot name an app with no homes', () => {
    const reach = appReach(STABLE, HOMES);
    expect(reach.kind).toBe('unnamed');
    expect(reachWords(reach)).toBe('Can control');
    expect(reachWords(reach)).not.toBe('No homes');
    expect(reachCan(reach)).toEqual({ see: true, control: true });
  });

  it('reads the roles of homes it cannot name', () => {
    expect(reachWords(appReach('{"x":"view","y":"view"}', HOMES))).toBe('View only');
    expect(reachWords(appReach('{"x":"view","y":"control"}', HOMES))).toBe('View and control');
    expect(reachCan(appReach('{"x":"view"}', HOMES))).toEqual({ see: true, control: false });
  });

  it('is unnamed when even one listed home is not one it knows: a count would be a guess', () => {
    expect(appReach('{"h1":"control","x":"control"}', HOMES).kind).toBe('unnamed');
  });

  it('names and counts the homes when it knows every one', () => {
    const reach = appReach('{"h1":"control","h2":"view"}', HOMES);
    expect(reach).toEqual({ kind: 'known', total: 3, homes: [{ name: 'Maple Road', role: 'control' }, { name: 'The Cabin', role: 'view' }] });
    expect(reachWords(reach)).toBe('2 of 3 homes');
    expect(reachCan(reach)).toEqual({ see: true, control: true });
  });

  describe("with the server's own answer", () => {
    it('names and counts homes stored under ids this list of homes does not carry', () => {
      const reach = appReach(STABLE, HOMES, [
        { id: 'h1', name: 'Maple Road', role: 'control' },
        { id: 'h2', name: 'The Cabin', role: 'control' },
        { id: 'h3', name: "Mum & Dad's", role: 'control' },
      ]);
      expect(reach.kind).toBe('known');
      expect(reachWords(reach)).toBe('Full access');
    });

    it('counts what it reaches against every home the account has', () => {
      expect(reachWords(appReach(STABLE, HOMES, [{ id: 'h2', name: 'The Cabin', role: 'view' }]))).toBe('1 of 3 homes');
    });

    it('believes a list that reaches none of them', () => {
      const reach = appReach(STABLE, HOMES, []);
      expect(reachWords(reach)).toBe('No homes');
      expect(reachCan(reach)).toEqual({ see: false, control: false });
    });

    it('falls back to the stored list when the server gives none', () => {
      expect(appReach(STABLE, HOMES, null).kind).toBe('unnamed');
      expect(reachWords(appReach(null, HOMES, null))).toBe('No homes');
      expect(appReach('{"h1":"view"}', HOMES, undefined).kind).toBe('known');
    });
  });

  it('reads no list, and an empty one, as no homes: an app has its list or nothing', () => {
    for (const raw of [null, undefined, '', '{}']) {
      const reach = appReach(raw, HOMES);
      expect(reach).toEqual({ kind: 'known', homes: [], total: 3 });
      expect(reachWords(reach)).toBe('No homes');
      expect(reachCan(reach)).toEqual({ see: false, control: false });
    }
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
