import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, Minus, Plus, Pin, PinOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { usePinAction } from '@/contexts/PinnedTabsContext';
import type { PinnedTab } from '@/lib/pinned-tabs';

/**
 * The buttons Edit puts on a thing you can arrange.
 *
 * **Circles at the corners, the way iOS draws its edit mode** (Rob, 2026-12-03,
 * from the simplification mockups): − at the top-left takes a thing away, a blue
 * + there brings a hidden one back, a resize circle sits at the bottom-right, a
 * pin glyph at the top-right. They were one-word pills ("Hide", "Unhide", "Pin")
 * in a cluster at the top-right — readable, but twenty of them on a screen were
 * the loudest thing on it, and a word pill on a 48px scene button covered its
 * name. − and + need no legend in a mode the whole screen announces ("Editing");
 * each still carries its full sentence as its accessible name and tooltip.
 *
 * One definition, used by accessory tiles, service-group tiles, sidebar rows and
 * collection rows. It started as three near-identical inline buttons; adding a
 * second action to each would have made six, and they had already begun to drift
 * — one was an icon-only circle, another a labelled pill, for the same job.
 *
 * Two rules every one of these must keep, both learned the hard way:
 *
 * 1. **Swallow the press.** Everything these sit on is itself clickable — a
 *    sidebar row navigates, a compact tile expands. Stopping `click` alone is
 *    not enough: press animations and sheet dismissal run off `pointerdown`.
 * 2. **Live outside the drag handle.** dnd-kit starts a drag on pointerdown, so
 *    a button inside the element carrying its listeners turns every tap into a
 *    250ms long-press race. Callers render these as a *sibling* of the handle.
 */

interface ActionButtonProps {
  /** What the button reads: one word, so two of them fit a compact tile. */
  label: string;
  /** The full phrasing, for screen readers and the tooltip. */
  ariaLabel: string;
  onClick: () => void;
  disabled?: boolean;
  /**
   * A circle with a glyph instead of a word.
   *
   * Everything else here is deliberately a word — see the `Words, not glyphs`
   * note below, which is about not making someone look away from the thing they
   * are acting on to find out what a symbol means. This is the documented
   * exception, and the reason is arithmetic rather than taste: a compact tile is
   * about 160px wide and already carries "Hide" and "Pin", so a third *word*
   * does not fit. Asked for explicitly on review, in these terms: "just have a
   * small circle with the expand and contract icons".
   *
   * It stays legible without a legend because the two glyphs are the standard
   * pair and the accessible name still says exactly what one tap will do.
   */
  icon?: BadgeIcon;
  /** `tile` sits over a widget; `row` is the smaller one for a sidebar line. */
  /**
   * `pill` is the summary row's: the tile's badge, one step shorter, floating
   * inside the pill rather than filling it. See `PILL_BADGE`.
   *
   * What it must never do is change what the row contributes to *layout*:
   * `-my-0.5` cancels the padding by which it overflows the pill's line box, so
   * it hangs into the pill rather than stretching it. That matters because this
   * row sits above the accessory grid and swaps in mid-drag — Edit Layout is
   * entered by a long press that is already dragging — so a taller row pushes
   * what the finger is holding down the page. The negative margin has to track
   * the badge's own `py-`, whatever that is.
   */
  size?: 'tile' | 'row' | 'pill';
}

/**
 * Words, not glyphs.
 *
 * Exported so the summary-row pills use this exact button rather than a lookalike
 * — "the same style as the other hide buttons" is only true if it is the same
 * component.
 *
 * An eye and a pin needed a legend to explain them, which meant looking away
 * from the thing you were acting on to find out what you were about to do. One
 * word each says it outright. They are kept to a single word — "Hide", "Pin" —
 * because a compact tile is about 160px wide and has to hold two of them beside
 * the accessory's icon; the full phrasing survives as the accessible name.
 */
