// @vitest-environment jsdom
/**
 * The shortcut cards, exercised where they actually live — inside the Scenes
 * section, which holds them alongside Apple Home's scenes. The scenes query
 * answers empty throughout, so only the shortcut half is under test here.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, within, act } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';
import type { MockLink } from '@apollo/client/testing';

// config.ts reads localStorage at module scope, which jsdom doesn't provide here.
vi.mock('@/lib/config', () => ({
  isCommunity: false,
  getCommunityMode: () => null,
  isRelayMode: () => false,
  isClientMode: () => false,
  isRelaySetupComplete: () => false,
  getRelayAddress: () => null,
  config: { isCommunity: false, apiBase: 'https://api.test', graphqlUrl: 'https://api.test/', wsUrl: 'wss://api.test/ws' },
}));

import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { ScenesSection } from '@/components/scenes/ScenesSection';
import { GET_SCENES, GET_HOMES } from '@/lib/graphql/queries';
import { LayoutEditProvider } from '@/contexts/LayoutEditContext';
import { PinnedTabsProvider } from '@/contexts/PinnedTabsContext';
import type { HomeLayoutData } from '@/hooks/useEntityLayout';

const HOME_ID = 'HOME-1';

// jsdom lacks this too, and ExpandedOverlay's `useIsMobile` reads it the moment
// a card's panel opens. Same stub every test that renders an overlay carries.
if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

// jsdom lacks this; AnimatedCollapse touches it on mount.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

/**
 * ScenesSection with an empty scene list behind it. `homeId` is no longer
 * optional in real use — the section is per-home — so it always has one here.
 */
function Shortcuts({ homeId = HOME_ID, ...props }: Partial<React.ComponentProps<typeof ScenesSection>> & {
  accessories: HomeKitAccessory[];
  onRunAction: React.ComponentProps<typeof ScenesSection>['onRunAction'];
}) {
  const mocks: MockLink.MockedResponse[] = [
    {
      request: { query: GET_SCENES, variables: { homeId } },
      result: { data: { scenes: [] } },
    },
    // useRelayCannotEdit asks for these. It ignores its own errors, so an
    // unmocked query would still pass — just noisily, on every render.
    {
      request: { query: GET_HOMES },
      result: { data: { homes: [{ id: homeId, name: 'Test Home', isPrimary: true, role: 'owner', isAdmin: true }] } },
      maxUsageCount: Number.POSITIVE_INFINITY,
    },
  ];
  return (
    <MockedProvider mocks={mocks}>
      <ScenesSection homeLayout={null} {...props} homeId={homeId} open={props.open ?? true} />
    </MockedProvider>
  );
}

function acc(id: string, serviceType: string, chars: Array<[string, unknown]>): HomeKitAccessory {
  return {
    id,
    name: id,
    roomName: 'Room',
    category: 'other',
    isReachable: true,
    services: [{
      id: `svc-${id}`,
      name: serviceType,
      serviceType,
      characteristics: chars.map(([characteristicType, value], j) => ({
        id: `char-${id}-${j}`, characteristicType, value, isReadable: true, isWritable: true,
      })),
    }],
  } as HomeKitAccessory;
}

const lightOn = acc('l1', 'lightbulb', [['power_state', true]]);
const lightOff = acc('l2', 'lightbulb', [['power_state', false]]);
const lockOpen = acc('k1', 'lock', [['lock_current_state', 0], ['lock_target_state', false]]);
const lockShut = acc('k2', 'lock', [['lock_current_state', 1], ['lock_target_state', true]]);
const alarm = acc('s1', 'security_system', [
  ['security_system_current_state', 3], ['security_system_target_state', 3],
]);

/** Hidden lists, so absent means shown and no migration was ever needed. */
const HIDDEN_LIGHTS: HomeLayoutData = { visibility: { hiddenActions: ['lights'] } };

