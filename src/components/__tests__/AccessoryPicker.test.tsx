// @vitest-environment jsdom
//
// Service groups carry no home, room or type of their own — only member ids.
// The picker's three filters were written against accessories, so a list made
// mostly of group rows (every grouped accessory is deduped away) ignored all
// three: Home needed a map callers didn't pass, Type was never applied, and
// Room sat disabled because the Home filter defaulted to "all".
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react';

vi.mock('@/lib/config', () => ({
  isCommunity: false,
  getCommunityMode: () => null,
  isRelayMode: () => false,
  isClientMode: () => false,
  isRelaySetupComplete: () => false,
  getRelayAddress: () => null,
  config: { isCommunity: false, apiBase: 'https://api.test', graphqlUrl: 'https://api.test/', wsUrl: 'wss://api.test/ws' },
}));

import { AccessoryPicker, ROW_HEIGHT_REM } from '../AccessoryPicker';
import { TEXT_SCALE_BASE_PX } from '@/lib/text-scale';
import type { HomeKitAccessory, HomeKitHome, HomeKitServiceGroup } from '@/lib/graphql/types';

const HOME_A = 'HOME-A';
const HOME_B = 'HOME-B';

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

function acc(id: string, name: string, roomId: string, roomName: string, serviceType: string, homeId = HOME_A): HomeKitAccessory {
  return {
    id, name, homeId, isReachable: true, roomId, roomName,
    category: serviceType === 'lightbulb' ? 'Lightbulb' : 'Sensor',
    services: [{ id: `SVC-${id}`, name, serviceType, characteristics: [] }],
  } as unknown as HomeKitAccessory;
}

const KITCHEN_LAMP = acc('ACC-1', 'Reading Lamp', 'ROOM-K', 'Kitchen', 'lightbulb');
const KITCHEN_SPOT = acc('ACC-2', 'Counter Spot', 'ROOM-K', 'Kitchen', 'lightbulb');
const HALL_SENSOR = acc('ACC-3', 'Hall Motion', 'ROOM-H', 'Hallway', 'motion_sensor');
const LOOSE_LAMP = acc('ACC-4', 'Porch Lamp', 'ROOM-H', 'Hallway', 'lightbulb');

const KITCHEN_LIGHTS: HomeKitServiceGroup = {
  id: 'GRP-1', name: 'Kitchen Lights',
  accessoryIds: [KITCHEN_LAMP.id, KITCHEN_SPOT.id], serviceIds: [],
};
const HALL_MIXED: HomeKitServiceGroup = {
  id: 'GRP-2', name: 'Hall Kit',
  accessoryIds: [HALL_SENSOR.id], serviceIds: [],
};

const HOMES: HomeKitHome[] = [
  { id: HOME_A, name: 'Main House' } as HomeKitHome,
  { id: HOME_B, name: 'Beach House' } as HomeKitHome,
];

beforeEach(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
  (window as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverStub;
  Object.defineProperty(HTMLElement.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ width: 400, height: 600, top: 0, left: 0, right: 400, bottom: 600, x: 0, y: 0, toJSON: () => ({}) }),
  });
  // Radix Select needs these; jsdom has neither.
  HTMLElement.prototype.hasPointerCapture = () => false;
  HTMLElement.prototype.releasePointerCapture = () => {};
  HTMLElement.prototype.scrollIntoView = () => {};
});
afterEach(() => cleanup());

function renderPicker(overrides: Partial<React.ComponentProps<typeof AccessoryPicker>> = {}) {
  return render(
    <AccessoryPicker
      accessories={[KITCHEN_LAMP, KITCHEN_SPOT, HALL_SENSOR, LOOSE_LAMP]}
      homes={HOMES}
      selectedIds={new Set()}
      onToggle={() => {}}
      serviceGroups={[KITCHEN_LIGHTS, HALL_MIXED]}
      selectedServiceGroupIds={new Set()}
      onToggleServiceGroup={() => {}}
      {...overrides}
    />,
  );
}

/** Open a Radix Select by its current label and choose an option. */
async function chooseFilter(currentLabel: string, option: string) {
  const trigger = screen.getByText(currentLabel).closest('button')!;
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
  const listbox = await screen.findByRole('listbox');
  fireEvent.click(within(listbox).getByRole('option', { name: option }));
}

