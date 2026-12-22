import React from 'react';
import type { IconStyle } from './iconColors';
import { useBackgroundContext } from '@/contexts/BackgroundContext';
import { resolveWidgetTint, STANDARD_TINT } from '@/lib/widget-tint';
import { useWallpaperRegion } from '@/hooks/useWallpaperRegion';
import { useWallpaperImage } from '@/lib/wallpaper-image';
import { useLayoutEdit } from '@/contexts/LayoutEditContext';
import { useAppTheme } from '@/contexts/ThemeContext';
import { APPLE_TILE } from '@/lib/app-theme';

// A wallpaper's darkness isn't known until its image decodes, so a widget first
// paints with the light recipe and then recolours. These transitions run at the
// same 300ms as BackgroundImage's fade-in so the widget settles *with* the
// wallpaper instead of snapping ahead of it. Declared unconditionally on
// purpose: a transition applied in the same commit as the value it should
// animate doesn't animate.
//
// This also carries the tint ramp: the fill is an inline background-color now,
// and transition-colors animates an inline value exactly as it did a class.
//
// Spans are deliberately left out — the Switch thumb carries transition-transform
// and a descendant transition-colors rule would outrank it and break its slide.
const RECOLOR_TRANSITION =
  'transition-shadow duration-300 [&_h3]:transition-colors [&_h3]:duration-300 [&_p]:transition-colors [&_p]:duration-300';

// A widget is a control surface, not a document. Dragging a brightness bar,
// long-pressing a tile for its context menu, or double-tapping to expand one
// all left a blue selection across the title and readout. Declared here rather
// than per widget so it covers every type in every mode at once — compact tile,
// inline card, and the expanded overlay panel all render through this wrapper.
//
// Form fields opt back in: Firefox propagates `none` into inputs, which would
// make a virtual accessory's text and number values impossible to select while
// editing. WebKit exempts them already, so this only matters off-Apple.
const NO_SELECT =
  'select-none [-webkit-touch-callout:none] [&_input]:select-text [&_textarea]:select-text';

interface WidgetWrapperProps {
  children: React.ReactNode;
  className?: string;
  /** Whether the widget is in ON/active state */
  isOn?: boolean;
  /** Icon style mode */
  iconStyle?: IconStyle;
  /** The service type's fill colour, as a hex (see iconColors' `tint`). */
  tint?: string;
  /** Overrides the shared full-strength alpha, for the timer's paler green. */
  tintAlpha?: number;
  /**
   * How far on the accessory is, 0-1 — a light's brightness, a blind's
   * openness, a fan's speed. `null`/undefined means it has no such notion (a
   * lock, a switch, a bulb that cannot dim) and paints at full strength.
   */
  intensity?: number | null;
  /** Pressed — the whole tile shrinks, glass included. */
  pressed?: boolean;
  /**
   * This tile is one of the hidden ones Edit Layout revealed, so it has to
   * leave when the reveal ends rather than blink out.
   *
   * Marks the glass and the content — the same two layers `pressClass` moves,
   * and for the same reason. The wrapper is an ancestor of the backdrop-blur
   * layer, so an animated opacity out here would make it a new backdrop root
   * and switch the glass off for the length of the exit.
   *
   * It also cannot go any deeper. The Card inside is `!bg-transparent`: every
   * pixel of the tile you actually see is painted by the blur layer, which is
   * the Card's SIBLING. Marking the Card faded the title and the icon and left
   * a solid coloured rectangle sitting there until React took it away, which is
   * the blink this exists to remove, wearing a fade.
   */
  hiddenItem?: boolean;
  /**
   * Fill the grid area instead of hugging the content.
   *
   * The default `h-fit` is what keeps an ordinary tile the height of what is
   * in it. A tile that has been given a 2×2 or 1×2 cell wants the opposite —
   * without this it reserves the larger area and draws the same small card in
   * the corner of it. Only ever set by a resized widget, so every other tile
   * is on exactly the path it was on before.
   */
  fill?: boolean;
  /** This is an opened accessory, not a tile. Only the Apple Home theme draws the two apart. */
  panel?: boolean;
}

