import { useId, useState, type ReactNode } from 'react';
import { Ellipsis, Play } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { WidgetWrapper } from '@/components/widgets/WidgetWrapper';
import { PendingRing } from '@/components/widgets/shared/PendingRing';
import type { IconColor, IconStyle } from '@/components/widgets/iconColors';

/**
 * The one tile every scene is drawn with — Apple Home's and Homecast's alike.
 *
 * There used to be two near-copies of this markup, one in SceneCard and one in
 * ActionCard, each with its own fixed dark glass. Neither could show state: a
 * scene that had just run looked exactly like one that had not, and a Homecast
 * scene with nothing left to do went grey, which reads as "broken" rather than
 * "done".
 *
 * So the glass is `WidgetWrapper`, the same one an accessory tile stands on.
 * `lit` is its `isOn`: a scene the home currently matches is tinted and inked
 * exactly like a lamp that is on, by the same code, so the two cannot drift —
 * including the wallpaper-aware ink decision that took several attempts to get
 * right over there.
 *
 * The rule the tile enforces is the one the whole redesign rests on: **the
 * tile, or the switch in its corner, acts; the dots explain.** What "acts"
 * means is the caller's — run a scene, open a group's controls — but a press on
 * the body never opens an editor.
 */
export function SceneTile({
  tile = false, lit, iconStyle, colors, Icon, pendingKey, pending,
  title, subtitle, subtitleLive, emphasis, control, onPress, pressLabel, runs, inert,
  expanded, dimmed, isHidden, testId, hint, onDetails, detailsLabel,
}: {
  /** Tile (in a grid of accessory tiles) or the compact row (a pinned tab). */
  tile?: boolean;
  /** The home is where this scene puts it — draw it as on. */
  lit: boolean;
  iconStyle?: IconStyle;
  colors: IconColor;
  Icon: LucideIcon;
  /** Ring the chip while writes tracked under this key are in flight. */
  pendingKey?: string;
  /** Or ring it outright, for a run this component is told about. */
  pending?: boolean;
  title: string;
  subtitle?: string;
  /** Announce subtitle changes — set while something is running. */
  subtitleLive?: boolean;
  /** The subtitle is reporting a problem, not a state. */
  emphasis?: boolean;
  /** What sits in the corner instead of the dots: a switch. */
  control?: ReactNode;
  /** A press on the body. Absent ⇒ the body is not a button at all. */
  onPress?: () => void;
  /** Accessible name for that press, when the title alone would mislead. */
  pressLabel?: string;
  /**
   * The press runs something, as opposed to opening a panel. Draws the play
   * mark in the corner for as long as a press would actually do it.
   */
  runs?: boolean;
  /** Present but must not fire: editing, running, nothing to do. */
  inert?: boolean;
  /** For a body that opens a panel. */
  expanded?: boolean;
  /** Unavailable to this person — a view-only member. */
  dimmed?: boolean;
  /** One of the hidden ones a reveal is showing. */
  isHidden?: boolean;
  testId?: string;
  /** Native tooltip. Not a Radix one — see the note on ActionCard. */
  hint?: string;
  /** Opens the details sheet. Absent ⇒ no dots (editing, or a switch owns the corner). */
  onDetails?: () => void;
  detailsLabel?: string;
}) {
  // Driven from state rather than `:active`: the glass that shrinks is
  // WidgetWrapper's, an ancestor of the press layer, not the layer itself.
  const [pressed, setPressed] = useState(false);
  const pressable = !!onPress && !inert;
  const pressHandlers = pressable ? {
    onPointerDown: () => setPressed(true),
    onPointerUp: () => setPressed(false),
    onPointerLeave: () => setPressed(false),
    onPointerCancel: () => setPressed(false),
  } : {};

  // The chip is full strength when the scene is on or working, and the quiet
  // version otherwise — the same two states an accessory's chip has.
  const strong = lit || !!pending;
  const chipSize = tile ? 'h-8 w-8' : 'h-6 w-6';
  const chip = (
    <PendingRing pendingKey={pendingKey} pending={pending || undefined} className={cn(chipSize, strong ? colors.text : colors.textOff)}>
      <div className={cn(
        'flex shrink-0 items-center justify-center rounded-full transition-colors duration-300',
        chipSize,
        strong ? cn(colors.bg, colors.text, 'shadow-sm') : cn(colors.bgOff, colors.textOff),
      )}>
        <Icon className={tile ? 'h-4 w-4' : 'h-3 w-3'} />
      </div>
    </PendingRing>
  );

  const corner = control ?? (onDetails && (
    <button
      type="button"
      aria-label={detailsLabel ?? `${title} details`}
      title="Details"
      onClick={onDetails}
      // The two layers are the disc and the reach. The disc is `currentColor`
      // at low strength so it follows the tile's ink onto a lit tile without a
      // second colour decision; the reach widens the target past the 24px you
      // can see, which is the only way a control this small is hittable on a
      // phone.
      className={cn(
        'tile-ink relative flex h-6 w-6 items-center justify-center rounded-full',
        "before:absolute before:inset-0 before:rounded-full before:bg-current before:opacity-[0.14] before:content-['']",
        "after:absolute after:-inset-2.5 after:content-['']",
        'transition-opacity duration-fast hover:opacity-70',
      )}
    >
      <Ellipsis className="relative h-4 w-4" />
    </button>
  ));

  const showPlay = !!runs && pressable;
  const titleId = useId();
  const subtitleId = useId();

  return (
    <WidgetWrapper isOn={lit} iconStyle={iconStyle} tint={colors.tint} pressed={pressed} hiddenItem={isHidden}>
      <div
        data-testid={testId}
        title={hint}
        className={cn(
          'relative transition-opacity duration-300',
          // One class, not two conditions. Hidden wins: it is the fact the
          // badge is offering to change, and an unavailable tile that is also
          // hidden still just reads as hidden.
          isHidden ? 'opacity-40 grayscale' : dimmed ? 'opacity-50' : '',
        )}
        style={{ minHeight: tile ? 'var(--scene-tile-height, 96px)' : undefined }}
      >
        {/* The press target is a layer under the content, not a wrapper round
            it. Wrapped round, the corner control was a button inside a button:
            a button's children are presentational, and `aria-disabled` reaches
            every focusable descendant — so a settled scene ("All locked", body
            disabled) took its own details button down with it. As a sibling,
            the body can be disabled and the corner stay live. */}
        {onPress && (
          <button
            type="button"
            data-scene-press=""
            tabIndex={inert ? -1 : 0}
            // Not `disabled`: a scene that is running was pressed a moment ago,
            // and a disabled button drops the focus it was holding.
            aria-disabled={inert || undefined}
            aria-label={pressLabel}
            aria-labelledby={pressLabel ? undefined : titleId}
            aria-describedby={subtitleId}
            aria-expanded={expanded}
            onClick={pressable ? onPress : undefined}
            {...pressHandlers}
            className={cn(
              'peer absolute inset-0 rounded-2xl outline-none',
              'focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-inset',
              pressable ? 'cursor-pointer' : 'cursor-default',
            )}
          />
        )}
        {/* Measured by SceneGridSizing so every scene tile in a grid is one
            height; the padding, chip and label gap are WidgetCard's compact
            header. Lets presses through to the layer beneath — only the corner
            takes them back. */}
        <div
          data-scene-tile-content={tile ? '' : undefined}
          className={cn(
            'pointer-events-none relative transition-opacity duration-300',
            pressable && 'peer-hover:opacity-80',
            tile
              ? 'grid grid-cols-[1fr_auto] items-start gap-x-2 gap-y-2 p-3'
              : 'flex items-center gap-2 p-2.5',
          )}
        >
          {chip}
          <div className={cn('min-w-0 flex-1', tile && 'order-3 col-span-2')}>
            <h3
              id={titleId}
              title={title}
              className={cn('font-medium break-words', tile ? 'text-xs leading-tight tracking-tight' : 'text-[13px] leading-snug')}
            >
              {title}
            </h3>
            <p
              id={subtitleId}
              aria-live={subtitleLive ? 'polite' : undefined}
              // tabular-nums so the seconds do not jitter the words beside them.
              className={cn('break-words tabular-nums', tile ? 'text-[10px] mt-0.5' : 'text-xs', emphasis && 'font-semibold')}
            >
              {subtitle || (tile ? ' ' : '')}
            </p>
          </div>
          {(corner || showPlay) && (
            <div className={cn('shrink-0 flex items-center gap-1.5', tile && 'order-2 relative scale-90 origin-top-right')}>
              {/* Says "this runs when you press it", and is there only while
                  that is true — a whole tile that is a button looked exactly
                  like one that is not. A mark, not a second button: it lets the
                  press through to the layer beneath, so there is still one
                  thing to press and one thing for a screen reader to find. It
                  sits inside the dots so they do not move when it comes and
                  goes. */}
              {showPlay && (
                // A div, not a span: WidgetWrapper inks every span on the tile
                // in the secondary text colour, which on a lit tile is dark —
                // and the mark carries its own colour, like the chip.
                <div
                  aria-hidden
                  data-scene-play=""
                  className={cn(
                    'flex h-6 w-6 items-center justify-center rounded-full shadow-sm',
                    colors.bg, colors.text,
                  )}
                >
                  <Play className="h-3 w-3 translate-x-px fill-current" />
                </div>
              )}
              {corner && (
                <div
                  className="pointer-events-auto flex items-center"
                  // A press that starts on the corner is the corner's: it must
                  // not become a drag.
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  {corner}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </WidgetWrapper>
  );
}
