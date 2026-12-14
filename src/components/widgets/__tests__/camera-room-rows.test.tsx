// @vitest-environment jsdom
//
// Under a camera's picture, the room reads as the dashboard does: a group is
// one row with its own Off | On, not each light in it (Rob, 2026-12-06:
// "they're all individual lights rather than the accessory group for the
// lights").
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import { AppleHomeShowContextProvider } from '@/contexts/AppleHomeShowContext';
import { HomeTilesContextProvider } from '@/contexts/HomeTilesContext';
import { TileWidget } from '../TileWidget';
import { tilesAsAccessories } from '@/lib/apple-home/tile-rooms';
import { CameraRoomRows } from '../CameraRoomRows';
import { HomeAccessoriesProvider, type HomeAccessories } from '@/contexts/HomeAccessoriesContext';
import type { HomeKitAccessory, HomeKitServiceGroup } from '@/lib/graphql/types';

window.matchMedia ??= ((media: string) => ({
  media, matches: false, addEventListener() {}, removeEventListener() {},
  addListener() {}, removeListener() {},
})) as unknown as typeof window.matchMedia;

const char = (type: string, value: unknown) => ({ id: type, characteristicType: type, value, isReadable: true, isWritable: true });

function bulb(id: string, name: string, on: boolean, room = 'Garden', homeId = 'home-1'): HomeKitAccessory {
  return {
    id, name, homeId, roomName: room, isReachable: true, category: 'Lightbulb',
    services: [{ id: `${id}:s`, name, serviceType: 'lightbulb', characteristics: [char('power_state', on), char('brightness', 70)] }],
  } as unknown as HomeKitAccessory;
}

function blind(id: string, name: string, position: number): HomeKitAccessory {
  return {
    id, name, homeId: 'home-1', roomName: 'Garden', isReachable: true, category: 'WindowCovering',
    services: [{ id: `${id}:s`, name, serviceType: 'window_covering', characteristics: [char('current_position', position), char('target_position', position)] }],
  } as unknown as HomeKitAccessory;
}

const camera = {
  id: 'cam', name: 'Garden Camera', homeId: 'home-1', roomName: 'Garden', isReachable: true,
  services: [], camera: { snapshot: true, stream: true },
} as unknown as HomeKitAccessory;

const group = (id: string, name: string, accessoryIds: string[], homeId = 'home-1'): HomeKitServiceGroup =>
  ({ id, name, homeId, serviceIds: [], accessoryIds });

function renderRows(value: Partial<HomeAccessories>, writers = { onToggle: vi.fn(), onSlider: vi.fn() }, disabled = false) {
  render(
    <HomeAccessoriesProvider value={{ accessories: [], groups: [], ...value }}>
      <CameraRoomRows getEffectiveValue={(_id, _type, value) => value} disabled={disabled} camera={camera} onToggle={writers.onToggle} onSlider={writers.onSlider} />
    </HomeAccessoriesProvider>,
  );
  return writers;
}

