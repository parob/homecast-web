import { useEffect } from 'react';

/**
 * Draw one surface, and everything it opens, in the dark palette.
 *
 * The app has a dark palette (`.dark` in index.css) and no dark mode: nothing
 * ever sets the class. The automation editors are the exception. They are
 * workspaces that open over the dashboard's dimmed photo, where a white sheet
 * is the brightest thing on the screen.
 *
 * The sheet carries the class itself too, so it is dark from its first frame:
 * the status bar reads its colour the moment it opens. That is not enough on
 * its own either. A select, a popover, a
 * nested dialog or a toast opened from the sheet is not its descendant: Radix
 * portals each one to `document.body`, so it would come out light over a dark
 * editor. And putting the class on the root would turn the dashboard behind
 * dark too. So the class goes on every child of `body` except the app's own
 * root — which is the sheet, and whatever the sheet opens — for as long as the
 * surface is up, and comes off again after.
 *
 * Each one is also marked `data-dark-surface`, which index.css uses to give it
 * the dark palette's ink: the class only swaps variables, and inherited text
 * colour would otherwise still come from the light page behind.
 */
export function useDarkSurface(active: boolean): void {
  useEffect(() => {
    if (!active || typeof document === 'undefined') return;
    const MARK = 'data-dark-surface';
    const apply = () => {
      for (const el of Array.from(document.body.children)) {
        if (el.id === 'root' || el.classList.contains('dark')) continue;
        el.classList.add('dark');
        el.setAttribute(MARK, '');
      }
    };
    apply();
    // A portal mounts after the click that opens it. Mutation callbacks run
    // before the next paint, so it never shows a light frame first.
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true });
    return () => {
      observer.disconnect();
      for (const el of Array.from(document.querySelectorAll(`[${MARK}]`))) {
        el.classList.remove('dark');
        el.removeAttribute(MARK);
      }
    };
  }, [active]);
}
