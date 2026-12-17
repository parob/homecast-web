// @vitest-environment jsdom
//
// Making and changing a tile, now that a tile is whatever is put on it.
//
// What is pinned: there is no choosing a kind; a new tile starts from one the
// home suggests or from nothing; things are added from one list of everything
// in the home, taken off, moved and relabelled; a tile nobody names is named
// for what it shows; the room is the person's until Apple Home has said where
// the tile is, and the name likewise; and a tile from before parts is saved
// back as parts.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { TileDraft } from '@/lib/apple-home/tiles';
import type { TileDefinition, TilePart } from '@/lib/apple-home/types';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { onAgentLaunch, setAgentAvailable } from '@/lib/agent-launch';
import { TileDialog } from '../TileDialog';

const HOME = 'D08CB174-0000-4000-8000-000000000001';

function accessory(
  id: string, name: string, characteristics: Array<[string, unknown]>, over: Partial<HomeKitAccessory> & { serviceType?: string; virtualType?: string } = {},
): HomeKitAccessory {
  const { serviceType = 'x', ...rest } = over;
  return {
    id, name, homeId: HOME, category: 'other', isReachable: true,
    services: [{
      id: `${id}-s`, name, serviceType,
      characteristics: characteristics.map(([characteristicType, value], index) => ({
        id: `${id}-c${index}`, characteristicType, value, isReadable: true, isWritable: false,
      })),
    }],
    ...rest,
  };
}

const HALL = { roomName: 'Hall', roomId: 'R-HALL' };
const ACCESSORIES = [
  accessory('S1', 'Hall Sensor', [['current_temperature', 20.1], ['relative_humidity', 50]], HALL),
  accessory('L1', 'Hall Lamp', [['power_state', true]], { ...HALL, serviceType: 'lightbulb' }),
  accessory('S2', 'Wardrobe Sensor', [['current_temperature', 19.4]], { roomName: 'Bedroom', roomId: 'R-BED' }),
  accessory('M1', 'Note', [['virtual_text', 'Bins out']], { virtualType: 'input_text' }),
];
const ROOMS = [{ id: 'R-HALL', name: 'Hall' }, { id: 'R-BED', name: 'Bedroom' }];

beforeAll(() => {
  // jsdom has no canvas; the picture is not what these tests look at.
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext;
});
afterEach(cleanup);

function open(props: Partial<Parameters<typeof TileDialog>[0]> = {}) {
  const onSave = vi.fn(async (_tile: TileDraft) => null as string | null);
  const onDelete = vi.fn();
  render(
    <TileDialog
      open onOpenChange={() => undefined} homeId={HOME} accessories={ACCESSORIES} rooms={ROOMS}
      tile={null} appleHomeOffered onSave={onSave} onDelete={onDelete} {...props}
    />,
  );
  return { onSave, onDelete };
}

const rows = () => screen.queryAllByTestId('tile-part').map((row) => within(row).getByTestId('tile-part-open').textContent);
const saved = (onSave: ReturnType<typeof open>['onSave']) => onSave.mock.calls[0][0];
const save = async (onSave: ReturnType<typeof open>['onSave']) => {
  fireEvent.click(screen.getByTestId('tile-save'));
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  return saved(onSave);
};
/** Open the list of everything, tick these, and come back. */
function add(...titles: Array<[title: string, detail: string]>) {
  fireEvent.click(screen.getByTestId('tile-add'));
  for (const [title, detail] of titles) {
    const option = screen.getAllByRole('checkbox').find((entry) => entry.textContent === `${title}${detail}`);
    if (!option) throw new Error(`nothing to add called ${title} ${detail}`);
    fireEvent.click(option);
  }
  const done = screen.queryByTestId('tile-add-done');
  if (done) fireEvent.click(done);
}

