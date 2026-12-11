/** The engine's files, read from disk for tests. */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { EngineAssets, HomeSnapshot, TileHistory, TileHistoryPoint, TileInput } from '../types';

const require = createRequire(import.meta.url);
const bytes = (path: string): ArrayBuffer => {
  const file = readFileSync(require.resolve(path));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
};

export const TEST_ASSETS: EngineAssets = {
  quickjs: async () => bytes('@jitl/quickjs-wasmfile-release-sync/wasm'),
  takumi: async () => bytes('@takumi-rs/wasm/takumi_wasm_bg.wasm'),
  fonts: async () => [400, 600, 700].map((weight) => ({ name: 'Inter', weight, data: bytes(`@fontsource/inter/files/inter-latin-${weight}-normal.woff2`) })),
  moreFonts: async (part) => [400, 600, 700].map((weight) => ({ weight, data: bytes(`@fontsource/inter/files/inter-${part}-${weight}-normal.woff2`) })),
};

export const HOME: HomeSnapshot = {
  name: 'County Hall',
  rooms: [{ id: 'r1', name: 'Living' }, { id: 'r2', name: 'Kitchen' }, { id: 'r3', name: 'Bedroom 2' }, { id: 'r4', name: 'Hall' }, { id: 'r5', name: 'Garage' }],
  accessories: [
    { id: 'a1', name: 'Living Sensor', kind: 'sensor', roomId: 'r1', room: 'Living', reachable: true, readings: { temperature: 22.4, humidity: 48 } },
    { id: 'a2', name: 'Ceiling Light', kind: 'light', roomId: 'r1', room: 'Living', reachable: true, readings: { on: true, brightness: 80 } },
    { id: 'a3', name: 'Kitchen Sensor', kind: 'sensor', roomId: 'r2', room: 'Kitchen', reachable: true, readings: { temperature: 21, humidity: 51 } },
    { id: 'a4', name: 'Back Door', kind: 'door', roomId: 'r2', room: 'Kitchen', reachable: true, readings: { open: true } },
    { id: 'a5', name: 'Wardrobe Motion Sensor', kind: 'sensor', roomId: 'r3', room: 'Bedroom 2', reachable: true, readings: { temperature: 19.6, motion: false } },
    { id: 'a6', name: 'Front Door', kind: 'lock', roomId: 'r4', room: 'Hall', reachable: true, readings: { locked: true, temperature: 18.1 } },
    { id: 'a7', name: 'Hall Light', kind: 'light', roomId: 'r4', room: 'Hall', reachable: true, readings: { on: false } },
    { id: 'a8', name: 'Garage Door', kind: 'garage', roomId: 'r5', room: 'Garage', reachable: true, readings: { open: false } },
    { id: 'a9', name: 'Sink Sensor', kind: 'sensor', roomId: 'r2', room: 'Kitchen', reachable: true, readings: { leak: false, battery: 14, low_battery: true } },
    { id: 'a10', name: 'Hall Blinds', kind: 'blind', roomId: 'r4', room: 'Hall', reachable: true, readings: { position: 60, battery: 71, low_battery: false } },
  ],
};

/**
 * A home shaped like a real one: eight rooms, long names, eight lights on, things not
 * responding and batteries low. The first real relay to try the ready-made tiles had a home
 * like this, and three of them did not fit it.
 */
export const BUSY_HOME: HomeSnapshot = (() => {
  const rooms = [['b1', 'Bedroom 1'], ['b2', 'Bedroom 2'], ['lv', 'Living'], ['kt', 'Kitchen'], ['ba', 'Bathroom 1'], ['en', 'Bedroom 2 Ensuite'], ['au', 'Automations'], ['hl', 'Hallway']].map(([id, name]) => ({ id, name }));
  const name = (id: string) => rooms.find((room) => room.id === id)!.name;
  let n = 0;
  const one = (label: string, kind: string, roomId: string, readings: Record<string, string | number | boolean | null>, reachable = true) =>
    ({ id: 'x' + n++, name: label, kind, roomId, room: name(roomId), reachable, readings });
  return {
    name: 'County Hall',
    rooms,
    accessories: [
      one('Bedroom 1 Thermostat', 'thermostat', 'b1', { temperature: 16, humidity: 54 }),
      one('Bedroom 2 Air Conditioner', 'thermostat', 'b2', { temperature: 17.9, humidity: 49 }),
      one('Living Room Thermostat', 'thermostat', 'lv', { temperature: 17.6 }),
      one('Kitchen Sensor', 'sensor', 'kt', { temperature: 19.1, humidity: 51 }),
      one('Bathroom 1 Heating', 'thermostat', 'ba', { temperature: 24.6, battery: 10, low_battery: true }),
      one('Bedroom 2 Ensuite Heating', 'thermostat', 'en', { temperature: 19.6, battery: 10, low_battery: true }),
      ...['Living Room Spot 2', 'Bedroom 2 Wardrobe Spot', 'Living Room Spot 1', 'Living Room Spot 3', 'Kitchen Under Cabinet Lights', 'Hallway Ceiling Light', 'Bedroom 1 Bedside Lamp', 'Bathroom 1 Mirror Light']
        .map((label, i) => one(label, 'light', ['lv', 'b2', 'lv', 'lv', 'kt', 'hl', 'b1', 'ba'][i], { on: true })),
      one('Bedroom 2 Air Conditioner Power', 'switch', 'au', { on: false }, false),
      one('Bedroom CA72', 'sensor', 'b2', { motion: false }, false),
      one('Bedroom 2 Dimmer Switch 1', 'switch', 'b2', { battery: 1, low_battery: true }),
      one('Living Room Dimmer Switch', 'switch', 'lv', { battery: 32, low_battery: false }),
      one('Front Door Lock', 'lock', 'hl', { locked: true, battery: 64 }),
      one('Living Room Balcony Door Sensor', 'contact', 'lv', { open: false, battery: 80 }),
      one('Bedroom 2 Wardrobe Motion Sensor', 'sensor', 'b2', { motion: false, battery: 71 }),
    ],
  };
})();

/** 07:10 on Thursday 10 December 2026, in a place on UTC. */
export const AT = { ms: Date.UTC(2026, 11, 10, 7, 10), offsetMinutes: 0 };

export function input(over: Partial<TileInput> = {}): TileInput {
  return { home: structuredClone(HOME), settings: {}, sources: {}, history: {}, now: AT, ...over };
}

/** A line that rises and falls once a day around `middle`, ending at `AT`. */
export function line(hours: number, middle: number, swing = 1.5, shift = 0): TileHistoryPoint[] {
  const points = 96;
  const from = AT.ms - hours * 3_600_000;
  return Array.from({ length: points }, (_, i) => {
    const t = from + (hours * 3_600_000 * i) / (points - 1);
    return { t, v: Math.round((middle + swing * Math.sin((t / 86_400_000 + shift) * 2 * Math.PI)) * 100) / 100 };
  });
}

/** A stretch of recorded history ending at `AT`, as a host hands it over. */
export function stretch(hours: number, over: Partial<TileHistory> = {}): TileHistory {
  return { from: AT.ms - hours * 3_600_000, to: AT.ms, name: 'County Hall', points: line(hours, 20.3), count: 1, unit: '°', ...over };
}