export const WidgetWrapper: React.FC<WidgetWrapperProps> = ({
  children,
  className = '',
  isOn = false,
  iconStyle = 'standard',
  tint,
  tintAlpha,
  intensity,
  pressed = false,
  hiddenItem = false,
  fill = false,
  panel = false,
}) => {
  const { panelRgb, isDarkBackground, effectiveLuminance, wallpaperImage: givenImage, wallpaperHolder, wallpaperBrightness } = useBackgroundContext();
  const heldImage = useWallpaperImage(wallpaperHolder);
  const wallpaperImage = givenImage ?? heldImage;
  // A hidden thing is only on screen while editing, and there it is drawn as
  // the mockups draw it: an empty slot. See `hiddenEdge` below.
  const { editMode } = useLayoutEdit();
  const hiddenInEdit = hiddenItem && editMode;
  const wrapperRef = React.useRef<HTMLDivElement>(null);
  const wallpaperRgb = useWallpaperRegion(wrapperRef, wallpaperImage, wallpaperBrightness);

  // The fill, the ink and the hairline all come from one decision so they
  // cannot disagree. 'standard' paints every type the same blue; 'colourful'
  // uses the service type's own colour. See lib/widget-tint.ts.
  const resolved = resolveWidgetTint({
    tint: iconStyle === 'colourful' ? tint : STANDARD_TINT,
    intensity,
    // Painted as off while it is a hidden slot: a lit fill said "this is on"
    // louder than anything said "this is hidden", and the two read alike.
    isOn: isOn && !hiddenInEdit,
    isDarkWallpaper: isDarkBackground,
    panelRgb,
    // If CORS prevents sampling, retain the dark/light fallback instead of
    // mistaking the unavailable image average for a measured local patch.
    wallpaperLuminance: wallpaperImage && !wallpaperRgb ? null : effectiveLuminance,
    wallpaperRgb,
    alpha: iconStyle === 'colourful' ? tintAlpha : undefined,
  });
  // Apple Home's tiles are one of two paints, whatever the type or level: a
  // light at 5% is as white as one at 100%, and the words say which.
  const appleHome = useAppTheme() === 'apple-home';
  const { backgroundColor, tone, ringColor, foregroundColor, secondaryColor } = appleHome
    ? { ...APPLE_TILE[panel ? 'panel' : isOn && !hiddenInEdit ? 'on' : 'off'], ringColor: 'transparent' }
    : resolved;
  const radius = appleHome ? (panel ? 'ah-panel-corner' : 'ah-corner') : 'rounded-2xl';

  // Ink. This used to be `!isOn && isDarkBackground` — "an ON tile is a pale
  // accent and takes dark ink". That stopped being true once the fill became
  // proportional: a light at 15% over a dark wallpaper is a wash over black
  // and needs white ink even though it is on. So it follows the fill instead.
  //
  // `.tile-ink` / `.tile-ink-track` are hooks for content that sets its own
  // colour and cannot inherit — the hero sliders. They are matched from here
  // rather than resolved by the widget itself on purpose: a widget calling
  // useTileTone would subscribe to BackgroundContext, and a context read
  // bypasses React.memo, so every light tile re-rendered on every Dashboard
  // render. That is a slider drag's whole frame budget.
  const inkClass = '[&_h3]:!text-[color:var(--tile-ink)] [&_.tile-ink]:!text-[color:var(--tile-ink)] [&_p]:!text-[color:var(--tile-secondary)] [&_span:not([data-status-badge])]:!text-[color:var(--tile-secondary)] [&_.tile-ink-secondary]:!text-[color:var(--tile-secondary)]';
  const darkModeClass = tone === 'light'
    ? '[&_[data-state=unchecked]]:!bg-white/20 [&_[data-state=unchecked]>span]:!bg-white/70 [&_.tile-ink-track]:!bg-white/15'
    : '';

  // Inset hairline, fading out as the fill comes up rather than disappearing at
  // the on/off boundary. The ring stays in place and only its colour changes —
  // dropping the class outright would take the box-shadow to `none`, and an
  // inset shadow can't interpolate to that, so it would snap while everything
  // around it fades.
  const borderClass = 'ring-1 ring-inset';

  // The press shrinks the glass and the content as two separate transforms
  // rather than one on the wrapper. The wrapper is an ancestor of the
  // backdrop-blur layer, and an animated transform on an ancestor of a
  // backdrop-filter element makes it a new backdrop root — the glass switches
  // off for as long as it runs. On the layer itself a transform is harmless.
  //
  // Scaling only the content, which is what happened before, left the rounded
  // background sitting still while everything inside it moved.
  const pressClass = `transition-transform duration-fast ease-standard ${pressed ? (appleHome ? 'scale-[0.95]' : 'scale-[0.97]') : ''}`;

  // A hidden thing on show in Edit: dimmed (its content, by the caller) and
  // drawn with a dashed edge, as the mockups draw it — "this is here only
  // because you are editing". On the wrapper, so it follows the tile's corners;
  // inset (negative offset), so paint containment does not clip it.
  //
  // In the tile's own ink, not a colour picked from the wallpaper: a lit tile
  // on a dark photo is pale, and half-white on it was invisible. 2px, because
  // Chrome snaps a 1.5px outline to 1px, and a 1px dash under a dimmed tile
  // was not there for anyone looking at it.
  //
  // With the glass faded to half (below) and the fill painted as off, the
  // edge is most of what is left of the tile, so it is the ink at 75%.
  const hiddenEdge: React.CSSProperties | undefined = hiddenInEdit
    ? {
        outlineStyle: 'dashed',
        outlineWidth: 2,
        outlineOffset: -2,
        outlineColor: `color-mix(in srgb, ${foregroundColor} 75%, transparent)`,
      }
    : undefined;
  // The glass of a hidden slot. A class and not an inline style: the exit and
  // entrance rules in index.css animate this layer's opacity from wherever it
  // rests, and an inline style would beat them — the fade on Done would stop.
  const hiddenGlass = hiddenInEdit ? 'opacity-50' : '';

  /** See `hiddenItem`. Both layers, never the wrapper. */
  const leavingMark = hiddenItem ? { 'data-hidden-item': 'true' } : {};

  return (
    <div
      ref={wrapperRef}
      // Whether the tile is lit — read by tests, and by nothing that styles.
      data-tile-on={isOn ? 'true' : undefined}
      className={`relative ${radius} ${fill ? 'h-full' : 'h-fit'} ${NO_SELECT} ${RECOLOR_TRANSITION} ${borderClass} ${inkClass} ${darkModeClass} ${className}`}
      // The alert inks follow the same decision as the ink itself: a light
      // amber or red on a dark tile, a deep one on a pale tile. Read by a tile's
      // reading when the accessory wants you (shared/TileReading).
      style={{ contain: 'layout style paint', ['--tw-ring-color' as string]: ringColor, ['--tile-ink' as string]: foregroundColor, ['--tile-secondary' as string]: secondaryColor, ['--tile-alert' as string]: tone === 'light' ? '#fcd34d' : '#b45309', ['--tile-danger' as string]: tone === 'light' ? '#fca5a5' : '#b91c1c', ...hiddenEdge }}
      data-hidden-edge={hiddenEdge ? 'true' : undefined}
    >
      {/* Blur layer - separate from content so it doesn't break during height animation */}
      <div
        className={`absolute inset-0 ${radius} ${panel && appleHome ? '' : 'backdrop-blur-xl'} ${appleHome ? '' : 'shadow-sm'} transition-colors duration-300 transform-gpu ${hiddenGlass} ${pressClass}`}
        style={{ backgroundColor }}
        {...leavingMark}
      />
      {/* Content */}
      {/* `h-full` under `fill`, or the chain breaks here and nothing below it
          knows the tile got bigger: the wrapper stretches to the grid area and
          this layer keeps its content height, so the Card's own `h-full`
          resolves against 97px and draws a regular tile inside a 2×2 cell.
          Found by measuring the DOM, not by reading it. */}
      <div className={`relative z-[1] transform-gpu ${fill ? 'h-full' : ''} ${pressClass}`} {...leavingMark}>
        {children}
      </div>
    </div>
  );
};
