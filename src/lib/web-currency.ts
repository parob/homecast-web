/**
 * Which currency the website quotes a price in.
 *
 * A leaf on purpose — no React, no Apollo, no `window` — so the rule is
 * testable on its own and usable from anything that renders a price.
 */

export type WebCurrency = 'gbp' | 'usd';

/**
 * Time zones whose clocks are the UK's: Great Britain, Northern Ireland and
 * the Crown Dependencies, all of which pay in pounds. Includes the legacy
 * aliases a browser may still report.
 */
const STERLING_TIME_ZONES = new Set([
  'Europe/London',
  'Europe/Belfast',
  'Europe/Jersey',
  'Europe/Guernsey',
  'Europe/Isle_of_Man',
  'GB',
  'GB-Eire',
]);

/**
 * Which currency to quote before checkout.
 *
 * The page has no way to ask where the visitor is — nothing in front of the
 * web app adds a country — so it reads the device's time zone, which is the
 * one location signal available without a round trip. Checkout itself decides
 * by IP address; the two can disagree (a traveller, a VPN), and then Checkout
 * shows the price actually charged before any card is entered.
 */
export function webCurrency(timeZone: string | null | undefined): WebCurrency {
  return timeZone && STERLING_TIME_ZONES.has(timeZone) ? 'gbp' : 'usd';
}

/** The device's time zone, or null where the platform will not say. */
export function deviceTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
  } catch {
    return null;
  }
}
