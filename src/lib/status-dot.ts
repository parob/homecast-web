/**
 * The status dot beside a page's name: how it is drawn.
 *
 * Two components draw it — `StatusBadge`, which reports an account's
 * connection to its home, and the share link's `ShareStatusDot`, which reports
 * the share's own socket — and they must be indistinguishable. They were once
 * written separately, and the share's copy picked up the header icons' halo: a
 * black drop-shadow that made its dot glow where the app's has none. So the
 * look lives here and both read it.
 *
 * No halo on purpose. The dot is colour, not a glyph over a photograph: it
 * carries its own small shadow, and a halo turns that into a smudge.
 *
 * Every class is a literal: Tailwind only emits what it can read verbatim in
 * the source (see the note in `header-chrome.ts`).
 */
import { cn } from '@/lib/utils';
import type { ConnectionPresentation } from '@/lib/connection-presentation';

/** The button: a bare dot with a modest tap target, and a small pill once it has words. */
export function statusDotButtonClass(p: Pick<ConnectionPresentation, 'label'>, inkIsLight: boolean): string {
  return cn(
    'flex items-center justify-center text-[13px] font-medium',
    // Width changes when a label appears. Eased rather than snapped: the badge
    // sits in a right-anchored cluster, so it grows leftward and never disturbs
    // the title — but a sudden jump still reads as a glitch rather than as
    // information.
    'transition-all duration-300 window-no-drag',
    // The same spot the iOS native bar draws its dot (parob/homecast-cloud#120).
    'rounded-full',
    p.label ? 'h-7 gap-1.5 px-2 text-[12px]' : 'h-7 w-7 p-0',
    inkIsLight
      ? 'text-white bg-transparent hover:bg-white/15'
      : 'text-foreground bg-transparent hover:bg-black/10',
    p.label && (inkIsLight ? 'bg-white/15' : 'bg-black/10'),
  );
}

/** The dot itself, in the presentation's colour. */
export function statusDotClass(p: Pick<ConnectionPresentation, 'label' | 'dotClass' | 'pulse'>): string {
  return cn(
    'rounded-full shrink-0',
    // Bigger on its own; the pill's dot stays small beside its text.
    p.label ? 'h-2 w-2' : 'h-3 w-3 shadow-[0_1px_2px_rgba(0,0,0,0.35)]',
    p.dotClass,
    // `motion-safe:` so a viewer who has asked for less movement gets the
    // colour and the label without the animation.
    p.pulse && 'motion-safe:animate-pulse',
  );
}
