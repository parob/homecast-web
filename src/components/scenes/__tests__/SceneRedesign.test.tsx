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

  it('reads In effect while the home is where the scene puts it, and stays dark', async () => {
    renderSection([MOVIE], [lampOn]);
    expect(await within(await sceneTile('S1')).findByText('In effect')).toBeTruthy();
    // Lit means something is on; a scene in effect is not lit.
    expect((await sceneTile('S1')).closest('[data-tile-on]')).toBeNull();
  });

  it('falls back to the action count when the relay sends no actions', async () => {
    renderSection([{ id: 'S9', name: 'Old Relay', actionCount: 3 } as HomeKitScene], [lampOn]);
    expect(await within(await sceneTile('S9')).findByText('3 actions')).toBeTruthy();
  });
});

/** Open a sheet's ⋯ — Pin, Hide and Edit live there, not on the sheet. */
async function openSheetMenu(title: string) {
  fireEvent.pointerDown(await screen.findByRole('button', { name: `More for ${title}` }), { button: 0, ctrlKey: false });
  return screen.findByRole('menu');
}

describe('a press on a scene tile', () => {
  it('opens its details: where it came from, what it sets, what is already there', async () => {
    renderSection([MOVIE], [lampOn]);

    fireEvent.click(await sceneBody('S1'));

    const sheet = await screen.findByRole('dialog');
    // No line under the name: where it came from is behind ⓘ.
    expect(within(sheet).queryByText(/whole home/i)).toBeNull();
    expect(within(sheet).getByText('Reading Lamp')).toBeTruthy();
    expect(within(sheet).getByText(/all already there/i)).toBeTruthy();
    // Run is on the sheet too — the editor never had it.
    expect(within(sheet).getByRole('button', { name: /run again/i })).toBeTruthy();
  });

  it("lists an Apple Home scene's accessories in the home's accessory groups too", async () => {
    const onGroupToggle = vi.fn();
    renderSection([MOVIE], [lampOn], {
      accessoryWriters: { onToggle: vi.fn(), onWrite: vi.fn(), onGroupToggle },
      serviceGroups: [{ id: 'g-lamps', name: 'Lamps', accessoryIds: ['lamp'] }],
    });

    fireEvent.click(await sceneBody('S1'));
    const sheet = await screen.findByRole('dialog');
    const group = within(sheet).getByTestId('scene-member-group');
    // Closed until opened, its lamp under it once it is.
    const opener = within(group).getByRole('button', { name: 'Lamps, All on' });
    expect(within(group).queryByText('Reading Lamp')).toBeNull();
    fireEvent.click(opener);
    expect(within(group).getByText('Reading Lamp')).toBeTruthy();
    // The group's own Off | On switches the group.
    fireEvent.click(within(within(group).getByRole('group', { name: 'Lamps' })).getByRole('button', { name: 'Off' }));
    expect(onGroupToggle).toHaveBeenCalledWith('g-lamps', false);
  });

  it('leads on to the editor, one step further in', async () => {
    renderSection([MOVIE], [lampOn], layoutWriter());

    fireEvent.click(await screen.findByLabelText('Movie Night details'));
    const menu = await openSheetMenu('Movie Night');
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Edit' }));

    expect(await screen.findByLabelText('Scene name')).toBeTruthy();
  });

  it('says why a built-in scene cannot be edited, and still offers its icon and place', async () => {
    renderSection([MORNING], [lampOn], layoutWriter());

    fireEvent.click(await screen.findByLabelText('Good Morning details'));

    const sheet = await screen.findByRole('dialog');
    expect(within(await openSheetMenu('Good Morning')).getByRole('menuitem', { name: 'Icon and Place' })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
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
    // Edit is where hidden things come back. "Add a scene" stopped listing
    // them in #349, and the toast went on sending people there.
    expect(options.description).toMatch(/in Edit/);

    options.action.onClick();
    expect(onToggleSceneHidden).toHaveBeenLastCalledWith('S1', true);
  });

  it('says nothing when it is hidden in Edit, where it stays on screen with Unhide', async () => {
    const onToggleSceneHidden = vi.fn();
    renderSection([MOVIE], [lampOn], { onToggleSceneHidden }, [], { touchMode: false, editMode: true });

    fireEvent.click(await screen.findByRole('button', { name: 'Hide Movie Night' }));

    expect(onToggleSceneHidden).toHaveBeenCalledWith('S1', false);
    expect(toastPlain).not.toHaveBeenCalled();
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

  it('only makes scenes: Homecast\'s own are hidden and shown in Edit, not here', async () => {
    renderSection([], [lampOn]);
    fireEvent.click(await screen.findByRole('button', { name: /Add a scene/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText('Made by Homecast')).toBeNull();
    expect(within(dialog).queryByText('Hidden Apple Home scenes')).toBeNull();
    expect(within(dialog).getByText('New scene')).toBeTruthy();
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

describe('a Homecast scene\'s details', () => {
  it('open as the lock panel: how many are unlocked, and a slide that locks them', async () => {
    // Rob, 2026-12-04: a scene of one kind of accessory opens as that kind's
    // panel. Lock up is the lock's, working on every lock in it.
    const back = acc('back', 'lock', [['lock_current_state', 1], ['lock_target_state', 1]], 'Back Door');
    renderSection([], [frontDoor, back], layoutWriter());

    fireEvent.click(await screen.findByLabelText('Lock up details'));

    const sheet = await screen.findByRole('dialog');
    expect(sheet.querySelector('[data-scene-kind-panel="lock"]')).toBeTruthy();
    expect(sheet.querySelector('[data-panel-reading]')?.textContent).toBe('1 of 2 unlocked');
    expect(within(sheet).getByRole('button', { name: 'Lock 1' })).toBeTruthy();
    expect(within(sheet).getByText('In this scene · 2')).toBeTruthy();
    // No "in this scene" switch on any row: the rows' controls are the
    // accessories' own, and read-only here, where nothing can write to them.
    expect(within(sheet).queryByRole('switch')).toBeNull();
    // No line under the name.
    expect(within(sheet).queryByText(/Homecast scene|whole home/i)).toBeNull();
    // What it does is one tap away, not a paragraph on the sheet.
    expect(within(sheet).queryByText(/Locks every unlocked door/)).toBeNull();
    fireEvent.click(within(sheet).getByRole('button', { name: 'About Lock up' }));
    expect(await screen.findByText(/Locks every unlocked door/)).toBeTruthy();
  });

  it('say there is nothing to do, rather than greying out a control', async () => {
    const shut = acc('front', 'lock', [['lock_current_state', 1], ['lock_target_state', 1]], 'Front Door');
    renderSection([], [shut], layoutWriter());

    const tile = await screen.findByTestId('action-locks');
    expect(tile.querySelector('[data-scene-play]')).toBeNull();

    fireEvent.click(await screen.findByLabelText('Lock up details'));
    const sheet = await screen.findByRole('dialog');
    // The reading says it, and there is no slide to make.
    expect(sheet.querySelector('[data-panel-reading]')?.textContent).toBe('Locked');
    expect(within(sheet).queryByRole('button', { name: /^Lock/ })).toBeNull();
    expect(within(sheet).getByText('In this scene · 1')).toBeTruthy();
  });

  it('leave an accessory out from Edit Accessories, with a tick', async () => {
    const { onUpdateLayout, written } = layoutWriter();
    renderSection([], [frontDoor], { onUpdateLayout });

    fireEvent.click(await screen.findByLabelText('Lock up details'));
    // In ⋯, with the scene's other once-in-a-while things.
    fireEvent.click(within(await openSheetMenu('Lock up')).getByRole('menuitem', { name: 'Edit Accessories' }));
    expect(await screen.findByText('In this scene · 1 of 1')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include Front Door' }));

    await waitFor(() => expect(written[0]).toEqual({ actionExclusions: { locks: ['front'] } }));
    // And back to the scene.
    fireEvent.click(screen.getByRole('button', { name: 'Back to Lock up' }));
    expect(await screen.findByText('In this scene · 1')).toBeTruthy();
  });

  it('list a two-way scene once, under Off | On', async () => {
    const hall = acc('hall', 'lightbulb', [['power_state', false]], 'Hall Light');
    renderSection([], [lampOn, hall], { ...layoutWriter(), onToggleActionHidden: vi.fn() });

    fireEvent.contextMenu(await screen.findByTestId('action-lights'));
    fireEvent.click(screen.getByText('Show Details'));

    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText('In this scene · 2')).toBeTruthy();
    expect(within(sheet).getByRole('group', { name: 'Lights' })).toBeTruthy();
    // Which are in the scene is Edit Accessories' job, in ⋯, not a row's.
    expect(within(sheet).queryByLabelText(/^Include /)).toBeNull();
    expect(within(await openSheetMenu('All lights')).getByRole('menuitem', { name: 'Edit Accessories' })).toBeTruthy();
  });

  it('work each accessory from its own row', async () => {
    const hall = acc('hall', 'lightbulb', [['power_state', false]], 'Hall Light');
    const onToggle = vi.fn();
    const onWrite = vi.fn();
    renderSection([], [lampOn, hall, frontDoor], {
      ...layoutWriter(), onToggleActionHidden: vi.fn(), accessoryWriters: { onToggle, onWrite },
    });

    fireEvent.contextMenu(await screen.findByTestId('action-lights'));
    fireEvent.click(screen.getByText('Show Details'));
    let sheet = await screen.findByRole('dialog');
    // The light's own Off | On: off, so On is the press that changes it.
    fireEvent.click(within(within(sheet).getByRole('group', { name: 'Hall Light' })).getByRole('button', { name: 'On' }));
    expect(onToggle).toHaveBeenCalledWith('hall', 'power_state', false);
    fireEvent.keyDown(sheet, { key: 'Escape' });

    fireEvent.click(await screen.findByLabelText('Lock up details'));
    sheet = await screen.findByRole('dialog');
    // A lock gets the word for what a press does, not a switch.
    fireEvent.click(within(sheet).getByRole('button', { name: 'Lock Front Door' }));
    expect(onWrite).toHaveBeenCalledWith('front', 'lock_target_state', 1);
  });

  it("list a two-way scene's lights in the home's accessory groups, each group with its own Off | On", async () => {
    const hall = acc('hall', 'lightbulb', [['power_state', false]], 'Hall Light');
    const porch = acc('porch', 'lightbulb', [['power_state', true]], 'Porch Light');
    const onGroupToggle = vi.fn();
    renderSection([], [lampOn, hall, porch], {
      ...layoutWriter(), onToggleActionHidden: vi.fn(),
      accessoryWriters: { onToggle: vi.fn(), onWrite: vi.fn(), onGroupToggle },
      serviceGroups: [{ id: 'g-down', name: 'Downstairs', accessoryIds: ['hall', 'porch'] }],
    });

    fireEvent.contextMenu(await screen.findByTestId('action-lights'));
    fireEvent.click(screen.getByText('Show Details'));
    const sheet = await screen.findByRole('dialog');

    const group = within(sheet).getByTestId('scene-member-group');
    expect(within(group).getByText('Downstairs')).toBeTruthy();
    expect(within(group).getByText('1 of 2 on')).toBeTruthy();
    // Closed until opened: its lights are not listed yet.
    const opener = within(group).getByRole('button', { name: 'Downstairs, 1 of 2 on' });
    expect(opener.getAttribute('aria-expanded')).toBe('false');
    expect(within(group).queryByText('Hall Light')).toBeNull();
    fireEvent.click(opener);
    // Its lights are under it; the one no group holds is not.
    expect(within(group).getByText('Hall Light')).toBeTruthy();
    expect(within(group).getByText('Porch Light')).toBeTruthy();
    expect(within(group).queryByText('Reading Lamp')).toBeNull();
    expect(within(sheet).getByText('Reading Lamp')).toBeTruthy();

    // The group's own Off | On switches the group, in one go.
    fireEvent.click(within(within(group).getByRole('group', { name: 'Downstairs' })).getByRole('button', { name: 'On' }));
    expect(onGroupToggle).toHaveBeenCalledWith('g-down', true);
  });

  it('say how far each blind is closed when it is not all the way, and draw them where they are', async () => {
    // Most hardware counts 0 as open: 40 is 60% open, so 40% closed.
    const half = acc('half', 'window_covering', [['current_position', 40], ['target_position', 40]], 'Study Blind');
    const shut = acc('shut', 'window_covering', [['current_position', 100], ['target_position', 100]], 'Hall Blind');
    renderSection([], [half, shut], layoutWriter());

    fireEvent.click(await screen.findByLabelText('Blinds & shades details'));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByText('Living Room · 40% closed')).toBeTruthy();
    // The fully closed one says nothing about it: the reading does.
    expect(within(sheet).queryByText(/100% closed/)).toBeNull();
    expect(sheet.querySelector('[data-panel-reading]')?.textContent).toBe('1 of 2 closed');
    // …and names the one that is not, in its row's words.
    expect(within(sheet).getByText('Study Blind is 40% closed')).toBeTruthy();
    expect(within(sheet).getByRole('button', { name: 'Close 1 blind' })).toBeTruthy();
  });

  it('open the Lights scene as the light panel, working on every light in it', async () => {
    const hall = acc('hall', 'lightbulb', [['power_state', false]], 'Hall Light');
    const onWrite = vi.fn();
    renderSection([], [lampOn, hall], {
      ...layoutWriter(), onToggleActionHidden: vi.fn(), accessoryWriters: { onToggle: vi.fn(), onWrite },
    });
    fireEvent.contextMenu(await screen.findByTestId('action-lights'));
    fireEvent.click(screen.getByText('Show Details'));
    const sheet = await screen.findByRole('dialog');

    expect(sheet.querySelector('[data-scene-kind-panel="light"]')).toBeTruthy();
    expect(sheet.querySelector('[data-panel-reading]')?.textContent).toBe('1 of 2 on');
    // Some on: neither word is picked, as on the tile.
    const power = within(sheet).getByRole('group', { name: 'Lights' });
    expect(within(power).getByRole('button', { name: 'On' }).getAttribute('aria-pressed')).toBe('false');
    expect(within(power).getByRole('button', { name: 'Off' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('give an Apple Home scene of only lights the light panel, under Run', async () => {
    renderSection([MOVIE], [lampOn], { accessoryWriters: { onToggle: vi.fn(), onWrite: vi.fn() } });
    fireEvent.click(await screen.findByLabelText('Movie Night details'));
    const sheet = await screen.findByRole('dialog');
    // Run stays at the top: "Run again" here, since the lamp is already on.
    expect(within(sheet).getByText(/^Run/)).toBeTruthy();
    expect(sheet.querySelector('[data-scene-kind-panel="light"]')).toBeTruthy();
    expect(sheet.querySelector('[data-panel-reading]')?.textContent).toBe('On');
  });

  it('keep a scene that mixes kinds as its list', async () => {
    renderSection([], [lampOn, frontDoor], { ...layoutWriter(), onToggleActionHidden: vi.fn() });
    fireEvent.click(await screen.findByLabelText('Everything off details'));
    const sheet = await screen.findByRole('dialog');
    expect(sheet.querySelector('[data-scene-kind-panel]')).toBeNull();
  });

  it('keep Pin and Hide behind ⋯, off the sheet itself', async () => {
    renderSection([], [frontDoor], { ...layoutWriter(), onToggleActionHidden: vi.fn() });
    fireEvent.click(await screen.findByLabelText('Lock up details'));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).queryByRole('button', { name: /Hide Scene/ })).toBeNull();
    const menu = await openSheetMenu('Lock up');
    expect(within(menu).getByRole('menuitem', { name: 'Hide Scene' })).toBeTruthy();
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
