/**
 * Runs a tile's program, sealed.
 *
 * The program runs in QuickJS, a whole JavaScript engine compiled to
 * WebAssembly. Inside it there is no page, no network and no storage: not
 * hidden, absent. Nothing of the host is handed in but text. The input goes in
 * as JSON and the HTML comes out as a string, so there is no object of ours
 * for a program to reach through. Each run gets a new engine with a limit on
 * its time and its memory, and is thrown away afterwards.
 */
import { newQuickJSWASMModuleFromVariant, newVariant, shouldInterruptAfterDeadline, type QuickJSContext, type QuickJSWASMModule } from 'quickjs-emscripten-core';
import RELEASE_SYNC from '@jitl/quickjs-wasmfile-release-sync';
import type { TilePalette, tileArtwork } from './appearance';
import PRELUDE from './kit/prelude.js?raw';
import { HISTORY_LIMITS } from './manifest';
import { DEFAULT_LIMITS, type EngineLimits, type OtherView, type TileHistoryAs, type TileHistoryAsk, type TileHistoryOf, type TileInput, type TileManifest, type TileProblem, type TileSetting, type TileSource } from './types';

export type Ran<T> = { ok: true; value: T } | { ok: false; problem: TileProblem };

const SETTING_KINDS = ['text', 'number', 'choice', 'switch', 'room', 'accessory'];
/** The most addresses one tile may have fetched for it. */
const SOURCE_LIMIT = 4;
const HISTORY_AS: readonly string[] = ['average', 'low', 'high', 'total', 'each'] satisfies TileHistoryAs[];

export class ProgramRunner {
  private constructor(private readonly quickjs: QuickJSWASMModule, private readonly limits: EngineLimits) {}

  static async load(wasm: ArrayBuffer, limits: EngineLimits = DEFAULT_LIMITS): Promise<ProgramRunner> {
    const quickjs = await newQuickJSWASMModuleFromVariant(newVariant(RELEASE_SYNC, { wasmBinary: wasm }));
    return new ProgramRunner(quickjs, limits);
  }

  /** What the program declares, without drawing. */
  check(source: string): Ran<TileManifest> {
    return this.run(source, (vm) => {
      const text = vm.unwrapResult(vm.evalCode(
        `JSON.stringify({ settings: __mod.settings ?? {}, sources: __mod.sources ?? {}, history: __mod.history ?? {}, views: __mod.views ?? [], draws: typeof __mod.draw === 'function' })`, 'check.js',
      )).consume((handle) => vm.getString(handle));
      const said = JSON.parse(text) as { settings: unknown; sources: unknown; history: unknown; views: unknown; draws: boolean };
      if (!said.draws) throw new ProgramError('The program does not export a draw function.');
      return manifestOf(said);
    });
  }

  /** The HTML the program draws for this input. */
  draw(source: string, input: TileInput, palette?: TilePalette & { preset?: string; art: ReturnType<typeof tileArtwork> }): Ran<string> {
    return this.run(source, (vm) => {
      const given = vm.newString(JSON.stringify({ input, palette }));
      vm.setProp(vm.global, '__in', given);
      given.dispose();
      const result = vm.unwrapResult(vm.evalCode(`__tile.text(__mod.draw(__tile.prepare(JSON.parse(__in), __mod.history)))`, 'draw.js'));
      const html = vm.getString(result);
      result.dispose();
      if (typeof html !== 'string' || !html.trim()) throw new ProgramError('The program drew nothing.');
      if (html.length > this.limits.htmlBytes) throw new ProgramError('The program drew more than a tile can hold.');
      return html;
    });
  }

  private run<T>(source: string, then: (vm: QuickJSContext) => T): Ran<T> {
    const runtime = this.quickjs.newRuntime();
    runtime.setMemoryLimit(this.limits.memoryBytes);
    runtime.setMaxStackSize(256 * 1024);
    const vm = runtime.newContext();
    let started = Date.now();
    try {
      vm.unwrapResult(vm.evalCode(PRELUDE, 'kit.js')).dispose();
      // The clock is the program's: what is ours to load (the engine waking, the kit) is not held against it.
      started = Date.now();
      runtime.setInterruptHandler(shouldInterruptAfterDeadline(started + this.limits.milliseconds));
      const module = vm.unwrapResult(vm.evalCode(source, 'tile.js', { type: 'module' }));
      vm.setProp(vm.global, '__mod', module);
      module.dispose();
      return { ok: true, value: then(vm) };
    } catch (error) {
      return { ok: false, problem: problemOf(error, Date.now() - started >= this.limits.milliseconds) };
    } finally {
      try { vm.dispose(); runtime.dispose(); } catch { /* a program that ran out of memory can leave handles behind */ }
    }
  }
}

