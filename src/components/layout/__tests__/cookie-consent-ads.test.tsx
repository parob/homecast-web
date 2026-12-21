// @vitest-environment jsdom
//
// Consent to advertising measurement is given in one place: the banner's
// Accept, on the website. Nothing else writes it — not Reject, and not the
// apps, which grant analytics consent without showing anyone the banner.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

const keepAdClick = vi.fn();
const forgetAdClick = vi.fn();
vi.mock('@/lib/ad-click', () => ({
  ADS_CONSENT_KEY: 'cookie-consent-ads',
  keepAdClick: () => keepAdClick(),
  forgetAdClick: () => forgetAdClick(),
}));

import { CookieConsent } from '../CookieConsent';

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

type AppWindow = Window & { isHomecastMacApp?: boolean; gtag?: (...args: unknown[]) => void };

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  keepAdClick.mockClear();
  forgetAdClick.mockClear();
  (globalThis as unknown as { gtag: () => void }).gtag = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (window as AppWindow).isHomecastMacApp;
});

describe('the cookie banner and advertising measurement', () => {
  it('says that advertising is measured', () => {
    render(<CookieConsent />);
    expect(screen.getByText(/to measure our advertising/)).toBeTruthy();
  });

  it('records the consent on Accept, and only then keeps an advert\'s reference', () => {
    render(<CookieConsent />);
    expect(localStorage.getItem('cookie-consent-ads')).toBeNull();
    keepAdClick.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(localStorage.getItem('cookie-consent')).toBe('granted');
    expect(localStorage.getItem('cookie-consent-ads')).toBe('granted');
    expect(keepAdClick).toHaveBeenCalledTimes(1);
    expect(forgetAdClick).not.toHaveBeenCalled();
  });

  it('records no advertising consent on Reject, and drops an advert\'s reference', () => {
    render(<CookieConsent />);
    keepAdClick.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    expect(localStorage.getItem('cookie-consent')).toBe('denied');
    expect(localStorage.getItem('cookie-consent-ads')).toBeNull();
    expect(keepAdClick).not.toHaveBeenCalled();
    expect(forgetAdClick).toHaveBeenCalledTimes(1);
  });

  it('records none in the apps, where nobody is asked', () => {
    (window as AppWindow).isHomecastMacApp = true;
    render(<CookieConsent />);
    expect(localStorage.getItem('cookie-consent')).toBe('granted');
    expect(localStorage.getItem('cookie-consent-ads')).toBeNull();
    expect(keepAdClick).not.toHaveBeenCalled();
  });

  it('says what is kept, and that no OpenAI code runs here', () => {
    render(<CookieConsent />);
    fireEvent.click(screen.getByRole('button', { name: 'Cookie Policy' }));
    expect(screen.getByText('homecast-ad-click')).toBeTruthy();
    expect(screen.getByText(/no OpenAI code\s+runs on this site/)).toBeTruthy();
  });

  it('does not treat an older analytics consent as consent to advertising', () => {
    localStorage.setItem('cookie-consent', 'granted');
    render(<CookieConsent />);
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    expect(localStorage.getItem('cookie-consent-ads')).toBeNull();
  });
});
