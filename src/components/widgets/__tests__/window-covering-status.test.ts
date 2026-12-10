import { describe, it, expect } from 'vitest';
import { combineCoveringStates, coveringHeading, coveringPositionWord, coveringState, coveringStatusText, coveringStopWrite, coveringText, coveringToggleLabel, coveringToggleTarget, isOpeningFromState, usesStandardPositionLogic, toOpenness, fromOpenness, type CoveringState } from '../shared/coveringStatus';

// HomeKit's position_state values, of the RAW position.
const DECREASING = 0;
const INCREASING = 1;
const STOPPED = 2;

describe('window covering status', () => {
  it('names the resting state rather than calling everything Open', () => {
    expect(coveringStatusText(false, false, 0)).toBe('Closed');
    expect(coveringStatusText(false, false, 60)).toBe('Half Open');
    expect(coveringStatusText(false, false, 100)).toBe('Open');
  });

  it('reports the direction while it moves, whatever the position', () => {
    for (const openness of [0, 40, 100]) {
      expect(coveringStatusText(true, true, openness)).toBe('Opening');
      expect(coveringStatusText(true, false, openness)).toBe('Closing');
    }
  });

  it('treats out-of-range readings as the nearest end stop', () => {
    expect(coveringStatusText(false, false, -1)).toBe('Closed');
    expect(coveringStatusText(false, false, 101)).toBe('Open');
  });

  it('reads the direction the way the blind reports position', () => {
    // Openness-reporting (Lutron and friends): rising means opening.
    expect(isOpeningFromState(INCREASING, true)).toBe(true);
    expect(isOpeningFromState(DECREASING, true)).toBe(false);

    // Coverage-reporting, which is most roller blinds: rising means the blind
    // is coming DOWN, so the same raw direction is the opposite word.
    expect(isOpeningFromState(INCREASING, false)).toBe(false);
    expect(isOpeningFromState(DECREASING, false)).toBe(true);
  });

  it('never calls a stopped blind opening', () => {
    expect(isOpeningFromState(STOPPED, true)).toBe(false);
    expect(isOpeningFromState(STOPPED, false)).toBe(false);
  });
});

/** A move asked for and not finished; `started` once the motor has turned. */
const asked = { started: false };
const underWay = { started: true };

const state = (openness: number, target: number, positionState: number | null, transit: { started: boolean } | null, usesStandardLogic = true) =>
  coveringState({ openness, target, positionState, usesStandardLogic, transit });

describe('window covering motion', () => {
  // Pressing Open caches the target write immediately, so the move is known a
  // beat before the device admits to moving. That gap is the whole point.
  it('reports movement the moment a move is asked for, before the device agrees', () => {
    const { moving, opening, started } = state(0, 100, STOPPED, asked);
    expect(moving).toBe(true);
    expect(opening).toBe(true);
    // Asked, and the motor has not turned yet.
    expect(started).toBe(false);
  });

  it('takes the direction from the device once it is actually moving', () => {
    // Device says Increasing on a coverage-reporting blind: it is closing, even
    // though the target happens to sit above the current position.
    expect(state(50, 90, INCREASING, underWay, false).opening).toBe(false);
    expect(state(50, 90, DECREASING, underWay, false).opening).toBe(true);
  });

  it('falls back to the target when the blind publishes no state', () => {
    expect(state(20, 80, null, underWay)).toMatchObject({ moving: true, opening: true });
    expect(state(80, 20, null, underWay)).toMatchObject({ moving: true, opening: false });
  });

  it('is still once it has arrived, allowing for a blind that stops slightly off', () => {
    expect(state(100, 100, STOPPED, null).moving).toBe(false);
    expect(state(99, 100, STOPPED, null).moving).toBe(false);
  });

  it('does not call a blind moving because its target differs from where it stands', () => {
    // Settled three percent short, or stopped by hand half-way: the target
    // still says somewhere else, the motor is still, and nothing was asked.
    // This used to read "Opening" until something refreshed the target.
    expect(state(97, 100, STOPPED, null).moving).toBe(false);
    expect(state(50, 0, null, null).moving).toBe(false);
  });

  it('is moving on the device\'s word alone, when nobody here asked', () => {
    // Apple Home, a remote, another person: no move was recorded on this screen.
    expect(state(60, 0, DECREASING, null)).toMatchObject({ moving: true, opening: false, started: true });
  });

  it('stops being moving at the destination, though the device has yet to say Stopped', () => {
    // The last position report lands a moment before position_state does.
    expect(state(100, 100, INCREASING, null).moving).toBe(false);
  });

  it('knows when the target it holds is not where the blind is going', () => {
    // A scene run through the relay moves the blind and HomeKit reports no new
    // target: the one we hold says open while the blind comes down.
    const stale = state(60, 100, DECREASING, null);
    expect(stale).toMatchObject({ moving: true, opening: false, headingKnown: false });
    expect(coveringHeading(stale)).toBe('closing');

    expect(state(60, 0, DECREASING, null).headingKnown).toBe(true);
  });

  it('drives the wording end to end', () => {
    const arriving = state(60, 100, STOPPED, asked);
    expect(coveringStatusText(arriving.moving, arriving.opening, 60)).toBe('Opening');

    const settled = state(100, 100, STOPPED, null);
    expect(coveringStatusText(settled.moving, settled.opening, 100)).toBe('Open');
  });
});