class ProgramError extends Error {}

function problemOf(error: unknown, outOfTime: boolean): TileProblem {
  if (error instanceof ProgramError) return { kind: 'error', message: error.message };
  const thrown = error as { name?: string; message?: string; stack?: string; cause?: { name?: string; message?: string; stack?: string } };
  const inner = thrown?.cause ?? thrown;
  const message = String(inner?.message ?? thrown?.message ?? error);
  if (outOfTime && /interrupted/i.test(message)) return { kind: 'too_slow', message: 'The program took too long and was stopped.' };
  const where = /tile\.js:(\d+)/.exec(String(inner?.stack ?? thrown?.stack ?? ''));
  const name = inner?.name && inner.name !== 'Error' ? `${inner.name}: ` : '';
  return { kind: 'error', message: `${name}${message}`.slice(0, 300), ...(where ? { line: Number(where[1]) } : {}) };
}

/** How far back, in hours, from the way a program writes it: "24 h", "36 hours", "7 days". Never further than the limit. */
function hoursOf(span: unknown): number | null {
  if (span === undefined) return 24;
  const said = typeof span === 'string' ? /^\s*(\d+(?:\.\d+)?)\s*(h|hours?|d|days?)\s*$/i.exec(span) : null;
  if (!said) return null;
  const hours = Number(said[1]) * (said[2].toLowerCase().startsWith('d') ? 24 : 1);
  return hours > 0 ? Math.min(HISTORY_LIMITS.hours, Math.max(1, hours)) : null;
}

/** What a stretch of history is of: the home, or one room or one accessory, named by its id or by a setting. */
function historyOf(of: unknown): TileHistoryOf | null {
  if (of === undefined || of === 'home') return 'home';
  if (!of || typeof of !== 'object') return null;
  const { room, accessory } = of as { room?: unknown; accessory?: unknown };
  const named = (name: unknown): name is string => typeof name === 'string' && !!name.trim() && name.length <= 80;
  if (named(room) && accessory === undefined) return { room: room.trim() };
  if (named(accessory) && room === undefined) return { accessory: accessory.trim() };
  return null;
}

function manifestOf(said: { settings: unknown; sources: unknown; history?: unknown; views?: unknown }): TileManifest {
  const settings: Record<string, TileSetting> = {};
  if (said.settings && typeof said.settings === 'object') {
    for (const [name, raw] of Object.entries(said.settings as Record<string, Record<string, unknown>>)) {
      if (!raw || typeof raw !== 'object' || !SETTING_KINDS.includes(String(raw.kind))) continue;
      settings[name] = {
        kind: raw.kind as TileSetting['kind'],
        ...(typeof raw.label === 'string' ? { label: raw.label } : {}),
        ...(raw.default !== undefined ? { default: raw.default } : {}),
        ...(Array.isArray(raw.choices) ? { choices: raw.choices.filter((c): c is string => typeof c === 'string') } : {}),
      };
    }
  }
  const sources: Record<string, TileSource> = {};
  if (said.sources && typeof said.sources === 'object') {
    for (const [name, raw] of Object.entries(said.sources as Record<string, Record<string, unknown>>)) {
      if (!raw || typeof raw.address !== 'string' || !/^https:\/\//i.test(raw.address)) continue;
      if (Object.keys(sources).length >= SOURCE_LIMIT || raw.address.length > 2000) continue;
      sources[name] = { address: raw.address, ...(typeof raw.every === 'string' ? { every: raw.every } : {}) };
    }
  }
  const history: Record<string, TileHistoryAsk> = {};
  if (said.history && typeof said.history === 'object') {
    for (const [name, raw] of Object.entries(said.history as Record<string, Record<string, unknown>>)) {
      if (Object.keys(history).length >= HISTORY_LIMITS.asks) break;
      if (!raw || typeof raw !== 'object' || typeof raw.reading !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/i.test(raw.reading)) continue;
      const of = historyOf(raw.of);
      const hours = hoursOf(raw.span);
      const as = raw.as === undefined ? 'average' : raw.as;
      if (!of || hours === null || typeof as !== 'string' || !HISTORY_AS.includes(as)) continue;
      history[name] = { reading: raw.reading, of, hours, as: as as TileHistoryAs };
    }
  }
  // The other views a program draws apart from its one picture: named, each once, and nothing else.
  const views = (Array.isArray(said.views) ? said.views : []).filter((view, at, all): view is OtherView => (view === 'opened' || view === 'card') && all.indexOf(view) === at);
  return { settings, sources, history, views };
}
