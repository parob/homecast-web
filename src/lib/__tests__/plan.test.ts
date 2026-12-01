import { describe, it, expect } from 'vitest';
import { isPaidPlan } from '@/lib/plan';

describe('isPaidPlan', () => {
  it('reads Standard and the retired Cloud plan as the same paid plan', () => {
    expect(isPaidPlan('standard')).toBe(true);
    expect(isPaidPlan('cloud')).toBe(true);
  });

  it('is false for everything that is not a paying customer', () => {
    // `managed` is a relay's own account: it pays for nothing and buys nothing.
    for (const accountType of ['free', 'waitlist', 'managed', '', null, undefined]) {
      expect(isPaidPlan(accountType), String(accountType)).toBe(false);
    }
  });
});
