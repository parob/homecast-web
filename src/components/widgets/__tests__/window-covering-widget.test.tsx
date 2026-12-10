// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, act, within } from '@testing-library/react';
import { WindowCoveringWidget } from '../WindowCoveringWidget';
import type { HomeKitAccessory } from '@/lib/graphql/types';
import { __resetTransits, noteCharacteristic } from '@/lib/transit';

window.matchMedia = window.matchMedia || (((query: string) => ({
  matches: false, media: query, onchange: null,
  addListener: () => {}, removeListener: () => {},
  addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia);

vi.mock('@/lib/config', () => ({ isCommunity: false, config: { version: 'test', isStaging: false } }));
vi.mock('@/lib/accessoryRefresh', () => ({ requestAccessoryRefresh: vi.fn() }));
vi.mock('@/contexts/DealsContext', () => ({
  useDeals: () => ({ isTracked: () => false, openPriceHistory: vi.fn() }),
}));
vi.mock('@/contexts/HistoryContext', () => ({
  useHistory: () => ({
    historyAvailable: () => true,
    analyticsAvailable: true,
    analyticsAvailableFor: () => true,
    openHistory: vi.fn(),
    openGroupHistory: vi.fn(),
    openAnalytics: vi.fn(),
  }),
}));
vi.mock('../VirtualAccessoryEditContext', () => ({
  useVirtualAccessoryEditor: () => undefined,
  useVirtualAccessoryRemover: () => undefined,
}));

const STOPPED = 2;
const DECREASING = 0;

interface BlindOpts {
  /** RAW positions, as the device reports them. */
  current: number;
  target: number;
  positionState?: number | null;
  manufacturer?: string;
  holdPosition?: boolean;
}

/**
 * A roller blind. Coverage-reporting by default — 100 raw means fully shut —
 * because that is what nearly every covering on the market does.
 */
const makeBlind = ({ current, target, positionState = STOPPED, manufacturer = 'Aqara', holdPosition = false }: BlindOpts): HomeKitAccessory => ({
  id: 'BLIND-1', name: 'Bedroom Blind', roomName: 'Bedroom', isReachable: true,
  services: [
    {
      id: 'info', name: 'Info', serviceType: 'accessory_information',
      characteristics: [
        { id: 'mk', characteristicType: 'manufacturer', value: manufacturer, isReadable: true, isWritable: false },
        { id: 'md', characteristicType: 'model', value: 'Curtain Driver E1', isReadable: true, isWritable: false },
      ],
    },
    {
      id: 'wc', name: 'Blind', serviceType: 'window_covering',
      characteristics: [
        { id: 'cp', characteristicType: 'current_position', value: current, isReadable: true, isWritable: false },
        { id: 'tp', characteristicType: 'target_position', value: target, isReadable: true, isWritable: true },
        ...(positionState === null ? [] : [
          { id: 'ps', characteristicType: 'position_state', value: positionState, isReadable: true, isWritable: false },
        ]),
        ...(holdPosition ? [
          { id: 'hp', characteristicType: 'hold_position', value: false, isReadable: false, isWritable: true },
        ] : []),
      ],
    },
  ],
} as unknown as HomeKitAccessory);

const renderBlind = (opts: BlindOpts, handlers: { onSlider?: ReturnType<typeof vi.fn>; onSetValue?: ReturnType<typeof vi.fn> } = {}) => {
  const onSlider = handlers.onSlider ?? vi.fn();
  const widget = (o: BlindOpts) => (
    <WindowCoveringWidget
      accessory={makeBlind(o)}
      onToggle={vi.fn()}
      onSlider={onSlider}
      onSetValue={handlers.onSetValue}
      getEffectiveValue={(_id, _type, serverValue) => serverValue}
      onFinishEditing={vi.fn()}
      compact={false}
      expanded
    />
  );
  const result = render(widget(opts));
  let held = opts;
  const TYPES = { target: 'target_position', current: 'current_position', positionState: 'position_state' } as const;
  /**
   * Push a new device state in, the way the caches do.
   *
   * Both kinds of update arrive through one door in the real app
   * (`updateAccessoryCharacteristicInCache`): the optimistic target write,
   * which lands before the relay is called, and the device's own position
   * reports, which trickle in afterwards. That door tells the shared account of
   * moves in flight (lib/transit) about each value before it lands, so this
   * does too — the widget keeps no account of its own any more.
   */
  const update = (next: Partial<BlindOpts>) => {
    const before = held;
    const read = (type: string) => {
      if (type === 'target_position') return before.target;
      if (type === 'current_position') return before.current;
      if (type === 'position_state') return before.positionState === null ? undefined : before.positionState ?? STOPPED;
      return undefined;
    };
    act(() => {
      for (const field of ['target', 'current', 'positionState'] as const) {
        const value = next[field];
        if (value === undefined || value === null || value === before[field]) continue;
        noteCharacteristic('BLIND-1', TYPES[field], value, read);
      }
    });
    held = { ...before, ...next };
    result.rerender(widget(held));
  };
  return { ...result, onSlider, update };
};

/**
 * A blind part-way through a journey, got there the way a real one does: told,
 * then reporting. Rendering one with `position_state` already saying "moving"
 * proves nothing any more — a value merely found on the accessory is not
 * believed (see lib/transit).
 */
const renderTravelling = (
  { from, to, at, positionState = DECREASING, ...rest }: { from: number; to: number; at: number; positionState?: number | null } & Partial<BlindOpts>,
  handlers: Parameters<typeof renderBlind>[1] = {},
) => {
  const blind = renderBlind({ current: from, target: from, positionState: positionState === null ? null : STOPPED, ...rest }, handlers);
  blind.update({ target: to });
  blind.update(positionState === null ? { current: at } : { positionState, current: at });
  return blind;
};

const slider = () => screen.getByRole('slider');

/**
 * The panel's reading: the large words above the bar. The bar itself carries no
 * number any more (design A, 2026-12-04) — the reading says it once — so this
 * is where "where the blind is" is printed, and the bar's own aria-valuetext is
 * where its number lives for a screen reader.
 */
const panelReading = () => document.querySelector('[data-panel-reading]')?.textContent ?? '';

beforeEach(() => { vi.useFakeTimers(); __resetTransits(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('what the bar draws', () => {
  it('draws the fill to the command, so a press lands at once', () => {
    // Told to open fully; still physically shut. Drawing the current position
    // instead meant releasing a drag threw the bar back to where the blind was
    // and crept up over the next half-minute.
    const { update } = renderBlind({ current: 100, target: 100 });
    update({ target: 0 });
    expect(screen.getByTestId('slider-travel')).toBeTruthy();
    // The fill runs the whole way: raw 0 coverage is wide open.
    expect(screen.getByTestId('slider-target-edge').style.top).toBe('0%');
  });

  it('draws no journey for a blind merely left holding an old target', () => {
    // Halted half-way with the target still at the far end. Nothing is owed:
    // one plain fill where it stands, not half a journey in the lighter band.
    renderBlind({ current: 40, target: 0 });
    expect(screen.queryByTestId('slider-travel')).toBeNull();
    expect(panelReading()).toBe('40% closed');
  });

  it('prints where the blind is, never where it was sent', () => {
    // The regression: the fill moving to the target took the readout with it,
    // so this said "Open" over a window that was still shut. Sent and not yet
    // arrived, the reading is where the blind is, with where it is going after.
    const { update } = renderBlind({ current: 100, target: 100 });
    update({ target: 0 });
    expect(panelReading()).toBe('100% → open');
    expect(slider().getAttribute('aria-valuetext')).toBe('Closed, heading for Open');
  });

  it('lets the number count down as the blind actually travels', () => {
    // It used to say "Opening" for the whole journey, over position reports
    // arriving every second and none of them shown.
    const { update } = renderBlind({ current: 100, target: 100 });
    update({ target: 0 });
    expect(slider().getAttribute('aria-valuetext')).toBe('Closed, heading for Open');
    // Coverage falling on a coverage-reporting blind is the blind going up.
    update({ current: 40, positionState: DECREASING });
    expect(slider().getAttribute('aria-valuetext')).toBe('60%, heading for Open');
    expect(panelReading()).toBe('40% → open');
    update({ current: 15 });
    expect(panelReading()).toBe('15% → open');
    update({ current: 0, positionState: STOPPED });
    expect(panelReading()).toBe('Open');
  });

  it('says only which way when the target it holds is not where the blind is going', () => {
    // A scene run through the relay: the blind comes down and no new target is
    // ever reported, so the one held still says open.
    const { update } = renderBlind({ current: 40, target: 0 });
    update({ positionState: 1 });
    expect(panelReading()).toBe('40% closing');
    // And the bar draws no journey towards a target it is moving away from.
    expect(screen.queryByTestId('slider-travel')).toBeNull();
  });

  it('draws one plain fill once the blind has arrived', () => {
    renderBlind({ current: 0, target: 0 });
    expect(screen.queryByTestId('slider-travel')).toBeNull();
    expect(slider().getAttribute('aria-valuetext')).toBeNull();
  });

  it('reads the position the way the maker reports it', () => {
    // Lutron reports openness, so raw 100 is wide open — the same picture the
    // Aqara above draws from raw 0.
    renderBlind({ current: 100, target: 100, manufacturer: 'Lutron' });
    expect(panelReading()).toBe('Open');
  });
});

describe('saying whether anything is actually happening', () => {
  it('marks a command the device has not acted on yet', () => {
    const { onSlider, update } = renderBlind({ current: 100, target: 100 });
    expect(panelReading()).toBe('Closed');

    fireEvent.click(screen.getByRole('button', { name: /open/i }));
    expect(onSlider).toHaveBeenCalledWith('BLIND-1', 'target_position', 0);

    // The optimistic write reaches the cache before the relay is called.
    update({ target: 0 });

    // The write is out, the motor has not turned: where it is and where it is
    // going, and a pulse on the bar's target edge for "not yet".
    expect(panelReading()).toBe('100% → open');
    expect(screen.getByTestId('slider-target-edge').className).toContain('animate-pulse-edge');
  });

  it('stops pulsing once the device reports it is moving', () => {
    const { update } = renderBlind({ current: 100, target: 100 });
    fireEvent.click(screen.getByRole('button', { name: /open/i }));
    update({ target: 0 });
    expect(screen.getByTestId('slider-target-edge').className).toContain('animate-pulse-edge');

    // The blind starts: raw coverage falling on a coverage-reporting device is
    // the blind going up.
    update({ current: 88, positionState: DECREASING });
    expect(panelReading()).toBe('88% → open');
    expect(screen.getByTestId('slider-target-edge').className).not.toContain('animate-pulse-edge');
  });

  it('says so when the write comes back rejected', () => {
    const { update, container } = renderBlind({ current: 100, target: 100 });
    fireEvent.click(screen.getByRole('button', { name: /open/i }));
    update({ target: 0 });
    expect(container.querySelector('.animate-nudge')).toBeNull();

    // writeCharacteristic puts target_position back on failure. The bar draws
    // the target, so it is about to slide away from where the user put it.
    update({ target: 100 });
    expect(container.querySelector('.animate-nudge')).toBeTruthy();
    expect(panelReading()).toBe('Closed');
  });

  it('does not cry failure at a surface that never reflects the write', () => {
    // A view whose write path does not feed this accessory back. Nothing to
    // report — and emphatically not a rejection.
    const { container } = renderBlind({ current: 100, target: 100 });
    fireEvent.click(screen.getByRole('button', { name: /open/i }));
    act(() => { vi.advanceTimersByTime(5000); });
    expect(container.querySelector('.animate-nudge')).toBeNull();
  });

  it('answers the same for a second copy of the widget — a tile and its open panel', () => {
    // The fault this replaced: the move was state inside the widget, so the
    // panel you pressed knew about it and the tile behind it did not.
    const { update, container } = renderBlind({ current: 100, target: 100 });
    const second = render(
      <WindowCoveringWidget
        accessory={makeBlind({ current: 100, target: 0 })}
        onToggle={vi.fn()}
        onSlider={vi.fn()}
        getEffectiveValue={(_id, _type, serverValue) => serverValue}
        compact
      />,
    );
    // Before anything is asked the second copy is just a blind with a stale target.
    expect(second.container.querySelector('[data-tile-reading]')?.textContent).toBe('Closed');

    fireEvent.click(within(container).getByRole('button', { name: /^open$/i }));
    update({ target: 0 });

    expect(panelReading()).toBe('100% → open');
    expect(second.container.querySelector('[data-tile-reading]')?.textContent).toBe('100% → open');
    expect(second.container.querySelectorAll('span.animate-spin[aria-hidden="true"]').length).toBeGreaterThan(0);
  });
});

describe('stopping it where it stands', () => {
  it('offers Stop instead of Open and Close while it travels', () => {
    renderTravelling({ from: 100, to: 0, at: 60 });
    expect(screen.getByRole('button', { name: /stop/i })).toBeTruthy();
    // Mid-travel, redirecting is what the bar is for; the two end stops are
    // the ones that had nothing to offer.
    expect(screen.queryByRole('button', { name: /^open$/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /^close$/i })).toBeNull();
  });

  it('commands the position it is passing through when hold_position is absent', () => {
    const { onSlider } = renderTravelling({ from: 100, to: 0, at: 60 });
    fireEvent.click(screen.getByRole('button', { name: /stop/i }));
    // Raw, untouched: a blind told where it already is has arrived.
    expect(onSlider).toHaveBeenCalledWith('BLIND-1', 'target_position', 60);
  });

  it('prefers hold_position when the covering and the surface both offer it', () => {
    const onSetValue = vi.fn();
    const { onSlider } = renderTravelling({ from: 100, to: 0, at: 60, holdPosition: true }, { onSetValue });
    fireEvent.click(screen.getByRole('button', { name: /stop/i }));
    expect(onSetValue).toHaveBeenCalledWith('BLIND-1', 'hold_position', true);
    expect(onSlider).not.toHaveBeenCalled();
  });

  it('falls back when the surface cannot write anything but numbers', () => {
    // Shared views pass no onSetValue at all, and hold_position is write-only.
    const { onSlider } = renderTravelling({ from: 100, to: 0, at: 60, holdPosition: true });
    fireEvent.click(screen.getByRole('button', { name: /stop/i }));
    expect(onSlider).toHaveBeenCalledWith('BLIND-1', 'target_position', 60);
  });

  it('is stopped the moment Stop is pressed, though the blind goes on saying "closing"', () => {
    // County Hall's Living Room blind, 2026-12-10. An Eve MotionBlinds, closing,
    // stopped with hold_position: it halted at 60, reported that position, and
    // went on reporting position_state "closing" with its target still at the
    // far end. The panel said "Closing" until the app was restarted.
    const onSetValue = vi.fn();
    const { update } = renderTravelling(
      // Eve counts openness: 100 is open, 0 closed, and raw falling is closing.
      { from: 100, to: 0, at: 100, positionState: DECREASING, manufacturer: 'Eve Systems', holdPosition: true },
      { onSetValue },
    );
    expect(panelReading()).toBe('0% → closed');
    expect(spinners().length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: /stop/i }));
    expect(onSetValue).toHaveBeenCalledWith('BLIND-1', 'hold_position', true);

    // All the blind ever says afterwards: where it halted. Never "stopped".
    update({ current: 60 });

    expect(panelReading()).toBe('40% closed');
    expect(spinners()).toHaveLength(0);
    expect(screen.queryByTestId('slider-travel')).toBeNull();
    expect(screen.queryByRole('button', { name: /stop/i })).toBeNull();
    // Both ends are worth offering again: it is half-way, not "already closing".
    expect((screen.getByRole('button', { name: /^open$/i }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: /^close$/i }) as HTMLButtonElement).disabled).toBe(false);

    // …and it stays that way: nothing here is waiting on a timer to give up.
    act(() => { vi.advanceTimersByTime(120_000); });
    expect(panelReading()).toBe('40% closed');
  });

  it('opens that blind as found — halted, and still reporting "closing"', () => {
    // The same blind after a restart: nothing was asked on this screen, and
    // the accessory arrives already saying "closing".
    renderBlind({ current: 60, target: 0, positionState: DECREASING, manufacturer: 'Eve Systems', holdPosition: true });
    expect(panelReading()).toBe('40% closed');
    expect(spinners()).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /stop/i })).toBeNull();
  });

  it('goes back to Open and Close once it settles', () => {
    renderBlind({ current: 60, target: 60 });
    expect(screen.queryByRole('button', { name: /stop/i })).toBeNull();
    expect(screen.getByRole('button', { name: /open/i })).toBeTruthy();
  });
});


