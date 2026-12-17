/**
 * What the status bar sits over, said to whichever app shell draws it.
 *
 * Both apps draw the page under a transparent status bar, so its glyphs have
 * to contrast with whatever is painted there — and the shell cannot see the
 * page, so the page has to say. It used to be said in one place only: the
 * dashboard, by its wallpaper. Everything else inherited the last word:
 *
 * - Settings and Analytics open full-screen and white on a phone. Over a dark
 *   wallpaper the Android icons stayed white — white on white.
 * - The shells keep the setting across a reload, so a sign-out from a dark
 *   wallpaper left white glyphs over the white sign-in page.
 * - A first launch has heard nothing, so the phone's own light or dark
 *   setting decided — white glyphs over a white page in dark mode.
 *
 * So the rule lives here, once, for every screen:
 *
 * 1. While something covers the page, the topmost cover that reaches the top
 *    of the screen decides, and the scrim (dark) decides for one that does
 *    not — `coverAppearance`, the same rule the iOS bar's cover watcher uses.
 * 2. Otherwise a page that knows better says so: the dashboard, whose
 *    wallpaper is an image no background colour describes
 *    (`claimStatusBarPage`).
 * 3. Otherwise what is actually painted at the top of the screen
 *    (`paintAtTop`).
 *
 * Android hears every answer (`HomecastAndroid.setStatusBarDarkIcons`). iOS
 * hears it only while no page header has installed the bar's bridge: a page
 * with one already speaks for the status bar itself (`native-header.ts`).
 */

import {
  NATIVE_HEADER_COVER_ATTR,
  coverAppearance,
  hasNativeHeaderBridge,
  isLightPaint,
  isNativeHeaderAvailable,
  isPageCovered,
  publishUnheadedPaint,
} from './native-header';

type Paint = 'dark' | 'light';

interface AndroidBridge {
  setStatusBarDarkIcons?: (dark: boolean) => void;
}

function androidBridge(): AndroidBridge | undefined {
  return (window as Window & { HomecastAndroid?: AndroidBridge }).HomecastAndroid;
}

let claim: { dark: boolean } | null = null;
let reapply: (() => void) | null = null;

/**
 * Say what this page paints under the status bar, for as long as it is up.
 * Returns the release. Meant for an effect: one that re-runs for a new answer
 * releases and claims in the same commit, so the release waits a microtask
 * and the shell hears only the new answer.
 */
export function claimStatusBarPage(pageIsDark: boolean): () => void {
  const mine = { dark: pageIsDark };
  claim = mine;
  reapply?.();
  return () => {
    if (claim !== mine) return;
    claim = null;
    queueMicrotask(() => reapply?.());
  };
}

function alphaOf(color: string): number {
  const parts = color.match(/[\d.]+%?/g);
  if (!parts || parts.length < 3) return 0;
  const raw = parts[3];
  return raw === undefined ? 1 : raw.endsWith('%') ? Number(raw.slice(0, -1)) / 100 : Number(raw);
}

/**
 * What is painted at the top of the screen, under the status bar's middle:
 * the first near-opaque background there, else the page's own. A screen
 * with no wallpaper paints its background in a colour, so this reads it
 * straight off — the loading screen's black, the sign-in page's white.
 */
export function paintAtTop(doc: Document = document): Paint {
  const view = doc.defaultView ?? window;
  const stack = typeof doc.elementsFromPoint === 'function' ? doc.elementsFromPoint(view.innerWidth / 2, 1) : [];
  for (const el of [...stack, doc.body, doc.documentElement]) {
    if (!el) continue;
    const bg = view.getComputedStyle(el).backgroundColor;
    if (alphaOf(bg) >= 0.9) return isLightPaint(bg) ? 'light' : 'dark';
  }
  // Every page but the dashboard is light; the dashboard claims.
  return 'light';
}

/** What the status bar is over now. */
export function statusBarPaint(root: HTMLElement = document.body): Paint {
  if (isPageCovered(root)) return coverAppearance(root);
  if (claim) return claim.dark ? 'dark' : 'light';
  return paintAtTop(root.ownerDocument);
}

/**
 * Keep the shell told, for the life of the app. A no-op outside the apps.
 * Returns a teardown.
 */
export function watchStatusBar(root: HTMLElement = document.body): () => void {
  const android = androidBridge();
  const setIcons = android?.setStatusBarDarkIcons?.bind(android);
  if (!setIcons && !isNativeHeaderAvailable()) return () => {};

  // Each shell hears an answer once: every DOM mutation lands here, and each
  // call crosses to the UI thread.
  let lastAndroid: boolean | null = null;
  let lastIos: Paint | null = null;
  const apply = () => {
    const paint = statusBarPaint(root);
    if (setIcons) {
      const dark = paint === 'light';
      if (dark !== lastAndroid) {
        lastAndroid = dark;
        setIcons(dark);
      }
    }
    // A header that installs the bridge speaks for itself; once it goes, the
    // next screen is told afresh.
    if (hasNativeHeaderBridge()) lastIos = null;
    else if (paint !== lastIos && publishUnheadedPaint(paint)) lastIos = paint;
  };

  // Once a frame at most: off the dashboard, reading the paint lays out.
  let frame: number | null = null;
  const schedule = () => {
    if (frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      apply();
    });
  };
  const observer = new MutationObserver(schedule);
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state', NATIVE_HEADER_COVER_ATTR] });
  reapply = apply;
  apply();
  return () => {
    observer.disconnect();
    if (frame !== null) cancelAnimationFrame(frame);
    if (reapply === apply) reapply = null;
  };
}
