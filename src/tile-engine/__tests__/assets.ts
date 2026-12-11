/** The engine's files, read from disk for tests. */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { EngineAssets, HomeSnapshot, TileInput } from '../types';

const require = createRequire(import.meta.url);
const bytes = (path: string): ArrayBuffer => {
  const file = readFileSync(require.resolve(path));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
};

export const TEST_ASSETS: EngineAssets = {
  quickjs: async () => bytes('@jitl/quickjs-wasmfile-release-sync/wasm'),
  takumi: async () => bytes('@takumi-rs/wasm/takumi_wasm_bg.wasm'),
  fonts: async () => [400, 600, 700].map((weight) => ({ name: 'Inter', weight, data: bytes(`@fontsource/inter/files/inter-latin-${weight}-normal.woff2`) })),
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

/** 07:10 on Thursday 10 December 2026, in a place on UTC. */
export const AT = { ms: Date.UTC(2026, 11, 10, 7, 10), offsetMinutes: 0 };

export function input(over: Partial<TileInput> = {}): TileInput {
  return { home: structuredClone(HOME), settings: {}, sources: {}, now: AT, ...over };
}