describe('how far closed it says it is', () => {
  it('says how much of the window it covers as it travels', () => {
    // The panel's reading, in the words the tile and the scene sheet use: how
    // far closed, with the bare words at the end stops.
    const { update } = renderBlind({ current: 100, target: 100 });
    expect(panelReading()).toBe('Closed');

    update({ current: 85, target: 85 });
    expect(panelReading()).toBe('85% closed');

    update({ current: 50, target: 50 });
    expect(panelReading()).toBe('50% closed');

    update({ current: 10, target: 10 });
    expect(panelReading()).toBe('10% closed');

    update({ current: 0, target: 0 });
    expect(panelReading()).toBe('Open');
  });
});

/** The sweeping arc PendingRing draws; the track beside it is not animated. */
const spinners = () => document.querySelectorAll('span.animate-spin[aria-hidden="true"]');

describe('the spinner while it travels', () => {
  it('spins from the press, before the device has said anything', () => {
    // The write is confirmed in milliseconds and the motor turns for another
    // half a minute. The tile used to look idle for all of it.
    const { update } = renderBlind({ current: 100, target: 100 });
    expect(spinners()).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: /open/i }));
    update({ target: 0 });
    expect(spinners().length).toBeGreaterThan(0);
  });

  it('keeps spinning while the device reports itself moving', () => {
    renderTravelling({ from: 100, to: 0, at: 40 });
    expect(spinners().length).toBeGreaterThan(0);
  });

  it('spins for a move nobody here asked for, once the blind says it has started', () => {
    // Apple Home, a remote: no press on this screen, only the blind's report.
    const { update } = renderBlind({ current: 100, target: 0 });
    expect(spinners()).toHaveLength(0);
    update({ positionState: DECREASING });
    expect(spinners().length).toBeGreaterThan(0);
  });

  it('stops once the blind arrives', () => {
    const { update } = renderBlind({ current: 100, target: 100 });
    fireEvent.click(screen.getByRole('button', { name: /open/i }));
    update({ target: 0 });
    expect(spinners().length).toBeGreaterThan(0);

    update({ current: 0 });
    expect(spinners()).toHaveLength(0);
  });

  it('does not spin, or claim movement, for a blind that settles short of its target', () => {
    // A blind resting at 97 for a target of 100 satisfies "target differs from
    // current" permanently. That used to be enough to call it moving, so it
    // said "Opening" until something refreshed it. Nothing was asked and the
    // motor is still: it is where it is.
    renderBlind({ current: 3, target: 0, positionState: STOPPED });
    expect(spinners()).toHaveLength(0);
    expect(panelReading()).toBe('3% closed');
  });

  it('gives up on a blind that reports Stopped short and then says nothing more', () => {
    const { update } = renderBlind({ current: 100, target: 100 });
    fireEvent.click(screen.getByRole('button', { name: /open/i }));
    update({ target: 0 });
    update({ current: 40, positionState: DECREASING });
    update({ positionState: STOPPED });
    // Not at once — see the bridge that says Stopped between reports, below.
    expect(spinners().length).toBeGreaterThan(0);
    act(() => { vi.advanceTimersByTime(4100); });
    expect(spinners()).toHaveLength(0);
    expect(panelReading()).toBe('40% closed');
  });

  it('gives up on a blind that never answers the order', () => {
    const { update } = renderBlind({ current: 100, target: 100 });
    fireEvent.click(screen.getByRole('button', { name: /open/i }));
    update({ target: 0 });
    expect(spinners().length).toBeGreaterThan(0);
    // A full journey's worth of time, not a short one: a blind that reports
    // nothing on the way looks exactly like this until it lands.
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(spinners().length).toBeGreaterThan(0);
    act(() => { vi.advanceTimersByTime(30_100); });
    expect(spinners()).toHaveLength(0);
    expect(panelReading()).toBe('Closed');
  });

  it('is silent on a blind nobody has touched', () => {
    renderBlind({ current: 50, target: 50 });
    expect(spinners()).toHaveLength(0);
  });
});