/** The badge on an accessory tile, and on a sidebar row. `pill` is 5px shorter. */
/*
 * `leading-4` is what makes the badge one size everywhere.
 *
 * `text-[10px]` is an arbitrary font size, so Tailwind sets no line-height with
 * it and the button inherits whatever surrounds it: a 16px line box inside a
 * summary pill (`text-xs`), the body's ~19px on a tile. Same button, two heights
 * — visible the moment the summary row and the tiles are on screen together,
 * which they always are.
 *
 * Pinned to one line box, so the tile and the pill agree and neither depends on
 * its surroundings. Both the hide and the pin button render through here, so
 * they move together.
 *
 * `py-1` and not `py-0.5`: a badge was one line box plus 4px, which measured
 * 25px tall on the phone this was reported from — Edit Layout is a touch mode
 * whose only two controls were half the 44px a fingertip needs.
 *
 * The summary pill does *not* take this size, and that is deliberate: `py-1` is
 * exactly the pill's own padding, so a badge wearing it fills the pill outright.
 * See `PILL_BADGE`.
 */
const TILE_BADGE = 'px-2 py-1 text-[10px] leading-4';

/**
 * The summary row's badge: the tile's, one step shorter.
 *
 * `py-0.5` and `-my-0.5` — 25px inside a 30px pill, so it floats with 2.5px
 * clear above and below it, and `pr-0.5` on the shell (SummarySectionEditPills)
 * keeps the same clearance at the rim. The row's own height is unchanged either
 * way, because the negative margin cancels whatever padding the badge carries.
 *
 * This used to be `TILE_BADGE` verbatim, on the argument that one control should
 * be one size wherever it appears — at which point the badge exactly filled the
 * pill and, being `rounded-full` at the same height, capped its trailing edge as
 * well. Reported as homecast-cloud#112: "the status pill/top bubble hide buttons
 * look worse now we made them the height/edge of the pill".
 *
 * So the two sizes are deliberate now, and only the *pill* is the short one. A
 * tile's badge and a sidebar row's stay at `py-1` — the 44px-fingertip fix from
 * #78 — because nothing was wrong with those; what looked wrong was a chip
 * swallowing the pill it sits in. The `HIT_SLOP` below is unchanged, so this
 * still answers a press 40px tall.
 */
const PILL_BADGE = 'px-2 py-0.5 text-[10px] leading-4 -my-0.5';

/**
 * The part of the badge you can hit but cannot see.
 *
 * The visible pill cannot simply be grown to 44px square: two of them sit in a
 * ~200px tile corner beside the accessory's glyph, and the sidebar reserves a
 * measured strip for the pair before the room name truncates. So the target is
 * extended past the paint instead — a pseudo-element, which is hit-tested as the
 * button itself, so nothing about the layout moves.
 *
 * The horizontal reach is exactly half the `gap-2` between Hide and Pin, so the
 * two targets meet and neither reaches into the other: slop that swallows its
 * neighbour's edge is worse than none, because the wrong thing then happens on a
 * press that looked accurate. `screenshots/edit-badge-hit-target.spec.ts`
 * measures both facts in a real browser — jsdom has no hit testing.
 */
const HIT_SLOP = "relative before:absolute before:-inset-x-1 before:-inset-y-1.5 before:content-['']";

const ICON_BADGE = 'h-6 w-6 p-0';
const BADGE_ICONS = {
  expand: Maximize2, contract: Minimize2, hide: Minus, remove: Minus, show: Plus, pin: Pin, unpin: PinOff,
} as const;
export type BadgeIcon = keyof typeof BADGE_ICONS;

/**
 * A circle's hit area: 44px tall, and 6px of reach either side — half the
 * `gap-3` between two circles in a row, so neighbours meet and neither reaches
 * into the other (see HIT_SLOP above for why that matters).
 */
const ICON_HIT_SLOP = "relative before:absolute before:-inset-x-1.5 before:-inset-y-2.5 before:content-['']";

