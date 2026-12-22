import React from 'react';
import { CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { coveringHeading, type CoveringState } from './coveringStatus';

/**
 * What an accessory is doing right now, said as the largest words on its tile.
 *
 * Asked for in review: "the current AC temp isnt visible enough on the widget —
 * same for other widgets the current status isnt clear enough". The status was
 * a 10px line under the name, so the one thing you look at a tile to learn was
 * the least legible thing on it; an air conditioner's room temperature was
 * smaller than its own name. The reading now takes that line's place at a size
 * you can read across a room, and the name sits above it as the label.
 */
export interface TileReading {
  /**
   * The reading itself: "20.5°", "80%", "Unlocked", "Off". A node only for
   * a reading that keeps itself current, like a timer's countdown — and then
   * without spans of its own, which the tile would repaint grey.
   */
  value: React.ReactNode;
  /**
   * A few small words after it, for what the number is or where it is heading:
   * "→ 21°", "closed", "54%". Its own spans may carry `data-status-badge` to keep
   * a colour of their own, as anywhere else on a tile.
   */
  detail?: React.ReactNode;
  /**
   * It wants you. `warn` is something left in a state you would want to know
   * about (a door unlocked, a window open); `danger` is an alarm.
   */
  alert?: 'warn' | 'danger';
  /** The Apple Home theme's colour for the reading: a unit heating or cooling. */
  color?: string;
}

/** The phrase a tile shows when the accessory is not answering. */
const NO_RESPONSE = 'No Response';

/**
 * The tile's name over its reading. Shared by WidgetCard and the group tile,
 * which draws its own card, so the two cannot drift apart in a grid where they
 * sit side by side.
 *
 * Heights are fixed in px and sum to what the name and the old status line
 * took (37.5px: −4 + 16 + 4.5 + 21 — the name borrows 4px of the gap above it
 * so it does not sit on the big type, and the row is held to its height so a
 * smaller detail set on the same baseline cannot push it taller), so a tile is exactly as tall as it was and a row of them still
 * lines up with the group tiles and scene cards beside it. Type sizes are the
 * scaled tokens, so the reading follows Settings → Display → Text size; line
 * heights deliberately do not, which is what keeps the box still.
 */
export const TileNameAndReading: React.FC<{
  title: React.ReactNode;
  reading: TileReading;
  /** False shows "No Response" where the reading would be. */
  isReachable?: boolean;
  /** Where the accessory is, for tiles shown outside their room. */
  location?: React.ReactNode;
}> = ({ title, reading, isReachable = true, location }) => {
  const value = isReachable ? reading.value : NO_RESPONSE;
  const detail = isReachable ? reading.detail : undefined;
  const alert = isReachable ? reading.alert : undefined;
  return (
    <>
      <CardTitle className="-mt-[4px] text-xs font-medium leading-[16px] truncate">{title}</CardTitle>
      <div data-tile-reading="" className="mt-[4.5px] flex h-[21px] min-w-0 items-baseline gap-[5px]">
        {/* A div rather than a span: the tile repaints every span its
            secondary grey, and this is the one line that must be in full ink. */}
        <div
          data-alert={alert}
          // The line height comes after the size on purpose: a size token
          // carries its own line height, and tailwind-merge drops any leading-*
          // that comes before one — which made every tile 14px taller.
          className={cn(
            'min-w-0 truncate font-semibold tracking-tight tabular-nums',
            isReachable ? 'text-lg' : 'text-sm',
            'leading-[21px]',
            alert === 'danger' ? 'text-[color:var(--tile-danger,#dc2626)]'
              : alert === 'warn' ? 'text-[color:var(--tile-alert,#d97706)]'
              : 'tile-ink',
          )}
        >
          {value}
        </div>
        {/* A space the flex gap does not draw, so the row reads "3 of 4 on"
            to a screen reader and to anything that copies it, not "3 of 4on". */}
        {detail ? ' ' : null}
        {detail ? (
          <div className="tile-ink-secondary min-w-0 shrink-[3] truncate text-[calc(0.65rem*var(--text-scale))] font-medium leading-[16px]">
            {detail}
          </div>
        ) : null}
      </div>
      {location ? (
        <p className="truncate text-[10px] leading-[14px] mt-px">{location}</p>
      ) : null}
    </>
  );
};

/**
 * A blind, said as how much of the window it covers — the way the scene sheet
 * puts it ("40% closed"), because a blind is something you look at to see how
 * much light it is keeping out. The end stops are the bare words.
 *
 * On its way, it is still the reading that leads: "45%" counting down as the
 * blind reports, with where it is heading after it ("→ closed"), the way a
 * thermostat reads "20.5° → 21°". It used to be the verb alone — "Closing" for
 * the whole half-minute, on a tile that was receiving a new position every
 * second and showing none of them.
 */
export function coveringReading(state: Pick<CoveringState, 'openness' | 'target' | 'moving' | 'opening' | 'headingKnown'>): TileReading {
  if (state.moving) {
    return { value: `${Math.round(100 - state.openness)}%`, detail: coveringHeading(state) };
  }
  if (state.openness <= 0) return { value: 'Closed' };
  if (state.openness >= 100) return { value: 'Open' };
  return { value: `${Math.round(100 - state.openness)}%`, detail: 'closed' };
}

/**
 * A door, garage door or window on its way: how far open it is now and where
 * it is heading ("40% → closed"), the same shape as a blind's. These said the
 * verb alone, and only once the accessory itself reported moving — so a press
 * showed nothing until the motor answered, and then no position until it stopped.
 */
export function openingReading(state: Pick<CoveringState, 'openness' | 'target' | 'opening' | 'headingKnown'>): TileReading {
  return { value: `${Math.round(state.openness)}%`, detail: coveringHeading(state, 'open') };
}

/**
 * Add "Battery low" after a reading. Only a low battery is news on a tile; the
 * level itself is in the open panel. In the alert ink, and marked as a status
 * badge so the tile does not repaint it grey.
 */
export function withLowBattery(reading: TileReading, low: boolean): TileReading {
  if (!low) return reading;
  return {
    ...reading,
    detail: (
      <>
        {reading.detail ? <>{reading.detail} · </> : null}
        <span data-status-badge="" className="text-[color:var(--tile-alert,#d97706)]">Battery low</span>
      </>
    ),
  };
}

/** On or off, with the level when there is one: "80%", "On", "Off". */
export function levelReading(isOn: boolean, level: number | null | undefined): TileReading {
  if (!isOn) return { value: 'Off' };
  return { value: level !== null && level !== undefined && !Number.isNaN(Number(level)) ? `${Math.round(Number(level))}%` : 'On' };
}

/**
 * The reading at the top of an open panel: the same words as the tile, large
 * and centred, said once. The panel used to say it in the header ("80%
 * brightness") and again inside the slider ("80% Brightness"); the chosen
 * design (Rob, 2026-12-04) says it here and nowhere else.
 */
export const PanelReading: React.FC<{ reading: TileReading; isReachable?: boolean }> = ({ reading, isReachable = true }) => {
  const value = isReachable ? reading.value : NO_RESPONSE;
  const detail = isReachable ? reading.detail : undefined;
  const alert = isReachable ? reading.alert : undefined;
  return (
    <div data-panel-reading="" className="flex min-w-0 items-baseline justify-center gap-2">
      <div
        data-alert={alert}
        className={cn(
          'min-w-0 truncate font-semibold tracking-[-0.03em] tabular-nums',
          isReachable ? 'text-[44px]' : 'text-[26px]',
          'leading-[1.05]',
          alert === 'danger' ? 'text-[color:var(--tile-danger,#dc2626)]'
            : alert === 'warn' ? 'text-[color:var(--tile-alert,#d97706)]'
            : 'tile-ink',
        )}
      >
        {value}
      </div>
      {detail ? ' ' : null}
      {detail ? <div className="tile-ink-secondary shrink-0 text-[16px] font-medium">{detail}</div> : null}
    </div>
  );
};
