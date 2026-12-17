import { beforeEach, describe, expect, it } from 'vitest';
import type { HomeSnapshot } from '@/tile-engine';
import { forgetChanges, withChanges } from '../changes';

const stored = new Map<string, string>();
beforeEach(() => {
  stored.clear();
  forgetChanges();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value); },
  };
});

const home = (readings: Record<string, string | number | boolean | null>): HomeSnapshot => ({
  name: 'H', rooms: [], accessories: [{ id: 'a1', name: 'Door', kind: 'contact', reachable: true, readings }],
});
const changed = (snapshot: HomeSnapshot) => snapshot.accessories[0].changed;

describe('when a state last changed', () => {
  it('is not known for what was already so at first sight', () => {
    expect(changed(withChanges('H1', home({ open: true }), 1000))).toBeUndefined();
  });

  it('is the moment it was seen to differ, and stays that until it differs again', () => {
    withChanges('H1', home({ open: false }), 1000);
    expect(changed(withChanges('H1', home({ open: true }), 2000))).toEqual({ open: 2000 });
    expect(changed(withChanges('H1', home({ open: true }), 3000))).toEqual({ open: 2000 });
    expect(changed(withChanges('H1', home({ open: false }), 4000))).toEqual({ open: 4000 });
  });

  it('is kept for states and never for amounts', () => {
    withChanges('H1', home({ temperature: 20, mode: 'heat', open: false }), 1000);
    expect(changed(withChanges('H1', home({ temperature: 21, mode: 'cool', open: false }), 2000))).toEqual({ mode: 2000 });
  });

  it('is kept apart for each home, whatever case its id is written in', () => {
    withChanges('h1', home({ open: false }), 1000);
    withChanges('H2', home({ open: false }), 1000);
    expect(changed(withChanges('H1', home({ open: true }), 2000))).toEqual({ open: 2000 });
    expect(changed(withChanges('H2', home({ open: false }), 2000))).toBeUndefined();
  });

  it('survives a reload', () => {
    withChanges('H1', home({ open: false }), 1000);
    withChanges('H1', home({ open: true }), 2000);
    forgetChanges();
    expect(changed(withChanges('H1', home({ open: true }), 9000))).toEqual({ open: 2000 });
  });

  it('does without a time where there is no home to keep it for, or no storage', () => {
    expect(changed(withChanges('', home({ open: true }), 1000))).toBeUndefined();
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('full'); } };
    withChanges('H3', home({ open: false }), 1000);
    expect(changed(withChanges('H3', home({ open: true }), 2000))).toEqual({ open: 2000 });
  });

  it('leaves the snapshot it was given as it was', () => {
    const given = home({ open: false });
    withChanges('H1', given, 1000);
    const next = home({ open: true });
    withChanges('H1', next, 2000);
    expect(next.accessories[0].changed).toBeUndefined();
  });
});
