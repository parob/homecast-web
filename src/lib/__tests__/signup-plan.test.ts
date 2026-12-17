import { describe, it, expect, beforeEach, vi } from 'vitest';
import { clearSignupPlan, parsePlan, rememberSignupPlan, signupPlanDestination, subscribePath } from '@/lib/signup-plan';

describe('signup plan', () => {
  // Its own storage: Node's built-in localStorage differs by version (a stub
  // on 25, absent on 22), and this is about what the helper writes, not the DOM.
  beforeEach(() => {
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, String(v)); },
      removeItem: (k: string) => { data.delete(k); },
      clear: () => data.clear(),
    });
  });

  it('accepts only the paid plan, and reads the retired Cloud plan as it', () => {
    expect(parsePlan('standard')).toBe('standard');
    // Old links and a choice remembered before the merge.
    expect(parsePlan('cloud')).toBe('standard');
    expect(parsePlan('basic')).toBeNull();
    expect(parsePlan('<script>')).toBeNull();
    expect(parsePlan(null)).toBeNull();
  });

  it('carries the plan to checkout until cleared', () => {
    rememberSignupPlan('standard', 1_000);
    expect(signupPlanDestination(2_000)).toBe(subscribePath('standard'));
    expect(signupPlanDestination(3_000)).toBe(subscribePath('standard'));
    clearSignupPlan();
    expect(signupPlanDestination(4_000)).toBeNull();
  });

  it('forgets a choice more than a week old', () => {
    rememberSignupPlan('standard', 0);
    expect(signupPlanDestination(8 * 24 * 60 * 60 * 1000)).toBeNull();
  });

  it('continues a Cloud choice remembered before the plans merged to Standard checkout', () => {
    localStorage.setItem('homecast-signup-plan', '{"plan":"cloud","at":1000}');
    expect(signupPlanDestination(2_000)).toBe('/subscribe?plan=standard');
  });

  it('ignores anything it did not write', () => {
    localStorage.setItem('homecast-signup-plan', '{"plan":"enterprise","at":1}');
    expect(signupPlanDestination(2)).toBeNull();
    localStorage.setItem('homecast-signup-plan', 'not json');
    expect(signupPlanDestination(2)).toBeNull();
  });
});