export function EditActionButton({ label, ariaLabel, onClick, disabled, size = 'tile', icon }: ActionButtonProps) {
  const swallow = (e: React.SyntheticEvent) => { e.stopPropagation(); e.preventDefault(); };
  const Icon = icon ? BADGE_ICONS[icon] : null;
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      title={ariaLabel}
      disabled={disabled}
      onPointerDown={swallow}
      onMouseDown={swallow}
      onTouchStart={swallow}
      onClick={(e) => { swallow(e); if (!disabled) onClick(); }}
      className={cn(
        // The circles are light chips (the blue + is the one that brings
        // something back, and only hidden things carry it). The word badges
        // that remain — the summary pills — keep the dark chip below.
        icon ? cn(
          'pointer-events-auto flex shrink-0 items-center justify-center rounded-full shadow-md ring-1 ring-black/10',
          ICON_HIT_SLOP, ICON_BADGE,
          'transition-[transform,background-color] duration-fast hover:scale-110 active:scale-95',
          'disabled:opacity-50 disabled:hover:scale-100',
          icon === 'show' ? 'bg-primary text-primary-foreground' : 'bg-zinc-100 text-zinc-900',
        ) : cn(
        // A translucent dark chip, which is what these were before they were
        // given Done's blue. The blue was reasoned as "these are the controls of
        // a mode, so they should look like the mode's other control" — but a
        // badge sits *on top of* the thing it acts on, and there is one on every
        // tile, every room heading, every sidebar row and every summary pill at
        // once. Twenty of them in Done's colour is the loudest thing on the
        // screen, and reported as such: homecast-cloud#112, "the blue hide
        // buttons are too much let's go back to dark grey".
        //
        // Not all the way transparent: 10px text over a photographic wallpaper
        // needs something behind it, which is what the blur is for. The weight
        // stays semibold for the same reason.
        'pointer-events-auto flex shrink-0 items-center justify-center rounded-full bg-zinc-900/70 backdrop-blur-sm font-semibold text-white shadow-sm',
        HIT_SLOP,
        'transition-colors duration-fast hover:bg-zinc-900/85 active:bg-zinc-900/85',
        'disabled:opacity-50 disabled:hover:bg-zinc-900/70',
        // 24px square, which is exactly the word badges' height (`py-1` around a
        // 16px line box). They have to agree or the cluster looks ragged.
        icon ? ICON_BADGE
          : size === 'tile' ? TILE_BADGE
          // The tile's badge, one step shorter and tucked into the line box
          // around it — see the `pill` doc on ActionButtonProps.
          : size === 'pill' ? PILL_BADGE
          // Identical to a tile's. It used to be narrower, which made the
          // sidebar's badges visibly smaller than the ones on the tiles right
          // beside them — the same control, three sizes. The name is kept
          // because it says where the badge is used, not how big it is.
          : TILE_BADGE,
        ),
      )}
    >
      {Icon ? <Icon className="h-3.5 w-3.5" strokeWidth={2.75} aria-hidden /> : label}
    </button>
  );
}

/**
 * What the primary action on a thing actually is.
 *
 * On the dashboard you hide an accessory — it stays in your home, it just stops
 * cluttering the view. In a collection there is nothing to hide: you chose what
 * went in, so the equivalent is taking it back out.
 *
 * Deliberately never wired to a virtual accessory's *delete*. That shares the
 * `onRemove` slot on WidgetCard, and putting an irreversible delete where every
 * other tile has a reversible hide is how someone loses a helper by aiming badly.
 */
/**
 * Cycling the tile's size from the badge cluster.
 *
 * A cycle rather than a picker because there is room on a tile for one circle
 * and not for a menu — and the glyph plus the accessible name together say where
 * the next tap goes, which is what a cycle needs to be predictable. The desktop
 * context menu still offers the three explicitly, with the current one ticked.
 *
 * `next` is supplied by the caller rather than derived here: which sizes a
 * widget may take depends on the widget (a camera's depends on the shape of the
 * snapshot that came back), and this module knows nothing about widgets.
 */
export type SizeEditAction = {
  /** What one tap changes it to, and what to call that in the label. */
  nextLabel: string;
  /** Growing, or going back to Regular. Picks the glyph. */
  direction: 'expand' | 'contract';
  onCycle: () => void;
  name: string;
} | null;

function sizeButton(action: SizeEditAction) {
  if (!action) return null;
  return (
    <EditActionButton
      label={action.nextLabel}
      ariaLabel={`Resize ${action.name} to ${action.nextLabel}`}
      icon={action.direction}
      onClick={action.onCycle}
    />
  );
}

