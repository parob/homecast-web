import { describe, it, expect, beforeEach, vi } from 'vitest';
import { clearCheckoutIntent, rememberCheckoutIntent, takeCheckoutIntent } from '@/lib/checkout-intent';

describe('checkout intent', () => {
  // Its own storage, for the reason signup-plan.test.ts gives: Node's built-in
  // Web Storage differs by version, and this is about what the helper writes.
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, String(v)); },
      removeItem: (k: string) => { data.delete(k); },
      clear: () => data.clear(),
    });
  });

  it('is read once, on the way back from checkout', () => {
    rememberCheckoutIntent('cloud-home', 1_000);
    expect(takeCheckoutIntent(2_000)).toBe('cloud-home');
    expect(takeCheckoutIntent(3_000)).toBeNull();
  });

  it('is nothing when nobody set it', () => {
    expect(takeCheckoutIntent()).toBeNull();
  });

  it('forgets a checkout that never came back', () => {
    rememberCheckoutIntent('cloud-home', 0);
    expect(takeCheckoutIntent(2 * 60 * 60 * 1000)).toBeNull();
  });

  it('can be dropped when checkout never starts', () => {
    rememberCheckoutIntent('cloud-home', 1_000);
    clearCheckoutIntent();
    expect(takeCheckoutIntent(2_000)).toBeNull();
  });

  it('ignores anything it did not write', () => {
    sessionStorage.setItem('homecast-checkout-intent', '{"intent":"enterprise","at":1}');
    expect(takeCheckoutIntent(2)).toBeNull();
    sessionStorage.setItem('homecast-checkout-intent', 'not json');
    expect(takeCheckoutIntent(2)).toBeNull();
  });

  it('does not throw where storage is blocked', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
      removeItem: () => { throw new Error('blocked'); },
    });
    expect(() => rememberCheckoutIntent('cloud-home')).not.toThrow();
    expect(takeCheckoutIntent()).toBeNull();
    expect(() => clearCheckoutIntent()).not.toThrow();
  });
});
