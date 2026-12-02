import { describe, it, expect } from 'vitest';
import {
  LEFT_MENU_HIDDEN_KEY, leftMenuIsHidden, readLeftMenuHidden, writeLeftMenuHidden,
} from '../left-menu-preference';

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  } as Storage;
}

const throwing = {
  getItem() { throw new Error('blocked'); },
  setItem() { throw new Error('blocked'); },
  removeItem() { throw new Error('blocked'); },
} as unknown as Storage;

describe('left menu preference', () => {
  it('is shown until someone hides it', () => {
    expect(readLeftMenuHidden(memoryStorage())).toBe(false);
  });

  it('remembers hidden, and forgets it again without leaving a key behind', () => {
    const storage = memoryStorage();
    writeLeftMenuHidden(true, storage);
    expect(readLeftMenuHidden(storage)).toBe(true);
    writeLeftMenuHidden(false, storage);
    expect(readLeftMenuHidden(storage)).toBe(false);
    expect(storage.getItem(LEFT_MENU_HIDDEN_KEY)).toBeNull();
  });

  it('reads as shown, and does not throw, when storage is blocked', () => {
    expect(readLeftMenuHidden(throwing)).toBe(false);
    expect(() => writeLeftMenuHidden(true, throwing)).not.toThrow();
  });
});

describe('leftMenuIsHidden', () => {
  const desktop = { preference: true, isMobile: false, nativeHeaderActive: false, hasContentAccess: true, tourRunning: false };

  it('hides the column on a desktop that asked for it', () => {
    expect(leftMenuIsHidden(desktop)).toBe(true);
    expect(leftMenuIsHidden({ ...desktop, preference: false })).toBe(false);
  });

  it('leaves a phone alone: the menu is already a drawer there', () => {
    expect(leftMenuIsHidden({ ...desktop, isMobile: true })).toBe(false);
  });

  it('never hides where the button that brings it back is not on screen', () => {
    expect(leftMenuIsHidden({ ...desktop, nativeHeaderActive: true })).toBe(false);
    expect(leftMenuIsHidden({ ...desktop, hasContentAccess: false })).toBe(false);
  });

  it('shows the menu while the tour is pointing at it', () => {
    expect(leftMenuIsHidden({ ...desktop, tourRunning: true })).toBe(false);
  });
});
