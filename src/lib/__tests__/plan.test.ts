import { describe, it, expect } from 'vitest';
import { isPaidPlan } from '@/lib/plan';

describe('isPaidPlan', () => {
  it('reads both stored values of the paid plan, `standard` and `cloud`, as the same paid plan', () => {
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

describe('the names people are shown are not the stored values', () => {
  it('shows the free plan as Standard and the paid plan as Cloud, while `standard` stays the paid plan in code', async () => {
    const { FREE_PLAN_NAME, PAID_PLAN_NAME, isPaidPlan } = await import('../plan');
    expect(FREE_PLAN_NAME).toBe('Standard');
    expect(PAID_PLAN_NAME).toBe('Cloud');
    // The trap this guards: the stored value that reads like the free plan's name is the paid plan.
    expect(isPaidPlan('standard')).toBe(true);
    expect(isPaidPlan('cloud')).toBe(true);
    expect(isPaidPlan('free')).toBe(false);
  });
});