describe('a blind in one line', () => {
  it('says where it is at rest', () => {
    expect(coveringText(state(0, 0, STOPPED, null))).toBe('Closed');
    expect(coveringText(state(100, 100, STOPPED, null))).toBe('Open');
    expect(coveringText(state(60, 60, STOPPED, null))).toBe('40% closed');
  });

  it('says where it is and where it is heading while it travels', () => {
    expect(coveringText(state(55, 0, DECREASING, underWay))).toBe('45% → closed');
    expect(coveringText(state(55, 100, INCREASING, underWay))).toBe('45% → open');
    // A part-way target is a number in the same terms as the reading before it.
    expect(coveringText(state(55, 70, INCREASING, underWay))).toBe('45% → 30%');
  });

  it('counts a door\'s target the way a door is read: how far open', () => {
    expect(coveringHeading(state(20, 70, INCREASING, underWay), 'open')).toBe('→ 70%');
  });
});

describe('several blinds as one', () => {
  const resting = (openness: number): CoveringState => state(openness, openness, STOPPED, null);

  it('is the blind itself when there is one, and nothing when there are none', () => {
    const one = resting(40);
    expect(combineCoveringStates([one])).toBe(one);
    expect(combineCoveringStates([])).toBeNull();
  });

  it('averages where they are and where they are going', () => {
    expect(combineCoveringStates([resting(100), resting(0)])).toMatchObject({ openness: 50, target: 50, moving: false });
  });

  it('is moving while any one of them is', () => {
    const group = combineCoveringStates([resting(0), state(60, 0, DECREASING, underWay)]);
    expect(group).toMatchObject({ moving: true, opening: false, headingKnown: true });
  });

  it('claims no heading when they are going different ways', () => {
    const group = combineCoveringStates([state(60, 0, DECREASING, underWay), state(40, 100, INCREASING, underWay)]);
    expect(group?.moving).toBe(true);
    expect(group?.headingKnown).toBe(false);
  });
});

describe('position conventions', () => {
  it('knows which makers report openness', () => {
    expect(usesStandardPositionLogic('Eve Systems', 'Eve MotionBlinds 20CAA9901')).toBe(true);
    expect(usesStandardPositionLogic('Lutron', 'Serena')).toBe(true);
    expect(usesStandardPositionLogic('Hunter Douglas', 'PowerView')).toBe(true);
    // The model alone is enough — some bridges report the maker differently.
    expect(usesStandardPositionLogic('', 'MotionBlinds Roller')).toBe(true);
    // Everything else reports coverage.
    expect(usesStandardPositionLogic('Aqara', 'Curtain Driver E1')).toBe(false);
    expect(usesStandardPositionLogic('', '')).toBe(false);
  });

  it('converts a coverage-reporting blind to openness and back', () => {
    // 80 raw on a coverage blind means 80% covered — 20% open.
    expect(toOpenness(80, false)).toBe(20);
    expect(fromOpenness(20, false)).toBe(80);
    // An openness-reporting blind passes straight through.
    expect(toOpenness(80, true)).toBe(80);
    expect(fromOpenness(20, true)).toBe(20);
  });

  it('round-trips whatever the convention', () => {
    for (const standard of [true, false]) {
      for (const raw of [0, 25, 60, 100]) {
        expect(fromOpenness(toOpenness(raw, standard), standard)).toBe(raw);
      }
    }
  });

  it('averages a mixed group correctly once converted', () => {
    // Two blinds both physically half open, reporting it oppositely.
    const eve = toOpenness(50, true);    // openness-reporting
    const aqara = toOpenness(50, false); // coverage-reporting
    expect(Math.round((eve + aqara) / 2)).toBe(50);

    // Both fully open: one says 100, the other says 0.
    expect(Math.round((toOpenness(100, true) + toOpenness(0, false)) / 2)).toBe(100);
  });
});

