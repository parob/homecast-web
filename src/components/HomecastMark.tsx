/**
 * The Homecast mark, inline.
 *
 * The brand tiles in the marketing header and footer used to render a lucide
 * `Home` glyph, which meant they were the one place the logo lived that
 * regenerating the icon files could never reach — the app icon could change and
 * the site header would silently keep the old shape.
 *
 * Geometry is copied from `brand/mark.svg`, which is generated from
 * `brand/params.json`. If the mark changes, re-run `cd brand && npm run build`
 * and paste the three paths and the circle from `brand/mark.svg` in here.
 *
 * Strokes use `currentColor`, so this sits inside the existing gradient tiles
 * exactly the way the lucide icon did — colour comes from the parent.
 */
export function HomecastMark({
  className,
  style,
}: {
  className?: string;
  /** Some callers size the mark inline rather than with a utility class. */
  style?: React.CSSProperties;
}) {
  return (
    <svg
      className={className}
      style={style}
      viewBox="133 118.5 757 757"
      role="img"
      aria-label="Homecast"
    >
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth={68}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M560.35 190.79 L769.45 343.43 A72 72 0 0 1 799 401.58 L799 708.5 A111 111 0 0 1 688 819.5 L336 819.5 A111 111 0 0 1 225 708.5 L225 401.58 A72 72 0 0 1 254.55 343.43 L463.65 190.79 A82 82 0 0 1 560.35 190.79 Z" />
        <path d="M350 550.5 A144 144 0 0 1 494 694.5" />
        <path d="M350 430.5 A264 264 0 0 1 614 694.5" />
      </g>
      <circle cx={360} cy={684.5} r={44} fill="currentColor" />
    </svg>
  );
}
