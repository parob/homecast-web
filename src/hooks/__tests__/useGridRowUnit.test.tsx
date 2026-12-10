// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useGridRowUnit } from '../useGridRowUnit';

/**
 * One measurement shared by every room's grid on the dashboard.
 *
 * The fault these pin: a hidden room is on screen in Edit Layout and gone at
 * Done. Its grid leaving used to clear the measurement for every other room, so
 * a Large camera elsewhere kept its two columns and lost its two rows.
 */

const observed = new Set<Element>();
class FakeResizeObserver {
  observe(el: Element) { observed.add(el); }
  unobserve(el: Element) { observed.delete(el); }
  disconnect() { observed.clear(); }
}

/** A grid whose direct children are tiles of these heights; `span` marks a sized one. */
function grid(...tiles: Array<number | { span: number }>) {
  const el = document.createElement('div');
  for (const tile of tiles) {
    const child = document.createElement('div');
    const height = typeof tile === 'number' ? tile : tile.span;
    if (typeof tile !== 'number') child.dataset.spans = 'true';
    child.getBoundingClientRect = () => ({ height, width: 100, top: 0, left: 0, right: 100, bottom: height, x: 0, y: 0, toJSON: () => ({}) });
    el.appendChild(child);
  }
  document.body.appendChild(el);
  return el;
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  // jsdom does not lay out, so it cannot say which tile spans rows.
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => ({
    gridRowStart: (el as HTMLElement).dataset.spans ? 'span 2' : 'auto',
    gridRowEnd: 'auto',
  }) as CSSStyleDeclaration);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  observed.clear();
});

describe('useGridRowUnit', () => {
  it('measures the tallest ordinary tile and leaves the sized one out', () => {
    const { result } = renderHook(() => useGridRowUnit(true));
    act(() => { result.current[0](grid(118, { span: 246 }, 117.6)); });
    expect(result.current[1]).toBe(118);
  });

  it('keeps the measurement when another room leaves', () => {
    const { result } = renderHook(() => useGridRowUnit(true));
    const camerasRoom = grid(118, { span: 246 });
    const hiddenRoom = grid(118, 118);
    let leave = () => {};
    act(() => {
      result.current[0](camerasRoom);
      leave = result.current[0](hiddenRoom);
    });
    expect(result.current[1]).toBe(118);

    // Done: the hidden room goes.
    act(() => { hiddenRoom.remove(); leave(); });
    expect(result.current[1]).toBe(118);
    // And nothing of it is still being watched.
    expect([...observed].some(el => hiddenRoom.contains(el))).toBe(false);
  });

  it('gives a room holding only a sized tile the height of tiles in other rooms', () => {
    const { result } = renderHook(() => useGridRowUnit(true));
    act(() => {
      result.current[0](grid({ span: 246 }));
      result.current[0](grid(118));
    });
    expect(result.current[1]).toBe(118);
  });

  it('has nothing to say when no ordinary tile is left', () => {
    const { result } = renderHook(() => useGridRowUnit(true));
    let leave = () => {};
    act(() => {
      result.current[0](grid({ span: 246 }));
      leave = result.current[0](grid(118));
    });
    act(() => leave());
    expect(result.current[1]).toBeNull();
  });

  it('measures grids that registered before it was armed', () => {
    const { result, rerender } = renderHook(({ armed }) => useGridRowUnit(armed), { initialProps: { armed: false } });
    act(() => { result.current[0](grid(118)); });
    expect(result.current[1]).toBeNull();
    rerender({ armed: true });
    expect(result.current[1]).toBe(118);
    rerender({ armed: false });
    expect(result.current[1]).toBeNull();
  });

  it('watches a tile that arrives later', () => {
    const { result } = renderHook(() => useGridRowUnit(true));
    const room = grid(118);
    act(() => { result.current[0](room); });
    const late = document.createElement('div');
    late.getBoundingClientRect = () => ({ height: 130, width: 100, top: 0, left: 0, right: 100, bottom: 130, x: 0, y: 0, toJSON: () => ({}) });
    room.appendChild(late);
    // A second grid registering is one of the things that takes a fresh reading.
    act(() => { result.current[0](grid(118)); });
    expect(result.current[1]).toBe(130);
    expect(observed.has(late)).toBe(true);
  });
});
