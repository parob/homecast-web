import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HomeKitAccessory } from '@/native/homekit-bridge';

const engine = { draw: vi.fn(), check: vi.fn(), close: vi.fn() };
vi.mock('@/tile-engine', async (real) => ({ ...(await real<typeof import('@/tile-engine')>()), tileEngine: () => engine }));
const history = vi.hoisted(() => ({ tileHistory: vi.fn() }));
vi.mock('../history', () => history);

import { KIT_VERSION, type TileManifest } from '@/tile-engine';
import { NEEDS_NEWER, base64Of, chosenSettings, drawProgramTile, isProgramTile, needsNewerHomecast, placeOnePicture, programInput, sizeToDraw, storedSetting, wordsOf } from '../program';

const lamp: HomeKitAccessory = {
  id: 'a1', name: 'Lamp', category: 'Lightbulb', isReachable: true, roomId: 'r1', roomName: 'Kitchen',
  services: [{ serviceType: 'lightbulb', characteristics: [{ characteristicType: 'power_state', value: true }] }] as HomeKitAccessory['services'],
};
const tile = { kind: 'program' as const, program: { source: 'export function draw() {}' }, settings: { rooms: 2 } };

beforeEach(() => {
  history.tileHistory.mockReset().mockResolvedValue({});
  engine.draw.mockReset().mockResolvedValue({ problems: [] });
  engine.check.mockReset().mockResolvedValue({ manifest: { settings: { rooms: { kind: 'number', default: 4 }, title: { kind: 'text', default: 'Hi' } }, sources: {} }, problems: [] });
});

describe('a program tile, handed to the engine', () => {
  it('is a tile with a program, and nothing else', () => {
    expect(isProgramTile(tile)).toBe(true);
    expect(isProgramTile({ kind: 'parts' })).toBe(false);
    expect(isProgramTile({ kind: 'program' })).toBe(false);
    expect(isProgramTile(null)).toBe(false);
  });

  it('is handed the home, what was chosen with the program\'s defaults for the rest, and the time here', async () => {
    const at = new Date(2026, 11, 10, 7, 10);
    const input = await programInput(tile, { name: 'County Hall', accessories: [lamp] }, at);
    expect(input.home).toMatchObject({ name: 'County Hall', rooms: [{ id: 'r1', name: 'Kitchen' }], accessories: [{ name: 'Lamp', kind: 'light', readings: { on: true } }] });
    expect(input.settings).toEqual({ rooms: 2, title: 'Hi' });
    expect(input.now).toEqual({ ms: at.getTime(), offsetMinutes: -at.getTimezoneOffset() });
  });

  it('uses the rooms it is given in place of the ones accessories name', async () => {
    const input = await programInput(tile, { accessories: [lamp], rooms: [{ id: 'r1', name: 'Kitchen' }, { id: 'r2', name: 'Hall' }] });
    expect(input.home.rooms.map((room) => room.name)).toEqual(['Kitchen', 'Hall']);
  });

  it('is handed the history its program asked for, read for this home at this moment', async () => {
    const day = { from: 0, to: 1, name: 'County Hall', points: [{ t: 1, v: 20 }], count: 1 };
    history.tileHistory.mockResolvedValue({ day });
    const at = new Date(2026, 11, 10, 7, 10);
    const input = await programInput(tile, { id: 'home-1', name: 'County Hall', accessories: [lamp], recording: true }, at);
    expect(input.history).toEqual({ day });
    const [manifest, settings, home, when] = history.tileHistory.mock.calls[0];
    expect(manifest).toMatchObject({ settings: { rooms: { kind: 'number', default: 4 } } });
    expect(settings).toEqual({ rooms: 2, title: 'Hi' });
    expect(home).toMatchObject({ id: 'home-1', name: 'County Hall', recording: true, rooms: [{ id: 'r1', name: 'Kitchen' }], accessories: [lamp] });
    expect(when).toBe(at);
  });

  it('forwards the chosen appearance to every renderer, separately from the program settings', async () => {
    const appearance = { theme: 'blue', chart: 'dial' } as const;
    const styled = { ...tile, appearance, program: { ...tile.program, readyMade: 'home-temperature' } };
    for (const view of ['picture', 'glance', 'card'] as const) {
      await drawProgramTile(styled, { accessories: [lamp] }, { width: 640, height: 360, view }, 'jpeg');
      expect(engine.draw).toHaveBeenLastCalledWith({ ...styled.program, appearance },
        expect.objectContaining({ settings: { rooms: 2, title: 'Hi' } }), expect.objectContaining({ view: 'glance' }), 'jpeg');
    }
  });

  it('draws through the engine, and says so when a tile has no program', async () => {
    await drawProgramTile(tile, { accessories: [lamp] }, { width: 640, height: 360 }, 'jpeg');
    // Whatever is asked for, the tile's one picture is what is drawn.
    expect(engine.draw).toHaveBeenCalledWith({ source: tile.program.source }, expect.objectContaining({ settings: { rooms: 2, title: 'Hi' } }), { width: 640, height: 360, view: 'glance' }, 'jpeg');
    const none = await drawProgramTile({ kind: 'parts' }, { accessories: [] }, { width: 1, height: 1 });
    expect(none.problems[0].kind).toBe('error');
  });
});

