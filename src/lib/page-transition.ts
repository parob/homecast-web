import { flushSync } from 'react-dom';

/**
 * How the Home app changes page:
 * - `chip`: a capsule at the top. The title and the capsules stay put and fade
 *   between states, the old rooms shrink a little as they fade, and the new
 *   ones rise into place one after another.
 * - `menu`: a category picked in the side menu. The same, without the wait.
 * - `home`: that capsule pressed again. The home grows back to size.
 * - `push`: a heading ("Scenes ›"). The page slides in from the right, over the
 *   one it came from. The bar stays where it is and its name simply changes.
 * - `pop`: its back button. The same, the other way.
 *
 * The motion itself is in index.css. The phase is there because the two halves
 * are drawn apart: what is leaving and what is arriving are named separately.
 */
export type PageMotion = 'chip' | 'menu' | 'home' | 'push' | 'pop';

let current: ViewTransition | undefined;
/** Where the page a push left had been scrolled to, for the way back. */
let leftAt = 0;

const scrollers = () => [...document.querySelectorAll<HTMLElement>('[data-app-scroller]')];
const scrolledTo = () => Math.max(window.scrollY, ...scrollers().map(el => el.scrollTop));
function scrollBackTo(top: number) {
  window.scrollTo({ top, left: 0, behavior: 'instant' as ScrollBehavior });
  scrollers().forEach(el => { el.scrollTop = top; });
}

/** Changes page with that motion, or simply changes it where there can be none. */
export function pageTransition(change: () => void, motion: PageMotion): void {
  if (motion === 'push') leftAt = scrolledTo();
  const settle = async () => {
    if (motion !== 'pop') return;
    // After the app's own reset to the top, which runs once the address changes.
    await new Promise(resolve => setTimeout(resolve, 0));
    scrollBackTo(leftAt);
  };
  const start = document.startViewTransition?.bind(document);
  if (!start || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { change(); void settle(); return; }

  const root = document.documentElement;
  root.dataset.ahNav = motion;
  root.dataset.ahPhase = 'old';
  const transition = start(async () => {
    root.dataset.ahNav = motion;
    root.dataset.ahPhase = 'new';
    flushSync(change);
    await settle();
  });
  current = transition;
  // A second press skips the first: its animation ends, its change still happens.
  transition.ready.catch(() => {});
  transition.finished.catch(() => {}).finally(() => {
    if (current !== transition) return;
    delete root.dataset.ahNav;
    delete root.dataset.ahPhase;
  });
}