describe('the rows under a camera', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('gives off devices and groups a visible surface over the dark room panel', () => {
    renderRows({
      accessories: [camera, bulb('a', 'Porch', false), bulb('b', 'Wall', false), bulb('c', 'Deck', false)],
      groups: [group('g', 'Garden Lights', ['b', 'c'])],
    });
    const glasses = document.querySelectorAll<HTMLElement>('[data-camera-room-row] .backdrop-blur-xl');
    expect(glasses).toHaveLength(2);
    for (const glass of glasses) expect(glass.style.backgroundColor).toBe('rgba(255, 255, 255, 0.14)');
  });

  it('show a group as one row, in place of its lights', () => {
    renderRows({
      accessories: [camera, bulb('path', 'Path Light', true), bulb('wall', 'Wall Light', false), bulb('pond', 'Pond Light', false)],
      groups: [group('g-garden', 'Garden Lights', ['path', 'wall'])],
      onGroupToggle: vi.fn(),
    });
    // One row for the group, named as its tile is in this room; the loose light after it.
    expect(document.querySelectorAll('[data-camera-room] [data-tile-reading]')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Lights, 1 of 2 on' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Pond Light' })).toBeTruthy();
    // Its members are inside it, not beside it.
    expect(screen.queryByRole('group', { name: 'Path Light' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Wall Light' })).toBeNull();
  });

  it('switch the whole group in one request, as its tile does', () => {
    const onGroupToggle = vi.fn();
    const { onToggle } = renderRows({
      accessories: [camera, bulb('path', 'Path Light', false), bulb('wall', 'Wall Light', false)],
      groups: [group('g-garden', 'Garden Lights', ['path', 'wall'])],
      onGroupToggle,
    });
    fireEvent.click(within(screen.getByRole('group', { name: 'Lights' })).getByRole('button', { name: 'On' }));
    expect(onGroupToggle).toHaveBeenCalledWith('g-garden', true, 'home-1');
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('count and switch the group’s members in other rooms too, as its tile does', () => {
    renderRows({
      accessories: [camera, bulb('path', 'Path Light', true), bulb('hall', 'Hall Light', true, 'Hall'), bulb('desk', 'Desk Light', false, 'Study')],
      groups: [group('g-all', 'All Lights', ['path', 'hall', 'desk'])],
      onGroupToggle: vi.fn(),
    });
    expect(screen.getByRole('button', { name: 'All Lights, 2 of 3 on' })).toBeTruthy();
  });

  it('open to the members in this room, each with its own control', () => {
    const { onToggle } = renderRows({
      accessories: [camera, bulb('path', 'Path Light', true), bulb('hall', 'Hall Light', true, 'Hall')],
      groups: [group('g-all', 'All Lights', ['path', 'hall'])],
      onGroupToggle: vi.fn(),
    });
    const opener = screen.getByRole('button', { name: /^All Lights/ });
    expect(opener.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(opener);
    expect(opener.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelectorAll('[data-camera-room] [data-tile-reading]')).toHaveLength(2);
    // The light in this room, alone; not the one in the hall.
    fireEvent.click(within(screen.getByRole('group', { name: 'Path Light' })).getByRole('button', { name: 'Off' }));
    expect(onToggle).toHaveBeenCalledWith('path', 'power_state', true);
    expect(screen.queryByRole('group', { name: 'Hall Light' })).toBeNull();
  });

  it('close a group of blinds each in its own direction', () => {
    const { onSlider } = renderRows({
      accessories: [camera, blind('b1', 'Left Blind', 100), blind('b2', 'Right Blind', 0)],
      groups: [group('g-blinds', 'Garden Blinds', ['b1', 'b2'])],
    });
    expect(screen.getByRole('button', { name: 'Blinds, 1 of 2 closed' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close Blinds' }));
    // Most hardware counts 0 as open: the left one is closed already, so only the right is sent.
    expect(onSlider).toHaveBeenCalledTimes(1);
    expect(onSlider.mock.calls[0][0]).toBe('b2');
  });

  it('count a group once against the limit of four rows', () => {
    const lights = ['a', 'b', 'c', 'd', 'e'].map(id => bulb(id, `Light ${id}`, false));
    renderRows({
      accessories: [camera, ...lights, bulb('lone', 'Lone Light', true)],
      groups: [group('g', 'Garden Lights', lights.map(l => l.id))],
      onGroupToggle: vi.fn(),
    });
    expect(screen.getByRole('button', { name: 'Lights, Off' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Lone Light' })).toBeTruthy();
  });

  it('preserves the numeric door lock command on the compact tile', () => {
    const lock = { ...bulb('door', 'Door', false), category: 'DoorLock', services: [
      { id: 'lock', name: 'Door', serviceType: 'lock', characteristics: [
        char('lock_current_state', 0), char('lock_target_state', 0),
      ] },
    ] } as unknown as HomeKitAccessory;
    const { onToggle, onSlider } = renderRows({ accessories: [camera, lock] });
    fireEvent.click(screen.getByRole('button', { name: 'Lock Door' }));
    expect(onSlider).toHaveBeenCalledWith('door', 'lock_target_state', 1);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, undefined, false],
    [undefined, 'show', true],
    ['clock', 'auto', true],
    ['clock', 'hide', false],
  ] as const)('handles a program caption for preset %s and preference %s', (readyMade, caption, visible) => {
    const [tile] = tilesAsAccessories([{
      id: 'custom', name: 'Study time', homeId: 'home-1', kind: 'program',
      program: { source: 'export function draw() {}', readyMade }, appearance: { caption },
    }], [], [], 'home-1');
    render(<TileWidget accessory={tile} onToggle={vi.fn()} onSlider={vi.fn()} getEffectiveValue={(_id, _type, value) => value} />);
    const card = document.querySelector<HTMLElement>('[data-tile-card-picture]')!;
    expect(!!within(card).queryByText('Study time')).toBe(visible);
    if (!visible) expect((card.firstElementChild as HTMLElement).style.bottom).toBe('0px');
  });

  it('keeps publication in Edit Tile and out of the expanded menu', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const def = { id: 'tile', name: 'Clock', kind: 'parts' as const, parts: [], homeId: 'home-1' };
    const [tile] = tilesAsAccessories([def], [], [], 'home-1');
    const edit = vi.fn();
    render(
      <AppleHomeShowContextProvider value={{ offered: true, stateOf: () => ({ shown: true }), flip: vi.fn() }}>
        <HomeTilesContextProvider value={{ tiles: [def], accessories: [], edit }}>
          <TileWidget accessory={tile} expanded onExpandToggle={vi.fn()} onToggle={vi.fn()}
            onSlider={vi.fn()} getEffectiveValue={(_id, _type, value) => value} />
        </HomeTilesContextProvider>
      </AppleHomeShowContextProvider>,
    );
    fireEvent.pointerDown(screen.getByRole('button', { name: 'More for Clock' }), { button: 0, ctrlKey: false });
    const menu = within(await screen.findByRole('menu'));
    expect(menu.queryByText(/Apple Home/)).toBeNull();
    fireEvent.click(menu.getByRole('menuitem', { name: 'Edit Tile' }));
    expect(edit).toHaveBeenCalledWith(def);
  });

  it('shows compact controls under an open Homecast tile and keeps the picture open on a write', () => {
    // The browser test checks the drawing. jsdom has no canvas renderer.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const [tile] = tilesAsAccessories(
      [{ id: 'tile', name: 'Weather', homeId: 'home-1', roomId: 'garden', kind: 'parts', parts: [] }],
      [], [{ id: 'garden', name: 'Garden' }], 'home-1',
    );
    const onToggle = vi.fn();
    const onExpandToggle = vi.fn();
    render(
      <HomeAccessoriesProvider value={{ accessories: [bulb('a', 'Porch', true), bulb('b', 'Hall', true, 'Hall')], groups: [] }}>
        <TileWidget accessory={tile} expanded onExpandToggle={onExpandToggle} onToggle={onToggle}
          onSlider={vi.fn()} getEffectiveValue={(_id, _type, value) => value} />
      </HomeAccessoriesProvider>,
    );
    expect(document.querySelector('[data-tile-opened]')).toBeTruthy();
    expect(document.querySelectorAll('[data-camera-room-grid] [data-tile-reading]')).toHaveLength(1);
    fireEvent.click(within(screen.getByRole('group', { name: 'Porch' })).getByRole('button', { name: 'Off' }));
    expect(onToggle).toHaveBeenCalledWith('a', 'power_state', true);
    expect(onExpandToggle).not.toHaveBeenCalled();
  });

  it('blocks a disabled camera panel and offline widgets from writing', () => {
    for (const disabled of [true, false]) {
      const { onToggle } = renderRows({
        accessories: [camera, { ...bulb('a', 'Porch', true), isReachable: disabled }],
      }, undefined, disabled);
      fireEvent.click(screen.getByRole('button', { name: 'Off' }));
      expect(onToggle).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it('leave out a group from another home', () => {
    renderRows({
      accessories: [camera, bulb('path', 'Path Light', true)],
      groups: [group('g-other', 'Garden Lights', ['path'], 'home-2')],
      onGroupToggle: vi.fn(),
    });
    expect(screen.getByRole('group', { name: 'Path Light' })).toBeTruthy();
  });
});