/**
 * A one-way action's card is itself the button; a two-way action's card is not,
 * because its toggle is. So the card is found by id rather than by role.
 */
const card = (id: string) => screen.getByTestId(`action-${id}`);
/**
 * The thing a press on the body lands on. A layer under the card's content
 * rather than the card itself, so the corner control is its sibling and not a
 * button inside a button. Absent where the body does nothing at all.
 */
const body = (id: string) => card(id).querySelector<HTMLElement>('[data-scene-press]');
const press = (id: string) => fireEvent.click(body(id) ?? card(id));
/** The play button: on a one-way scene, the only thing that runs it. */
const play = (id: string) => card(id).querySelector<HTMLElement>('[data-scene-play]');
const run = (id: string) => fireEvent.click(play(id)!);
// Edit Layout's badges are rendered *beside* the card, never inside it — a
// button within the drag handle would turn every tap into a long-press race
// (see EditActions). So scoping to one card's badges means its wrapper.
const tile = (id: string) => within(card(id).closest<HTMLElement>('[data-scene-card]')!);

/** One word of a two-way card's Off | On. */
const word = (id: string, which: 'Off' | 'On') =>
  within(card(id)).getByRole('button', { name: which });

/** On a card that is all one way, the word that goes the other way. */
const switchOn = (id: string) => {
  const off = word(id, 'Off');
  return off.getAttribute('aria-pressed') === 'true' ? word(id, 'On') : off;
};

/** The word of a mixed card's Off | On that goes the given way. */
const half = (id: string, direction: 'on' | 'off') => word(id, direction === 'on' ? 'On' : 'Off');

function renderSection(
  accessories: HomeKitAccessory[],
  props: Partial<React.ComponentProps<typeof Shortcuts>> = {},
  layoutEdit: { touchMode: boolean; editMode: boolean } = { touchMode: false, editMode: false },
  pins: Record<string, unknown> = { enabled: false, isPinned: () => false, isFull: false, toggle: () => {} },
) {
  const onRunAction = vi.fn().mockResolvedValue(undefined);
  render(
    <PinnedTabsProvider value={pins as never}>
    <LayoutEditProvider value={layoutEdit}>
      <Shortcuts
        accessories={accessories}
        homeLayout={null}
        open
        onRunAction={onRunAction}
        {...props}
      />
    </LayoutEditProvider>
    </PinnedTabsProvider>
  );
  return { onRunAction };
}

