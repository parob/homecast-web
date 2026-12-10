import type { HomeKitAccessory } from '@/lib/graphql/types';
import { getTransit, type Transit } from '@/lib/transit';
import { getCharacteristic } from '../types';

/**
 * Which way the blind is travelling.
 *
 * HomeKit's position_state describes the RAW position — 0 Decreasing,
 * 1 Increasing, 2 Stopped. On a blind that reports coverage rather than
 * openness the raw number rises as the blind comes down, so the direction
 * inverts with it; otherwise most blinds announce "Opening" while closing.
 */
export function isOpeningFromState(positionState: number, usesStandardLogic: boolean): boolean {
  return usesStandardLogic ? positionState === 1 : positionState === 0;
}

/**
 * Everything there is to say about a blind right now: where it is, where it has
 * been told to go, and whether it is on its way.
 *
 * One answer, worked out once, for every surface that shows the blind — its
 * tile, its open panel, a group it belongs to, a scene's sheet and a scene's
 * card. They used to work it out separately and disagreed: the tile said
 * "Closing" with no number for the whole journey while the scene's sheet showed
 * a number creeping with no sign it was moving, and a tile and its own open
 * panel could differ on whether the blind had started.
 *
 * Positions are openness, 0 closed → 100 open, the hardware's direction undone.
 */
export interface CoveringState {
  /** Where it is. */
  openness: number;
  /**
   * Where it is heading: its target while it is on its way there, and where it
   * stands otherwise.
   */
  target: number;
  /** On its way somewhere. */
  moving: boolean;
  /** Which way, when moving. */
  opening: boolean;
  /**
   * The motor has turned. False between the press and the first movement — the
   * order is out and nothing has happened yet.
   */
  started: boolean;
  /**
   * `target` is where it is really heading. False when the blind is moving the
   * other way: something moved it that never told us where to — a scene run
   * through the relay, which HomeKit does not report back — and the target we
   * hold is an older one.
   */
  headingKnown: boolean;
}

/**
 * Worked out from the move in flight (lib/transit) and the two positions.
 *
 * The move is the account of what was asked — known the instant it is asked,
 * and dropped when the blind arrives, stops, is halted or never answers. While
 * it lasts, what the blind itself has said about moving since it began gives
 * the direction; the target against the position gives it otherwise, and says
 * how far.
 *
 * Two things are deliberately NOT movement:
 *
 * - A target that merely differs from the position. It used to be, which let
 *   the tile answer a press at once — and left a blind that settled three
 *   percent short, or was stopped by hand, saying "Closing" until something
 *   refreshed it.
 * - The blind's stored position_state. An Eve MotionBlinds halted mid-journey
 *   goes on reporting "closing" indefinitely (County Hall, 2026-12-10), so the
 *   value found on the accessory says nothing about now. Only what it has said
 *   during this move is believed, and that lives on the move.
 */
export function coveringState(input: {
  openness: number;
  target: number;
  usesStandardLogic: boolean;
  transit: Pick<Transit, 'started' | 'activity'> | null;
}): CoveringState {
  const { openness, usesStandardLogic, transit } = input;
  // HomeKit position_state, as heard since the move began: 2 is stopped.
  const said = transit?.activity ?? null;
  const deviceMoving = said !== null && said !== 2;
  const elsewhere = !samePosition(input.target, openness);
  // With nowhere left to go, only the blind saying so makes it a move: the one
  // nobody here asked for, whose target was never reported.
  const moving = transit !== null && (elsewhere || deviceMoving);
  const opening = deviceMoving ? isOpeningFromState(said as number, usesStandardLogic) : input.target > openness;
  const headingKnown = moving && elsewhere && (input.target > openness) === opening;
  return {
    openness,
    // At rest, and when the target held is not where it is going, the only
    // honest heading is where it stands. Every bar and button reads this, so a
    // blind halted half-way draws as a blind half-way — not as one with half
    // its journey still owed, and Close greyed out as already asked.
    target: headingKnown ? input.target : openness,
    moving,
    opening,
    started: transit?.started ?? true,
    headingKnown,
  };
}

/** A raw position reading as a number; null when there is none. */
function position(value: unknown): number | null {
  if (value === null || value === undefined || value === false || value === 'false') return null;
  const n = Number(value);
  return Number.isNaN(n) ? null : n;
}

