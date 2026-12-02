// @vitest-environment jsdom
/**
 * The rule the scene redesign rests on, and the things hung off it.
 *
 * A scene tile used to open an editor when pressed, with a 24px play arrow as
 * the only way to run it; it showed no state; a Homecast scene opened nothing
 * and was explained nowhere; and a hidden scene of either kind could only be
 * found by revealing every hidden item on the page. Each `describe` below is
 * one of those, pinned.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, within } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';
import type { MockLink } from '@apollo/client/testing';

vi.mock('@/lib/config', () => ({
  isCommunity: false,
  getCommunityMode: () => null,
  isRelayMode: () => false,
  isClientMode: () => false,
  isRelaySetupComplete: () => false,
  getRelayAddress: () => null,
  config: { isCommunity: false, apiBase: 'https://api.test', graphqlUrl: 'https://api.test/', wsUrl: 'wss://api.test/ws' },
}));

const toastPlain = vi.fn();
const toastError = vi.fn();
const toastSuccess = vi.fn();
vi.mock('sonner', () => {
  const toast = (...args: unknown[]) => toastPlain(...args);
  toast.error = (...args: unknown[]) => toastError(...args);
  toast.success = (...args: unknown[]) => toastSuccess(...args);
  toast.warning = vi.fn();
  return { toast };
});

import type { HomeKitAccessory } from '@/native/homekit-bridge';
import type { HomeKitScene } from '@/lib/graphql/types';
import type { HomeLayoutData } from '@/hooks/useEntityLayout';
import { ScenesSection } from '../ScenesSection';
import { ScenesIntroCard } from '../AddSceneDialog';
import { GET_SCENES, GET_HOMES, GET_ACCESSORIES } from '@/lib/graphql/queries';
import { EXECUTE_SCENE } from '@/lib/graphql/mutations';
import { LayoutEditProvider } from '@/contexts/LayoutEditContext';
import { PinnedTabsProvider } from '@/contexts/PinnedTabsContext';

const HOME_ID = 'HOME-1';

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

function acc(id: string, serviceType: string, chars: Array<[string, unknown]>, name = id): HomeKitAccessory {
  return {
    id, name, homeId: HOME_ID, roomName: 'Living Room', category: 'other', isReachable: true,
    services: [{
      id: `svc-${id}`, name, serviceType,
      characteristics: chars.map(([characteristicType, value], i) => ({
        id: `char-${id}-${i}`, characteristicType, value, isReadable: true, isWritable: true,
      })),
    }],
  } as HomeKitAccessory;
}

const lampOn = acc('lamp', 'lightbulb', [['power_state', true]], 'Reading Lamp');
const lampOff = acc('lamp', 'lightbulb', [['power_state', false]], 'Reading Lamp');
const frontDoor = acc('front', 'lock', [['lock_current_state', 0], ['lock_target_state', 0]], 'Front Door');

/** A scene that switches the lamp on. */
const MOVIE: HomeKitScene = {
  id: 'S1', name: 'Movie Night', actionCount: 1,
  actions: JSON.stringify([{ accessoryId: 'lamp', accessoryName: 'Reading Lamp', characteristicType: 'power_state', targetValue: 'true' }]),
} as HomeKitScene;

/** One whose contents Apple Home owns. */
const MORNING: HomeKitScene = { ...MOVIE, id: 'S2', name: 'Good Morning', actionSetType: 'HMActionSetTypeWakeUp' } as HomeKitScene;

type SectionProps = Partial<React.ComponentProps<typeof ScenesSection>>;

function renderSection(
  scenes: HomeKitScene[],
  accessories: HomeKitAccessory[],
  props: SectionProps = {},
  extraMocks: MockLink.MockedResponse[] = [],
  layoutEdit = { touchMode: false, editMode: false },
) {
  const mocks: MockLink.MockedResponse[] = [
    { request: { query: GET_SCENES, variables: { homeId: HOME_ID } }, result: { data: { scenes } }, maxUsageCount: Number.POSITIVE_INFINITY },
    {
      request: { query: GET_HOMES },
      result: { data: { homes: [{ id: HOME_ID, name: 'Test Home', isPrimary: true, role: 'owner', isAdmin: true }] } },
      maxUsageCount: Number.POSITIVE_INFINITY,
    },
    {
      request: { query: GET_ACCESSORIES, variables: { homeId: HOME_ID } },
      result: { data: { accessories } },
      maxUsageCount: Number.POSITIVE_INFINITY,
    },
    ...extraMocks,
  ];
  const pins = { enabled: false, isPinned: () => false, isFull: false, toggle: () => {} };
  return render(
    <MockedProvider mocks={mocks}>
      <PinnedTabsProvider value={pins as never}>
        <LayoutEditProvider value={layoutEdit}>
          <ScenesSection
            homeId={HOME_ID}
            accessories={accessories}
            homeLayout={null}
            open
            onRunAction={async () => {}}
            {...props}
          />
        </LayoutEditProvider>
      </PinnedTabsProvider>
    </MockedProvider>,
  );
}