describe('a tile is one picture', () => {
  const plain = { settings: {}, sources: {}, history: {}, views: [] } as TileManifest;
  const apart = { ...plain, views: ['opened', 'card'] } as TileManifest;

  it('is drawn as the picture a room shows, whichever view asked', () => {
    // The relay's whole picture keeps its size; it is the room's picture all the same.
    expect(sizeToDraw(plain, { width: 1280, height: 720, view: 'picture' })).toEqual({ size: { width: 1280, height: 720, view: 'glance' }, oneView: true });
    expect(sizeToDraw(plain, { width: 1280, height: 720, view: 'glance' })).toEqual({ size: { width: 1280, height: 720, view: 'glance' }, oneView: true });
    // A card is any shape, and the picture is not: it is drawn as a picture and placed.
    expect(sizeToDraw(plain, { width: 172, height: 105, view: 'card', inset: { bottom: 40 } })).toEqual({ size: { width: 640, height: 360, view: 'glance' }, oneView: true });
    expect(sizeToDraw(null, { width: 640, height: 360 })).toEqual({ size: { width: 640, height: 360, view: 'glance' }, oneView: true });
  });

  it('is drawn apart only where the program says it draws that view apart', () => {
    const card = { width: 172, height: 105, view: 'card' as const, inset: { bottom: 40 } };
    expect(sizeToDraw(apart, card)).toEqual({ size: card, oneView: false });
    expect(sizeToDraw(apart, { width: 1280, height: 720, view: 'picture' })).toEqual({ size: { width: 1280, height: 720, view: 'picture' }, oneView: false });
    // The room's picture is never anything else.
    expect(sizeToDraw(apart, { width: 1280, height: 720, view: 'glance' }).oneView).toBe(true);
    // Opened apart leaves the card as the one picture.
    expect(sizeToDraw({ ...plain, views: ['opened'] }, card).oneView).toBe(true);
  });

  it('says so, and says when what it asked for was still on its way', async () => {
    engine.draw.mockResolvedValue({ picture: { format: 'svg', data: '<svg></svg>', width: 640, height: 360 }, html: '<p>x</p>', problems: [] });
    const drawn = await drawProgramTile(tile, { accessories: [lamp] }, { width: 300, height: 200, view: 'card' });
    expect(drawn.oneView).toBe(true);
    expect(drawn.waiting).toBe(false);
  });

  it('is placed in a box of any shape with the middle that survives every crop kept whole', () => {
    // 16:9: fills the width, a little of the top and foot outside.
    expect(placeOnePicture({ width: 480, height: 270 })).toEqual({ width: 640, height: 360, left: -80, top: -45 });
    // Squarer than 4:3: the middle's width is the box's, with the tile's ground above and below.
    const tall = placeOnePicture({ width: 240, height: 400 });
    expect(tall.width).toBeCloseTo(320); expect(tall.left).toBeCloseTo(-40); expect(tall.top).toBeCloseTo(110);
    // Very wide: the middle's height is the box's.
    const wide = placeOnePicture({ width: 900, height: 120 });
    expect(wide.height).toBeCloseTo(180); expect(wide.top).toBeCloseTo(-30); expect(wide.left).toBeCloseTo(290);
  });
});