describe('a new tile', () => {
  it('starts with nothing on it, offers tiles the home suggests, and cannot be saved empty', () => {
    open();
    expect(rows()).toEqual([]);
    expect(screen.queryByTestId('tile-previews')).toBeNull();
    expect(screen.getAllByTestId('tile-suggestion').map((entry) => entry.textContent)).toContain('Hall');
    expect((screen.getByTestId('tile-save') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('tile-save').textContent).toBe('Add something to show');
  });

  it('is never asked what kind it is', () => {
    open();
    expect(screen.queryByText('One reading')).toBeNull();
    expect(screen.queryByTestId('tile-kind-reading')).toBeNull();
  });

  it('started from a suggestion, has that on it and is saved as parts under the name worked out for it', async () => {
    const { onSave } = open();
    fireEvent.click(screen.getAllByTestId('tile-suggestion').find((entry) => entry.textContent === 'Hall')!);
    expect(rows()).toHaveLength(3);
    expect(screen.getByTestId('tile-previews')).toBeTruthy();
    const tile = await save(onSave);
    expect(tile).toMatchObject({ kind: 'parts', homeId: HOME, name: 'Hall', nameIsAutomatic: true, appleHome: true, appearance: { theme: 'ember' } });
    expect(tile.parts?.map((part: TilePart) => part.type)).toEqual(['reading', 'reading', 'summary']);
  });
});

describe('what a tile shows', () => {
  it('is added from one list of everything in the home, under its room', () => {
    open();
    fireEvent.click(screen.getByTestId('tile-add'));
    const headings = within(screen.getByTestId('tile-choices')).getAllByRole('heading').map((heading) => heading.textContent);
    expect(headings).toEqual(['Whole home', 'Hall', 'Bedroom']);
    fireEvent.click(screen.getAllByRole('checkbox').find((entry) => entry.textContent === 'Hall SensorTemperature')!);
    fireEvent.click(screen.getAllByRole('checkbox').find((entry) => entry.textContent === 'ClockThe time and the date')!);
    expect(screen.getAllByRole('checkbox').filter((entry) => entry.getAttribute('aria-checked') === 'true')).toHaveLength(2);
    fireEvent.click(screen.getByTestId('tile-add-done'));
    expect(rows()).toEqual(['Hall SensorHall · Temperature', 'ClockThe time and the date']);
    expect(screen.getByTestId('tile-part-count').textContent).toBe('2 of 8');
  });

  it('is found by searching, and taken off again by ticking it off', () => {
    open();
    fireEvent.click(screen.getByTestId('tile-add'));
    fireEvent.change(screen.getByLabelText('Search what to add'), { target: { value: 'wardrobe' } });
    const found = screen.getAllByRole('checkbox');
    expect(found.map((entry) => entry.textContent)).toEqual(['Wardrobe SensorTemperature']);
    fireEvent.click(found[0]);
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    fireEvent.click(screen.getByTestId('tile-add-done'));
    expect(rows()).toEqual([]);
  });

  it('can be taken off, and moved', async () => {
    const { onSave } = open();
    add(['Hall Sensor', 'Temperature'], ['Hall Sensor', 'Humidity'], ['Clock', 'The time and the date']);
    fireEvent.click(screen.getByLabelText('Remove Clock'));
    expect(rows()).toHaveLength(2);
    // Opening a row shows what can be changed about it, and its place.
    fireEvent.click(screen.getAllByTestId('tile-part-open')[0]);
    fireEvent.click(screen.getByLabelText('Move Hall Sensor down'));
    const tile = await save(onSave);
    expect(tile.parts).toMatchObject([
      { type: 'reading', accessoryId: 'S1', characteristicType: 'relative_humidity' },
      { type: 'reading', accessoryId: 'S1', characteristicType: 'current_temperature' },
    ]);
  });

  it('can be given its own label and unit', async () => {
    const { onSave } = open();
    add(['Hall Sensor', 'Temperature']);
    fireEvent.click(screen.getByTestId('tile-part-open'));
    fireEvent.change(screen.getByTestId('tile-part-label'), { target: { value: 'Downstairs' } });
    fireEvent.change(screen.getByTestId('tile-part-unit'), { target: { value: '°C' } });
    expect(rows()).toEqual(['DownstairsHall Sensor · Temperature']);
    expect((await save(onSave)).parts).toMatchObject([{ type: 'reading', accessoryId: 'S1', label: 'Downstairs', unit: '°C' }]);
  });

  it('can be words typed there and then, which must be typed before it is saved', async () => {
    const { onSave } = open();
    fireEvent.click(screen.getByTestId('tile-add'));
    fireEvent.click(screen.getAllByRole('checkbox').find((entry) => entry.textContent === 'WordsType what it says')!);
    // Straight back to the tile, on the row where the words go.
    expect(screen.getByTestId('tile-save').textContent).toBe('Type the words');
    fireEvent.change(screen.getByTestId('tile-part-words'), { target: { value: 'Back at six' } });
    expect((await save(onSave)).parts).toEqual([{ type: 'text', text: 'Back at six' }]);
  });

  it('stops at the most a tile can hold', () => {
    const many: TilePart[] = Array.from({ length: 8 }, (_, index) => ({ type: 'reading', accessoryId: 'S1', label: `R${index}` }));
    open({ tile: { id: 't', name: 'Full', homeId: HOME, kind: 'parts', parts: many } });
    expect((screen.getByTestId('tile-add') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('tile-add').textContent).toBe('Full');
  });
});

describe('a tile\'s name', () => {
  it('is worked out from what it shows, shown as what would be typed over, and follows it', () => {
    open();
    add(['Hall Sensor', 'Temperature']);
    const name = screen.getByTestId('tile-name') as HTMLInputElement;
    expect(name.value).toBe('');
    expect(name.placeholder).toBe('Hall');
    add(['Wardrobe Sensor', 'Temperature']);
    fireEvent.click(screen.getByLabelText('Remove Hall Sensor'));
    expect((screen.getByTestId('tile-name') as HTMLInputElement).placeholder).toBe('Bedroom');
  });

  it('is the person\'s own once they type one, and then stops following', async () => {
    const { onSave } = open();
    add(['Hall Sensor', 'Temperature']);
    fireEvent.change(screen.getByTestId('tile-name'), { target: { value: 'Downstairs' } });
    const tile = await save(onSave);
    expect(tile.name).toBe('Downstairs');
    expect(tile.nameIsAutomatic).toBeUndefined();
  });

  it('goes back to being worked out when a tile saved that way is opened and changed', async () => {
    const tile: TileDefinition = { id: 't', name: 'Hall', nameIsAutomatic: true, homeId: HOME, kind: 'parts', parts: [{ type: 'reading', accessoryId: 'S1', characteristicType: 'current_temperature' }] };
    const { onSave } = open({ tile });
    expect((screen.getByTestId('tile-name') as HTMLInputElement).value).toBe('');
    fireEvent.click(screen.getByLabelText('Remove Hall Sensor'));
    add(['Wardrobe Sensor', 'Temperature']);
    expect(await save(onSave)).toMatchObject({ id: 't', name: 'Bedroom', nameIsAutomatic: true });
  });

  it('is Apple Home\'s once Apple Home has named a tile shown there, and cannot be typed over', async () => {
    const tile: TileDefinition = {
      id: 't', name: 'Landing', nameFromAppleHome: true, appleHome: true, homeId: HOME, kind: 'parts',
      parts: [{ type: 'reading', accessoryId: 'S1', characteristicType: 'current_temperature' }],
    };
    const { onSave } = open({ tile });
    expect(screen.queryByTestId('tile-name')).toBeNull();
    expect(screen.getByTestId('tile-name-apple-home').textContent).toBe('Set in Apple Home');
    expect(await save(onSave)).toMatchObject({ name: 'Landing', nameFromAppleHome: true });
    expect(saved(onSave).nameIsAutomatic).toBeUndefined();
  });

  it('is the person\'s again while the tile is not shown in Apple Home', () => {
    const tile: TileDefinition = { id: 't', name: 'Landing', nameFromAppleHome: true, appleHome: false, homeId: HOME, kind: 'parts', parts: [{ type: 'clock' }] };
    open({ tile });
    expect((screen.getByTestId('tile-name') as HTMLInputElement).value).toBe('Landing');
  });
});

describe('a tile\'s room', () => {
  it('is worked out unless the person chooses one', async () => {
    const { onSave } = open();
    add(['Hall Sensor', 'Temperature']);
    const room = screen.getByTestId('tile-room') as HTMLSelectElement;
    expect(room.value).toBe('');
    expect(within(room).getAllByRole('option').map((option) => option.textContent)).toEqual(['Automatic', 'Hall', 'Bedroom']);
    fireEvent.change(room, { target: { value: 'R-BED' } });
    expect((await save(onSave)).roomId).toBe('R-BED');
  });

  it('starts as the room the tile was made from inside', async () => {
    const { onSave } = open({ defaultRoomId: 'R-HALL' });
    expect((screen.getByTestId('tile-room') as HTMLSelectElement).value).toBe('R-HALL');
    add(['Clock', 'The time and the date']);
    expect((await save(onSave)).roomId).toBe('R-HALL');
  });

  it('is Apple Home\'s once Apple Home has said where a shown tile is', async () => {
    const tile: TileDefinition = { id: 't', name: 'Clock', appleHome: true, appleHomeRoomId: 'r-bed', roomId: 'R-HALL', homeId: HOME, kind: 'parts', parts: [{ type: 'clock' }] };
    const { onSave } = open({ tile });
    expect(screen.queryByTestId('tile-room')).toBeNull();
    expect(screen.getByTestId('tile-room-apple-home').textContent).toBe('Set in Apple Home');
    expect(screen.getByText('Bedroom')).toBeTruthy();
    // What the server wrote is carried through untouched.
    expect(await save(onSave)).toMatchObject({ appleHomeRoomId: 'r-bed', roomId: 'R-HALL' });
  });

  it('is the person\'s to choose again once the tile is switched off in Apple Home', () => {
    const tile: TileDefinition = { id: 't', name: 'Clock', appleHome: true, appleHomeRoomId: 'R-BED', homeId: HOME, kind: 'parts', parts: [{ type: 'clock' }] };
    open({ tile });
    fireEvent.click(screen.getByLabelText('Show in Apple Home'));
    expect(screen.getByTestId('tile-room')).toBeTruthy();
  });
});

describe('a tile from before parts', () => {
  it('opens as the parts it amounts to, and is saved back as parts', async () => {
    const old: TileDefinition = { id: 't1', name: 'Hall things', homeId: HOME, kind: 'list', accessoryIds: ['L1', 'S1'], appleHome: false };
    const { onSave } = open({ tile: old });
    expect(rows()).toEqual(['Hall LampHall · Power State', 'Hall SensorHall · Temperature']);
    const tile = await save(onSave);
    expect(tile).toMatchObject({ id: 't1', kind: 'parts', name: 'Hall things', appleHome: false, parts: [{ type: 'reading', accessoryId: 'L1' }, { type: 'reading', accessoryId: 'S1' }] });
    expect(tile).not.toHaveProperty('accessoryIds');
  });
});

describe('where Apple Home is not offered', () => {
  it('there is no switch, and a tile is saved without being shown there', async () => {
    const { onSave } = open({ appleHomeOffered: false });
    expect(screen.queryByLabelText('Show in Apple Home')).toBeNull();
    add(['Clock', 'The time and the date']);
    expect((await save(onSave)).appleHome).toBeUndefined();
  });
});

describe('a ready-made tile', () => {
  it('is saved as a tile drawn by its program, named for what it is', async () => {
    const { READY_MADE_TILES } = await import('@/tile-engine');
    const onSave = vi.fn().mockResolvedValue(null);
    render(<TileDialog open onOpenChange={() => undefined} homeId="H1" accessories={[]} tile={null} appleHomeOffered={false} onSave={onSave} />);
    const choices = screen.getAllByTestId('tile-ready-made-choice');
    expect(choices.map((choice) => choice.textContent)).toEqual(READY_MADE_TILES.map((tile) => tile.name));
    fireEvent.click(choices.find((choice) => choice.textContent === 'Clock')!);
    // Its parts are not offered: what it shows is the program's to say.
    expect(screen.queryByTestId('tile-add')).toBeNull();
    fireEvent.click(screen.getByTestId('tile-save'));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const saved = onSave.mock.calls[0][0];
    expect(saved).toMatchObject({ kind: 'program', name: 'Clock', nameIsAutomatic: true, homeId: 'H1', program: { readyMade: 'clock' }, appearance: { theme: 'ember' } });
    // The kit it was made with goes with it, so a device with an older one can say it is behind.
    expect(saved.program.kit).toBeGreaterThanOrEqual(2);
    expect(saved.program.source).toContain('export function draw');
    expect(saved.parts).toBeUndefined();
  });

  it('can be put back for another', () => {
    render(<TileDialog open onOpenChange={() => undefined} homeId="H1" accessories={[]} tile={null} appleHomeOffered={false} onSave={vi.fn()} />);
    fireEvent.click(screen.getAllByTestId('tile-ready-made-choice')[0]);
    fireEvent.click(screen.getByTestId('tile-choose-another'));
    expect(screen.getAllByTestId('tile-ready-made-choice').length).toBeGreaterThan(1);
  });
});

describe('a tile\'s program, in Developer Mode', () => {
  it('is offered only in Developer Mode, and only for a tile that has one', () => {
    const { unmount } = render(<TileDialog open onOpenChange={() => undefined} homeId="H1" accessories={[]} tile={null} appleHomeOffered={false} onSave={vi.fn()} />);
    fireEvent.click(screen.getAllByTestId('tile-ready-made-choice')[0]);
    expect(screen.queryByTestId('tile-view-code')).toBeNull();
    unmount();
    render(<TileDialog open onOpenChange={() => undefined} homeId="H1" accessories={[]} tile={null} appleHomeOffered={false} developer onSave={vi.fn()} />);
    expect(screen.queryByTestId('tile-view-code')).toBeNull();
    fireEvent.click(screen.getAllByTestId('tile-ready-made-choice')[0]);
    expect(screen.getByTestId('tile-view-code')).toBeTruthy();
  });
});

describe('the ways to Agent from the tile editor', () => {
  // The real seam, with a listener standing in for the dashboard that owns Agent's panel.
  const launched: unknown[] = [];
  let stop = () => {};
  beforeEach(() => {
    launched.length = 0;
    stop = onAgentLaunch((launch) => { launched.push(launch); });
  });
  afterEach(() => {
    stop();
    setAgentAvailable(false);
  });
  const rooms = [{ id: 'R1', name: 'Kitchen' }];

  it('are not offered where there is no Agent', () => {
    render(<TileDialog open onOpenChange={() => undefined} homeId="H1" accessories={[]} tile={null} appleHomeOffered={false} onSave={vi.fn()} />);
    expect(screen.queryByTestId('tile-ask-agent')).toBeNull();
    fireEvent.click(screen.getAllByTestId('tile-ready-made-choice')[0]);
    expect(screen.queryByTestId('tile-change-with-agent')).toBeNull();
  });

  it('a new tile can be asked for, for the room it is being made in, and the sheet steps aside', () => {
    setAgentAvailable(true);
    const onOpenChange = vi.fn();
    render(<TileDialog open onOpenChange={onOpenChange} homeId="H1" accessories={[]} rooms={rooms} defaultRoomId="R1" tile={null} appleHomeOffered={false} onSave={vi.fn()} />);
    // Nothing to change yet: only asking.
    expect(screen.queryByTestId('tile-change-with-agent')).toBeNull();
    fireEvent.click(screen.getByTestId('tile-ask-agent'));
    expect(launched).toEqual([{ text: 'Make a tile for Kitchen that shows ', about: { kind: 'new_tile', room: 'Kitchen' } }]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('a ready-made tile that was picked can be changed with Agent', () => {
    setAgentAvailable(true);
    const onOpenChange = vi.fn();
    render(<TileDialog open onOpenChange={onOpenChange} homeId="H1" accessories={[]} tile={null} appleHomeOffered={false} onSave={vi.fn()} />);
    fireEvent.click(screen.getAllByTestId('tile-ready-made-choice').find((choice) => choice.textContent === 'Doors and locks')!);
    // Asking for a new tile is for before anything is picked.
    expect(screen.queryByTestId('tile-ask-agent')).toBeNull();
    fireEvent.click(screen.getByTestId('tile-change-with-agent'));
    expect(launched).toEqual([{
      text: 'Make a tile like the ready-made "Doors and locks", but ',
      about: { kind: 'ready_made', id: 'doors-and-locks', name: 'Doors and locks' },
    }]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('a tile that exists can be changed with Agent, whether it is made of parts or drawn by a program', () => {
    setAgentAvailable(true);
    const parts: TileDefinition = { id: 'T1', name: 'Kitchen now', homeId: 'H1', kind: 'parts', parts: [{ type: 'clock' }] };
    const program: TileDefinition = { id: 'T2', name: 'Warmest', homeId: 'H1', kind: 'program', program: { source: 'export function draw() {}', basedOn: 'warmest-rooms' } };
    for (const tile of [parts, program]) {
      launched.length = 0;
      const view = render(<TileDialog open onOpenChange={() => undefined} homeId="H1" accessories={[]} tile={tile} appleHomeOffered={false} onSave={vi.fn()} />);
      const header = within(screen.getByTestId('tile-editor-header'));
      expect(header.getByTestId('tile-previews')).toBeTruthy();
      fireEvent.click(header.getByRole('button', { name: 'Edit with Agent' }));
      expect(launched).toEqual([{ text: `About the tile "${tile.name}": `, about: { kind: 'tile', id: tile.id, name: tile.name } }]);
      view.unmount();
    }
  });

  it('a program that was altered from a ready-made tile is not called by that tile\'s name', () => {
    const altered: TileDefinition = { id: 'T2', name: 'Warmest', homeId: 'H1', kind: 'program', program: { source: 'export function draw() {}', basedOn: 'warmest-rooms' } };
    render(<TileDialog open onOpenChange={() => undefined} homeId="H1" accessories={[]} tile={altered} appleHomeOffered={false} onSave={vi.fn()} />);
    expect(within(screen.getByTestId('tile-settings')).getByRole('heading').textContent).toBe('This tile');
  });
});

describe('handing an edited tile to Agent', () => {
  it('incomplete draft stays open when handed to Agent', () => {
    const onSave = vi.fn();
    const onOpenChange = vi.fn();
    const tile: TileDefinition = { id: 'T9', name: 'Morning', homeId: 'H1', kind: 'parts', parts: [{ type: 'clock' }] };
    render(<TileDialog open onOpenChange={onOpenChange} homeId="H1" accessories={[]} tile={tile} appleHomeOffered={false} onSave={onSave} />);
    fireEvent.change(screen.getByTestId('tile-name'), { target: { value: 'Breakfast' } });
    fireEvent.click(screen.getByRole('button', {name: /^Remove /}));
    expect(screen.getByTestId('tile-save').hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByTestId('tile-change-with-agent'));
    expect(launched).toHaveLength(0);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  const launched: Array<{ about?: { name?: string } }> = [];
  let stop = () => {};
  beforeEach(() => {
    launched.length = 0;
    stop = onAgentLaunch((launch) => { launched.push(launch as { about?: { name?: string } }); });
    setAgentAvailable(true);
  });
  afterEach(() => {
    stop();
    setAgentAvailable(false);
  });
  const stored: TileDefinition = { id: 'T9', name: 'Doors', homeId: 'H1', kind: 'program', program: { source: 'export function draw() {}' } };

  it('keeps what was changed in the editor first, then hands the tile over', async () => {
    const onSave = vi.fn().mockResolvedValue(null);
    render(<TileDialog open onOpenChange={() => undefined} homeId="H1" accessories={[]} tile={stored} appleHomeOffered={false} onSave={onSave} />);
    fireEvent.change(screen.getByTestId('tile-name'), { target: { value: 'Front doors' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and edit with Agent' }));
    await waitFor(() => expect(launched).toHaveLength(1));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toMatchObject({ id: 'T9', name: 'Front doors', kind: 'program' });
  });

  it('stays, says why, and hands nothing over when what was changed cannot be kept', async () => {
    const onSave = vi.fn().mockResolvedValue('Could not be saved');
    render(<TileDialog open onOpenChange={() => undefined} homeId="H1" accessories={[]} tile={stored} appleHomeOffered={false} onSave={onSave} />);
    fireEvent.change(screen.getByTestId('tile-name'), { target: { value: 'Front doors' } });
    fireEvent.click(screen.getByTestId('tile-change-with-agent'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Could not be saved'));
    expect(launched).toHaveLength(0);
  });

  it('saves nothing when nothing was changed, and hands the tile over at once', async () => {
    const onSave = vi.fn().mockResolvedValue(null);
    render(<TileDialog open onOpenChange={() => undefined} homeId="H1" accessories={[]} tile={stored} appleHomeOffered={false} onSave={onSave} />);
    fireEvent.click(screen.getByTestId('tile-change-with-agent'));
    await waitFor(() => expect(launched).toHaveLength(1));
    expect(onSave).not.toHaveBeenCalled();
  });

  it('says where a tile Agent wrote, or changed from a ready-made one, came from', () => {
    const { unmount } = render(<TileDialog open onOpenChange={() => undefined} homeId="H1" accessories={[]} tile={stored} appleHomeOffered={false} onSave={vi.fn()} />);
    expect(screen.getByTestId('tile-program-origin').textContent).toBe('Drawn by a program');
    unmount();
    const altered: TileDefinition = { ...stored, program: { source: 'export function draw() {}', basedOn: 'warmest-rooms' } };
    render(<TileDialog open onOpenChange={() => undefined} homeId="H1" accessories={[]} tile={altered} appleHomeOffered={false} onSave={vi.fn()} />);
    expect(screen.getByTestId('tile-program-origin').textContent).toBe('Started as Warmest rooms');
  });
});

it('recovers a deleted draft without restoring its publication or Apple Home identity', async () => {
  const { onSave } = open({ tile: {
    id: 'gone', kind: 'parts', homeId: HOME, name: 'Clock', parts: [{ type: 'clock' }],
    appleHome: true, appleHomeRoomId: 'R-HALL', nameFromAppleHome: true, updatedAt: 'v1',
  } });
  onSave.mockResolvedValueOnce('This tile has been deleted. Save a new copy to keep your changes.');
  await save(onSave);
  fireEvent.click(await screen.findByText('Save as a new Homecast tile'));
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
  const copy = onSave.mock.calls[1][0];
  expect(copy.appleHome).toBe(false);
  expect(copy.id ?? copy.updatedAt ?? copy.appleHomeRoomId ?? copy.nameFromAppleHome).toBeUndefined();
  expect(copy.name).toBe('Clock');
});

describe('styling a tile', () => {
  it('keeps the program, identity and settings when the look is changed', async () => {
    const tile: TileDefinition = {
      id: 'a', homeId: HOME, kind: 'program', name: 'Hall', appleHome: true,
      program: { readyMade: 'reading-with-its-day', source: 'export function draw() {}', kit: 4 },
      settings: { accessory: 'S1' },
    };
    const { onSave } = open({ tile });
    const editor = within(screen.getByTestId('tile-appearance'));
    fireEvent.click(editor.getByText('Blue hour'));
    fireEvent.click(editor.getByText('Dial'));
    fireEvent.click(editor.getByText('Customise'));
    fireEvent.click(editor.getByText('Solid'));
    fireEvent.change(editor.getByLabelText('Fill'), { target: { value: '#203040' } });
    fireEvent.click(editor.getByText('Regular'));
    fireEvent.change(editor.getByLabelText('Target low'), { target: { value: '18.5' } });
    fireEvent.change(editor.getByLabelText('Target high'), { target: { value: '23' } });
    expect(await save(onSave)).toMatchObject({
      ...tile, appearance: { theme: 'blue', chart: 'dial', background: 'solid', start: '#203040', weight: 400, target: [18.5,23] },
    });
  });

  it('saves styles with parts and can return to defaults', async () => {
    const tile: TileDefinition = { id: 'b', kind: 'parts', name: 'Timer', homeId: HOME, parts: [{ type: 'clock' }] };
    const first = open({ tile });
    fireEvent.click(screen.getByText('Garden'));
    expect(screen.queryByText('Chart')).toBeNull();
    const edited = await save(first.onSave);
    expect(edited).toMatchObject({ ...tile, appearance: { theme: 'garden' } });
    cleanup();
    const second = open({ tile: { ...tile, appearance: edited.appearance } });
    expect(screen.getByText('Garden').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByText('Reset appearance'));
    expect((await save(second.onSave)).appearance).toBeUndefined();
  });
});