describe('the compact one-press button', () => {
  it('offers the undo while the covering is still moving', () => {
    // Half-way through closing: openness 60, heading for 0. The press that is
    // worth having is Open. Reading the current position instead gave "Close",
    // which re-sent the target it was already obeying and did nothing visible.
    const closing = state(60, 0, DECREASING, underWay);
    expect(coveringToggleLabel(closing)).toBe('Open');
    expect(coveringToggleTarget(closing)).toBe(100);

    // …and the mirror image, half-way through opening.
    const opening = state(40, 100, INCREASING, underWay);
    expect(coveringToggleLabel(opening)).toBe('Close');
    expect(coveringToggleTarget(opening)).toBe(0);
  });

  it('offers the undo by direction when the target it holds is stale', () => {
    // Coming down under a scene that never reported its target: the target we
    // hold still says open, and "Close" would be the order it is already obeying.
    expect(coveringToggleLabel(state(60, 100, DECREASING, null))).toBe('Open');
  });

  it('offers the opposite of where it is once it has stopped', () => {
    expect(coveringToggleLabel(state(0, 0, STOPPED, null))).toBe('Open');
    expect(coveringToggleLabel(state(100, 100, STOPPED, null))).toBe('Close');
    // Partially open and at rest is not closed, so the press closes it.
    expect(coveringToggleLabel(state(60, 60, STOPPED, null))).toBe('Close');
  });

  it('ignores a stale target once motion has finished', () => {
    // Target still reads 0 from the last command, but nothing is moving and the
    // blind is open — the button must describe the blind, not the old order.
    expect(coveringToggleLabel(state(100, 0, STOPPED, null))).toBe('Close');
  });
});

describe('asked for, versus happening', () => {
  it('reads the device as started once it says it is moving', () => {
    // Not an inch of travel reported yet, but position_state is definite.
    expect(state(40, 100, INCREASING, asked).started).toBe(true);
  });

  it('reads it as not started while only the order is out', () => {
    expect(state(40, 100, STOPPED, asked).started).toBe(false);
    // Plenty of blinds publish no position_state at all; the move in flight
    // (lib/transit) is then the only account there is, and it is believed.
    expect(state(40, 100, null, asked).started).toBe(false);
    expect(state(46, 100, null, underWay).started).toBe(true);
  });

  it('marks the wait with an ellipsis and nothing louder', () => {
    expect(coveringStatusText(true, true, 40, false)).toBe('Opening…');
    expect(coveringStatusText(true, false, 40, false)).toBe('Closing…');
    // Once it is genuinely under way, the plain word.
    expect(coveringStatusText(true, true, 40, true)).toBe('Opening');
  });

  it('says nothing about waiting when the blind is at rest', () => {
    // A resting blind has no outstanding command to be waiting on, whatever the
    // flag says — the wording must not leak into the idle states.
    expect(coveringStatusText(false, false, 0, false)).toBe('Closed');
    expect(coveringStatusText(false, false, 100, false)).toBe('Open');
  });

  it('assumes started when the caller does not track commands', () => {
    // The default keeps every existing call site's wording unchanged.
    expect(coveringStatusText(true, true, 40)).toBe('Opening');
  });
});

describe('stopping where it stands', () => {
  it('uses hold_position when the covering offers it', () => {
    expect(coveringStopWrite(45, true)).toEqual({ characteristicType: 'hold_position', value: true });
  });

  it('otherwise commands the position it is passing through', () => {
    // Raw, not openness: this goes straight to the write path. A blind sent its
    // own current position has already arrived, so it halts.
    expect(coveringStopWrite(45, false)).toEqual({ characteristicType: 'target_position', value: 45 });
  });

  it('stops at the raw reading whichever convention the blind uses', () => {
    // The value is echoed untouched, so an openness-reporting blind and a
    // coverage-reporting one are both told exactly where they already are.
    for (const raw of [0, 45, 100]) {
      expect(coveringStopWrite(raw, false).value).toBe(raw);
    }
  });
});


describe('how far open, in words', () => {
  it('keeps the end stops bare', () => {
    // Not "Fully Open", and not prefixed with "Currently" — the line only ever
    // describes now, so the word was doing no work.
    expect(coveringPositionWord(0)).toBe('Closed');
    expect(coveringPositionWord(100)).toBe('Open');
  });

  it('climbs the ladder in between rather than saying Partially Open to everything', () => {
    // 5% and 95% are both "partially open" and that told you nothing you could
    // not already see.
    expect(coveringPositionWord(5)).toBe('Slightly Open');
    expect(coveringPositionWord(50)).toBe('Half Open');
    expect(coveringPositionWord(95)).toBe('Mostly Open');
  });

  it('puts the boundaries where the words stop being true', () => {
    expect(coveringPositionWord(34)).toBe('Slightly Open');
    expect(coveringPositionWord(35)).toBe('Half Open');
    expect(coveringPositionWord(64)).toBe('Half Open');
    expect(coveringPositionWord(65)).toBe('Mostly Open');
  });

  it('never calls a blind that is barely cracked Closed', () => {
    // 1% open is open, and a blind reporting 99 has not finished arriving.
    expect(coveringPositionWord(1)).toBe('Slightly Open');
    expect(coveringPositionWord(99)).toBe('Mostly Open');
  });

  it('clamps a reading from outside the range', () => {
    expect(coveringPositionWord(-5)).toBe('Closed');
    expect(coveringPositionWord(120)).toBe('Open');
  });
});