describe('AccessoryPicker filters with service groups', () => {
  it('describes a group by the room and size of its members', async () => {
    renderPicker();

    const row = (await screen.findByText('Kitchen Lights')).closest('button')!;
    expect(row.textContent).toContain('Kitchen');
    expect(row.textContent).toContain('Group of 2');
  });

  it('filters groups by type, not just accessories', async () => {
    renderPicker();
    await screen.findByText('Kitchen Lights');

    await chooseFilter('All Types', 'Sensors');

    // The all-lights group goes; the sensor group and its room stay
    await waitFor(() => expect(screen.queryByText('Kitchen Lights')).toBeNull());
    expect(screen.getByText('Hall Kit')).toBeTruthy();
    // A loose light is filtered out too
    expect(screen.queryByText('Porch Lamp')).toBeNull();
  });

  it('filters groups by room', async () => {
    renderPicker();
    await screen.findByText('Kitchen Lights');

    await chooseFilter('All Rooms', 'Kitchen');

    await waitFor(() => expect(screen.queryByText('Hall Kit')).toBeNull());
    expect(screen.getByText('Kitchen Lights')).toBeTruthy();
  });

  it('filters groups by home when more than one home is represented', async () => {
    const beachLamp = acc('ACC-9', 'Beach Lamp', 'ROOM-B', 'Deck', 'lightbulb', HOME_B);
    const beachGroup: HomeKitServiceGroup = { id: 'GRP-3', name: 'Deck Lights', accessoryIds: [beachLamp.id], serviceIds: [] };
    renderPicker({
      accessories: [KITCHEN_LAMP, KITCHEN_SPOT, beachLamp],
      serviceGroups: [KITCHEN_LIGHTS, beachGroup],
    });
    await screen.findByText('Deck Lights');

    await chooseFilter('All Homes', 'Beach House');

    await waitFor(() => expect(screen.queryByText('Kitchen Lights')).toBeNull());
    expect(screen.getByText('Deck Lights')).toBeTruthy();
  });
});

describe('AccessoryPicker grouped members', () => {
  it('hides accessories that a group already stands for', async () => {
    renderPicker();

    await screen.findByText('Kitchen Lights');
    expect(screen.queryByText('Reading Lamp')).toBeNull();
  });

  it('lists them alongside their group when asked', async () => {
    renderPicker({ showGroupedAccessories: true });

    expect(await screen.findByText('Kitchen Lights')).toBeTruthy();
    expect(screen.getByText('Reading Lamp')).toBeTruthy();
    expect(screen.getByText('Counter Spot')).toBeTruthy();
  });

  it('filters those members by room like any other accessory', async () => {
    renderPicker({ showGroupedAccessories: true });
    await screen.findByText('Reading Lamp');

    await chooseFilter('All Rooms', 'Hallway');

    await waitFor(() => expect(screen.queryByText('Reading Lamp')).toBeNull());
    expect(screen.getByText('Hall Motion')).toBeTruthy();
  });
});

describe('AccessoryPicker home filter', () => {
  it('drops the home filter when the list only covers one home', async () => {
    // The automation editor passes every home the user owns alongside a single
    // home's accessories — the filter's only useful setting was the default.
    renderPicker();
    await screen.findByText('Kitchen Lights');

    expect(screen.queryByText('All Homes')).toBeNull();
    expect(screen.getByText('All Rooms')).toBeTruthy();
  });

  it('keeps the room filter usable without picking a home first', async () => {
    renderPicker();
    await screen.findByText('Kitchen Lights');

    const roomTrigger = screen.getByText('All Rooms').closest('button')!;
    expect(roomTrigger.hasAttribute('disabled')).toBe(false);
  });

  it('offers the home filter once the list spans homes', async () => {
    renderPicker({
      accessories: [KITCHEN_LAMP, acc('ACC-9', 'Beach Lamp', 'ROOM-B', 'Deck', 'lightbulb', HOME_B)],
      serviceGroups: [],
    });

    expect(await screen.findByText('All Homes')).toBeTruthy();
  });
});

