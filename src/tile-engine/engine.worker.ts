/**
 * The engine, off the main thread. A program is someone else's code: here a
 * slow one holds up nothing but other tiles, and one that will not stop can be
 * ended from outside by ending this worker.
 */
import { BROWSER_ASSETS } from './assets.browser';
import { createCoreEngine } from './core';
import type { TileFormat, TileInput, TileProgram, TileSize } from './types';

export type EngineRequest =
  | { id: number; op: 'draw'; program: TileProgram; input: TileInput; size: TileSize; format: TileFormat }
  | { id: number; op: 'check'; program: TileProgram };

const engine = createCoreEngine(BROWSER_ASSETS);
const scope = self as unknown as { postMessage(message: unknown, transfer?: Transferable[]): void; onmessage: ((event: MessageEvent<EngineRequest>) => void) | null };

scope.onmessage = async (event) => {
  const request = event.data;
  if (request.op === 'check') {
    scope.postMessage({ id: request.id, result: await engine.check(request.program) });
    return;
  }
  const result = await engine.draw(request.program, request.input, request.size, request.format);
  const data = result.picture?.data;
  scope.postMessage({ id: request.id, result }, data instanceof Uint8Array ? [data.buffer as ArrayBuffer] : []);
};
