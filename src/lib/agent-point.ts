/**
 * Showing the way to part of the app, so Agent can teach where something is
 * while it explains how to do it.
 *
 * Agent names a place from a short fixed list (the server holds the same
 * names with what each one is). A place is a route of one or more steps: the
 * thing to tap, then the thing that appears, then the next. Each step is
 * ringed and labelled, and stays that way until the person taps it; then the
 * next one is shown. It ends when the last step is tapped, or the person
 * dismisses it, or nothing has happened for a long while.
 *
 * It was a ring that pulsed for four and a half seconds and went away. That
 * was easy to miss, and it stopped at the first step of a two-step answer:
 * "tap the menu, then Share" showed the menu and left the person there.
 *
 * A place with nothing on screen to show does nothing, which is the honest
 * outcome: the thing is not there to point at.
 */

interface Step {
  /** The step, as the first of these selectors that is on screen. */
  selectors: string[];
  /** What to do here, in a few words. */
  say: string;
  /** A row in a list: the label goes beside it, so it does not cover the rows under it. */
  row?: boolean;
}

const MENU: Step = { selectors: ['[data-tour="header-menu"]'], say: 'Open this menu' };

/** Something in the ••• menu: open the menu, then choose it. Items are found by id, whichever section they are in. */
const inMenu = (id: string, label: string): Step[] => [
  MENU,
  { selectors: [`[data-menu-item="${id}"]`, `[data-menu-item$="-${id}"]`], say: `Then ${label}`, row: true },
];

const ROUTES: Record<string, Step[]> = {
  menu: [{ ...MENU, say: 'It is in this menu' }],
  search: [{ selectors: ['[data-native-header="search"]'], say: 'Search from here' }],
  homes: [{ selectors: ['[data-tour="sidebar-homes"]', '[data-tour="home-selector"]'], say: 'Your homes and rooms' }],
  collections: [{ selectors: ['[data-tour="sidebar-collections"]'], say: 'Your collections' }],
  automations: [{ selectors: ['[data-tour="sidebar-automations"]'], say: 'Automations are here' }],
  accessories: [{ selectors: ['[data-tour="widget-area"]', '[data-room-container]'], say: 'Your accessories' }],
  share: inMenu('share', 'Share'),
  analytics: inMenu('analytics', 'Analytics'),
  background: inMenu('background', 'Background'),
  create: inMenu('create', 'Create'),
  edit_layout: inMenu('edit-layout', 'Edit Layout'),
  hidden_items: [MENU, { selectors: ['[data-menu-item="hidden-show"]', '[data-menu-item="hidden-hide"]'], say: 'Then this', row: true }],
  settings: inMenu('settings', 'Settings'),
};

const RING_CLASS = 'agent-pointer-ring';
const LABEL_CLASS = 'agent-pointer-label';
/** Long enough to read the answer and come back to it; not forever. */
const GIVE_UP_AFTER_MS = 120_000;
const MARGIN = 6;
const LABEL_GAP = 10;
const EDGE = 8;

function onScreen(element: Element): boolean {
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.height > 0;
}

function find(step: Step): HTMLElement | null {
  for (const selector of step.selectors) {
    for (const element of document.querySelectorAll<HTMLElement>(selector)) {
      if (onScreen(element)) return element;
    }
  }
  return null;
}

/** The step to show: the furthest along the route that is on screen right now. */
function current(route: Step[]): { index: number; target: HTMLElement } | null {
  for (let index = route.length - 1; index >= 0; index -= 1) {
    const target = find(route[index]);
    if (target) return { index, target };
  }
  return null;
}

let stopShowing: (() => void) | null = null;

/** Stop showing the way, if it is being shown. */
export function stopPointing(): void {
  stopShowing?.();
}

/** Show the way to a place. False when there is nothing there to point at. */
export function pointAt(place: string): boolean {
  const route = ROUTES[place];
  if (!route || !current(route)) return false;
  stopShowing?.();

  const ring = document.createElement('div');
  ring.className = RING_CLASS;
  ring.setAttribute('aria-hidden', 'true');
  // Not part of a picture of the page, and never in the way of a tap.
  ring.dataset.reportExclude = 'true';

  const label = document.createElement('div');
  label.className = LABEL_CLASS;
  label.dataset.reportExclude = 'true';
  label.setAttribute('role', 'status');
  const words = document.createElement('span');
  const count = document.createElement('small');
  const close = document.createElement('button');
  close.type = 'button';
  close.setAttribute('aria-label', 'Stop showing me');
  close.textContent = '×';
  label.append(words, count, close);
  document.body.append(ring, label);

  const started = performance.now();
  let shown = -1;
  let target: HTMLElement | null = null;
  let done = false;

  const end = () => {
    if (done) return;
    done = true;
    ring.remove();
    label.remove();
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKey, true);
    if (stopShowing === end) stopShowing = null;
  };
  // A tap on the last step is the person arriving. A tap on an earlier one
  // needs nothing from here: the next frame finds whatever it opened.
  const onClick = (event: MouseEvent) => {
    if (event.target === close) { end(); return; }
    if (shown === route.length - 1 && target && event.target instanceof Node && target.contains(event.target)) end();
  };
  const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') end(); };
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKey, true);
  stopShowing = end;

  // Followed for as long as it shows: the page may be scrolling to it, the
  // layout can move it, and tapping one step is what puts the next on screen.
  const follow = () => {
    if (done) return;
    if (performance.now() - started > GIVE_UP_AFTER_MS) { end(); return; }
    const now = current(route);
    if (!now) {
      // Between steps (a menu closing, a page changing): nothing to ring yet.
      ring.style.display = 'none';
      label.style.display = 'none';
      target = null;
    } else {
      if (now.index !== shown || now.target !== target) {
        now.target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
        words.textContent = route[now.index].say;
        count.textContent = route.length > 1 ? `${now.index + 1} of ${route.length}` : '';
      }
      shown = now.index;
      target = now.target;
      const box = target.getBoundingClientRect();
      ring.style.display = '';
      ring.style.left = `${box.left - MARGIN}px`;
      ring.style.top = `${box.top - MARGIN}px`;
      ring.style.width = `${box.width + MARGIN * 2}px`;
      ring.style.height = `${box.height + MARGIN * 2}px`;

      // The label goes under the step, or over it when there is no room
      // below, and is kept on the screen at either side. Beside a row in a
      // list, where under it would be on top of the next row.
      label.style.display = '';
      const size = label.getBoundingClientRect();
      const beside = box.left - MARGIN - LABEL_GAP - size.width;
      if (route[now.index].row && beside >= EDGE) {
        label.style.left = `${beside}px`;
        label.style.top = `${Math.max(EDGE, box.top + box.height / 2 - size.height / 2)}px`;
      } else {
        const below = box.bottom + MARGIN + LABEL_GAP;
        const top = below + size.height + EDGE <= window.innerHeight ? below : box.top - MARGIN - LABEL_GAP - size.height;
        const centred = box.left + box.width / 2 - size.width / 2;
        label.style.left = `${Math.max(EDGE, Math.min(centred, window.innerWidth - size.width - EDGE))}px`;
        label.style.top = `${Math.max(EDGE, top)}px`;
      }
    }
    requestAnimationFrame(follow);
  };
  follow();
  return true;
}
