import { useLayoutEffect, useState, type RefObject } from 'react';

/**
 * An element's layout width, kept current as it resizes. Read before the first
 * paint so a layout that depends on it does not start one way and jump to
 * another. 0 until the element exists.
 *
 * Layout width (offsetWidth), not the drawn one: a dialog opens with a scale
 * animation, and getBoundingClientRect would report it 5% narrow mid-open.
 */
export function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.offsetWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setWidth(el.offsetWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}
