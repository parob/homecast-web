import { useEffect, useState } from 'react';
import { isNativePurchaseAvailable } from './platform';
import { getNativeProducts } from './purchase';
import { deviceTimeZone, webCurrency, type WebCurrency } from './web-currency';

interface PlanPricing {
  amount: number;
  symbol: string;
  formatted: string;
}

/** The one paid plan. Basic and Community are free and need no entry. */
export interface Pricing {
  standard: PlanPricing;
}

/**
 * What Stripe charges on the web: pounds in the UK, dollars everywhere else.
 * It is one Stripe price with a second currency on it, and Checkout picks the
 * currency from where the customer is — so these figures must match that
 * price (lookup key `standard_monthly`), not the other way round.
 */
const WEB_PRICING: Record<WebCurrency, Pricing> = {
  gbp: { standard: { amount: 7.99, symbol: '£', formatted: '£7.99' } },
  usd: { standard: { amount: 9.99, symbol: '$', formatted: '$9.99' } },
};

/**
 * The free trial a first web subscription starts with, for pages with nobody
 * signed in to ask about. Matches the server's STANDARD_TRIAL_DAYS, which
 * decides per account (`useTrialDays`). Not for an App Store build.
 */
export const WEB_TRIAL_DAYS = 14;

/**
 * Synchronous pricing for the web context. Inside an App Store build the
 * price comes from StoreKit instead — use the `usePricing()` hook everywhere
 * a price is rendered.
 */
export function getPricing(): Pricing {
  return WEB_PRICING[webCurrency(deviceTimeZone())];
}

/**
 * Returns pricing to display in the current rendering context.
 *
 * - On the web (homecast.cloud / browser): the web price for this visitor's
 *   currency, immediately.
 * - Inside an App Store WKWebView: returns null on first render, then the
 *   StoreKit-localized price (e.g. "$9.99", "£7.99") once `getProducts`
 *   returns. Anti-steering: never shows web prices inside the App Store build.
 */
export function usePricing(): Pricing | null {
  const [native, setNative] = useState<Pricing | null>(null);

  useEffect(() => {
    if (!isNativePurchaseAvailable()) return;
    let cancelled = false;
    (async () => {
      const products = await getNativeProducts();
      if (cancelled || !products) return;
      setNative({
        standard: {
          amount: products.standard.price,
          symbol: '',
          formatted: products.standard.displayPrice,
        },
      });
    })();
    return () => { cancelled = true; };
  }, []);

  if (isNativePurchaseAvailable()) return native;
  return getPricing();
}
