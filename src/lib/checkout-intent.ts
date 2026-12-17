/**
 * Why someone went to checkout, kept across the trip to Stripe and back.
 *
 * There is one plan to buy, so the purchase no longer says what it was for.
 * Someone who subscribed from "An Apple TV or HomePod" wants to add a home to
 * the cloud relay next; someone who subscribed to lift the accessory limit
 * wants their dashboard. The server cannot tell these apart and should not
 * have to — the answer is what this browser tab was doing, so it stays here.
 *
 * Session storage, because it is per tab and survives leaving for Stripe's
 * page and coming back. If it is unavailable the worst case is the plain
 * "you're upgraded" return, with adding a home one tap away in Settings.
 */

export type CheckoutIntent = 'cloud-home';

const KEY = 'homecast-checkout-intent';
/** Checkout takes minutes. Anything older belongs to a visit that never came back. */
const MAX_AGE_MS = 60 * 60 * 1000;

export function rememberCheckoutIntent(intent: CheckoutIntent, now = Date.now()): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ intent, at: now }));
  } catch { /* storage blocked: the return is the plain one */ }
}

/** Read the intent and forget it, so a later, unrelated return starts clean. */
export function takeCheckoutIntent(now = Date.now()): CheckoutIntent | null {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const { intent, at } = JSON.parse(raw) as { intent?: string; at?: number };
    if (intent !== 'cloud-home' || typeof at !== 'number' || now - at > MAX_AGE_MS) return null;
    return intent;
  } catch {
    return null;
  }
}

export function clearCheckoutIntent(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* nothing to clear */ }
}
