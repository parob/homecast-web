import { describe, expect, it } from 'vitest';
import { homeMenuSharingValue } from '../home-menu-values';

describe('homeMenuSharingValue', () => {
  it('counts the people and the links', () => {
    expect(homeMenuSharingValue(3, 2)).toBe('3 people · 2 links');
    expect(homeMenuSharingValue(2, 1)).toBe('2 people · 1 link');
  });

  it('says Only you rather than "1 person"', () => {
    expect(homeMenuSharingValue(1, 0)).toBe('Only you');
  });

  it('says nothing about being alone beside a count of links, which is the news', () => {
    expect(homeMenuSharingValue(1, 2)).toBe('2 links');
  });

  it('counts only the links for someone who is not given the list of people', () => {
    expect(homeMenuSharingValue(null, 2)).toBe('2 links');
  });

  it('says nothing when there is nothing known to say', () => {
    expect(homeMenuSharingValue(null, 0)).toBeNull();
  });
});
