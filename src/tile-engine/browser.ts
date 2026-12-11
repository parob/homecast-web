/**
 * The engine as the app uses it: one worker, started the first time a tile is
 * drawn, asked one thing at a time.
 *
 * One thing at a time is what makes the watch on it fair: a request is timed
 * from when it starts, not from when it joined a queue. A request that
 * outlasts the watch ends the worker, since a program inside a native call
 * cannot be interrupted from within, and the next request starts a new one.
 */
import type { TileChecked, TileDrawing, TileEngine, TileFormat, TileInput, TileProgram, TileSize } from './types';
import type { EngineRequest } from './engine.worker';

/** How long one request may take once the engine is loaded. */
const WATCH_MS = 3000;
/** How long the first request may take: it downloads the engine. */
const FIRST_WATCH_MS = 60_000;

type Ask = { op: 'draw'; program: TileProgram; input: TileInput; size: TileSize; format: TileFormat } | { op: 'check'; program: TileProgram };

class WorkerEngine implements TileEngine {
  private worker: Worker | null = null;
  private loaded = false;
  private queue: Promise<unknown> = Promise.resolve();
  private next = 1;

  draw(program: TileProgram, input: TileInput, size: TileSize, format: TileFormat = 'svg'): Promise<TileDrawing> {
    return this.ask<TileDrawing>({ op: 'draw', program, input, size, format });
  }

  check(program: TileProgram): Promise<TileChecked> {
    return this.ask<TileChecked>({ op: 'check', program });
  }

  close(): void {
    this.worker?.terminate();
    this.worker = null;
    this.loaded = false;
  }

  private ask<T extends { problems: TileDrawing['problems'] }>(ask: Ask): Promise<T> {
    const run = () => new Promise<T>((resolve) => {
      let worker: Worker;
      try {
        worker = this.worker ??= new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
      } catch (error) {
        resolve({ problems: [{ kind: 'error', message: `Tiles cannot be drawn here: ${String((error as Error)?.message ?? error)}` }] } as T);
        return;
      }
      const id = this.next++;
      const finish = (result: T) => {
        clearTimeout(watch);
        worker.removeEventListener('message', heard);
        worker.removeEventListener('error', failed);
        resolve(result);
      };
      const heard = (event: MessageEvent<{ id: number; result: T }>) => {
        if (event.data?.id !== id) return;
        this.loaded = true;
        finish(event.data.result);
      };
      const failed = (event: ErrorEvent) => {
        this.close();
        finish({ problems: [{ kind: 'error', message: `The tile engine stopped: ${event.message || 'it could not be loaded'}` }] } as T);
      };
      const watch = setTimeout(() => {
        this.close();
        finish({ problems: [{ kind: 'too_slow', message: 'The program took too long and was stopped.' }] } as T);
      }, this.loaded ? WATCH_MS : FIRST_WATCH_MS);
      worker.addEventListener('message', heard);
      worker.addEventListener('error', failed);
      worker.postMessage({ id, ...ask } satisfies EngineRequest);
    });
    const result = this.queue.then(run, run);
    this.queue = result;
    return result;
  }
}

let shared: TileEngine | null = null;

/** The app's one engine. Nothing is loaded until it is first asked to draw. */
export function tileEngine(): TileEngine {
  return (shared ??= new WorkerEngine());
}