describe('AccessoryPicker row geometry', () => {
  // parob/homecast-cloud#121: the list is virtualized, so a row taller than the
  // slot it is positioned into paints over the row below it. ROW_HEIGHT_REM is
  // the row's own box written out; these assertions are what keeps the two from
  // drifting apart again, by pinning the classes each term stands for. Change a
  // class here and the term in AccessoryPicker.tsx has to change with it.
  it('positions rows by the height the row actually draws', async () => {
    renderPicker();
    const row = (await screen.findByText('Kitchen Lights')).closest('button')!;

    // py-1.5 — the ROW_PADDING_Y_REM term, counted twice
    expect(row.className).toContain('py-1.5');
    // text-sm on the row — the title's line box, ROW_TITLE_LINE_REM
    expect(row.className).toContain('text-sm');

    const subtitle = row.querySelector('.text-xs');
    // text-xs on the subtitle — ROW_SUBTITLE_LINE_REM
    expect(subtitle).toBeTruthy();
    expect(subtitle!.textContent).toContain('Group of 2');

    expect(ROW_HEIGHT_REM).toBe(0.375 * 2 + 1.25 + 1);
  });

  it('gives every row a slot exactly as tall as the row', async () => {
    renderPicker();
    await screen.findByText('Kitchen Lights');

    const slots = document.querySelectorAll<HTMLElement>('div[style*="translateY"]');
    expect(slots.length).toBeGreaterThan(1);

    const expected = `${ROW_HEIGHT_REM * TEXT_SCALE_BASE_PX}px`;
    for (const slot of slots) {
      expect(slot.style.height).toBe(expected);
    }

    // ...and consecutive slots are spaced by exactly that, so none overlaps.
    const tops = [...slots]
      .map((s) => Number(/translateY\((-?[\d.]+)px\)/.exec(s.style.transform)?.[1]))
      .sort((a, b) => a - b);
    for (let i = 1; i < tops.length; i++) {
      expect(tops[i] - tops[i - 1]).toBe(ROW_HEIGHT_REM * TEXT_SCALE_BASE_PX);
    }
  });
});

describe('AccessoryPicker offering whole rooms (collections)', () => {
  const ROOMS = [
    { id: 'ROOM-K', name: 'Kitchen', homeId: HOME_A, homeName: 'Main House' },
    { id: 'ROOM-H', name: 'Hallway', homeId: HOME_A, homeName: 'Main House' },
  ];
  // One home, so rows say what they are without naming it.
  const oneHome = [KITCHEN_LAMP, KITCHEN_SPOT, HALL_SENSOR, LOOSE_LAMP];

  it('lists rooms first, each saying it follows what is in it, and accessories by kind and room', async () => {
    renderPicker({ accessories: oneHome, rooms: ROOMS, selectedRoomIds: new Set(), onToggleRoom: () => {} });
    const kitchen = (await screen.findAllByTestId('picker-room'))[0];
    expect(kitchen.textContent).toContain('Kitchen');
    expect(kitchen.textContent).toContain("Room · follows what's in it");
    const porch = screen.getByText('Porch Lamp').closest('button')!;
    expect(porch.textContent).toContain('Accessory · Hallway');
    // A room is checked by its id in any shape.
    cleanup();
    renderPicker({ accessories: oneHome, rooms: ROOMS, selectedRoomIds: new Set(['room-k']), onToggleRoom: () => {} });
    expect(await screen.findByText(/1 selected/)).toBeTruthy();
  });

  it('hands back the room that was tapped', async () => {
    const onToggleRoom = vi.fn();
    renderPicker({ accessories: oneHome, rooms: ROOMS, selectedRoomIds: new Set(), onToggleRoom });
    fireEvent.click((await screen.findAllByTestId('picker-room'))[1]);
    expect(onToggleRoom).toHaveBeenCalledWith(ROOMS[1]);
  });

  it('finds a room by name, and leaves rooms out while a type is chosen', async () => {
    renderPicker({ accessories: oneHome, rooms: ROOMS, selectedRoomIds: new Set(), onToggleRoom: () => {} });
    fireEvent.change(screen.getByPlaceholderText('Search rooms & accessories...'), { target: { value: 'Hallway' } });
    await waitFor(() => expect(screen.getAllByTestId('picker-room').map(r => r.textContent)).toEqual([expect.stringContaining('Hallway')]));
    fireEvent.change(screen.getByPlaceholderText('Search rooms & accessories...'), { target: { value: '' } });
    await chooseFilter('All Types', 'Lights');
    await waitFor(() => expect(screen.queryAllByTestId('picker-room')).toHaveLength(0));
  });

  it('offers no rooms where no room handler is given', async () => {
    renderPicker({ rooms: ROOMS });
    await screen.findByText('Kitchen Lights');
    expect(screen.queryAllByTestId('picker-room')).toHaveLength(0);
  });
});