const runMock = (sceneId: string, error?: Error): MockLink.MockedResponse => ({
  request: { query: EXECUTE_SCENE, variables: { sceneId, homeId: HOME_ID } },
  ...(error ? { error } : { result: { data: { executeScene: { success: true, sceneId } } } }),
});

const sceneTile = (id: string) => screen.findByTestId(`scene-${id}`);
/** The body: a layer under the tile's content. A press on it opens the details. */
const sceneBody = async (id: string) =>
  (await sceneTile(id)).querySelector<HTMLElement>('[data-scene-press]')!;
/** The play button in the corner: the one thing on the tile that runs it. */
const scenePlay = async (id: string) =>
  (await sceneTile(id)).querySelector<HTMLElement>('[data-scene-play]');

/** A layout writer that records what it was asked to write, from the layout given. */
function layoutWriter(from: HomeLayoutData | null = null) {
  const written: HomeLayoutData[] = [];
  const onUpdateLayout = vi.fn(async (updater: (prev: HomeLayoutData | null) => HomeLayoutData) => {
    written.push(updater(from));
  });
  return { onUpdateLayout, written };
}

beforeEach(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
  toastPlain.mockClear(); toastError.mockClear(); toastSuccess.mockClear();
});
afterEach(cleanup);

describe('running an Apple Home scene', () => {
  it('runs from the play button, and opens nothing', async () => {
    const updateCharacteristicInCache = vi.fn();
    renderSection([MOVIE], [lampOff], { updateCharacteristicInCache }, [runMock('S1')]);

    fireEvent.click((await scenePlay('S1'))!);

    // The relay cannot say what a scene changed, so the scene's own writes are
    // applied to this client's cache once HomeKit reports success.
    await waitFor(() => expect(updateCharacteristicInCache).toHaveBeenCalledWith('lamp', 'power_state', true));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not run from a press on the tile', async () => {
    const updateCharacteristicInCache = vi.fn();
    renderSection([MOVIE], [lampOff], { updateCharacteristicInCache }, [runMock('S1')]);

    fireEvent.click(await sceneBody('S1'));

    await screen.findByRole('dialog');
    expect(updateCharacteristicInCache).not.toHaveBeenCalled();
  });

  it('names the play button for what it does, and keeps it out of the tile\'s own button', async () => {
    renderSection([MOVIE], [lampOff]);
    const play = (await scenePlay('S1'))!;
    expect(play.getAttribute('aria-label')).toBe('Run Movie Night');
    expect(play.tagName).toBe('BUTTON');
    // Siblings, not one inside the other: a button's contents are
    // presentational, so a play button inside the tile's button would vanish
    // for a screen reader.
    expect((await sceneBody('S1')).contains(play)).toBe(false);
  });

  it('says when it did not run, and leaves that up until the next press', async () => {
    renderSection([MOVIE], [lampOff], {}, [runMock('S1', new Error('Accessory not reachable'))]);

    fireEvent.click((await scenePlay('S1'))!);

    expect(await within(await sceneTile('S1')).findByText('Did not run')).toBeTruthy();
    expect(toastError).toHaveBeenCalledWith('"Movie Night" did not run', expect.anything());
  });

  it('offers no play button while the layout is being arranged', async () => {
    renderSection([MOVIE], [lampOff], {}, [], { touchMode: true, editMode: true });
    expect(await scenePlay('S1')).toBeNull();
    // …and the tile opens nothing either: a mis-grab on the way to a drag.
    expect((await sceneBody('S1')).getAttribute('aria-disabled')).toBe('true');
  });
});

