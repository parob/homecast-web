import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VirtualAccessoryDefinition } from '@/automation/types/automation';

const HOME = 'AAAAAAAA-0000-4000-8000-000000000001';
const OTHER = 'BBBBBBBB-0000-4000-8000-000000000002';

const native = vi.hoisted(() => ({
  appleHomeServeAll: vi.fn(async (bridges: Array<{ homeId: string }>) => ({ hosting: bridges.map((b) => b.homeId) })),
  appleHomeServe: vi.fn(async () => ({ running: true })),
  appleHomeStop: vi.fn(async () => ({ stopped: true })),
  appleHomeSetThings: vi.fn(async () => ({ shown: [] })),
  appleHomeSetValue: vi.fn(async () => ({ ok: true })),
  appleHomeSetPicture: vi.fn(async () => ({ ok: true })),
  listAccessories: vi.fn(async (_options?: unknown) => [] as unknown[]),
  listHomes: vi.fn(async () => [{ id: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'County Hall' }]),
  appleHomeRooms: vi.fn(async (_homeId: string) => [] as Array<{ id: string; room: string | null; roomId: string | null; default?: boolean; name?: string }>),
}));
const engine = vi.hoisted(() => ({
  accessories: [] as unknown[],
  states: {} as Record<string, unknown>,
  operated: [] as unknown[],
}));

const announced = vi.hoisted(() => ({ writes: [] as unknown[] }));

vi.mock('../../native/homekit-bridge', () => ({ HomeKit: native }));
const tried = vi.hoisted(() => ({ calls: [] as unknown[][] }));
vi.mock('../../tiles/try', () => ({
  tryProgram: async (...args: unknown[]) => { tried.calls.push(args); return { ok: true, problems: [], words: 'Hello' }; },
}));
const drawn = vi.hoisted(() => ({ calls: [] as unknown[][], next: (_view: string): unknown => ({ problems: [] }) }));
vi.mock('../../tiles/program', async (real) => ({
  ...(await real<typeof import('../../tiles/program')>()),
  drawProgramTile: async (...args: unknown[]) => { drawn.calls.push(args); return drawn.next((args[2] as { view: string }).view); },
}));
vi.mock('../relay-write', () => ({
  announceRelayWrite: (changes: unknown[], origin: string) => { announced.writes.push([changes, origin]); },
}));
vi.mock('../../automation', () => ({
  getAutomationEngine: () => ({
    virtualManager: { getAllVirtualAccessories: () => engine.accessories, getTimerInfo: () => undefined },
    getVirtualStates: () => engine.states,
    getVirtualAccessory: (id: string) => (engine.accessories as VirtualAccessoryDefinition[]).find((a) => a.id === id),
    operateVirtualAccessory: (id: string, operation: string, options: unknown) => {
      engine.operated.push([id, operation, options]);
    },
  }),
}));

import * as host from '../apple-home-host';

const guest: VirtualAccessoryDefinition = { id: 'guest', name: 'Guest Mode', homeId: HOME.toLowerCase(), type: 'input_boolean', appleHome: true };
const mode: VirtualAccessoryDefinition = { id: 'mode', name: 'Home Mode', homeId: HOME, type: 'input_select', options: ['Home', 'Away'], appleHome: true };
const hidden: VirtualAccessoryDefinition = { id: 'hidden', name: 'Hidden', homeId: HOME, type: 'input_boolean' };

async function settled() {
  await vi.advanceTimersByTimeAsync(400);
}

beforeEach(() => {
  vi.useFakeTimers();
  host.resetAppleHomeHost();
  Object.values(native).forEach((mock) => mock.mockClear());
  engine.accessories = [guest, mode, hidden];
  engine.states = { guest: true, mode: 'Away' };
  engine.operated = [];
  announced.writes = [];
});