describe('what comes back', () => {
  it('is put into words for someone who cannot see it', () => {
    expect(wordsOf('<div class="hc-tile"><div class="hc-head"><span>Doors &amp; locks</span></div><svg viewBox="0 0 1 1"><path d="M0 0"></path></svg><span>Back door</span> <span>Open</span></div>'))
      .toBe('Doors & locks Back door Open');
    expect(wordsOf(undefined)).toBe('');
  });

  it('is base64 for the Mac, however long', () => {
    expect(base64Of(new Uint8Array([72, 105]))).toBe('SGk=');
    const long = new Uint8Array(100_000).fill(65);
    expect(atob(base64Of(long)).length).toBe(100_000);
  });
});

describe('a room or an accessory chosen for a tile', () => {
  it('is stored under a key the server rewrites for the relay, and handed to the program as the id', () => {
    expect(storedSetting('room', 'R1')).toEqual({ roomId: 'R1' });
    expect(storedSetting('accessory', 'A1')).toEqual({ accessoryId: 'A1' });
    expect(storedSetting('text', 'hello')).toBe('hello');
    expect(storedSetting('room', undefined)).toBeUndefined();
    expect(chosenSettings({ room: { roomId: 'R1' }, lamp: { accessoryId: 'A1' }, words: 'hi', count: 3, old: 'R9', odd: { other: 1 }, none: null }))
      .toEqual({ room: 'R1', lamp: 'A1', words: 'hi', count: 3, old: 'R9', odd: { other: 1 }, none: null });
    expect(chosenSettings(undefined)).toEqual({});
  });

  it('reaches the program as the id', async () => {
    engine.check.mockResolvedValue({ manifest: { settings: { room: { kind: 'room' } }, sources: {} }, problems: [] });
    const input = await programInput({ kind: 'program', program: { source: 'export function draw() { /* room */ }' }, settings: { room: { roomId: 'r1' } } }, { accessories: [lamp] });
    expect(input.settings).toEqual({ room: 'r1' });
  });
});

describe('a tile written for a newer kit than this device has', () => {
  const newer = { kind: 'program' as const, program: { source: 'export function draw() {}', kit: KIT_VERSION + 1 } };

  it('is not run, and says the device is behind', async () => {
    expect(needsNewerHomecast(newer)).toBe(true);
    const drawing = await drawProgramTile(newer, { accessories: [] }, { width: 640, height: 360 });
    expect(drawing).toEqual({ problems: [{ kind: 'error', message: NEEDS_NEWER }] });
    expect(engine.draw).not.toHaveBeenCalled();
  });

  it('is drawn as usual when it was written for this kit, an older one, or does not say', async () => {
    for (const kit of [KIT_VERSION, 1, undefined, 'two' as unknown as number, Number.NaN]) {
      const tile = { kind: 'program' as const, program: { source: 'export function draw() {}', kit } };
      expect(needsNewerHomecast(tile)).toBe(false);
    }
    await drawProgramTile({ kind: 'program', program: { source: 'export function draw() {}', kit: KIT_VERSION } }, { accessories: [] }, { width: 640, height: 360 });
    expect(engine.draw).toHaveBeenCalledTimes(1);
  });
});