describe('shortcut cards', () => {
  afterEach(cleanup);
  beforeEach(() => {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
  });

  it('renders one card per action, labelled by direction and subtitled by state', () => {
    renderSection([lightOn, lightOff]);
    expect(within(card('lights')).getByText('1 of 2 on')).toBeTruthy();
    expect(screen.getByText('All lights')).toBeTruthy();
    // A lone pair of lights also earns the everything-off card
    expect(screen.getByText('Everything off')).toBeTruthy();
  });

  it('gives a two-way action a toggle, and a one-way action a play button', () => {
    renderSection([lightOn, lockOpen]);
    // Lights can go either way, so the control says which way — and the card
    // body never runs it. The body opens the panel, which is why it is
    // labelled for that and not for the action: see 'opens its panel when the
    // body is pressed'.
    expect(within(card('lights')).getByRole('group', { name: 'Lights' })).toBeTruthy();
    expect(body('lights')!.getAttribute('aria-label')).toBe('Lights controls');
    expect(play('lights')).toBeNull();
    // Lock up is one-way: no toggle, a play button that runs it, and a body
    // that opens its details.
    expect(within(card('locks')).queryByRole('button', { name: 'On' })).toBeNull();
    expect(play('locks')!.getAttribute('aria-label')).toBe('Run Lock up');
    expect(body('locks')!.getAttribute('aria-label')).toBe('Lock up details');
    // …and the body is beside the card's content, never round it, so the play
    // button is not a button inside a button.
    expect(body('locks')!.childElementCount).toBe(0);
    expect(body('locks')!.contains(play('locks'))).toBe(false);
  });

  it('picks neither word when some are on, and offers both', () => {
    const { onRunAction } = renderSection([lightOn, lightOff]);
    expect(word('lights', 'Off').getAttribute('aria-pressed')).toBe('false');
    expect(word('lights', 'On').getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(half('lights', 'off'));
    expect(onRunAction.mock.calls[0][1].direction).toBe(false);

    cleanup();
    const second = renderSection([lightOn, lightOff]);
    fireEvent.click(half('lights', 'on'));
    expect(second.onRunAction.mock.calls[0][1].direction).toBe(true);
  });

  it('runs an action from its toggle', () => {
    const { onRunAction } = renderSection([lightOn]);
    fireEvent.click(switchOn('lights'));
    expect(onRunAction).toHaveBeenCalledTimes(1);
    expect(onRunAction.mock.calls[0][0].id).toBe('lights');
    // Every light is on, so the only way left is off.
    expect(onRunAction.mock.calls[0][1].direction).toBe(false);
  });

  it('says which end it is at, and pressing that end again writes nothing', () => {
    // Off | On is two real buttons — each reachable by Tab, each saying what
    // it does — so there is nothing to aim at, by finger or by keyboard.
    const { onRunAction } = renderSection([lightOn]);
    expect(word('lights', 'On').getAttribute('aria-pressed')).toBe('true');
    expect(word('lights', 'Off').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(word('lights', 'On'));
    expect(onRunAction).not.toHaveBeenCalled();
  });

  it('no longer runs when the card body is pressed', () => {
    // The toggle is the only way to run it: a press anywhere else would have to
    // guess a direction, which is the guess the toggle exists to stop making.
    // The body opens the panel instead — it never writes anything by itself.
    const { onRunAction } = renderSection([lightOn]);
    press('lights');
    expect(onRunAction).not.toHaveBeenCalled();
  });

  it('opens its panel when the body is pressed', () => {
    renderSection([lightOn, lightOff]);
    expect(body('lights')!.getAttribute('aria-expanded')).toBe('false');
    // Nothing of the panel is built until it is asked for.
    expect(screen.queryByTestId('action-panel-lights')).toBeNull();

    press('lights');

    expect(body('lights')!.getAttribute('aria-expanded')).toBe('true');
    // The panel is the real group widget over the action's members — the same
    // component a HomeKit accessory group opens into.
    expect(screen.getByTestId('action-panel-lights')).toBeTruthy();
  });

  it('opens a one-way card into its details, and runs it only from the play button', () => {
    // Lock up has no set to adjust, so there is no panel: the body opens what
    // the scene is, and running it is the deliberate press.
    const { onRunAction } = renderSection([lockOpen]);
    expect(body('locks')!.getAttribute('aria-expanded')).toBeNull();

    press('locks');
    expect(screen.queryByTestId('action-panel-locks')).toBeNull();
    expect(onRunAction).not.toHaveBeenCalled();

    run('locks');
    expect(onRunAction).toHaveBeenCalledTimes(1);
  });

  it('will not open a panel while the layout is being edited', () => {
    // A mis-grab on the way to a drag must not open anything — the same reason
    // the card cannot be pressed to run in edit mode.
    renderSection([lightOn, lightOff], {}, { touchMode: true, editMode: true });
    press('lights');
    expect(screen.queryByTestId('action-panel-lights')).toBeNull();
  });

  it('stays live while it runs, and the next press calls off the last', async () => {
    // Half a house changing its mind is exactly when you want the control back.
    // The press is not swallowed: it aborts the run in flight and starts its own.
    const signals: Array<AbortSignal | undefined> = [];
    let release: () => void = () => {};
    const onRunAction = vi.fn((_a, opts) => {
      signals.push(opts.signal);
      return new Promise<void>(resolve => { release = resolve; });
    });
    render(
      <Shortcuts accessories={[lightOn]} homeLayout={null} open onRunAction={onRunAction} />
    );

    fireEvent.click(switchOn('lights'));
    expect(within(card('lights')).getByText(/Turning off/)).toBeTruthy();
    expect(signals[0]!.aborted).toBe(false);

    fireEvent.click(switchOn('lights'));
    expect(onRunAction).toHaveBeenCalledTimes(2);
    expect(signals[0]!.aborted).toBe(true);   // the first was called off
    expect(signals[1]!.aborted).toBe(false);

    await act(async () => { release(); });
  });

  it('does not let a superseded run clear the state of the one that replaced it', async () => {
    // An aborted run finishes late — its issued writes still have to settle —
    // and its `finally` would otherwise wipe its replacement's running label.
    const resolvers: Array<() => void> = [];
    const onRunAction = vi.fn(() => new Promise<void>(resolve => { resolvers.push(resolve); }));
    render(
      <Shortcuts accessories={[lightOn]} homeLayout={null} open onRunAction={onRunAction} />
    );

    fireEvent.click(switchOn('lights'));
    fireEvent.click(switchOn('lights'));
    await act(async () => { resolvers[0](); });      // the abandoned one lands
    expect(within(card('lights')).getByText(/Turning off/)).toBeTruthy();

    await act(async () => { resolvers[1](); });      // the live one lands
    expect(within(card('lights')).getByText('All on')).toBeTruthy();
  });

  it('still bars a second press on a one-way action, which has no "stop" to mean', async () => {
    let release: () => void = () => {};
    const onRunAction = vi.fn((_a: unknown, _opts?: { signal?: AbortSignal }) =>
      new Promise<void>(resolve => { release = resolve; }));
    render(
      <Shortcuts accessories={[lockOpen]} homeLayout={null} open onRunAction={onRunAction} />
    );

    run('locks');
    // While it runs there is no play button to press a second time.
    expect(play('locks')).toBeNull();
    expect(onRunAction).toHaveBeenCalledTimes(1);
    // and it runs without a signal: there is nothing to call off
    expect(onRunAction.mock.calls[0][1]?.signal).toBeUndefined();

    await act(async () => { release(); });
  });

  it('narrates the direction the user chose, not the one the catalog would have', async () => {
    // With one light on and one off, the catalog's own next press is "off". Ask
    // for on, and the card has to say so — its runningLabel would have claimed
    // the opposite exactly when the user had just overridden it.
    const onRunAction = vi.fn(() => new Promise<void>(() => {}));
    render(
      <Shortcuts accessories={[lightOn, lightOff]} homeLayout={null} open onRunAction={onRunAction} />
    );
    fireEvent.click(half('lights', 'on'));
    expect(within(card('lights')).getByText(/Turning on/)).toBeTruthy();
    expect(within(card('lights')).queryByText(/Turning off/)).toBeNull();
  });

  it('shows the full shortcut name without clipping', () => {
    renderSection([
      acc('s1', 'switch', [['power_state', true]]),
      acc('o1', 'outlet', [['power_state', false]]),
    ]);
    const name = within(card('switches')).getByText('All switches & outlets');
    expect(name.className).not.toContain('truncate');
    expect(name.className).not.toContain('line-clamp-2');
    expect(name.getAttribute('title')).toBe('All switches & outlets');
  });

  it('keeps the title still while it runs, and puts the verb underneath', () => {
    // A card that renames itself mid-press is hard to scan and hard to aim at,
    // and "Turning off" is half again as long as its name — long
    // enough to wrap into the two-line clamp and be cut off.
    const onRunAction = vi.fn(() => new Promise<void>(() => {}));
    render(
      <Shortcuts accessories={[lightOn]} homeLayout={null} open onRunAction={onRunAction} />
    );
    fireEvent.click(switchOn('lights'));

    expect(within(card('lights')).getByText('All lights')).toBeTruthy();
    expect(within(card('lights')).getByText(/Turning off/)).toBeTruthy();
  });

  it('says what it is doing, and starts counting the seconds once it is slow', async () => {
    // It used to say `done of total`, and on a bulk-capable relay that count
    // could not move — one request, so it sat at `0 of 41` for the whole run.
    // See running-subtitle.ts and homecast-cloud#87.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let release: () => void = () => {};
      const onRunAction = vi.fn(() => new Promise<void>(resolve => { release = resolve; }));
      render(
        <Shortcuts accessories={[lightOn]} homeLayout={null} open onRunAction={onRunAction} />
      );

      fireEvent.click(switchOn('lights'));
      // The verb on its own to begin with: most presses answer inside a second,
      // and a counter that appears and vanishes on every one is a flicker.
      expect(within(card('lights')).getByText('Turning off')).toBeTruthy();

      await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
      const line = within(card('lights')).getByText('Turning off · 2s');
      // and the live region is marked so it is announced, not just seen
      expect(line.getAttribute('aria-live')).toBe('polite');

      await act(async () => { release(); });
      // back to reporting state once it finishes
      expect(within(card('lights')).getByText('All on')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves a nothing-to-do scene in place, dark, with nothing to run, and not greyed out', () => {
    // Every lock already secured: the card stays so the grid doesn't reflow,
    // and it no longer does anything. It used to be drawn at half strength,
    // which read as broken, and then lit, which made "Everything off" the
    // brightest tile in the house. Now it is an ordinary dark tile whose
    // subtitle says it is done: lit means something is on.
    const { onRunAction } = renderSection([lockShut]);
    const lockUp = card('locks');
    expect(within(lockUp).getByText('All locked')).toBeTruthy();
    expect(lockUp.className).not.toContain('opacity-50');
    expect(lockUp.closest('[data-tile-on]')).toBeNull();
    // Nothing to run, so no play button — but the tile still opens, because
    // "why is there nothing to press?" is exactly what its details answer.
    expect(play('locks')).toBeNull();
    expect(body('locks')!.getAttribute('aria-disabled')).toBeNull();

    press('locks');
    expect(onRunAction).not.toHaveBeenCalled();
  });

  it('never dims a two-way action, because neither end is the end of the road', () => {
    // Every light already on used to be "nothing to do". It is not: off is
    // still somewhere to go, and dimming would strand the user at that end.
    const { onRunAction } = renderSection([lightOn]);
    expect(card('lights').className).not.toContain('opacity-50');
    // A two-way scene with something on is lit, like the lights it controls.
    expect(card('lights').closest('[data-tile-on]')).not.toBeNull();
    fireEvent.click(switchOn('lights'));
    expect(onRunAction).toHaveBeenCalledTimes(1);
  });

  it('does not dim a shortcut card just because the layout is being edited', () => {
    // Editing stops the card firing, but it is still a card you can see and
    // reorder. Dimming it there faded the whole Scenes grid to half strength
    // while every tile, scene and automation card beside it stayed solid, and
    // it left a hidden card (opacity-40) all but indistinguishable from a
    // visible one. See parob/homecast-cloud#158.
    renderSection([lightOn, lockOpen], {}, { touchMode: true, editMode: true });
    expect(card('lights').className).not.toContain('opacity-5');
    expect(card('locks').className).not.toContain('opacity-5');
  });

  it('still dims a hidden card while editing, so the reveal reads as a reveal', () => {
    renderSection(
      [lightOn],
      { homeLayout: { visibility: { hiddenActions: ['lights'] } }, homeId: 'HOME-1' },
      { touchMode: true, editMode: true },
    );
    expect(card('lights').className).toContain('opacity-40');
  });

  it('disables every card for a view-only member', () => {
    const { onRunAction } = renderSection([lightOn, lockOpen], { isViewOnly: true });
    fireEvent.click(switchOn('lights'));
    // Not theirs to run: no play button at all.
    expect(play('locks')).toBeNull();
    press('locks');
    expect(onRunAction).not.toHaveBeenCalled();
  });

  it('asks before arming, and only runs once confirmed', () => {
    const { onRunAction } = renderSection([alarm]);
    run('security');
    expect(onRunAction).not.toHaveBeenCalled();

    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('Arm security?')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Arm security' }));
    expect(onRunAction).toHaveBeenCalledTimes(1);
    expect(onRunAction.mock.calls[0][0].id).toBe('security');
  });

  it('does not run when the confirmation is cancelled', () => {
    const { onRunAction } = renderSection([alarm]);
    run('security');
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));
    expect(onRunAction).not.toHaveBeenCalled();
  });

  it('omits actions hidden for this home', () => {
    renderSection([lightOn], { homeLayout: { visibility: { hiddenActions: ['lights'] } } });
    expect(screen.queryByText('All lights')).toBeNull();
    // everything-off is not hidden, so it survives
    expect(screen.getByText('Everything off')).toBeTruthy();
  });

  it('renders nothing for a home with no actionable accessories', () => {
    const sensor = acc('m', 'motion_sensor', [['motion_detected', true]]);
    const { container } = render(
      <Shortcuts accessories={[sensor]} homeLayout={null} open onRunAction={vi.fn()} />
    );
    expect(container.querySelectorAll('[data-scene-press]')).toHaveLength(0);
  });
});

describe('hiding an action', () => {
  afterEach(cleanup);
  beforeEach(() => {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
  });

  it('offers Hide Scene on right-click, and reports which one', () => {
    const onToggleActionHidden = vi.fn();
    renderSection([lightOn], { homeId: 'HOME-1', onToggleActionHidden });

    fireEvent.contextMenu(card('lights'));
    fireEvent.click(screen.getByText('Hide Scene'));

    expect(onToggleActionHidden).toHaveBeenCalledTimes(1);
    // The stable id, not the label — the label flips with live device state.
    // `false` is the wanted *visibility*, i.e. hide it.
    expect(onToggleActionHidden).toHaveBeenCalledWith('lights', false);
  });

  it('offers nothing to right-click on touch, where Edit Layout owns hiding', () => {
    renderSection(
      [lightOn],
      { homeId: 'HOME-1', onToggleActionHidden: vi.fn() },
      { touchMode: true, editMode: false },
    );
    fireEvent.contextMenu(card('lights'));
    expect(screen.queryByText('Hide Scene')).toBeNull();
  });

  it('offers nothing where there is nothing to write to', () => {
    // A view-only member, or a home we do not have the id for: the Dashboard
    // withholds the handler rather than the menu offering a no-op.
    renderSection([lightOn], { homeId: 'HOME-1' });
    fireEvent.contextMenu(card('lights'));
    expect(screen.queryByText('Hide Scene')).toBeNull();
  });

  it('drops a hidden shortcut when nothing is revealing it', () => {
    renderSection([lightOn], { homeId: 'HOME-1', homeLayout: HIDDEN_LIGHTS });
    expect(screen.queryByTestId('action-lights')).toBeNull();
  });

  it('reveals a hidden shortcut under Show Hidden Items, without editing', () => {
    renderSection([lightOn], {
      homeId: 'HOME-1', homeLayout: HIDDEN_LIGHTS, showHidden: true,
    });
    expect(screen.getByTestId('action-lights')).toBeTruthy();
    // Dimmed alone is a mystery; the badge is what says why.
    expect(tile('lights').getByText('Hidden')).toBeTruthy();
  });

  it('offers Unhide on the revealed card — the way back Settings used to be', () => {
    const onToggleActionHidden = vi.fn();
    renderSection([lightOn], {
      homeId: 'HOME-1', homeLayout: HIDDEN_LIGHTS, showHidden: true, onToggleActionHidden,
    });

    fireEvent.contextMenu(card('lights'));
    fireEvent.click(screen.getByText('Unhide Scene'));

    // `true` — wanted visibility, the opposite of the hide above.
    expect(onToggleActionHidden).toHaveBeenCalledWith('lights', true);
  });

  it('unhides from the badge on touch, where there is no menu at all', () => {
    // Edit Layout reveals hidden cards on touch the way Show Hidden Items does
    // on a desktop. Before this, `visibleActions` took no reveal argument at
    // all, so a shortcut hidden from a phone could not be brought back from
    // one — Settings was the only route, on every platform.
    const onToggleActionHidden = vi.fn();
    renderSection(
      [lightOn],
      { homeId: 'HOME-1', homeLayout: HIDDEN_LIGHTS, onToggleActionHidden },
      { touchMode: true, editMode: true },
    );

    expect(screen.getByTestId('action-lights')).toBeTruthy();
    fireEvent.click(tile('lights').getByLabelText('Unhide Lights'));
    expect(onToggleActionHidden).toHaveBeenCalledWith('lights', true);
  });
});

describe('pinning', () => {
  afterEach(cleanup);
  beforeEach(() => {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
  });

  const PINS_ON = { enabled: true, isPinned: () => false, isFull: false, toggle: vi.fn() };

  it('offers nothing to long-press on a phone, where the press is a lift', () => {
    renderSection(
      [lightOn],
      { homeId: 'HOME-1', onToggleActionHidden: vi.fn() },
      { touchMode: true, editMode: false },
      PINS_ON,
    );

    fireEvent.contextMenu(card('lights'));
    // No menu at all on touch: the hold that would have opened one now enters
    // Edit Layout and lifts the card, and an open Radix menu takes the pointer
    // with it. Pinning and hiding both live on the tile's badges instead.
    expect(screen.queryByText('Pin to Tab Bar')).toBeNull();
    expect(screen.queryByText('Hide Scene')).toBeNull();
  });

  it('offers Pin on the tile while editing, which is where touch pins from now', () => {
    renderSection(
      [lightOn],
      { homeId: 'HOME-1', onToggleActionHidden: vi.fn() },
      { touchMode: true, editMode: true },
      PINS_ON,
    );

    // The badge reads "Pin"; "Pin to Tab Bar" is its accessible name, and it
    // comes from the same usePinAction the menu item used, so the two wordings
    // cannot drift apart.
    expect(tile('lights').getByLabelText('Pin to Tab Bar')).toBeTruthy();
  });

  it('offers both on the desktop, where there is no edit mode', () => {
    renderSection(
      [lightOn],
      { homeId: 'HOME-1', onToggleActionHidden: vi.fn() },
      { touchMode: false, editMode: false },
      PINS_ON,
    );

    fireEvent.contextMenu(card('lights'));
    expect(screen.getByText('Hide Scene')).toBeTruthy();
    expect(screen.getByText('Pin to Tab Bar')).toBeTruthy();
  });

  it('pins under the stable name, not the label that follows device state', () => {
    const toggle = vi.fn();
    // Through Edit Layout's badge, the route touch now has. The invariant under
    // test is the stored name, and it has to hold on whichever route reaches it.
    renderSection(
      [lightOn],
      { homeId: 'HOME-1', onToggleActionHidden: vi.fn() },
      { touchMode: true, editMode: true },
      { ...PINS_ON, toggle },
    );

    fireEvent.click(tile('lights').getByLabelText('Pin to Tab Bar'));
    // "Turn all lights off" would freeze today's state into the tab for ever.
    expect(toggle).toHaveBeenCalledWith(expect.objectContaining({ id: 'lights', name: 'Lights' }));
  });

  it('shows no pin item where there is no tab bar to pin to', () => {
    renderSection([lightOn], { homeId: 'HOME-1', onToggleActionHidden: vi.fn() });
    fireEvent.contextMenu(card('lights'));
    expect(screen.queryByText('Pin to Tab Bar')).toBeNull();
  });
});
