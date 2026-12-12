// @vitest-environment jsdom
//
// "Show in Apple Home" on each thing (choice A3), and adding the home met at
// the first switch (choice C2).
//
// What is pinned: the switch is absent wherever it is not offered; a real
// accessory's switch makes a tile of the reading it is mostly for, and off
// again keeps the tile; a virtual accessory is shown as itself; and switching
// one on in a home that is not in Apple Home yet says so there and then, with
// the thing already saved.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { HomeKitAccessory as ShownAccessory } from '@/lib/graphql/types';
import type { AppleHomeInfo, TileDefinition } from '@/lib/apple-home/types';
import type { HomeKitAccessory } from '@/native/homekit-bridge';

const HOME = 'D08CB174-0000-4000-8000-000000000001';

const store = vi.hoisted(() => ({
  tiles: [] as unknown[],
  accessories: [] as unknown[],
  saveTile: vi.fn(async (_tile: unknown) => null as string | null),
  setAccessoryShown: vi.fn(async (_accessory: unknown, _shown: boolean) => undefined),
  skipped: [] as boolean[],
}));
vi.mock('../useAppleHome', () => ({
  useAppleHomeThings: (_homeId: string | undefined, options: { skip?: boolean } = {}) => {
    store.skipped.push(!!options.skip);
    return { tiles: store.tiles, accessories: store.accessories, saveTile: store.saveTile, setAccessoryShown: store.setAccessoryShown, loaded: true };
  },
  canAddFromThisDevice: () => true,
  ANNOUNCE_SECONDS: 20,
}));
vi.mock('@/native/homekit-bridge', () => ({
  HomeKit: {
    appleHomeReadiness: vi.fn(async () => ({ hub: 'connected', wifi: true, here: [{ name: 'Living', model: 'AppleTV' }], matched: ['Living'] })),
    appleHomeStopAnnouncing: vi.fn(async () => undefined),
    appleHomeAnnounce: vi.fn(async () => ({ announcing: true })),
  },
}));
vi.mock('@/server/local-identity', () => ({ localIdentity: { toLive: (id: string) => id } }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));

import { useAppleHomeShow } from '@/contexts/AppleHomeShowContext';
import { useHomeTiles } from '@/contexts/HomeTilesContext';
import { tilesAsAccessories } from '@/lib/apple-home/tile-rooms';
import { AppleHomeShowProvider } from '../AppleHomeShowProvider';

const sensor = {
  id: 'AAAA', name: 'Wardrobe Sensor', roomName: 'Bedroom 2', category: 'sensor', isReachable: true,
  services: [{ id: 's', name: 'Sensor', serviceType: 'temperature_sensor', characteristics: [
    { id: 'c1', characteristicType: 'battery_level', value: 80, isReadable: true, isWritable: false },
    { id: 'c2', characteristicType: 'current_temperature', value: 19.4, isReadable: true, isWritable: false },
  ] }],
} as unknown as ShownAccessory;
const virtualSwitch = { id: 'v1', name: 'Test', isVirtual: true, isReachable: true, services: [] } as unknown as ShownAccessory;
const nameplate = { id: 'BBBB', name: 'Bridge', isReachable: true, services: [] } as unknown as ShownAccessory;

function info(over: Partial<AppleHomeInfo> = {}): AppleHomeInfo {
  return { available: true, state: 'connected', canManage: true, events: [], ...over };
}

function Probe({ accessory }: { accessory: ShownAccessory }) {
  const show = useAppleHomeShow();
  const state = show.stateOf(accessory);
  return (
    <button type="button" onClick={() => show.flip(accessory)}>
      {!show.offered ? 'not offered' : state === null ? 'no switch' : state.shown ? 'shown' : 'not shown'}
    </button>
  );
}

/** What a tile's card in a room reads: the home's tiles, and whether they can be changed. */
function TilesProbe() {
  const home = useHomeTiles();
  return <output data-testid="home-tiles">{`${home.tiles.length} tile(s), ${home.edit ? 'editable' : 'read only'}`}</output>;
}

function mount(accessory: ShownAccessory, given: Partial<AppleHomeInfo> = {}, canEdit = true) {
  return render(
    <AppleHomeShowProvider
      homeId={HOME} homeName="County Hall" info={info(given)} begin={async () => null}
      accessories={[sensor as unknown as HomeKitAccessory]} rooms={[]} canEdit={canEdit}
    >
      <Probe accessory={accessory} />
      <TilesProbe />
    </AppleHomeShowProvider>,
  );
}

beforeEach(() => {
  store.tiles = [];
  store.accessories = [];
  store.skipped = [];
  store.saveTile.mockClear();
  store.setAccessoryShown.mockClear();
  toasts.success.mockClear();
});
afterEach(cleanup);