describe('the spinner lasts the whole journey', () => {
  it('never blinks out across a full travel that reports as it goes', () => {
    // The requirement stated plainly: spinning at the press, at every step of
    // the way, and only stopping on arrival. Checked at each report rather than
    // at the ends, because a spinner that drops out mid-travel and comes back
    // is worse than one that never appeared.
    const { update } = renderBlind({ current: 100, target: 100 });
    fireEvent.click(screen.getByRole('button', { name: /open/i }));
    update({ target: 0 });
    expect(spinners().length).toBeGreaterThan(0);

    for (const current of [92, 74, 51, 28, 9]) {
      update({ current, positionState: DECREASING });
      expect(spinners().length).toBeGreaterThan(0);
    }

    update({ current: 0, positionState: STOPPED });
    expect(spinners()).toHaveLength(0);
  });

  it('survives a bridge that drops back to Stopped mid-travel', () => {
    // Plenty of bridges republish Stopped between position reports. Leaning on
    // position_state alone would strobe the ring for the whole journey; the
    // outstanding command is what carries it across the gaps.
    const { update } = renderBlind({ current: 100, target: 100 });
    fireEvent.click(screen.getByRole('button', { name: /open/i }));
    update({ target: 0 });

    update({ current: 80, positionState: STOPPED });
    expect(spinners().length).toBeGreaterThan(0);
    update({ current: 60, positionState: DECREASING });
    expect(spinners().length).toBeGreaterThan(0);
    update({ current: 30, positionState: STOPPED });
    expect(spinners().length).toBeGreaterThan(0);
  });

  it('covers the travel of a blind that publishes no position_state at all', () => {
    // No device account of movement to lean on — the command is the only thing
    // that knows the journey is still going.
    const { update } = renderBlind({ current: 100, target: 100, positionState: null });
    fireEvent.click(screen.getByRole('button', { name: /open/i }));
    update({ target: 0 });

    for (const current of [70, 40, 10]) {
      update({ current });
      expect(spinners().length).toBeGreaterThan(0);
    }

    update({ current: 0 });
    expect(spinners()).toHaveLength(0);
  });
});
