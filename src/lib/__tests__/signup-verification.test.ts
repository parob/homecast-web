// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  SIGNUP_MARKER_MAX_AGE_MS, SIGNUP_MARKERS_KEPT, SIGNUP_MARKERS_KEY, dropSignupMarker, newSignupMarker, readVerifyLink,
  signupMarkerHeld,
} from '../signup-verification';

/**
 * A storage of this file's own. The suite's files run side by side, and where
 * they share one real store a neighbour's `clear()` lands in the middle of a
 * test here.
 */
function memoryStorage(): Storage {
  const held = new Map<string, string>();
  return {
    getItem: (key: string) => (held.has(key) ? held.get(key)! : null),
    setItem: (key: string, value: string) => { held.set(key, String(value)); },
    removeItem: (key: string) => { held.delete(key); },
    clear: () => { held.clear(); },
    key: (index: number) => [...held.keys()][index] ?? null,
    get length() { return held.size; },
  } as Storage;
}

const NOW = 1_800_000_000_000;
const MINUTE = 60 * 1000;

/** A link shaped like the server's, with made-up contents. Not signed: nothing here checks that. */
const link = (claims: unknown) => {
  const part = (value: unknown) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${part({ alg: 'HS256', typ: 'JWT' })}.${part(claims)}.synthetic-signature`;
};

beforeEach(() => { vi.stubGlobal('localStorage', memoryStorage()); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('a marker for one verification link', () => {
  it('is random, and nothing but random', () => {
    const first = newSignupMarker(NOW)!;
    const second = newSignupMarker(NOW)!;
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(second).toMatch(/^[0-9a-f]{32}$/);
    expect(first).not.toBe(second);
  });

  it('is kept with the time it was made, and nothing else', () => {
    const marker = newSignupMarker(NOW)!;
    expect(JSON.parse(localStorage.getItem(SIGNUP_MARKERS_KEY)!)).toEqual([{ id: marker, at: NOW }]);
  });

  it('is held by the browser that made it', () => {
    const marker = newSignupMarker(NOW)!;
    expect(signupMarkerHeld(marker, NOW + 5 * MINUTE)).toBe(true);
  });

  it('is not held for a marker this browser never made', () => {
    newSignupMarker(NOW);
    expect(signupMarkerHeld('0a1b2c3d4e5f60718293a4b5c6d7e8f9', NOW)).toBe(false);
    expect(signupMarkerHeld(null, NOW)).toBe(false);
    expect(signupMarkerHeld('', NOW)).toBe(false);
    expect(signupMarkerHeld('not a marker', NOW)).toBe(false);
  });

  it('stops being held after an hour, and is then removed', () => {
    const marker = newSignupMarker(NOW)!;
    expect(signupMarkerHeld(marker, NOW + SIGNUP_MARKER_MAX_AGE_MS)).toBe(true);
    expect(signupMarkerHeld(marker, NOW + SIGNUP_MARKER_MAX_AGE_MS + 1)).toBe(false);
    newSignupMarker(NOW + SIGNUP_MARKER_MAX_AGE_MS + 1);
    expect(localStorage.getItem(SIGNUP_MARKERS_KEY)).not.toContain(marker);
  });

  it('is not held once dropped, and the others stay', () => {
    const first = newSignupMarker(NOW)!;
    const second = newSignupMarker(NOW + 1)!;
    dropSignupMarker(first, NOW + 2);
    expect(signupMarkerHeld(first, NOW + 2)).toBe(false);
    expect(signupMarkerHeld(second, NOW + 2)).toBe(true);
    dropSignupMarker(second, NOW + 3);
    expect(localStorage.getItem(SIGNUP_MARKERS_KEY)).toBeNull();
  });

  it('keeps two signups made side by side apart', () => {
    const one = newSignupMarker(NOW)!;
    const two = newSignupMarker(NOW + MINUTE)!;
    expect(signupMarkerHeld(one, NOW + 2 * MINUTE)).toBe(true);
    expect(signupMarkerHeld(two, NOW + 2 * MINUTE)).toBe(true);
  });

  it('keeps only the newest few', () => {
    const made = Array.from({ length: SIGNUP_MARKERS_KEPT + 2 }, (_, i) => newSignupMarker(NOW + i)!);
    const later = NOW + 100;
    expect(made.slice(0, 2).map(m => signupMarkerHeld(m, later))).toEqual([false, false]);
    expect(made.slice(2).every(m => signupMarkerHeld(m, later))).toBe(true);
  });

  it('is not held on the strength of anything else found in storage', () => {
    for (const bad of ['not json', '{}', '[{"id":"short","at":1}]', `[{"id":"${'a'.repeat(32)}"}]`, `[{"id":"${'a'.repeat(32)}","at":${NOW + MINUTE}}]`, '[null, 7, "x"]']) {
      localStorage.setItem(SIGNUP_MARKERS_KEY, bad);
      expect(signupMarkerHeld('a'.repeat(32), NOW)).toBe(false);
    }
  });

  it('is not made at all without a source of randomness', () => {
    vi.stubGlobal('crypto', { getRandomValues: () => { throw new Error('unavailable'); } });
    expect(newSignupMarker(NOW)).toBeNull();
    expect(localStorage.getItem(SIGNUP_MARKERS_KEY)).toBeNull();
  });

  it('is not handed out when it cannot be kept', () => {
    vi.stubGlobal('localStorage', { ...memoryStorage(), setItem: () => { throw new Error('full'); } });
    expect(newSignupMarker(NOW)).toBeNull();
  });
});

describe('reading a verification link', () => {
  it('gives the address, when it stops working, and its marker', () => {
    const marker = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
    expect(readVerifyLink(link({ sub: 'synthetic', email: 'test.person@example.invalid', purpose: 'email_verification', exp: 1_800_000_000, vm: marker })))
      .toEqual({ email: 'test.person@example.invalid', expiresAt: 1_800_000_000_000, marker });
  });

  it('gives no marker for a link made without one, or with something else in its place', () => {
    expect(readVerifyLink(link({ email: 'a@example.invalid', exp: 1 }))!.marker).toBeNull();
    expect(readVerifyLink(link({ email: 'a@example.invalid', exp: 1, vm: 'short' }))!.marker).toBeNull();
    expect(readVerifyLink(link({ email: 'a@example.invalid', exp: 1, vm: 7 }))!.marker).toBeNull();
  });

  it('reads an address that is not plain characters', () => {
    expect(readVerifyLink(link({ email: 'jos\u00e9@example.invalid', exp: 1 }))!.email).toBe('jos\u00e9@example.invalid');
  });

  it.each([
    ['nothing', null], ['an empty string', ''], ['not three parts', 'abc.def'], ['not base64', 'a.%%%.c'],
    ['not JSON', `a.${btoa('plain words')}.c`], ['a list', link([1, 2])], ['a bare value', link(7)],
  ])('cannot be read when it is %s', (_what, token) => {
    expect(readVerifyLink(token)).toBeNull();
  });
});
