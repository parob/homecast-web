/**
 * The Android app's status bar icons: dark or light, by what is under them.
 *
 * The app draws edge to edge, so the status bar's icons sit over the page and
 * have to contrast with whatever is painted there. They used to follow the
 * dashboard's wallpaper alone — light icons over a dark wallpaper — and kept
 * that under anything opened over it: over Settings or Analytics, full-screen
 * and white on a phone, the clock and battery were white on white.
 *
 * So they follow the same rule as the iOS status bar (`coverAppearance` in
 * `native-header.ts`): while something covers the page, the topmost cover
 * that reaches the top of the screen decides, and the scrim — dark — decides
 * for one that does not; otherwise the page does.
 */

import { NATIVE_HEADER_COVER_ATTR, coverAppearance, isPageCovered } from './native-header';

interface AndroidBridge {
  setStatusBarDarkIcons?: (dark: boolean) => void;
}

/** Whether the icons should be dark, for what is under them now. */
export function wantsDarkStatusBarIcons(pageIsDark: boolean, root: HTMLElement | Document = document): boolean {
  if (isPageCovered(root)) return coverAppearance(root) === 'light';
  return !pageIsDark;
}

/**
 * Keep the Android status bar's icons right for as long as the page is up.
 * `pageIsDark` is the page's own answer — the wallpaper's — for when nothing
 * covers it. A no-op anywhere but the Android app. Returns a teardown.
 */
export function watchAndroidStatusBar(pageIsDark: boolean, root: HTMLElement = document.body): () => void {
  const bridge = (window as Window & { HomecastAndroid?: AndroidBridge }).HomecastAndroid;
  if (!bridge?.setStatusBarDarkIcons) return () => {};
  const setIcons = bridge.setStatusBarDarkIcons.bind(bridge);
  // Only when the answer changes: the observer fires on every DOM mutation,
  // and each call crosses to the UI thread.
  let last: boolean | null = null;
  const apply = () => {
    const dark = wantsDarkStatusBarIcons(pageIsDark, root);
    if (dark !== last) {
      last = dark;
      setIcons(dark);
    }
  };
  apply();
  const observer = new MutationObserver(apply);
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state', NATIVE_HEADER_COVER_ATTR] });
  return () => observer.disconnect();
}
