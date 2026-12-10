import { describe, expect, it } from 'vitest';
import { accountInitials } from '../account-initials';

describe('accountInitials', () => {
  it('takes the first and last of a name', () => {
    expect(accountInitials('Alex Morgan', 'alex@example.com')).toBe('AM');
    expect(accountInitials('Alex de la Cruz', 'alex@example.com')).toBe('AC');
  });

  it('takes two letters of a single name', () => {
    expect(accountInitials('Alex', 'alex@example.com')).toBe('AL');
  });

  it('falls back to the address when there is no name', () => {
    expect(accountInitials(null, 'sam@example.com')).toBe('SA');
    expect(accountInitials('   ', 'sam@example.com')).toBe('SA');
  });

  it('is empty with nothing to go on', () => {
    expect(accountInitials(null, '')).toBe('');
  });
});
