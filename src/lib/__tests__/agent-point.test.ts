// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { pointAt, stopPointing } from '@/lib/agent-point';

function place(html: string, box = { left: 100, top: 40, width: 120, height: 44 }) {
  document.body.innerHTML = html;
  for (const element of document.body.querySelectorAll<HTMLElement>('[data-tour], [data-native-header]')) {
    element.scrollIntoView = vi.fn();
    element.getBoundingClientRect = () => ({ ...box, right: box.left + box.width, bottom: box.top + box.height, x: box.left, y: box.top, toJSON: () => ({}) }) as DOMRect;
  }
}

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', () => 0);   // one frame is enough to place the ring
});
afterEach(() => {
  stopPointing();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('pointing at part of the app', () => {
  it('rings the place, a little outside it, and brings it into view', () => {
    place('<button data-tour="header-menu">menu</button>');
    expect(pointAt('menu')).toBe(true);
    const ring = document.querySelector<HTMLElement>('.agent-pointer-ring');
    expect(ring).not.toBeNull();
    expect([ring!.style.left, ring!.style.top, ring!.style.width, ring!.style.height]).toEqual(['94px', '34px', '132px', '56px']);
    expect(document.querySelector<HTMLElement>('[data-tour="header-menu"]')!.scrollIntoView).toHaveBeenCalled();
  });

  it('is left out of a picture of the page', () => {
    place('<button data-tour="header-menu">menu</button>');
    pointAt('menu');
    expect(document.querySelector<HTMLElement>('.agent-pointer-ring')!.dataset.reportExclude).toBe('true');
    expect(document.querySelector<HTMLElement>('.agent-pointer-label')!.dataset.reportExclude).toBe('true');
  });

  it('shows one thing at a time', () => {
    place('<button data-tour="header-menu">menu</button><button data-native-header="search">search</button>');
    pointAt('menu');
    pointAt('search');
    expect(document.querySelectorAll('.agent-pointer-ring')).toHaveLength(1);
    expect(document.querySelectorAll('.agent-pointer-label')).toHaveLength(1);
  });

  it('does nothing for a place that is not on screen, or is not a place', () => {
    place('<button data-tour="header-menu">menu</button>', { left: 0, top: 0, width: 0, height: 0 });
    expect(pointAt('menu')).toBe(false);        // there, but hidden
    expect(pointAt('collections')).toBe(false); // not there at all
    expect(pointAt('the moon')).toBe(false);
    expect(document.querySelector('.agent-pointer-ring')).toBeNull();
  });
});

describe('showing the way, a step at a time', () => {
  // It was a ring that pulsed for a few seconds and went: easy to miss, and
  // "tap the menu, then Share" showed the menu and left the person there.
  let frames: Array<() => void> = [];
  const frame = () => { const run = frames; frames = []; run.forEach((one) => one()); };
  const label = () => document.querySelector<HTMLElement>('.agent-pointer-label');
  const size = (element: HTMLElement, box: { left: number; top: number; width: number; height: number }) => {
    element.scrollIntoView = vi.fn();
    element.getBoundingClientRect = () => ({ ...box, right: box.left + box.width, bottom: box.top + box.height, x: box.left, y: box.top, toJSON: () => ({}) }) as DOMRect;
  };
  const openMenu = () => {
    const item = document.createElement('div');
    item.dataset.menuItem = 'home-share';
    item.textContent = 'Share';
    size(item, { left: 900, top: 120, width: 180, height: 36 });
    document.body.appendChild(item);
    return item;
  };

  beforeEach(() => {
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { frames.push(callback); return frames.length; });
  });
  afterEach(() => {
    stopPointing();
    vi.restoreAllMocks();
  });

  it('says what to do at the step, and how far along it is', () => {
    place('<button data-tour="header-menu">menu</button>');
    expect(pointAt('share')).toBe(true);
    expect(label()!.textContent).toContain('Open this menu');
    expect(label()!.textContent).toContain('1 of 2');
    // One step has nothing to count.
    pointAt('menu');
    expect(label()!.querySelector('small')!.textContent).toBe('');
  });

  it('stays until the person acts, however long they take to read the answer', () => {
    const clock = vi.spyOn(performance, 'now');
    clock.mockReturnValue(1_000);
    place('<button data-tour="header-menu">menu</button>');
    pointAt('share');
    clock.mockReturnValue(1_000 + 60_000);   // the old ring was gone after four and a half seconds
    frame();
    expect(document.querySelector('.agent-pointer-ring')).not.toBeNull();
  });

  it('moves to the next step when the first one is tapped, and ends when the last one is', () => {
    place('<button data-tour="header-menu">menu</button>');
    pointAt('share');
    // Tapping the menu is not the end: it is what puts Share on screen.
    document.querySelector<HTMLElement>('[data-tour="header-menu"]')!.click();
    expect(document.querySelector('.agent-pointer-ring')).not.toBeNull();
    const share = openMenu();
    frame();
    expect(label()!.textContent).toContain('Then Share');
    expect(label()!.textContent).toContain('2 of 2');
    const ring = document.querySelector<HTMLElement>('.agent-pointer-ring')!;
    expect([ring.style.left, ring.style.top]).toEqual(['894px', '114px']);

    share.click();
    expect(document.querySelector('.agent-pointer-ring')).toBeNull();
    expect(label()).toBeNull();
  });

  it('goes back to the first step if the menu is closed without choosing', () => {
    place('<button data-tour="header-menu">menu</button>');
    pointAt('share');
    const share = openMenu();
    frame();
    expect(label()!.textContent).toContain('2 of 2');
    share.remove();
    frame();
    expect(label()!.textContent).toContain('Open this menu');
  });

  it('finds the item whichever part of the app the menu is for', () => {
    place('<button data-tour="header-menu">menu</button><div data-menu-item="room-share" data-tour="x">Share</div>');
    pointAt('share');
    expect(label()!.textContent).toContain('Then Share');
  });

  it('can be dismissed: its close button, or Escape', () => {
    place('<button data-tour="header-menu">menu</button>');
    pointAt('share');
    label()!.querySelector('button')!.click();
    expect(document.querySelector('.agent-pointer-ring')).toBeNull();

    pointAt('share');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.querySelector('.agent-pointer-ring')).toBeNull();
  });

  it('gives up eventually, so a ring is never left on the page for good', () => {
    const clock = vi.spyOn(performance, 'now');
    clock.mockReturnValue(1_000);
    place('<button data-tour="header-menu">menu</button>');
    pointAt('share');
    clock.mockReturnValue(1_000 + 121_000);
    frame();
    expect(document.querySelector('.agent-pointer-ring')).toBeNull();
  });
});
