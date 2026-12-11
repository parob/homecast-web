import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HomeKitAccessory } from '@/native/homekit-bridge';

const engine = { draw: vi.fn(), check: vi.fn(), close: vi.fn() };
vi.mock('@/tile-engine', async (real) => ({ ...(await real<typeof import('@/tile-engine')>()), tileEngine: () => engine }));
const history = vi.hoisted(() => ({ tileHistory: vi.fn() }));
vi.mock('../history', () => history);

import { KIT_VERSION } from '@/tile-engine';
import { NEEDS_NEWER, base64Of, chosenSettings, drawProgramTile, isProgramTile, needsNewerHomecast, programInput, storedSetting, wordsOf } from '../program';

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

  it('draws through the engine, and says so when a tile has no program', async () => {
    await drawProgramTile(tile, { accessories: [lamp] }, { width: 640, height: 360 }, 'jpeg');
    expect(engine.draw).toHaveBeenCalledWith({ source: tile.program.source }, expect.objectContaining({ settings: { rooms: 2, title: 'Hi' } }), { width: 640, height: 360 }, 'jpeg');
    const none = await drawProgramTile({ kind: 'parts' }, { accessories: [] }, { width: 1, height: 1 });
    expect(none.problems[0].kind).toBe('error');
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
