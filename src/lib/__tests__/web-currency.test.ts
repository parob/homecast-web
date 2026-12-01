import { describe, it, expect } from 'vitest';
import { webCurrency } from '@/lib/web-currency';

describe('webCurrency', () => {
  it('quotes pounds where the clocks are the UK\'s', () => {
    for (const zone of ['Europe/London', 'Europe/Belfast', 'Europe/Jersey', 'Europe/Guernsey', 'Europe/Isle_of_Man', 'GB']) {
      expect(webCurrency(zone), zone).toBe('gbp');
    }
  });

  it('quotes dollars everywhere else, including next door', () => {
    for (const zone of ['America/New_York', 'Europe/Dublin', 'Europe/Paris', 'Australia/Sydney', 'UTC']) {
      expect(webCurrency(zone), zone).toBe('usd');
    }
  });

  it('quotes dollars when the device will not say', () => {
    expect(webCurrency(null)).toBe('usd');
    expect(webCurrency(undefined)).toBe('usd');
    expect(webCurrency('')).toBe('usd');
  });
});
