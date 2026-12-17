/**
 * The demo home as a place the app can send someone, not only a picture on
 * the public site.
 *
 * "None of these yet" on the first screen, and "Look around a demo home" while
 * waiting for a Mac, open it. It is the same demo the home page frames (see
 * `mode.ts`): `/demo` loads as a document of its own, and before any of the
 * app's code runs it is given in-memory storage and a Content-Security-Policy
 * that lets it reach nothing. So it is entered and left by navigating, never
 * by a flag flipped inside the signed-in page, and that is what makes it safe:
 *
 * - its GraphQL and relay requests are answered from memory, and the browser
 *   refuses anything else, so no control in it can write to the server or to
 *   a relay;
 * - it cannot read or change the visitor's own session, selection or caches;
 * - whatever was changed in it goes with the document.
 *
 * Being in it survives a reload, because the address is what puts the page
 * there; the household starts again as the fixtures have it. Nothing is
 * stored to remember it by. "Connect yours" is the way out, back to the app's
 * own page, which asks the first question again of an account that has not
 * answered it.
 */
import { isCommunity } from '@/lib/config';

export const DEMO_HOME_PATH = '/demo';
/** Where "Connect yours" goes: the app's own page, signed in or on the way to it. */
export const CONNECT_YOURS_PATH = '/portal';

/**
 * Can this page send someone to the demo home?
 *
 * Not from the Mac app, which is itself the relay: a page sent to the sandbox
 * stops relaying (the same rule that hid "Skip for now" there). Not in
 * Community, whose route table has no demo and whose relay is the Mac the page
 * is served from.
 */
export function canOfferDemoHome(isInMacApp: boolean): boolean {
  return !isInMacApp && !isCommunity;
}

/** Into the demo. A navigation, so Back leads out of it again. */
export function openDemoHome(location: Pick<Location, 'assign'> = window.location): void {
  location.assign(DEMO_HOME_PATH);
}

/** Out of the demo, without leaving it behind in the history. */
export function leaveDemoHome(location: Pick<Location, 'replace'> = window.location): void {
  location.replace(CONNECT_YOURS_PATH);
}

/**
 * Is this page inside a frame?
 *
 * The home page frames the demo as its hero, where "Demo home" and "Connect
 * yours" would be the website talking to itself. A frame whose parent cannot
 * be compared is treated as framed.
 */
export function isFramed(win: Window = window): boolean {
  try {
    return win.self !== win.top;
  } catch {
    return true;
  }
}

export type DemoBarPlacement = 'header' | 'page';

/**
 * Where the "Demo home" and "Connect yours" pills go.
 *
 * On a desktop, in the header beside search and ⋯: the row has room, and it
 * stays in view however far the page scrolls.
 *
 * On a phone, in a row of their own at the top of the page, above its title.
 * The phone's header row holds the controls' capsule and, once the title has
 * scrolled under it, the collapsed title in the middle; two pills beside them
 * do not fit at 360px. Under the iOS native header (on an iPad as well) the
 * web header row is not drawn at all, so the page is the only place they can
 * be seen.
 */
export function demoBarPlacement({ isMobile, nativeHeaderActive }: {
  isMobile: boolean;
  nativeHeaderActive: boolean;
}): DemoBarPlacement {
  return isMobile || nativeHeaderActive ? 'page' : 'header';
}