describe('which room Apple Home has a shown thing in', () => {
  const kitchen = { id: 'guest', room: 'Kitchen', roomId: 'ROOM-K' };
  const hall = { id: 'guest', room: 'Hall', roomId: 'ROOM-H' };

  it('is told to the server when read, and again only when it changes', async () => {
    const told = vi.fn();
    host.setRoomsReporter(told);
    await host.serveAll([{ homeId: HOME }], []);
    native.appleHomeRooms.mockResolvedValue([kitchen]);
    await host.readRooms();
    expect(told).toHaveBeenCalledWith(HOME, [kitchen]);
    await host.readRooms();
    expect(told).toHaveBeenCalledTimes(1);
    // Moved in the Home app.
    native.appleHomeRooms.mockResolvedValue([hall]);
    await host.readRooms();
    expect(told).toHaveBeenLastCalledWith(HOME, [hall]);
    expect(told).toHaveBeenCalledTimes(2);
  });

  // Once shown in Apple Home, a thing's name is Apple Home's: a rename in the
  // Home app has to reach the server even when the room has not changed.
  it('is told again when the thing is renamed in the Home app', async () => {
    const told = vi.fn();
    host.setRoomsReporter(told);
    await host.serveAll([{ homeId: HOME }], []);
    native.appleHomeRooms.mockResolvedValue([{ ...kitchen, name: 'Guest Mode' }]);
    await host.readRooms();
    native.appleHomeRooms.mockResolvedValue([{ ...kitchen, name: 'Guests' }]);
    await host.readRooms();
    expect(told).toHaveBeenCalledTimes(2);
    expect(told).toHaveBeenLastCalledWith(HOME, [{ ...kitchen, name: 'Guests' }]);
  });

  it('is read every minute while a bridge is hosted', async () => {
    const told = vi.fn();
    host.setRoomsReporter(told);
    native.appleHomeRooms.mockResolvedValue([kitchen]);
    await host.serveAll([{ homeId: HOME }], []);
    expect(told).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('says nothing while the home has read none of the things yet', async () => {
    // An empty answer is "not read yet", not "in no room".
    const told = vi.fn();
    host.setRoomsReporter(told);
    await host.serveAll([{ homeId: HOME }], []);
    native.appleHomeRooms.mockResolvedValue([]);
    await host.readRooms();
    expect(told).not.toHaveBeenCalled();
  });

  it('is told again to a new connection to the server, which has heard nothing', async () => {
    const first = vi.fn();
    const second = vi.fn();
    host.setRoomsReporter(first);
    await host.serveAll([{ homeId: HOME }], []);
    native.appleHomeRooms.mockResolvedValue([kitchen]);
    await host.readRooms();
    host.setRoomsReporter(second);
    await host.readRooms();
    expect(second).toHaveBeenCalledWith(HOME, [kitchen]);
  });

  it('is not read at all where there is nobody to tell', async () => {
    await host.serveAll([{ homeId: HOME }], []);
    await host.readRooms();
    expect(native.appleHomeRooms).not.toHaveBeenCalled();
  });
});

describe('what the Mac is told to forget', () => {
  it('is only what the server names: a home left out of the list is not forgotten', async () => {
    await host.serveAll([{ homeId: HOME }], []);
    expect(native.appleHomeServeAll).toHaveBeenLastCalledWith([{ homeId: HOME }], [], []);
    await host.serveAll([], [], [OTHER]);
    expect(native.appleHomeServeAll).toHaveBeenLastCalledWith([], [], [OTHER]);
  });
});

describe('what a hosted home\'s bridge is told to hold', () => {
  it('holds the things switched on for that home, with their values, and nothing else', async () => {
    await host.serveAll([{ homeId: HOME }], ['E0990D03E488']);
    host.syncTiles([
      { id: 'energy', name: 'Energy', homeId: HOME, kind: 'reading', appleHome: true },
      { id: 'private', name: 'Private', homeId: HOME, kind: 'reading' },
      { id: 'elsewhere', name: 'Elsewhere', homeId: OTHER, kind: 'reading', appleHome: true },
    ]);
    await settled();
    expect(native.appleHomeServeAll).toHaveBeenCalledWith([{ homeId: HOME }], ['E0990D03E488'], []);
    const [homeId, things] = native.appleHomeSetThings.mock.calls.at(-1) as unknown as [string, Array<{ id: string; kind: string; value?: unknown }>];
    expect(homeId).toBe(HOME);
    expect(things.map((thing) => [thing.id, thing.kind, thing.value])).toEqual([
      ['energy', 'tile', undefined], ['guest', 'switch', true], ['mode', 'mode', 1],
    ]);
  });

  it('is told again when a virtual accessory is switched on to show, and when a tile goes', async () => {
    await host.serveAll([{ homeId: HOME }], []);
    host.syncTiles([{ id: 'energy', name: 'Energy', homeId: HOME, kind: 'reading', appleHome: true }]);
    await settled();
    native.appleHomeSetThings.mockClear();

    engine.accessories = [guest, mode, { ...hidden, appleHome: true }];
    host.definitionsChanged();
    host.removeTile('energy');
    await settled();
    expect(native.appleHomeSetThings).toHaveBeenCalledTimes(1);
    const things = (native.appleHomeSetThings.mock.calls[0] as unknown as [string, Array<{ id: string }>])[1];
    expect(things.map((thing) => thing.id)).toEqual(['guest', 'mode', 'hidden']);
  });

  it('a relay told to host nothing holds nothing', async () => {
    await host.serveAll([{ homeId: HOME }], []);
    await host.serveAll([], []);
    native.appleHomeSetThings.mockClear();
    host.definitionsChanged();
    await settled();
    expect(host.hostedHomes()).toEqual([]);
    expect(native.appleHomeSetThings).not.toHaveBeenCalled();
  });
});

describe('a Mac app from before Apple Home existed', () => {
  // Every relay is told what to host each time it connects, so this is what
  // nearly every relay sees: nothing to host, and an app that has no such call.
  it('told to host nothing, is hosting nothing, and says so without failing', async () => {
    native.appleHomeServeAll.mockRejectedValueOnce(new Error('Unknown method: appleHome.serveAll'));
    await expect(host.serveAll([], [])).resolves.toEqual({ hosting: [] });
    expect(host.hostedHomes()).toEqual([]);
  });

  it('told to host a bridge it cannot, says it failed so the server hears', async () => {
    native.appleHomeServeAll.mockRejectedValueOnce(new Error('Unknown method: appleHome.serveAll'));
    await expect(host.serveAll([{ homeId: HOME }], [])).rejects.toThrow('Unknown method');
  });
});

describe('a value changing in Homecast', () => {
  it('is passed to Apple Home for a thing shown there, in the bridge\'s terms', async () => {
    await host.serveAll([{ homeId: HOME }], []);
    host.valueChanged('guest', false);
    host.valueChanged('mode', 'Home');
    expect(native.appleHomeSetValue.mock.calls).toEqual([[HOME, 'guest', false], [HOME, 'mode', 0]]);
  });

  it('is not passed on for a thing that is not shown, or a home this relay does not host', async () => {
    await host.serveAll([{ homeId: OTHER }], []);
    host.valueChanged('guest', false);
    host.valueChanged('hidden', true);
    expect(native.appleHomeSetValue).not.toHaveBeenCalled();
  });
});

describe('a change made in the Apple Home app', () => {
  it('is applied to the virtual accessory it was', async () => {
    await host.serveAll([{ homeId: HOME }], []);
    host.written('guest', false);
    host.written('mode', 0);
    expect(engine.operated).toEqual([
      ['guest', 'turn_off', { value: undefined }],
      ['mode', 'set', { value: 'Home' }],
    ]);
  });

  // A switch flipped in the Apple Home app reached Homecast's apps only when
  // they next asked, up to ten seconds later and on some screens never, because
  // the relay applied it and told nobody (Rob, 2026-12-10).
  it('is announced to everyone, as the same change made in Homecast is', async () => {
    await host.serveAll([{ homeId: HOME }], []);
    engine.states = { guest: false, mode: 'Away' };
    host.written('guest', false);
    expect(announced.writes).toEqual([
      [[{ accessoryId: 'guest', characteristicType: 'power_state', value: false, homeId: HOME.toLowerCase() }], 'client'],
    ]);
  });

  it('is ignored for a thing that is not shown in Apple Home', async () => {
    host.written('hidden', true);
    host.written('nobody', true);
    expect(engine.operated).toEqual([]);
    expect(announced.writes).toEqual([]);
  });
});

describe('a tile\'s program, tried before it is kept', () => {
  it('is run against the home as tiles see it: its own accessories, the virtual ones, and its name', async () => {
    tried.calls = [];
    const lamp = { id: 'lamp', name: 'Lamp', category: 'Lightbulb', isReachable: true, services: [] };
    native.listAccessories.mockResolvedValueOnce([lamp]);
    const answer = await host.tryTile(HOME, 'export function draw() {}', { rooms: 2 });
    expect(answer).toEqual({ ok: true, problems: [], words: 'Hello' });
    expect(native.listAccessories).toHaveBeenCalledWith({ homeId: HOME, includeValues: true });
    const [source, settings, home] = tried.calls[0] as [string, unknown, { id?: string; name: string; accessories: Array<{ id: string }> }];
    expect(source).toBe('export function draw() {}');
    expect(settings).toEqual({ rooms: 2 });
    expect(home.name).toBe('County Hall');
    // The home is named, as it is for a tile that is shown. Without its id a trial had no
    // history, no outside data and no time on any state: the first real relay to try a
    // graph tile said "No history yet" of a home with 543 recorded series.
    expect(home.id).toBe(HOME);
    expect(home.accessories.map((accessory) => accessory.id)).toEqual(['lamp', 'guest', 'mode', 'hidden']);
    // Nothing is shown or handed over by a try.
    expect(native.appleHomeSetPicture).not.toHaveBeenCalled();
  });
});

describe('a tile drawn by its own program, handed to Apple Home', () => {
  const clock = { id: 'clock', name: 'Clock', homeId: HOME, kind: 'program' as const, appleHome: true, program: { source: 'export function draw() {}' } };
  const picture = (bytes: number[], html: string) => ({ picture: { format: 'jpeg', data: new Uint8Array(bytes), width: 1280, height: 720 }, html, problems: [] });
  const draws = (html: string) => { drawn.next = (view) => picture(view === 'glance' ? [2, 2] : [1, 1, 1], html); };

  beforeEach(() => { drawn.calls = []; draws('<p>07:10</p>'); });

  it('sends the same JPEG to the live view and snapshot after one draw for an existing tile', async () => {
    drawn.next = () => ({ ...picture([7, 8], '<p>20°</p>'), oneView: true });
    await host.serveAll([{ homeId: HOME }], []);
    host.syncTiles([{ ...clock, program: { ...clock.program, kit: 4 } }]);
    await settled();
    expect(drawn.calls).toHaveLength(1);
    const image = btoa(String.fromCharCode(7, 8));
    expect(native.appleHomeSetPicture).toHaveBeenCalledWith(HOME, 'clock', image, image);
  });

  it('sends both JPEGs when the program draws the opened view separately', async () => {
    native.listAccessories.mockResolvedValue([{ id: 'lamp', name: 'Lamp' }]);
    await host.serveAll([{ homeId: HOME }], []);
    host.syncTiles([clock]);
    await settled();
    expect(drawn.calls.map((call) => [call[2], call[3]])).toEqual([
      [{ width: 1280, height: 720, view: 'picture' }, 'jpeg'],
      [{ width: 1280, height: 720, view: 'glance' }, 'jpeg'],
    ]);
    // The home it is drawn from: its id (so states carry their times), its name, and its accessories.
    // The home's own accessories and Homecast's virtual ones, as one list: a tile can read a virtual switch.
    const home = drawn.calls[0][1] as { id: string; name: string; accessories: Array<{ id: string }> };
    expect([home.id, home.name]).toEqual([HOME, 'County Hall']);
    expect(home.accessories.map((accessory) => accessory.id)).toEqual(expect.arrayContaining(['lamp', 'guest', 'mode']));
    expect(native.appleHomeSetPicture).toHaveBeenCalledWith(HOME, 'clock', btoa('\u0001\u0001\u0001'), btoa('\u0002\u0002'));
  });

  it('is handed over again only when what it says has changed', async () => {
    await host.serveAll([{ homeId: HOME }], []);
    host.syncTiles([clock]);
    await settled();
    expect(native.appleHomeSetPicture).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(31_000);
    expect(native.appleHomeSetPicture).toHaveBeenCalledTimes(1);
    draws('<p>07:11</p>');
    await vi.advanceTimersByTimeAsync(31_000);
    expect(native.appleHomeSetPicture).toHaveBeenCalledTimes(2);
  });

  it('hands over nothing when the program fails, so Apple Home keeps the last picture, and carries on when it draws again', async () => {
    await host.serveAll([{ homeId: HOME }], []);
    host.syncTiles([clock]);
    await settled();
    native.appleHomeSetPicture.mockClear();
    drawn.next = () => ({ problems: [{ kind: 'error', message: 'TypeError: no' }] });
    await vi.advanceTimersByTimeAsync(31_000);
    expect(native.appleHomeSetPicture).not.toHaveBeenCalled();
    draws('<p>07:12</p>');
    await vi.advanceTimersByTimeAsync(31_000);
    expect(native.appleHomeSetPicture).toHaveBeenCalledTimes(1);
  });

  it('is tried again when handing it over failed', async () => {
    native.appleHomeSetPicture.mockRejectedValueOnce(new Error('bridge busy'));
    await host.serveAll([{ homeId: HOME }], []);
    host.syncTiles([clock]);
    await settled();
    await vi.advanceTimersByTimeAsync(31_000);
    expect(native.appleHomeSetPicture).toHaveBeenCalledTimes(2);
  });

  it('is not drawn at all when it is not shown in Apple Home, or its home is not hosted here', async () => {
    await host.serveAll([{ homeId: HOME }], []);
    host.syncTiles([{ ...clock, appleHome: false }, { ...clock, id: 'other', homeId: OTHER }]);
    await settled();
    expect(drawn.calls).toEqual([]);
    expect(native.appleHomeSetPicture).not.toHaveBeenCalled();
  });


  it('sends a changed glance once even when the full picture stays unchanged', async () => {
    await host.serveAll([{ homeId: HOME }], []);
    host.syncTiles([clock]);
    await settled();
    drawn.next = view => view === 'glance' ? picture([3], '<p>Tea</p>') : picture([1, 1, 1], '<p>07:10</p>');
    await vi.advanceTimersByTimeAsync(61_000);
    expect(native.appleHomeSetPicture).toHaveBeenCalledTimes(2);
    expect(native.appleHomeSetPicture).toHaveBeenLastCalledWith(HOME, 'clock', btoa('\x01\x01\x01'), btoa('\x03'));
  });

  it('sends corrected pixels for the same markup after font recovery', async () => {
    await host.serveAll([{ homeId: HOME }], []);
    host.syncTiles([clock]);
    await settled();
    drawn.next = view => picture(view === 'glance' ? [2, 2] : [9], '<p>07:10</p>');
    await vi.advanceTimersByTimeAsync(61_000);
    expect(native.appleHomeSetPicture).toHaveBeenCalledTimes(2);
  });

  it.each(['remove', 'stop', 'replace'])('discards a draw completed after %s', async (action) => {
    let finish!: () => void;
    const ready = new Promise<void>(resolve => {finish = resolve;});
    drawn.next = async () => {await ready; return picture([7], 'Stale');};
    await host.serveAll([{ homeId: HOME }], []);
    host.syncTiles([clock]);
    await settled();
    expect(drawn.calls.length).toBe(1);
    if (action === 'remove') host.removeTile(clock.id);
    if (action === 'stop') await host.stop(HOME);
    if (action === 'replace') host.upsertTile({ ...clock, name: 'New' });
    finish();
    await vi.advanceTimersByTimeAsync(10);
    expect(native.appleHomeSetPicture).not.toHaveBeenCalled();
  });

  it('discards an old drawing after a newer draw of the same definition finishes', async () => {
    let finish!: () => void;
    const ready = new Promise<void>(resolve => {finish = resolve;});
    drawn.next = async () => {await ready; return picture([1], 'Old');};
    await host.serveAll([{ homeId: HOME }], []);
    host.syncTiles([clock]);
    await settled();
    expect(drawn.calls.length).toBe(1);
    draws('New');
    await vi.advanceTimersByTimeAsync(31_000);
    expect(native.appleHomeSetPicture).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(10);
    expect(native.appleHomeSetPicture).toHaveBeenCalledTimes(1);
  });

  it('serialises a newer native call behind a slow one even if the image reverts', async () => {
    await host.serveAll([{ homeId: HOME }], []);
    host.syncTiles([clock]);
    await settled();
    let finish!: () => void;
    native.appleHomeSetPicture.mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ ok: true });
    }));
    draws('intermediate');
    await vi.advanceTimersByTimeAsync(31_000);
    draws('<p>07:10</p>');
    await vi.advanceTimersByTimeAsync(31_000);
    expect(native.appleHomeSetPicture).toHaveBeenCalledTimes(2);
    finish();
    await vi.advanceTimersByTimeAsync(10);
    expect(native.appleHomeSetPicture).toHaveBeenCalledTimes(3);
  });

  it('offers the unchanged picture when this home is hosted again', async () => {
    await host.serveAll([{ homeId: HOME }], []);
    host.syncTiles([clock]);
    await settled();
    expect(native.appleHomeSetPicture).toHaveBeenCalledTimes(1);
    await host.stop(HOME);
    await host.serveAll([{ homeId: HOME }], []);
    await settled();
    expect(native.appleHomeSetPicture).toHaveBeenCalledTimes(2);
  });
});
