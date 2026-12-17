import React from 'react';
import { Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { coveringToggleLabel, coveringToggleTarget, type CoveringState } from './coveringStatus';

/**
 * The buttons a blind is worked with, for one blind and for a group of them.
 *
 * They lived inside the single blind's widget, so a group of blinds had only
 * its bar: a closed group offered no Open anywhere, on the tile or in its
 * panel, though each blind inside it did. One copy, so the two cannot differ.
 */

type ToggleState = Pick<CoveringState, 'openness' | 'target' | 'moving' | 'opening' | 'headingKnown'>;

/**
 * The tile's one press: Open when it is shut or closing, Close otherwise.
 * `onPress` is handed the openness to ask for, 100 or 0.
 */
export const CoveringToggleButton: React.FC<{
  state: ToggleState;
  onPress: (openness: number) => void;
  disabled?: boolean;
  /** Shown, and not for pressing — a shared view. */
  viewOnly?: boolean;
  /** The colourful theme's fill for Close; the primary colour without it. */
  accentClass?: string;
}> = ({ state, onPress, disabled, viewOnly, accentClass }) => {
  const label = coveringToggleLabel(state);
  // Close is the coloured one and Open is grey, as it has always been.
  const classes = label === 'Close'
    ? (accentClass ? `${accentClass} text-white` : '')
    : 'bg-zinc-200 hover:bg-zinc-300 dark:bg-zinc-700 dark:hover:bg-zinc-600 text-foreground';
  return (
    <Button
      variant="default"
      size="sm"
      className={`h-7 px-3 text-xs font-medium transition-transform active:scale-95 ${classes} ${viewOnly ? 'cursor-not-allowed' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        onPress(coveringToggleTarget(state));
      }}
      disabled={disabled}
    >
      {label}
    </Button>
  );
};

const PANEL_BUTTON = 'h-[46px] flex-1 rounded-2xl text-[15px] font-semibold';
/** The unfilled button: dark ink on a light panel, light ink on a dark one. */
const quietButton = (onDark?: boolean) => onDark
  ? `${PANEL_BUTTON} border-0 bg-white/15 text-white hover:bg-white/25 hover:text-white`
  : `${PANEL_BUTTON} border-0 bg-black/[0.08] hover:bg-black/[0.12]`;

/**
 * The open panel's row under the bar. The bar handles fine positioning; these
 * are the two places you actually want most of the time — until it is moving,
 * at which point the only thing you want that the bar cannot already do is
 * halt it.
 *
 * An end is greyed when it is already where the blind is heading, so Open goes
 * quiet while it is on its way open: pressing it again would re-send a request
 * that is already in flight.
 */
export const CoveringPanelButtons: React.FC<{
  state: Pick<CoveringState, 'target' | 'moving'>;
  onOpen: () => void;
  onClose: () => void;
  /** Left out where nothing can halt it; Open and Close then stay. */
  onStop?: () => void;
  disabled?: boolean;
  viewOnly?: boolean;
  /**
   * The panel behind is dark. A single blind's panel is always light; a
   * group's takes the tile's tint, and a closed group over a dark wallpaper
   * left Open as black words on black.
   */
  onDark?: boolean;
}> = ({ state, onOpen, onClose, onStop, disabled, viewOnly, onDark }) => {
  const blocked = viewOnly ? 'cursor-not-allowed' : '';
  const quiet = quietButton(onDark);
  return (
    <div className="flex gap-2.5">
      {state.moving && onStop ? (
        <Button
          variant="outline"
          className={`${quiet} ${blocked}`}
          disabled={disabled}
          onClick={(e) => {
            e.stopPropagation();
            onStop();
          }}
        >
          <Square className="mr-1 h-3.5 w-3.5 fill-current" />
          Stop
        </Button>
      ) : (
        <>
          {/* Two words, Close the filled one: closing is what a blind's panel
              is opened for most, as in the chosen design. */}
          <Button
            variant="outline"
            className={`${quiet} ${blocked}`}
            disabled={disabled || state.target >= 100}
            onClick={(e) => {
              e.stopPropagation();
              onOpen();
            }}
          >
            Open
          </Button>
          <Button
            className={`${PANEL_BUTTON} bg-violet-500 text-white hover:bg-violet-500/90 ${blocked}`}
            disabled={disabled || state.target <= 0}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
          >
            Close
          </Button>
        </>
      )}
    </div>
  );
};