/** Does this blind count openness, from who made it? See usesStandardPositionLogic. */
export function standardLogicOf(accessory: HomeKitAccessory): boolean {
  let manufacturer = '';
  let model = '';
  for (const service of accessory.services || []) {
    for (const char of service.characteristics || []) {
      if (char.characteristicType === 'manufacturer') manufacturer = String(char.value ?? '');
      if (char.characteristicType === 'model') model = String(char.value ?? '');
    }
  }
  return usesStandardPositionLogic(manufacturer, model);
}

/**
 * A blind's state from the accessory itself, or null when it reports no
 * position at all.
 *
 * Reads the move in flight from the registry, so a caller needs only the
 * accessory — and must re-render when the registry changes (`useTransit` for
 * one accessory, `useTransitsVersion` for a surface that draws many).
 */
export function coveringStateOf(accessory: HomeKitAccessory): CoveringState | null {
  const current = position(getCharacteristic(accessory, 'current_position')?.value);
  const wanted = position(getCharacteristic(accessory, 'target_position')?.value);
  const raw = current ?? wanted;
  if (raw === null) return null;
  const standard = standardLogicOf(accessory);
  return coveringState({
    openness: toOpenness(raw, standard),
    target: toOpenness(wanted ?? raw, standard),
    usesStandardLogic: standard,
    transit: getTransit(accessory.id, 'target_position'),
  });
}

/**
 * Several blinds as one, for a group tile or a scene of blinds: the average
 * position and target, moving while any of them is.
 */
export function combineCoveringStates(states: CoveringState[]): CoveringState | null {
  if (states.length === 0) return null;
  if (states.length === 1) return states[0];
  const mean = (pick: (s: CoveringState) => number) =>
    Math.round(states.reduce((sum, s) => sum + pick(s), 0) / states.length);
  const moving = states.filter(s => s.moving);
  const openness = mean(s => s.openness);
  const target = mean(s => s.target);
  const opening = moving.length
    ? moving.filter(s => s.opening).length * 2 >= moving.length
    : target > openness;
  return {
    openness,
    target,
    moving: moving.length > 0,
    opening,
    started: moving.length === 0 || moving.some(s => s.started),
    // Only when they all agree: an average of an order and a stale one is neither.
    headingKnown: moving.length > 0 && moving.every(s => s.headingKnown && s.opening === opening),
  };
}

/**
 * Where it is heading, as the end of "45% → closed". The end stops are words;
 * anything between is a number in the same terms as the reading before it —
 * how far closed for a blind, how far open for a door.
 */
export function coveringHeading(
  state: Pick<CoveringState, 'target' | 'opening' | 'headingKnown'>,
  counts: 'closed' | 'open' = 'closed',
): string {
  if (!state.headingKnown) return state.opening ? 'opening' : 'closing';
  if (state.target >= 100) return '→ open';
  if (state.target <= 0) return '→ closed';
  return `→ ${Math.round(counts === 'closed' ? 100 - state.target : state.target)}%`;
}

/**
 * A blind in one line of plain words, for a row: "Open", "Closed",
 * "40% closed", and on its way "45% → closed". The same words as its tile.
 */
export function coveringText(state: CoveringState): string {
  const closed = Math.round(100 - state.openness);
  if (state.moving) return `${closed}% ${coveringHeading(state)}`;
  if (state.openness <= 0) return 'Closed';
  if (state.openness >= 100) return 'Open';
  return `${closed}% closed`;
}

/**
 * Where the blind is standing, in words, given openness (0 closed → 100 open).
 *
 * Everything between the end stops used to be one phrase, "Partially Open",
 * which is true of 5% and 95% alike and so tells you nothing you could not see.
 * A blind is a thing you glance at, and the useful glance is roughly how far
 * open it is, not the exact number — which the bar is already showing.
 *
 * The end stops are the bare words: a fully open blind is Open, not "Fully
 * Open", and certainly not "Currently Fully Open". The prefix was doing no work
 * — the line only ever describes now.
 */
export function coveringPositionWord(openness: number): string {
  if (openness <= 0) return 'Closed';
  if (openness >= 100) return 'Open';
  if (openness < SLIGHTLY_OPEN_BELOW) return 'Slightly Open';
  if (openness < MOSTLY_OPEN_FROM) return 'Half Open';
  return 'Mostly Open';
}

