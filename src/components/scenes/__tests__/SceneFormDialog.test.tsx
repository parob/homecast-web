// @vitest-environment jsdom
//
// Scene editing used to be a flat "select accessory / select characteristic /
// set value" triple per action: no search, no rooms, raw characteristic names,
// and a fresh three-step trip through the form for every device. It now
// borrows the automations flow — a searchable multi-select picker, then one
// card per device with named properties and values.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';

vi.mock('@/lib/config', () => ({
  isCommunity: false,
  getCommunityMode: () => null,
  isRelayMode: () => false,
  isClientMode: () => false,
  isRelaySetupComplete: () => false,
  getRelayAddress: () => null,
  config: { isCommunity: false, apiBase: 'https://api.test', graphqlUrl: 'https://api.test/', wsUrl: 'wss://api.test/ws' },
}));

import { SceneFormDialog } from '../SceneFormDialog';
import { GET_ACCESSORIES, GET_HOMES } from '@/lib/graphql/queries';
import { UPDATE_SCENE } from '@/lib/graphql/mutations';
import type { HomeKitScene } from '@/lib/graphql/types';

const HOME_ID = 'HOME-1111';

// The picker list is virtualized: it renders nothing until something reports a
// viewport size, and jsdom measures every element as 0×0. Report a real size.
class ResizeObserverStub {
  constructor(private cb: ResizeObserverCallback) {}
  observe(el: Element) {
    queueMicrotask(() => this.cb(
      [{ target: el, contentRect: { width: 400, height: 600 }, borderBoxSize: [{ inlineSize: 400, blockSize: 600 }] } as unknown as ResizeObserverEntry],
      this as unknown as ResizeObserver,
    ));
  }
  unobserve() {}
  disconnect() {}
}

const LAMP = {
  __typename: 'HomeKitAccessory',
  id: 'ACC-LAMP', name: 'Reading Lamp', homeId: HOME_ID, category: 'Lightbulb',
  isReachable: true, roomId: 'ROOM-1', roomName: 'Living Room',
  services: [{
    __typename: 'HomeKitService',
    id: 'SVC-LAMP', name: 'Lamp', serviceType: 'lightbulb',
    characteristics: [
      { __typename: 'HomeKitCharacteristic', id: 'CH-1', characteristicType: 'power_state', value: false, isReadable: true, isWritable: true, validValues: null, minValue: null, maxValue: null, stepValue: null },
      { __typename: 'HomeKitCharacteristic', id: 'CH-2', characteristicType: 'brightness', value: 40, isReadable: true, isWritable: true, validValues: null, minValue: 0, maxValue: 100, stepValue: 1 },
      { __typename: 'HomeKitCharacteristic', id: 'CH-3', characteristicType: 'serial_number', value: 'X1', isReadable: true, isWritable: false, validValues: null, minValue: null, maxValue: null, stepValue: null },
    ],
  }],
};

const LOCK = {
  __typename: 'HomeKitAccessory',
  id: 'ACC-LOCK', name: 'Front Door', homeId: HOME_ID, category: 'Lock',
  isReachable: true, roomId: 'ROOM-2', roomName: 'Hallway',
  services: [{
    __typename: 'HomeKitService',
    id: 'SVC-LOCK', name: 'Lock', serviceType: 'lock',
    characteristics: [
      { __typename: 'HomeKitCharacteristic', id: 'CH-4', characteristicType: 'lock_target_state', value: 0, isReadable: true, isWritable: true, validValues: [0, 1], minValue: 0, maxValue: 1, stepValue: 1 },
    ],
  }],
};

/**
 * `isAdmin` is the relay's HomeKit edit access in this home. Built as one
 * literal so the mock array keeps the shape MockedProvider's prop accepts —
 * assembling it from parts produces a union that doesn't type-check.
 */
const makeMocks = (isAdmin: boolean | null = true) => [
  {
    request: { query: GET_ACCESSORIES, variables: { homeId: HOME_ID } },
    result: { data: { accessories: [LAMP, LOCK] } },
    maxUsageCount: 5,
  },
  {
    request: { query: GET_HOMES },
    result: { data: { homes: [{ __typename: 'HomeKitHome', id: HOME_ID, name: 'Test Home', isPrimary: true, roomCount: 2, accessoryCount: 2, role: 'owner', isAdmin }] } },
    maxUsageCount: 5,
  },
];

