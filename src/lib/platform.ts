export const checkIsInMacApp = (): boolean => {
  if (typeof window === 'undefined') return false;
  const w = window as any;
  if (w.isHomecastMacApp) return true;
  if (w.navigator?.standalone && /Mac/.test(navigator.userAgent)) return true;
  if (w.webkit?.messageHandlers?.homecast && !w.isHomecastIOSApp) return true;
  return false;
};

/** Inside a mobile native app WebView (iOS or Android), or an iOS home-screen PWA. */
export const checkIsInMobileApp = (): boolean => {
  if (typeof window === 'undefined') return false;
  const w = window as Window & { isHomecastIOSApp?: boolean; isHomecastAndroidApp?: boolean; navigator: Navigator & { standalone?: boolean } };
  // iOS native app
  if (w.isHomecastIOSApp) return true;
  // iOS standalone mode (home screen PWA)
  if (w.navigator?.standalone && /iPhone|iPad|iPod/.test(navigator.userAgent)) return true;
  // Android native app (Tauri)
  if (w.isHomecastAndroidApp) return true;
  return false;
};

export const isNativePurchaseAvailable = (): boolean => {
  if (typeof window === 'undefined') return false;
  return !!(window as any).isHomecastNativePurchaseAvailable;
};

export const MAC_APP_TITLEBAR_INSET_PX = 33;

/**
 * Are we inside one of Apple's native shells — the iOS app or the Mac Catalyst
 * app?
 *
 * `checkIsInMacApp` above answers a deliberately narrower question and excludes
 * iOS, which is right for relay duty and wrong for anything true of both
 * shells. Reaching for it here is what made the marketing-page deep link easy
 * to get wrong. `window.isHomecastApp` is injected .atDocumentStart by both
 * (HomecastApp.swift), so this is answerable before React's first render.
 *
 * Tauri (Android, Windows, Linux) does NOT set that flag, on purpose: the web
 * app also reads it as "App Store build" for Apple's anti-steering rules, and a
 * Play build must not impersonate one. A rule that should cover Tauri too gets
 * widened here, never by setting the flag over there.
 */
/**
 * What this device calls itself in a sentence — "This iPhone can't reach
 * Homecast", "this Mac is standing in". iPadOS Safari presents a Macintosh
 * user agent, so touch points settle it there. The native relay capability
 * takes precedence: Mac Catalyst can present an iPad user agent too.
 */
export function thisDeviceNoun(): 'iPhone' | 'iPad' | 'Mac' | 'device' {
  if (typeof navigator === 'undefined') return 'device';
  const w = window as Window & { isHomecastIOSApp?: boolean; isHomeKitRelayCapable?: boolean };
  if (w.isHomeKitRelayCapable) return 'Mac';
  const ua = navigator.userAgent || '';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1) return 'iPad';
  if (/iPhone/i.test(ua) || w.isHomecastIOSApp) return 'iPhone';
  return 'device';
}

/**
 * Is this device a Mac — the Mac app, or a desktop browser on macOS?
 *
 * Not relay capability: a browser on a Mac cannot be the relay, but the person
 * using it plainly has a Mac, which is all the welcome screen wants to know.
 * iPadOS Safari presents a Macintosh user agent, so touch points rule it out,
 * as in `thisDeviceNoun` above.
 */
export function isMacDevice(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  if (checkIsInMacApp()) return true;
  const w = window as Window & { isHomecastIOSApp?: boolean };
  if (w.isHomecastIOSApp) return false;
  const ua = navigator.userAgent || '';
  return /Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) <= 1;
}

/**
 * Any of the apps: Apple's, Android, Windows or Linux. Wider than the question
 * below, which is about Apple's alone. index.html answers it first, before any
 * page code; Tauri's own flags arrive a moment later, so both are asked.
 */
export function isInAnyApp(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as Record<string, unknown>;
  return !!w.__HOMECAST_IN_APP__ || !!w.isHomecastApp || !!w.isHomecastTauriApp || !!w.isHomecastAndroidApp;
}

export const isInNativeAppShell = (): boolean =>
  typeof window !== 'undefined' && !!window.isHomecastApp;

/**
 * A page open in a browser on an iPhone or iPad — Safari, or any other iOS
 * browser, all of which are WebKit under a bottom toolbar. Not the iOS app
 * (its WKWebView has no browser chrome) and not a desktop browser narrowed
 * to a phone's width, which has no bottom chrome at all. iPadOS Safari
 * presents a Macintosh user agent, so touch points settle it, as above.
 */
export function isIOSBrowser(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  if (isInNativeAppShell()) return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return /Macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1;
}