describe('where the switch is offered', () => {
  it('is absent with no provider at all: a share link, a collection, Community', () => {
    render(<Probe accessory={sensor} />);
    expect(screen.getByRole('button').textContent).toBe('not offered');
  });

  it('is absent where Apple Home is not offered, and nothing is asked of the server', () => {
    mount(sensor, { available: false, state: 'unavailable', canManage: false });
    expect(screen.getByRole('button').textContent).toBe('not offered');
    expect(store.skipped.every(Boolean)).toBe(true);
  });

  it('is absent for someone who may look and not change', () => {
    mount(sensor, {}, false);
    expect(screen.getByRole('button').textContent).toBe('not offered');
    cleanup();
    mount(sensor, { canManage: false });
    expect(screen.getByRole('button').textContent).toBe('not offered');
  });

  it('is absent on an accessory with nothing to read', () => {
    mount(nameplate);
    expect(screen.getByRole('button').textContent).toBe('no switch');
  });
});

describe('a real accessory', () => {
  it('makes a tile of the reading it is mostly for, switched on', async () => {
    mount(sensor);
    expect(screen.getByRole('button').textContent).toBe('not shown');
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(store.saveTile).toHaveBeenCalledTimes(1));
    expect(store.saveTile.mock.calls[0][0]).toMatchObject({
      kind: 'parts', homeId: HOME, name: 'Bedroom 2', appleHome: true,
      parts: [{ type: 'reading', accessoryId: 'AAAA', characteristicType: 'current_temperature' }],
    });
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith('Saved for Apple Home'));
  });

  it('switched off again keeps its tile, for next time', async () => {
    const tile: TileDefinition = { id: 't1', name: 'Bedroom 2', homeId: HOME, kind: 'reading', accessoryId: 'aaaa', characteristicType: 'current_temperature', appleHome: true };
    store.tiles = [tile];
    mount(sensor);
    expect(screen.getByRole('button').textContent).toBe('shown');
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(store.saveTile).toHaveBeenCalledWith({ ...tile, appleHome: false }));
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith('Saved. Removing from Apple Home…'));
  });
});

describe('a virtual accessory', () => {
  it('is shown as itself, by its own switch', async () => {
    const definition = { id: 'v1', name: 'Test', homeId: HOME, type: 'input_boolean', appleHome: false };
    store.accessories = [definition];
    mount(virtualSwitch);
    expect(screen.getByRole('button').textContent).toBe('not shown');
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(store.setAccessoryShown).toHaveBeenCalledWith(definition, true));
    expect(store.saveTile).not.toHaveBeenCalled();
  });

  it('has no switch when Apple Home has nothing to show it as', () => {
    // A text or a timer is not in the list of things that can be shown.
    mount(virtualSwitch);
    expect(screen.getByRole('button').textContent).toBe('no switch');
  });
});

describe('the first switch in a home that is not in Apple Home yet', () => {
  it('saves the thing, then offers to add the home, there and then', async () => {
    mount(sensor, { state: 'not_added' });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'not shown' })); });
    await waitFor(() => expect(store.saveTile).toHaveBeenCalledTimes(1));
    const first = await screen.findByTestId('apple-home-first-show');
    expect(first.textContent).toContain('Add County Hall to Apple Home first');
    expect(screen.getByText('Bedroom 2 is saved either way, and appears once the home is added.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy();
    // The check has already been run by the time the button is offered.
    expect(await screen.findByRole('button', { name: 'Add to Apple Home' })).toBeTruthy();
    // It does not also say it is shown: it is not, yet.
    expect(toasts.success).not.toHaveBeenCalledWith('Saved for Apple Home');
  });

  it('is not offered again for a home that is already there', async () => {
    mount(sensor);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'not shown' })); });
    await waitFor(() => expect(store.saveTile).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('apple-home-first-show')).toBeNull();
  });
});

describe('a tile, standing in its room as a card', () => {
  const tile: TileDefinition = { id: 'tile-1', name: 'Kitchen', homeId: HOME, kind: 'parts', parts: [{ type: 'clock' }] };
  const card = (given: TileDefinition) => tilesAsAccessories([given], [], [], HOME)[0];

  it('has the tile\'s own switch, which changes that tile and makes no other', async () => {
    store.tiles = [tile];
    mount(card(tile));
    expect(screen.getByRole('button').textContent).toBe('not shown');
    await act(async () => { fireEvent.click(screen.getByRole('button')); });
    await waitFor(() => expect(store.saveTile).toHaveBeenCalledTimes(1));
    expect(store.saveTile).toHaveBeenCalledWith({ ...tile, appleHome: true });
  });

  it('reads the tile as it is now, not as it was when its card was laid out', async () => {
    // The card was made while the tile was not shown; the tile has been shown since.
    store.tiles = [{ ...tile, appleHome: true }];
    mount(card(tile));
    expect(screen.getByRole('button').textContent).toBe('shown');
    await act(async () => { fireEvent.click(screen.getByRole('button')); });
    await waitFor(() => expect(store.saveTile).toHaveBeenCalledWith({ ...tile, appleHome: false }));
  });

  it('is drawn for someone who may only look, with nothing to change it by', () => {
    store.tiles = [tile];
    mount(card(tile), {}, false);
    expect(screen.getByTestId('home-tiles').textContent).toBe('1 tile(s), read only');
    expect(store.skipped.some((skip) => !skip)).toBe(true);
    cleanup();
    mount(card(tile));
    expect(screen.getByTestId('home-tiles').textContent).toBe('1 tile(s), editable');
  });
});
