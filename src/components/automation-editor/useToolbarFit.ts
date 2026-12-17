import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useElementWidth } from '@/hooks/useElementWidth';
import { TOOLBAR_TIERS } from './toolbar-layout';

/**
 * The fewest things the header has to give up to fit (see toolbar-layout.ts).
 *
 * Measured, before paint: when the header overflows, one more thing gives
 * way and it is measured again; when it grows, everything comes back and the
 * same happens. All of it settles before the frame is drawn, so the header
 * never shows clipped or jumps.
 */
export function useToolbarFit(ref: RefObject<HTMLElement | null>, deps: unknown[] = []): number {
  const width = useElementWidth(ref);
  const [tier, setTier] = useState(0);
  const lastWidth = useRef(width);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (width > lastWidth.current && tier > 0) {
      lastWidth.current = width;
      setTier(0);
      return;
    }
    lastWidth.current = width;
    if (el.scrollWidth > el.clientWidth + 1 && tier < TOOLBAR_TIERS) setTier((t) => t + 1);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, tier, ...deps]);

  return tier;
}