export type PrimaryEditAction =
  | { kind: 'hide'; isHidden: boolean; onToggle: () => void; name: string }
  | { kind: 'remove'; label: string; onRemove: () => void }
  | null;

function primaryButton(action: PrimaryEditAction, size: 'tile' | 'row') {
  if (!action) return null;
  if (action.kind === 'remove') {
    return (
      <EditActionButton label="Remove" ariaLabel={action.label} onClick={action.onRemove} size={size} icon="remove" />
    );
  }
  const verb = action.isHidden ? 'Unhide' : 'Hide';
  return (
    <EditActionButton
      label={verb}
      ariaLabel={`${verb} ${action.name}`}
      onClick={action.onToggle}
      size={size}
      icon={action.isHidden ? 'show' : 'hide'}
    />
  );
}

function pinButton(pin: ReturnType<typeof usePinAction>, size: 'tile' | 'row') {
  if (!pin) return null;
  return (
    <EditActionButton
      // Still "Pin" when the bar is full — greyed out, not relabelled. "Full"
      // named the tab bar's problem on a button about this tile, so it read as
      // a state of the accessory. Disabled says the same thing without the
      // riddle, and the accessible name still explains why.
      label={pin.pinned ? 'Unpin' : 'Pin'}
      ariaLabel={pin.label}
      onClick={pin.toggle}
      disabled={pin.full}
      size={size}
      icon={pin.pinned ? 'unpin' : 'pin'}
    />
  );
}


/** How long the badges take to arrive and to leave. Matches index.css. */
const BADGE_ANIM_MS = 150;

/**
 * Keep the badges on screen long enough to animate away.
 *
 * They are rendered by whether Edit Layout is running, so when it stops they
 * would simply cease to exist — you cannot animate an element that is no longer
 * there. This holds them for the length of the exit and then lets them go.
 *
 * Callers pass `visible` rather than not rendering at all; the default is
 * `true`, so anything still using the old shape keeps its previous behaviour
 * (it appears and disappears) rather than breaking.
 */
function useBadgePresence(visible: boolean) {
  const [rendered, setRendered] = useState(visible);
  useEffect(() => {
    if (visible) { setRendered(true); return; }
    const t = window.setTimeout(() => setRendered(false), BADGE_ANIM_MS);
    return () => window.clearTimeout(t);
  }, [visible]);
  return { rendered, exiting: rendered && !visible };
}

/**
 * − or + over the top-left corner and resize over the bottom-right, overhanging
 * by a third of a circle so they cover nothing on the tile. The pin sits
 * *inside* the top-right corner — empty while editing, because Edit takes the
 * switch that lives there — since two circles overhanging neighbouring corners
 * met in the gap between tiles.
 *
 * A hidden thing says so in words in that corner ("Hidden") instead of the pin:
 * the + alone does not say what is wrong.
 *
 * `compact` is a scene button (48px tall): − or + only. Its name runs the
 * button's full width, so anything else would sit on it, and Pin is in the
 * scene's details sheet.
 *
 * Rendered by the caller *outside* the Card, so the dimming applied to a hidden
 * tile's content does not also grey out the button that undoes it.
 */
export function TileEditActions({ action, tab, size, visible = true, compact = false }: {
  action: PrimaryEditAction;
  tab?: PinnedTab | null;
  /** Resize, for a widget that can take more than one size. Absent for most. */
  size?: SizeEditAction;
  /** A scene button: the − / + alone. */
  compact?: boolean;
  /** False while Edit is ending — the badges stay to animate away. */
  visible?: boolean;
}) {
  const { rendered, exiting } = useBadgePresence(visible);
  // What was on the badge when it was last real. Its props go null the moment
  // the mode ends, and an exit animation of an empty box is nothing at all.
  const held = useRef({ action, tab, size });
  if (visible) held.current = { action, tab, size };
  const shown = visible ? { action, tab, size } : held.current;

  const hidden = shown.action?.kind === 'hide' && shown.action.isHidden;
  const pin = usePinAction(hidden || compact ? null : shown.tab);
  const primary = primaryButton(shown.action, 'tile');
  const pinned = pinButton(pin, 'tile');
  const resize = sizeButton(shown.size ?? null);
  if (!rendered || (!primary && !pinned && !resize)) return null;
  const anim = exiting ? 'edit-badge-out' : 'edit-badge-in';
  return (
    <div className="pointer-events-none absolute inset-0 z-30" data-edit-badges="">
      {primary && <div className={cn('absolute -left-2 -top-2', anim)}>{primary}</div>}
      {hidden ? (!compact && (
        <span className={cn('absolute right-2.5 top-2.5 rounded-full bg-zinc-900/75 px-2 py-0.5 text-[10px] font-semibold leading-4 text-white backdrop-blur-sm', anim)}>
          Hidden
        </span>
      )) : pinned && <div className={cn('absolute right-2.5 top-2.5', anim)}>{pinned}</div>}
      {resize && <div className={cn('absolute -bottom-2 -right-2', anim)}>{resize}</div>}
    </div>
  );
}

