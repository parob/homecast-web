import { useAppTheme } from '@/contexts/ThemeContext';
import { appleGlyphColor } from '@/lib/app-theme';
import { useId, useState, type ReactNode } from 'react';
import { Play } from 'lucide-react';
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
 * The rule the tile enforces: **the tile explains, the button in its corner
 * acts.** A press on the body opens what the scene is — its details sheet, or a
 * two-way scene's group panel — and the corner holds the one thing that changes
 * the home: a play button that runs it, or a switch. The play button is there
 * only while a press would actually run something, so its absence says as much
 * as its presence: settled, running, editing, or not yours to run.
 *
 * It used to be the other way round — the whole tile ran the scene and three
 * dots opened the details — and a tile that runs looked exactly like one that
 * does not. A scene sets several accessories at once; running it should be
 * the deliberate press, not the accidental one.
 */
export function SceneTile({
  tile = false, pill = false, lit, iconStyle, colors, Icon, pendingKey, pending,
  title, subtitle, subtitleLive, emphasis, pillSubtitle, control, onPress, pressLabel, inert,
  expanded, dimmed, isHidden, testId, hint, onRun, runLabel, badgeRoom,
}: {
  /** Tile (in a grid of accessory tiles) or the compact row (a pinned tab). */
  tile?: boolean;
  /**
   * A button in the home's Scenes row: the icon and the name, nothing else
   * unless something is happening (running, or did not run). Takes precedence
   * over `tile`. See `SCENE_PRESS_RUNS` for what a press on it does.
   */
  pill?: boolean;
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
  /**
   * Show the subtitle on a Scenes-row button too, which otherwise says only
   * its name. For the on/off scenes: their Off | On picks neither word when
   * some are on, so "3 of 5 on" has to be said beside it, as a tile says it
   * under its name (Rob, 2026-12-04: "scenes need to say how many are on").
   */
  pillSubtitle?: boolean;
  /** What sits in the corner instead of the play button: a switch. */
  control?: ReactNode;
  /** A press on the body — details, or a panel. Absent ⇒ the body is not a button. */
  onPress?: () => void;
  /** Accessible name for that press, when the title alone would mislead. */
  pressLabel?: string;
  /** The body must not answer: editing. */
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
  /**
   * Runs the scene, from the play button. Absent ⇒ no button: the caller
   * withholds it whenever a press would do nothing.
   */
  onRun?: () => void;
  runLabel?: string;
  /**
   * A button in the Scenes row, while editing: the caller draws a Hide badge
   * over its trailing end, so the name stops short of it instead of running
   * underneath. Only the pill needs it — a tile's badge sits in the corner the
   * play button left empty.
   */
  badgeRoom?: boolean;
}) {
  // Driven from state rather than `:active`: the glass that shrinks is
  // WidgetWrapper's, an ancestor of the press layer, not the layer itself.
  const [pressed, setPressed] = useState(false);
  // In the Apple Home theme a scene is an icon and a name, and pressing the
  // tile runs it: there is no play button, so the run is the tile's press.
  // One with an Off | On keeps its own press, which opens the panel with both.
  const appleHome = useAppTheme() === 'apple-home' && pill;
  const runs = appleHome && !control && !!onRun;
  const press = runs ? onRun : onPress;
  const bodyLabel = runs ? (runLabel ?? `Run ${title}`) : pressLabel;
  const pressable = !!onPress && !inert;
  const pressHandlers = pressable ? {
    onPointerDown: () => setPressed(true),
    onPointerUp: () => setPressed(false),
    onPointerLeave: () => setPressed(false),
    onPointerCancel: () => setPressed(false),
  } : {};

  // The chip is full strength when the scene is on or working, and the quiet
  // version otherwise — the same two states an accessory's chip has.
  const strong = lit || !!pending || pill;
  const chipSize = tile && !pill ? 'h-8 w-8' : pill ? 'h-7 w-7' : 'h-6 w-6';
  const chip = appleHome ? (
    <PendingRing pendingKey={pendingKey} pending={pending || undefined} className="h-6 w-6 items-center justify-center">
      <Icon className="scene-glyph h-[21px] w-[21px]" style={{ color: lit ? appleGlyphColor(null, true) : 'rgb(255 255 255 / 0.85)' }} />
    </PendingRing>
  ) : (
    <PendingRing pendingKey={pendingKey} pending={pending || undefined} className={cn(chipSize, strong ? colors.text : colors.textOff)}>
      <div className={cn(
        'flex shrink-0 items-center justify-center rounded-full transition-colors duration-300',
        chipSize,
        strong ? cn(colors.bg, colors.text, 'shadow-sm') : cn(colors.bgOff, colors.textOff),
      )}>
        <Icon className={tile && !pill ? 'h-4 w-4' : pill ? 'h-3.5 w-3.5' : 'h-3 w-3'} />
      </div>
    </PendingRing>
  );

  const corner = appleHome ? null : control ?? (onRun && (
    // A div's worth of reach round a 24px disc: the disc is what you see, the
    // `after:` layer is what a thumb hits, which is the only way a control this
    // small is usable on a phone. Its own colour, like the chip, so it reads
    // as the scene's button on a lit tile and a dark one alike.
    <button
      type="button"
      data-scene-play=""
      aria-label={runLabel ?? `Run ${title}`}
      title="Run"
      onClick={onRun}
      className={cn(
        'relative flex h-6 w-6 items-center justify-center rounded-full shadow-sm',
        "after:absolute after:-inset-2.5 after:content-['']",
        'transition-transform duration-fast hover:scale-110 active:scale-95',
        'outline-none focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-offset-1',
        colors.bg, colors.text,
      )}
    >
      <Play className="relative h-3 w-3 translate-x-px fill-current" />
    </button>
  ));

  const titleId = useId();
  const subtitleId = useId();

  return (
    // A Scenes-row button fills its grid cell: the row stretches to its
    // tallest button, so one with a count under its name does not leave the
    // others short beside it.
    <WidgetWrapper isOn={lit} iconStyle={iconStyle} tint={colors.tint} pressed={pressed} hiddenItem={isHidden} fill={pill}>
      <div
        data-testid={testId}
        data-scene-pill={pill ? '' : undefined}
        data-scene-lit={lit ? '' : undefined}
        title={hint}
        className={cn(
          'relative transition-opacity duration-300',
          pill && 'h-full',
          // One class, not two conditions. Hidden wins: it is the fact the
          // badge is offering to change, and an unavailable tile that is also
          // hidden still just reads as hidden.
          isHidden ? 'opacity-40 grayscale' : dimmed ? 'opacity-50' : '',
        )}
        style={{ minHeight: tile && !pill ? 'var(--scene-tile-height, 96px)' : undefined }}
      >
        {/* The press target is a layer under the content, not a wrapper round
            it. Wrapped round, the corner control would be a button inside a
            button: a button's children are presentational, and `aria-disabled`
            reaches every focusable descendant. As siblings, either can be off
            without taking the other with it. */}
        {onPress && (
          <button
            type="button"
            data-scene-press=""
            tabIndex={inert ? -1 : 0}
            // Not `disabled`: Edit Layout starts on the press that begins a
            // drag, and a disabled button drops the focus it was holding.
            aria-disabled={inert || undefined}
            aria-label={bodyLabel}
            aria-labelledby={bodyLabel ? undefined : titleId}
            aria-describedby={subtitleId}
            aria-expanded={expanded}
            onClick={pressable ? press : undefined}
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
          data-scene-tile-content={tile && !pill ? '' : undefined}
          className={cn(
            'pointer-events-none relative transition-opacity duration-300',
            pressable && 'peer-hover:opacity-80',
            tile && !pill
              ? 'grid grid-cols-[1fr_auto] items-start gap-x-2 gap-y-2 p-3'
              // With a count under the name, a little less padding: the two
              // lines then fit the button's ordinary 48px, so it is no taller
              // than the scenes beside it (Rob, 2026-12-04).
              : pill ? cn('flex h-full min-h-[48px] items-center gap-2.5 px-2.5', pillSubtitle ? 'py-1' : 'py-2') : 'flex items-center gap-2 p-2.5',
            // In rem, like the badge it makes room for: the app scales its root
            // font size. Measured from the pill's edge to the badge's far side,
            // "Hide" reaches 2.79rem and "Unhide" 3.4rem; each gets that plus
            // a gap. A flat 4rem left a phone's name 36px to wrap in.
            pill && badgeRoom && (isHidden ? 'pr-[3.75rem]' : 'pr-[3.25rem]'),
          )}
        >
          {chip}
          <div className={cn('min-w-0 flex-1', tile && !pill && 'order-3 col-span-2')}>
            <h3
              id={titleId}
              title={title}
              className={pill
                // Two lines before it gives up: a phone's two-column row has
                // room for little more than a word beside the play button.
                // One, when the count takes the second.
                // Beside an edit badge a long word does not fit on its own, and
                // break-words split it anywhere ("Heati / ng"); hyphenation
                // splits it where a reader expects ("Heat- / ing").
                ? cn('text-[13px] font-semibold leading-tight', pillSubtitle ? 'truncate' : 'line-clamp-2 break-words', badgeRoom && 'hyphens-auto')
                : cn('font-medium break-words', tile ? 'text-xs leading-tight tracking-tight' : 'text-[13px] leading-snug')}
            >
              {title}
            </h3>
            {/* A button says only what it is until something happens to it. */}
            {(!pill || subtitleLive || emphasis || pillSubtitle) && (
              <p
                id={subtitleId}
                aria-live={subtitleLive ? 'polite' : undefined}
                // tabular-nums so the seconds do not jitter the words beside them.
                className={cn('break-words tabular-nums', tile && !pill ? 'text-[10px] mt-0.5' : pill ? 'truncate text-[11px] leading-tight opacity-80' : 'text-xs', emphasis && 'font-semibold')}
              >
                {subtitle || (tile && !pill ? ' ' : '')}
              </p>
            )}
          </div>
          {corner && (
            <div
              className={cn(
                'pointer-events-auto shrink-0 flex items-center',
                tile && !pill && 'order-2 relative scale-90 origin-top-right',
                // Off | On is wider than a ▶, and on a phone the name is what
                // pays for it; half the gap back.
                pill && !!control && '-ml-1',
              )}
              // A press that starts on the corner is the corner's: it must not
              // become a drag.
              onPointerDown={(e) => e.stopPropagation()}
            >
              {corner}
            </div>
          )}
        </div>
      </div>
    </WidgetWrapper>
  );
}
