/**
 * Pointing at part of the app, so Agent can show where something is while it
 * explains how to do it.
 *
 * Agent names a place from a short fixed list (the server holds the same
 * names with what each one is); this maps a name to the element and draws a
 * ring round it for a few seconds. A name with no element on screen right now
 * does nothing, which is the honest outcome: the thing is not there to show.
 */

/** Each place, as the first of these selectors that is on screen. */
const PLACES: Record<string, string[]> = {
  menu: ['[data-tour="header-menu"]'],
  search: ['[data-native-header="search"]'],
  homes: ['[data-tour="sidebar-homes"]', '[data-tour="home-selector"]'],
  collections: ['[data-tour="sidebar-collections"]'],
  automations: ['[data-tour="sidebar-automations"]'],
  accessories: ['[data-tour="widget-area"]', '[data-room-container]'],
};

const RING_CLASS = 'agent-pointer-ring';
const SHOWN_FOR_MS = 4500;
const MARGIN = 6;

function onScreen(element: Element): boolean {
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.height > 0;
}

function find(place: string): HTMLElement | null {
  for (const selector of PLACES[place] ?? []) {
    for (const element of document.querySelectorAll<HTMLElement>(selector)) {
      if (onScreen(element)) return element;
    }
  }
  return null;
}

/** Draw attention to a place. False when there is nothing there to point at. */
export function pointAt(place: string): boolean {
  const target = find(place);
  if (!target) return false;
  document.querySelectorAll(`.${RING_CLASS}`).forEach((old) => old.remove());

  target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  const ring = document.createElement('div');
  ring.className = RING_CLASS;
  ring.setAttribute('aria-hidden', 'true');
  // Not part of a picture of the page, and never in the way of a click.
  ring.dataset.reportExclude = 'true';
  document.body.appendChild(ring);

  // Followed for as long as it shows: the page may still be scrolling to it,
  // and the target can move when the layout does.
  const started = performance.now();
  const follow = () => {
    if (!ring.isConnected) return;
    const box = target.getBoundingClientRect();
    ring.style.left = `${box.left - MARGIN}px`;
    ring.style.top = `${box.top - MARGIN}px`;
    ring.style.width = `${box.width + MARGIN * 2}px`;
    ring.style.height = `${box.height + MARGIN * 2}px`;
    if (performance.now() - started < SHOWN_FOR_MS) requestAnimationFrame(follow);
    else ring.remove();
  };
  follow();
  return true;
}