describe('what a scene tile says', () => {
  it('summarises what the scene sets while the home is elsewhere', async () => {
    renderSection([MOVIE], [lampOff]);
    expect(await within(await sceneTile('S1')).findByText('1 light')).toBeTruthy();
  });

  it('reads On while the home is where the scene puts it', async () => {
    renderSection([MOVIE], [lampOn]);
    expect(await within(await sceneTile('S1')).findByText('On')).toBeTruthy();
  });

  it('falls back to the action count when the relay sends no actions', async () => {
    renderSection([{ id: 'S9', name: 'Old Relay', actionCount: 3 } as HomeKitScene], [lampOn]);
    expect(await within(await sceneTile('S9')).findByText('3 actions')).toBeTruthy();
  });
});

describe('a press on a scene tile', () => {
  it('opens its details: where it came from, what it sets, what is already there', async () => {
    renderSection([MOVIE], [lampOn]);

    fireEvent.click(await sceneBody('S1'));

    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText('Apple Home scene · whole home')).toBeTruthy();
    expect(within(sheet).getByText('Reading Lamp')).toBeTruthy();
    expect(within(sheet).getByText(/all already there/i)).toBeTruthy();
    // Run is on the sheet too — the editor never had it.
    expect(within(sheet).getByRole('button', { name: /run again/i })).toBeTruthy();
  });

  it('leads on to the editor, one step further in', async () => {
    renderSection([MOVIE], [lampOn], layoutWriter());

    fireEvent.click(await screen.findByLabelText('Movie Night details'));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));

    expect(await screen.findByLabelText('Scene name')).toBeTruthy();
  });

  it('says why a built-in scene cannot be edited, and still offers its icon and place', async () => {
    renderSection([MORNING], [lampOn], layoutWriter());

    fireEvent.click(await screen.findByLabelText('Good Morning details'));

    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByRole('button', { name: 'Icon and place' })).toBeTruthy();
    // Why is behind ⓘ, not on the sheet.
    expect(within(sheet).queryByText(/built into Apple Home/i)).toBeNull();
    fireEvent.click(within(sheet).getByRole('button', { name: 'About Good Morning' }));
    expect(await screen.findByText(/built into Apple Home/i)).toBeTruthy();
  });

  it('opens nothing while arranging', async () => {
    renderSection([MOVIE], [lampOn], {}, [], { touchMode: true, editMode: true });
    fireEvent.click(await sceneBody('S1'));
    await new Promise(r => setTimeout(r, 50));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('right-clicking a scene on a desktop', () => {
  it('offers everything the tile and its sheet can do', async () => {
    renderSection([MOVIE], [lampOn], { ...layoutWriter(), onToggleSceneHidden: vi.fn() });

    fireEvent.contextMenu(await sceneTile('S1'));

    for (const item of ['Run', 'Show Details', 'Edit Scene…', 'Show In', 'Hide Scene', 'Delete Scene…']) {
      expect(screen.getByText(item)).toBeTruthy();
    }
  });

  it('does not offer to delete a scene Apple Home owns', async () => {
    renderSection([MORNING], [lampOn], layoutWriter());

    fireEvent.contextMenu(await sceneTile('S2'));

    expect(screen.getByText('Run')).toBeTruthy();
    expect(screen.queryByText('Delete Scene…')).toBeNull();
  });
});

describe('hiding a scene', () => {
  it('says where it went, and offers to undo', async () => {
    const onToggleSceneHidden = vi.fn();
    renderSection([MOVIE], [lampOn], { onToggleSceneHidden });

    fireEvent.contextMenu(await sceneTile('S1'));
    fireEvent.click(screen.getByText('Hide Scene'));

    expect(onToggleSceneHidden).toHaveBeenCalledWith('S1', false);
    const [title, options] = toastPlain.mock.calls[0] as [string, { description: string; action: { onClick: () => void } }];
    expect(title).toBe('Movie Night hidden');
    expect(options.description).toMatch(/Add a scene/);

    options.action.onClick();
    expect(onToggleSceneHidden).toHaveBeenLastCalledWith('S1', true);
  });

  it('says nothing when a scene is brought back', async () => {
    const onToggleSceneHidden = vi.fn();
    renderSection([MOVIE], [lampOn], {
      onToggleSceneHidden, showHidden: true, homeLayout: { visibility: { hiddenScenes: ['S1'] } },
    });

    fireEvent.contextMenu(await sceneTile('S1'));
    fireEvent.click(screen.getByText('Unhide Scene'));

    expect(onToggleSceneHidden).toHaveBeenCalledWith('S1', true);
    expect(toastPlain).not.toHaveBeenCalled();
  });
});

describe('Add a scene', () => {
  const open = async () => {
    fireEvent.click(await screen.findByTestId('add-scene'));
    return screen.findByRole('dialog');
  };

  it('lists the Homecast scenes this home has, each with what it covers', async () => {
    renderSection([], [lampOn, frontDoor], { onToggleActionHidden: vi.fn() });

    const sheet = await open();

    // A count, not a sentence: what each does is on its own sheet.
    expect(within(within(sheet).getByTestId('catalogue-lights')).getByText('1 light')).toBeTruthy();
    expect(within(within(sheet).getByTestId('catalogue-locks')).getByText('1 lock')).toBeTruthy();
  });

  it('says what a missing one is waiting for, and gives it no switch', async () => {
    renderSection([], [lampOn], { onToggleActionHidden: vi.fn() });

    const row = within(await open()).getByTestId('catalogue-climate-off');

    expect(within(row).getByText('Needs a thermostat')).toBeTruthy();
    expect(within(row).queryByRole('switch')).toBeNull();
  });

  it('shows and hides a Homecast scene from its switch', async () => {
    const onToggleActionHidden = vi.fn();
    renderSection([], [lampOn], { onToggleActionHidden });

    fireEvent.click(within(await open()).getByRole('switch', { name: 'Show All lights' }));

    expect(onToggleActionHidden).toHaveBeenCalledWith('lights', false);
  });

  it('is the way back for a hidden Homecast scene: its switch is simply off', async () => {
    const onToggleActionHidden = vi.fn();
    renderSection([], [lampOn], { onToggleActionHidden, homeLayout: { visibility: { hiddenActions: ['lights'] } } });

    const toggle = within(await open()).getByRole('switch', { name: 'Show All lights' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(toggle);
    expect(onToggleActionHidden).toHaveBeenCalledWith('lights', true);
  });

  it('is the way back for a hidden Apple Home scene too', async () => {
    const onToggleSceneHidden = vi.fn();
    renderSection([MOVIE], [lampOn], { onToggleSceneHidden, homeLayout: { visibility: { hiddenScenes: ['S1'] } } });

    const sheet = await open();
    // The scene list arrives after the sheet can open.
    expect(await within(sheet).findByText('Hidden Apple Home scenes')).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Show' }));

    expect(onToggleSceneHidden).toHaveBeenCalledWith('S1', true);
  });

  it('starts a new scene from what is on now', async () => {
    renderSection([], [lampOn]);

    const sheet = await open();
    expect(within(sheet).getByText('1 on now')).toBeTruthy();
    fireEvent.click(within(sheet).getByText('From how the home is now'));

    // The editor opens already holding the lamp.
    expect(await screen.findByLabelText('Scene name')).toBeTruthy();
    expect(await screen.findByText('Reading Lamp')).toBeTruthy();
  });

  it('does not offer to make one to a view-only member', async () => {
    renderSection([], [lampOn], { isViewOnly: true });
    expect(within(await open()).queryByText('New scene')).toBeNull();
  });
});

describe('the introduction to Homecast scenes', () => {
  it('keeps Got it legible over a dark wallpaper', () => {
    // The ghost button is a solid white pill in this app. Turning only its
    // text white for a dark wallpaper made "Got it" white on white; the fill
    // has to change with it.
    render(<ScenesIntroCard count={3} isDarkBackground onChoose={vi.fn()} onDismiss={vi.fn()} />);
    const classes = screen.getByRole('button', { name: 'Got it' }).className.split(/\s+/);
    expect(classes).toContain('text-white');
    expect(classes).not.toContain('bg-white');
    expect(classes).toContain('bg-white/15');
  });

  it('takes the theme\'s card colours without a dark wallpaper', () => {
    // A fixed light grey left the dark theme's light text on a light card.
    render(<ScenesIntroCard count={3} onChoose={vi.fn()} onDismiss={vi.fn()} />);
    const card = screen.getByTestId('scenes-intro').className;
    expect(card).toContain('bg-card/80');
    expect(card).toContain('text-card-foreground');
    expect(card).not.toContain('slate');
  });

  it('counts what this home has, and is put away for good', async () => {
    const { onUpdateLayout, written } = layoutWriter();
    renderSection([], [lampOn, frontDoor], { onUpdateLayout });

    const card = await screen.findByTestId('scenes-intro');
    // Lights, locks, and everything-off.
    expect(within(card).getByText('Homecast made 3 scenes for this home')).toBeTruthy();

    fireEvent.click(within(card).getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(written[0]).toEqual({ scenesIntroDismissed: true }));
  });

  it('stays in place while the layout is arranged, switched off', async () => {
    // Edit Layout starts on the press that begins a drag. A card at the top of
    // the page that left at that moment would move every drop target under the
    // finger by its own height, so it stays and only stops answering.
    renderSection([], [lampOn], layoutWriter(), [], { touchMode: true, editMode: true });
    const card = await screen.findByTestId('scenes-intro');
    expect((within(card).getByRole('button', { name: 'Choose scenes' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(card).getByRole('button', { name: 'Got it' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('is not shown once dismissed', async () => {
    renderSection([], [lampOn], { ...layoutWriter(), homeLayout: { scenesIntroDismissed: true } });
    await screen.findByTestId('action-lights');
    expect(screen.queryByTestId('scenes-intro')).toBeNull();
  });

  it('is not shown to someone who could not dismiss it', async () => {
    renderSection([], [lampOn]);
    await screen.findByTestId('action-lights');
    expect(screen.queryByTestId('scenes-intro')).toBeNull();
  });
});

describe('a Homecast scene\'s details', () => {
  it('say what it is and list what it covers', async () => {
    renderSection([], [frontDoor], layoutWriter());

    fireEvent.click(await screen.findByLabelText('Lock up details'));

    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText('Homecast scene · whole home')).toBeTruthy();
    expect(within(sheet).getByText('Includes')).toBeTruthy();
    expect(within(sheet).getByText('Front Door')).toBeTruthy();
    // What it does is one tap away, not a paragraph on the sheet.
    expect(within(sheet).queryByText(/Locks every unlocked door/)).toBeNull();
    fireEvent.click(within(sheet).getByRole('button', { name: 'About Lock up' }));
    expect(await screen.findByText(/Locks every unlocked door/)).toBeTruthy();
    expect(within(sheet).getByText('Unlocked')).toBeTruthy();
  });

  it('still open from a scene with nothing left to do', async () => {
    // Every lock shut: nothing to run, so no play button — and the tile still
    // opens, because the scene you most want explained is the one that offers
    // nothing to press.
    const shut = acc('front', 'lock', [['lock_current_state', 1], ['lock_target_state', 1]], 'Front Door');
    renderSection([], [shut], layoutWriter());

    const tile = await screen.findByTestId('action-locks');
    expect(tile.querySelector('[data-scene-play]')).toBeNull();

    fireEvent.click(await screen.findByLabelText('Lock up details'));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Homecast scene · whole home')).toBeTruthy();
  });

  it('leave an accessory out of the scene from its switch', async () => {
    const { onUpdateLayout, written } = layoutWriter();
    renderSection([], [frontDoor], { onUpdateLayout });

    fireEvent.click(await screen.findByLabelText('Lock up details'));
    fireEvent.click(await screen.findByRole('switch', { name: 'Include Front Door' }));

    await waitFor(() => expect(written[0]).toEqual({ actionExclusions: { locks: ['front'] } }));
  });

  it('take an excluded accessory out of the scene on the home screen', async () => {
    const second = acc('back', 'lock', [['lock_current_state', 0], ['lock_target_state', 0]], 'Back Door');
    renderSection([], [frontDoor, second], { homeLayout: { actionExclusions: { locks: ['front'] } } });

    expect(await within(await screen.findByTestId('action-locks')).findByText('1 of 1 unlocked')).toBeTruthy();
  });

  it('are reached from a two-way scene through its right-click menu', async () => {
    renderSection([], [lampOn], { ...layoutWriter(), onToggleActionHidden: vi.fn() });

    fireEvent.contextMenu(await screen.findByTestId('action-lights'));
    fireEvent.click(screen.getByText('Show Details'));

    expect(await screen.findByRole('button', { name: 'About All lights' })).toBeTruthy();
  });
});
