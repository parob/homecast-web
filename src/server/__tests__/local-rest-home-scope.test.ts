// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { homesAllowedBy } from '../local-rest';

describe("the homes an app's token may read, on a relay", () => {
  it('is the homes it lists', () => {
    expect(homesAllowedBy({ home_permissions: { A: 'control', B: 'view' } })).toEqual(new Set(['A', 'B']));
  });

  it('is no homes for an empty list — not every home', () => {
    const allowed = homesAllowedBy({ home_permissions: {} });
    expect(allowed).not.toBeNull();
    expect(allowed!.size).toBe(0);
  });

  it('is unrestricted only for a token that carries no list at all', () => {
    expect(homesAllowedBy({})).toBeNull();
    expect(homesAllowedBy({ home_permissions: null })).toBeNull();
    expect(homesAllowedBy(null)).toBeNull();
  });

  it('does not take something that is not a list for one', () => {
    expect(homesAllowedBy({ home_permissions: 'all' })).toBeNull();
    expect(homesAllowedBy({ home_permissions: ['A'] })).toBeNull();
  });
});
