/**
 * Agent's mark: a four-point star with a smaller one at its shoulder.
 *
 * Drawn here, not taken from the icon set, because it is the one mark that
 * means Agent everywhere it appears: the header button, the menu, Settings,
 * an accessory's panel, the automation editor and the Agent panel itself. It
 * was a single sparkle, which is what a great many products use for "AI"; the
 * pair is recognisably this one.
 *
 * It takes the same props as an icon from the set (size, className, a ref),
 * so it can stand anywhere one of those does. Filled, in the current colour.
 */
import { forwardRef } from 'react';
import type { LucideIcon, LucideProps } from 'lucide-react';

// One star about the middle of a 24-unit box; each is this, moved and sized.
const STAR = 'M12 2c.8 5.5 4.5 9.2 10 10-5.5.8-9.2 4.5-10 10-.8-5.5-4.5-9.2-10-10 5.5-.8 9.2-4.5 10-10z';

export const AgentIcon = forwardRef<SVGSVGElement, LucideProps>(({ size = 24, className, absoluteStrokeWidth: _absolute, strokeWidth: _stroke, color = 'currentColor', ...props }, ref) => (
  <svg ref={ref} xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill={color} className={className} {...props}>
    <path d={STAR} transform="translate(1 4) scale(.72)" />
    <path d={STAR} transform="translate(13.5 .5) scale(.36)" />
  </svg>
)) as LucideIcon;
AgentIcon.displayName = 'AgentIcon';
