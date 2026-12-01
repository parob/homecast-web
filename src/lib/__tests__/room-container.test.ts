// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { roomContainerAttributes, roomContainerSelector } from '@/lib/room-container';

const HOME_LEVEL = '\u0000home-level';

function mount(roomName: string): HTMLElement {
  const el = document.createElement('div');
  for (const [name, value] of Object.entries(roomContainerAttributes(roomName, HOME_LEVEL))) el.setAttribute(name, value);
  document.body.replaceChildren(el);
  return el;
}

describe("a room's section in the DOM", () => {
  it('never carries the NUL of the home-level shelf, which no screenshot of the page survives', () => {
    const el = mount(HOME_LEVEL);
    expect(el.outerHTML.includes('\u0000')).toBe(false);
    // What html-to-image does with the page: serialise it and parse it as XML.
    const xml = new XMLSerializer().serializeToString(el);
    expect(new DOMParser().parseFromString(xml, 'application/xml').querySelector('parsererror')).toBeNull();
  });

  it('is found again, the shelf and a real room alike', () => {
    const shelf = mount(HOME_LEVEL);
    expect(document.querySelector(roomContainerSelector(HOME_LEVEL, HOME_LEVEL))).toBe(shelf);
    expect(document.querySelector(roomContainerSelector('Kitchen', HOME_LEVEL))).toBeNull();
    for (const name of ['Kitchen', 'Mum\'s "office" [2]', 'home-level']) {
      const room = mount(name);
      expect(document.querySelector(roomContainerSelector(name, HOME_LEVEL))).toBe(room);
    }
  });

  it('does not mistake a room really named home-level for the shelf', () => {
    mount('home-level');
    expect(document.querySelector(roomContainerSelector(HOME_LEVEL, HOME_LEVEL))).toBeNull();
  });
});
