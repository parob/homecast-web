// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { pointAt } from '@/lib/agent-point';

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
  });

  it('shows one thing at a time', () => {
    place('<button data-tour="header-menu">menu</button><button data-native-header="search">search</button>');
    pointAt('menu');
    pointAt('search');
    expect(document.querySelectorAll('.agent-pointer-ring')).toHaveLength(1);
  });

  it('does nothing for a place that is not on screen, or is not a place', () => {
    place('<button data-tour="header-menu">menu</button>', { left: 0, top: 0, width: 0, height: 0 });
    expect(pointAt('menu')).toBe(false);        // there, but hidden
    expect(pointAt('collections')).toBe(false); // not there at all
    expect(pointAt('the moon')).toBe(false);
    expect(document.querySelector('.agent-pointer-ring')).toBeNull();
  });
});