const mocks = makeMocks();

function scene(actions: unknown[]): HomeKitScene {
  return {
    id: 'SCENE-1', name: 'Movie Night', actionCount: actions.length,
    actions: JSON.stringify(actions),
  } as unknown as HomeKitScene;
}

function renderDialog(existing?: HomeKitScene) {
  return render(
    <MockedProvider mocks={mocks} addTypename={false}>
      <SceneFormDialog open onOpenChange={() => {}} homeId={HOME_ID} scene={existing ?? null} />
    </MockedProvider>,
  );
}

beforeEach(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
  (window as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ width: 400, height: 600, top: 0, left: 0, right: 400, bottom: 600, x: 0, y: 0, toJSON: () => ({}) }),
  });
});
afterEach(() => cleanup());

describe('SceneFormDialog action editor', () => {
  it('groups a scene\'s actions under the device they belong to', async () => {
    renderDialog(scene([
      { accessoryId: 'ACC-LAMP', characteristicType: 'power_state', targetValue: true },
      { accessoryId: 'ACC-LAMP', characteristicType: 'brightness', targetValue: 30 },
      { accessoryId: 'ACC-LOCK', characteristicType: 'lock_target_state', targetValue: 1 },
    ]));

    // One card per device, not one row per action
    expect(await screen.findByText('Reading Lamp')).toBeTruthy();
    expect(screen.getByText('Front Door')).toBeTruthy();
    expect(screen.getAllByText('Reading Lamp')).toHaveLength(1);
  });

  it('names properties instead of showing raw characteristic types', async () => {
    renderDialog(scene([{ accessoryId: 'ACC-LAMP', characteristicType: 'brightness', targetValue: 30 }]));

    await screen.findByText('Reading Lamp');
    expect(screen.queryByText('brightness')).toBeNull();
    expect(screen.getByRole('combobox').textContent).toContain('Brightness');
  });

  it('renders a slider with the unit for a ranged property', async () => {
    renderDialog(scene([{ accessoryId: 'ACC-LAMP', characteristicType: 'brightness', targetValue: 30 }]));

    await screen.findByText('Reading Lamp');
    expect(screen.getByText('30%')).toBeTruthy();
    expect(screen.getByRole('slider')).toBeTruthy();
  });

  it('offers a lock its own words rather than an on/off toggle', async () => {
    renderDialog(scene([{ accessoryId: 'ACC-LOCK', characteristicType: 'lock_target_state', targetValue: 1 }]));

    await screen.findByText('Front Door');
    expect(screen.getByRole('button', { name: 'Locked' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Unlocked' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'On' })).toBeNull();
  });

  it('toggles a boolean property between On and Off', async () => {
    renderDialog(scene([{ accessoryId: 'ACC-LAMP', characteristicType: 'power_state', targetValue: true }]));

    await screen.findByText('Reading Lamp');
    const off = screen.getByRole('button', { name: 'Off' });
    fireEvent.click(off);

    // The selected pill is the filled (default) variant
    await waitFor(() => expect(off.className).toContain('bg-primary'));
  });

  it('opens the searchable device picker from "Add accessories"', async () => {
    renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: /add accessories/i }));

    expect(await screen.findByPlaceholderText(/search accessories/i)).toBeTruthy();
  });

  it('hides the home filter when the scene\'s home is the only one', async () => {
    renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: /add accessories/i }));
    await screen.findByPlaceholderText(/search accessories/i);

    const filters = screen.getAllByRole('combobox').map(el => el.textContent);
    expect(filters.some(t => t?.includes('Home'))).toBe(false);
    expect(filters.some(t => t?.includes('Rooms'))).toBe(true);
  });

  it('adds a picked device pre-set to a sensible action', async () => {
    renderDialog();

    fireEvent.click(await screen.findByRole('button', { name: /add accessories/i }));
    fireEvent.click(await screen.findByRole('button', { name: /reading lamp/i }));
    fireEvent.click(screen.getByRole('button', { name: /done/i }));

    // Power is the headline property, and devices join a scene switched on
    await waitFor(() => expect(screen.getByTestId('characteristic-select').textContent).toContain('Power State'));
    expect(screen.getByRole('button', { name: 'On' }).className).toContain('bg-primary');
  });

  it('keeps a device out of the list once its actions are removed', async () => {
    renderDialog(scene([
      { accessoryId: 'ACC-LAMP', characteristicType: 'power_state', targetValue: true },
      { accessoryId: 'ACC-LOCK', characteristicType: 'lock_target_state', targetValue: 1 },
    ]));

    await screen.findByText('Front Door');
    fireEvent.click(screen.getByRole('button', { name: /remove front door/i }));

    await waitFor(() => expect(screen.queryByText('Front Door')).toBeNull());
    expect(screen.getByText('Reading Lamp')).toBeTruthy();
  });

  it('shows a read-only summary for a built-in scene', async () => {
    const builtIn = {
      id: 'SCENE-BI', name: 'Good Night', actionCount: 1, actionSetType: 'HMActionSetTypeSleep',
      actions: JSON.stringify([{ accessoryId: 'ACC-LAMP', characteristicType: 'brightness', targetValue: 10 }]),
    } as unknown as HomeKitScene;
    renderDialog(builtIn);

    await screen.findByText('Reading Lamp');
    expect(screen.getByText('Brightness')).toBeTruthy();
    expect(screen.getByText('10%')).toBeTruthy();
    expect(screen.queryByRole('slider')).toBeNull();
    expect(screen.queryByRole('button', { name: /add accessories/i })).toBeNull();
  });
});

