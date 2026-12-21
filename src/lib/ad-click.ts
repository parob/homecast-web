/**
 * The reference an OpenAI advert puts on its link, kept so that an account
 * made from that advert can be reported — by our server, not by this page.
 *
 * No OpenAI script runs on the site. Their browser pixel reads form fields
 * and sends hashes of what it finds ("automatic advanced matching"), and an
 * advertiser outside Japan cannot switch that off; the signup form is such a
 * form. So the page's whole part is to carry one string from the advert's
 * link to the signup request: `?oppref=…`, handed to the server with the
 * new account, which reports the registration once the account's email is
 * verified (homecast-cloud, `homecast/ad_conversions.py`).
 *
 * The reference is held to more than the site's analytics:
 *
 *  - **Only on the website, in a browser.** Never inside the apps (their
 *    cookie consent is granted without anyone being asked), never on a
 *    Community relay, the demo or a share link, never on staging or a
 *    developer's machine.
 *  - **Only after consent that mentioned advertising.** `ADS_CONSENT_KEY` is
 *    written in one place, the cookie banner's Accept, and only since its
 *    words said so. A `cookie-consent` granted before that does not count.
 *    Until then the reference is in memory alone, exactly as it already is
 *    in the address bar; Reject drops it.
 *  - **Only for as long as an advert can be credited:** 30 days, then it is
 *    removed. It is removed sooner once it has been handed to the server.
 *
 * It names an advert click, not a person: nothing about who is signing up is
 * ever put with it here.
 */

/** Consent to advertising measurement. Written only by the cookie banner's Accept. */
export const ADS_CONSENT_KEY = 'cookie-consent-ads';

/** Where the reference is kept between the landing and the signup. */
export const AD_CLICK_KEY = 'homecast-ad-click';

/** How long after the click an account can still be credited to the advert. */
export const AD_CLICK_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** The same bound the server enforces: see `clean_click_ref`. */
const AD_CLICK_MAX_LENGTH = 1024;

const PRODUCTION_HOSTS = new Set(['homecast.cloud', 'www.homecast.cloud']);

/** Everything the decision to keep or send a reference rests on. */
export interface AdClickEnv {
  hostname: string;
  /** The stored value of `ADS_CONSENT_KEY`. */
  adsConsent: string | null;
  nativeShell: boolean;
  community: boolean;
  demo: boolean;
  share: boolean;
}

/** Whether this page may keep or send an advert's reference at all. Pure. */
export function adClickAllowed(env: AdClickEnv): boolean {
  return PRODUCTION_HOSTS.has(env.hostname)
    && env.adsConsent === 'granted'
    && !env.nativeShell
    && !env.community
    && !env.demo
    && !env.share;
}

/**
 * The reference on an address, or null. Pure.
 *
 * Exactly one non-blank `oppref`, as OpenAI asks: two are ambiguous, and a
 * guess would credit the wrong advert. Never altered — a reference that had
 * to be changed is no longer the one OpenAI issued — so one that does not
 * look like a reference is dropped whole.
 */
export function adClickFromSearch(search: string): string | null {
  let values: string[];
  try { values = new URLSearchParams(search).getAll('oppref'); } catch { return null; }
  if (values.length !== 1) return null;
  const [ref] = values;
  if (!ref || ref.length > AD_CLICK_MAX_LENGTH) return null;
  // Printable ASCII with no spaces: what the server accepts.
  for (let i = 0; i < ref.length; i += 1) {
    const code = ref.charCodeAt(i);
    if (code < 0x21 || code > 0x7e) return null;
  }
  return ref;
}

function readEnv(): AdClickEnv {
  const w = window as unknown as Record<string, unknown> & { webkit?: { messageHandlers?: { homecast?: unknown } } };
  let adsConsent: string | null = null;
  try { adsConsent = window.localStorage.getItem(ADS_CONSENT_KEY); } catch { /* blocked: no consent to read */ }
  return {
    hostname: window.location.hostname,
    adsConsent,
    nativeShell: !!w.webkit?.messageHandlers?.homecast
      || !!w.isHomecastApp || !!w.isHomecastMacApp || !!w.isHomecastIOSApp || !!w.isHomecastAndroidApp
      || !!w.__TAURI_INTERNALS__ || !!w.__TAURI__,
    community: !!w.__HOMECAST_COMMUNITY__,
    demo: !!w.__HOMECAST_DEMO__,
    share: !!w.__HOMECAST_SHARE__,
  };
}

/**
 * The reference this page was opened with. Read as the module loads, before
 * the router can replace the address, and held in memory only.
 */
let landed: string | null = typeof window === 'undefined' ? null : adClickFromSearch(window.location.search);

function stored(now: number): string | null {
  try {
    const raw = window.localStorage.getItem(AD_CLICK_KEY);
    if (!raw) return null;
    const kept: unknown = JSON.parse(raw);
    const { ref, at } = (kept ?? {}) as { ref?: unknown; at?: unknown };
    if (typeof ref !== 'string' || typeof at !== 'number' || now - at > AD_CLICK_MAX_AGE_MS || now < at
      || adClickFromSearch(`?oppref=${encodeURIComponent(ref)}`) !== ref) {
      window.localStorage.removeItem(AD_CLICK_KEY);
      return null;
    }
    return ref;
  } catch {
    return null;
  }
}

/**
 * Keep the reference this page was opened with, if this page may. Safe to
 * call at any time and as often as wanted: before consent it does nothing,
 * and the newest advert replaces an older one.
 */
export function keepAdClick(env?: AdClickEnv, now = Date.now()): void {
  if (typeof window === 'undefined' || !landed) return;
  if (!adClickAllowed(env ?? readEnv())) return;
  try { window.localStorage.setItem(AD_CLICK_KEY, JSON.stringify({ ref: landed, at: now })); } catch { /* full or blocked: memory still has it */ }
}

/**
 * The reference to send with a signup, or null: the advert this page was
 * opened from, else one kept from the last 30 days. Null wherever a
 * reference may not be kept.
 */
export function adClickRef(env?: AdClickEnv, now = Date.now()): string | null {
  if (typeof window === 'undefined') return null;
  if (!adClickAllowed(env ?? readEnv())) return null;
  return landed ?? stored(now);
}

/** Drop the reference: it has been handed to the server, or advertising was refused. */
export function forgetAdClick(): void {
  landed = null;
  try { window.localStorage.removeItem(AD_CLICK_KEY); } catch { /* blocked: nothing was kept */ }
}

/** Pretend the page was opened at this address. Tests only — this is module state. */
export function __landAt(search: string): void {
  landed = adClickFromSearch(search);
}