/**
 * Trailing edge of a sidebar row: the primary action, and the pin to its right.
 *
 * The caller must add right padding to the row's own content so the name has
 * somewhere to truncate to rather than running underneath these. Measured, the
 * Hide+Pin cluster is 4.37rem and sits 0.5rem in from the edge, so that padding
 * is `pr-20` (5rem) — `pr-14` was 3.5rem and the name had been truncating under
 * the badges.
 *
 * In **rem**, and that is not cosmetic: the app scales its root font size, so on
 * a phone the same cluster measures 87px against a desktop's 70. The reserve was
 * a flat `81px`, which covered the desktop and was ~11px short in the mobile
 * drawer — the case the badges are actually pressed in.
 *
 * There was an `onPrimary` here, which outlined the badges on the *selected* row
 * (homecast-cloud#86). It existed only because the badge's own fill was
 * `bg-primary` at the time and the selected row is filled the same way, so the
 * two left no edge between them. The badge is a dark chip again — see
 * EditActionButton — so it has an edge on that row like it does on every other,
 * and an outline on one row would now be the odd one out rather than the fix.
 * The invariant that replaces the prop is asserted in
 * `__tests__/edit-badge-on-primary.test.tsx`: the badge must not take the
 * selected row's own fill.
 */
export function RowEditActions({ action, tab, visible = true }: {
  action: PrimaryEditAction;
  tab?: PinnedTab | null;
  /** False while Edit Layout is ending — see TileEditActions. */
  visible?: boolean;
}) {
  const { rendered, exiting } = useBadgePresence(visible);
  const held = useRef({ action, tab });
  if (visible) held.current = { action, tab };
  const shown = visible ? { action, tab } : held.current;

  const hidden = shown.action?.kind === 'hide' && shown.action.isHidden;
  const pin = usePinAction(hidden ? null : shown.tab);
  const primary = primaryButton(shown.action, 'row');
  const pinned = pinButton(pin, 'row');
  if (!rendered || (!primary && !pinned)) return null;
  return (
    // Two elements, and it has to stay that way: this one centres itself with
    // `-translate-y-1/2`, and the enter animation animates `transform` — on one
    // element the keyframe would replace the centring and the badge would jump
    // half its height as it arrived. Same clash the wiggle documents.
    <div className="absolute right-2 top-1/2 z-30 flex -translate-y-1/2 items-center gap-3">
      {/* `gap-3`: it is what the two circles' hit targets divide between
          them (ICON_HIT_SLOP reaches 6px either side). */}
      <div className={cn('flex items-center gap-3', exiting ? 'edit-badge-out' : 'edit-badge-in')}>
        {/* The row says it in words, as the mockups draw it; the + is how to undo
            it. The row's own padding grows to make room (pr-24). */}
        {hidden && <span className="text-[10px] font-semibold leading-4 opacity-70">Hidden</span>}
        {primary}
        {pinned}
      </div>
    </div>
  );
}

/** A hidden thing you have no way to act on still has to say why it is greyed out. */
export function HiddenLabel() {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
      <span className="rounded-full bg-zinc-500/90 px-2.5 py-1 text-xs font-medium text-white shadow-sm">
        Hidden
      </span>
    </div>
  );
}