/** Below this it is barely cracked; from MOSTLY_OPEN_FROM it is nearly wide. */
const SLIGHTLY_OPEN_BELOW = 35;
const MOSTLY_OPEN_FROM = 65;

/**
 * What the blind is doing, in words, given openness (0 closed → 100 open).
 *
 * `hasStarted` separates a blind that is moving from one that has merely been
 * asked to — see hasDeviceStarted. The difference is an ellipsis, which is
 * deliberately quiet: the loud half of that signal is the pulse the widget puts
 * on the bar, and two shouty indicators for one state is worse than none.
 */
export function coveringStatusText(
  isMoving: boolean,
  isOpening: boolean,
  openness: number,
  hasStarted = true,
): string {
  if (isMoving) {
    const verb = isOpening ? 'Opening' : 'Closing';
    return hasStarted ? verb : `${verb}…`;
  }
  return coveringPositionWord(openness);
}

/**
 * Does this blind report position as openness, or as coverage?
 *
 * HomeKit says 0–100 and leaves the meaning to the manufacturer. Most roller
 * blinds report coverage — how far down the blind is — so 100 means shut. A
 * few report openness, the way the characteristic reads. There is no flag for
 * it; the only signal is who made the thing.
 */
export function usesStandardPositionLogic(manufacturer: string, model: string): boolean {
  const make = (manufacturer || '').toLowerCase();
  const type = (model || '').toLowerCase();
  return make.includes('lutron')
    || make.includes('hunter douglas')
    || make.includes('eve')
    || type.includes('motionblinds');
}

/**
 * Between the device's number and openness (0 closed → 100 open).
 *
 * The map is its own inverse, so one function would do — but a call site
 * reading `toOpenness(raw)` says what it means, and a mistake here silently
 * drives blinds the wrong way.
 */
export function toOpenness(rawPosition: number, standardLogic: boolean): number {
  return standardLogic ? rawPosition : 100 - rawPosition;
}

export function fromOpenness(openness: number, standardLogic: boolean): number {
  return standardLogic ? openness : 100 - openness;
}

/**
 * What the one-press button should offer next, in openness terms.
 *
 * Keyed on where the covering is *going*, not where it is. Reading the current
 * position meant a blind half-way through closing still offered "Close" — a
 * press that re-sent the target it was already obeying, and did nothing visible.
 * The useful press mid-motion is the one that undoes it.
 *
 * Returns the openness to write: 100 to open, 0 to close.
 */
export function coveringToggleTarget(state: Pick<CoveringState, 'openness' | 'target' | 'moving' | 'opening' | 'headingKnown'>): number {
  if (state.moving && !state.headingKnown) return state.opening ? 0 : 100;
  const heading = state.moving ? state.target : state.openness;
  return heading === 0 ? 100 : 0;
}

/** The label for that button — the verb for what the press will do. */
export function coveringToggleLabel(state: Pick<CoveringState, 'openness' | 'target' | 'moving' | 'opening' | 'headingKnown'>): 'Open' | 'Close' {
  return coveringToggleTarget(state) === 100 ? 'Open' : 'Close';
}

/**
 * How far off a position reading may be and still count as "the same place".
 *
 * Blinds settle a percent or two off their target, and a bridge that rounds a
 * write of 37 down to 35 is reporting arrival, not disagreement. Every
 * comparison between two positions in this file goes through this.
 */
export const POSITION_TOLERANCE = 1;

/** Are these two positions the same place, allowing for the slop above? */
export function samePosition(a: number, b: number, tolerance = POSITION_TOLERANCE): boolean {
  return Math.abs(a - b) <= tolerance;
}

/**
 * The write that stops a covering where it stands.
 *
 * HomeKit's own answer is `hold_position`, a write-only boolean, but plenty of
 * bridges never expose it. The universal fallback is to command the position it
 * is passing through, which every covering understands because it is an
 * ordinary target write — the blind arrives immediately, having already
 * arrived.
 *
 * Takes and returns RAW positions, not openness: this is handed straight to the
 * write path, and the caller has the raw reading anyway.
 */
export function coveringStopWrite(
  rawCurrentPosition: number,
  canHoldPosition: boolean,
): { characteristicType: 'hold_position' | 'target_position'; value: boolean | number } {
  return canHoldPosition
    ? { characteristicType: 'hold_position', value: true }
    : { characteristicType: 'target_position', value: rawCurrentPosition };
}