// A scene used to be fully editable right up to the Create button, which then
// failed with HomeKit's "Insufficient privileges" — every device and value the
// user had set was lost. View-only is now a third read-only reason, alongside
// built-in and automation-owned.
describe('SceneFormDialog when the relay is view-only', () => {
  // No addTypename here: it isn't a prop on this Apollo version (the mocks
  // already carry __typename), and passing it is a type error.
  function renderWithAccess(isAdmin: boolean | null, existing?: HomeKitScene) {
    return render(
      <MockedProvider mocks={makeMocks(isAdmin)}>
        <SceneFormDialog open onOpenChange={() => {}} homeId={HOME_ID} scene={existing ?? null} onDelete={() => {}} />
      </MockedProvider>,
    );
  }

  const oneAction = () => scene([{ accessoryId: 'ACC-LAMP', characteristicType: 'brightness', targetValue: 30 }]);

  it('drops Save and Delete, and says why', async () => {
    renderWithAccess(false, oneAction());

    // The homes query settles after the accessories one, so wait on the notice
    // itself rather than on the device list.
    expect(await screen.findByText(/can view this home but not change it/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('button', { name: /delete/i })).toBeNull();
    // Cancel becomes Close. getAll: Radix's DialogContent renders its own
    // sr-only "Close" button too.
    expect(screen.getAllByRole('button', { name: 'Close' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    // The fix path, not just the diagnosis. The relay kind rides a separate WS
    // payload that isn't mocked here, so this pins the agnostic fallback —
    // naming either concrete kind on unknown data would mislead half of users.
    expect(screen.getByText(/Add & Edit Accessories/)).toBeTruthy();
    expect(screen.getByText(/the relay user/)).toBeTruthy();
  });

  /**
   * Asserting "Save is present" alone would also pass if the homes query had
   * simply never resolved, which is the same state a broken check produces.
   * Let the query settle first so absence of the notice means something.
   */
  async function expectStaysEditable() {
    await screen.findByText('Reading Lamp');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy());
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.queryByText(/can view this home but not change it/i)).toBeNull();
  }

  it('keeps the scene editable when the relay has full access', async () => {
    renderWithAccess(true, oneAction());
    await expectStaysEditable();
  });

  // Relays older than 1.1.2 never reported isAdmin. Unknown is not restricted —
  // warning there would put a permission notice in front of users who have none.
  it('stays editable when the relay does not report access at all', async () => {
    renderWithAccess(null, oneAction());
    await expectStaysEditable();
  });
});

// A scene's actions and the accessory list are two different relay responses,
// and they have not always agreed on which id space they speak: the cloud
// server presented accessories as stable hc_ids while copying the scene's
// action ids through untouched. Every row of an automation-owned scene then
// read "Unknown device" with a raw characteristic value, because nothing
// matched. The relay sends the device's name alongside each action — use it
// rather than showing the user nothing.
describe('SceneFormDialog when an action names a device that is not in the list', () => {
  const automationScene = () => ({
    id: 'SCENE-AUTO', name: 'Aircon Off Every 2 Hours 9am to 9pm',
    automationName: 'Aircon Off Every 2 Hours 9am to 9pm', actionCount: 1,
    actions: JSON.stringify([{
      accessoryId: 'ACC-NOT-IN-LIST',
      accessoryName: 'Bedroom 5 Aircon',
      characteristicType: 'active',
      targetValue: 0,
    }]),
  }) as unknown as HomeKitScene;

  it('falls back to the name the relay sent with the action', async () => {
    renderDialog(automationScene());

    expect(await screen.findByText('Bedroom 5 Aircon')).toBeTruthy();
    expect(screen.queryByText('Unknown device')).toBeNull();
  });

  it('still reads a boolean characteristic as On/Off, not as a raw number', async () => {
    renderDialog(automationScene());

    await screen.findByText('Bedroom 5 Aircon');
    expect(screen.getByText('Power State')).toBeTruthy();
    expect(screen.getByText('Off')).toBeTruthy();
    expect(screen.queryByText('0')).toBeNull();
  });

  // Case is the other way the two can disagree: hc_ids are presented uppercase
  // while plenty of stored references are lowercase, and UUIDs are
  // case-insensitive. The automations dialog has always matched loosely.
  it('matches the accessory regardless of id case', async () => {
    renderDialog(scene([{ accessoryId: 'acc-lamp', characteristicType: 'brightness', targetValue: 30 }]));

    expect(await screen.findByText('Reading Lamp')).toBeTruthy();
  });
});


describe('SceneFormDialog: how a scene looks and where it shows', () => {
  const ROOMS = [{ id: 'ROOM-1', name: 'Living Room' }, { id: 'ROOM-2', name: 'Hallway' }];
  const movie = () => scene([{ accessoryId: 'ACC-LAMP', characteristicType: 'brightness', targetValue: '100' }]);

  function renderWith(props: Partial<React.ComponentProps<typeof SceneFormDialog>>, extraMocks: unknown[] = []) {
    return render(
      <MockedProvider mocks={[...mocks, ...extraMocks] as never}>
        <SceneFormDialog open onOpenChange={() => {}} homeId={HOME_ID} rooms={ROOMS} {...props} />
      </MockedProvider>,
    );
  }

  const updateMock = {
    request: { query: UPDATE_SCENE, variables: () => true },
    result: { data: { updateScene: { id: 'SCENE-1', name: 'Movie Night', actionCount: 1 } } },
  };

  it('offers neither where the layout cannot be written', async () => {
    renderWith({ scene: movie() });
    await screen.findByText('Reading Lamp');
    expect(screen.queryByLabelText('Change icon and colour')).toBeNull();
    expect(screen.queryByLabelText('Scene location')).toBeNull();
  });

  it('says where Automatic lands, from what the scene sets', async () => {
    renderWith({ scene: movie(), onSaveAppearance: vi.fn() });
    await screen.findByText('Reading Lamp');
    // One room's accessories: Automatic means that room.
    expect(screen.getByLabelText('Scene location').textContent).toContain('Automatic · Living Room');
  });

  it('saves a picked icon with the scene, in one go', async () => {
    const onSaveAppearance = vi.fn();
    renderWith({ scene: movie(), onSaveAppearance }, [updateMock]);
    await screen.findByText('Reading Lamp');

    fireEvent.click(screen.getByLabelText('Change icon and colour'));
    fireEvent.click(screen.getByRole('radio', { name: 'Moon' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onSaveAppearance).toHaveBeenCalledTimes(1));
    const [sceneId, appearance] = onSaveAppearance.mock.calls[0];
    expect(sceneId).toBe('SCENE-1');
    // The default for a scene of only lights is the bulb, in yellow: the icon
    // was changed and the colour was not.
    expect(appearance).toEqual({
      style: { icon: 'moon', color: 'yellow' },
      fallback: { icon: 'lightbulb', color: 'yellow' },
      place: 'automatic',
    });
  });

  it('stores no style when none was picked, so the default can keep following the scene', async () => {
    const onSaveAppearance = vi.fn();
    renderWith({ scene: movie(), onSaveAppearance }, [updateMock]);
    await screen.findByText('Reading Lamp');

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onSaveAppearance).toHaveBeenCalledTimes(1));
    expect(onSaveAppearance.mock.calls[0][1].style).toBeUndefined();
  });

  it('lets a scene Apple Home owns keep its own icon, and saves only that', async () => {
    const onSaveAppearance = vi.fn();
    const builtIn = { ...movie(), actionSetType: 'HMActionSetTypeSleep' } as HomeKitScene;
    renderWith({ scene: builtIn, onSaveAppearance });
    await screen.findByText('Reading Lamp');

    expect(screen.getByText(/Its icon and where it shows are yours to set here/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Change icon and colour'));
    fireEvent.click(screen.getByRole('radio', { name: 'Sun' }));
    // No mutation is mocked: nothing about the scene itself is sent.
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(onSaveAppearance).toHaveBeenCalledWith('SCENE-1', expect.objectContaining({
      style: { icon: 'sun', color: 'indigo' },
    }));
  });
});

describe('SceneFormDialog: setting a scene from the room as it is', () => {
  const movie = () => scene([{ accessoryId: 'ACC-LAMP', characteristicType: 'brightness', targetValue: '100' }]);

  it('resets every value to what the accessory is doing now', async () => {
    renderDialog(movie());
    await screen.findByText('Reading Lamp');
    expect(screen.getByText('100%')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Use what is on now' }));

    // The lamp is at 40.
    expect(await screen.findByText('40%')).toBeTruthy();
    expect(screen.queryByText('100%')).toBeNull();
  });

  it('starts a new scene from the actions it is handed', async () => {
    render(
      <MockedProvider mocks={mocks as never}>
        <SceneFormDialog
          open onOpenChange={() => {}} homeId={HOME_ID}
          initialActions={[{ accessoryId: 'ACC-LAMP', characteristicType: 'brightness', targetValue: 25 }]}
        />
      </MockedProvider>,
    );
    expect(await screen.findByText('Reading Lamp')).toBeTruthy();
    expect(screen.getByText('25%')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create' })).toBeTruthy();
  });

  it('groups accessories under the room each is in', async () => {
    renderDialog(scene([
      { accessoryId: 'ACC-LAMP', characteristicType: 'brightness', targetValue: '100' },
      { accessoryId: 'ACC-LOCK', characteristicType: 'lock_target_state', targetValue: '1' },
    ]));
    await screen.findByText('Reading Lamp');
    expect(screen.getByText('Living Room')).toBeTruthy();
    expect(screen.getByText('Hallway')).toBeTruthy();
  });
});

describe('SceneFormDialog: Test', () => {
  it('runs the actions as they stand, without saving', async () => {
    const onTest = vi.fn().mockResolvedValue(undefined);
    render(
      <MockedProvider mocks={mocks as never}>
        <SceneFormDialog
          open onOpenChange={() => {}} homeId={HOME_ID} onTest={onTest}
          scene={scene([{ accessoryId: 'ACC-LAMP', characteristicType: 'brightness', targetValue: '100' }])}
        />
      </MockedProvider>,
    );
    await screen.findByText('Reading Lamp');

    fireEvent.click(screen.getByRole('button', { name: 'Test' }));

    await waitFor(() => expect(onTest).toHaveBeenCalledTimes(1));
    expect(onTest.mock.calls[0][0]).toBe('Movie Night');
    expect(onTest.mock.calls[0][1]).toEqual([
      expect.objectContaining({ accessoryId: 'ACC-LAMP', characteristicType: 'brightness', targetValue: 100 }),
    ]);
  });

  it('is not offered where there is nothing to run it with', async () => {
    renderDialog(scene([{ accessoryId: 'ACC-LAMP', characteristicType: 'brightness', targetValue: '100' }]));
    await screen.findByText('Reading Lamp');
    expect(screen.queryByRole('button', { name: 'Test' })).toBeNull();
  });
});
