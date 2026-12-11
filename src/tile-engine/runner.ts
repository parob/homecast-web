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
import PRELUDE from './kit/prelude.js?raw';
import { BUTTON_LIMIT } from './manifest';
import { DEFAULT_LIMITS, type EngineLimits, type TileInput, type TileManifest, type TileProblem, type TileSetting, type TileSource } from './types';

export type Ran<T> = { ok: true; value: T } | { ok: false; problem: TileProblem };

const SETTING_KINDS = ['text', 'number', 'choice', 'switch', 'room', 'accessory'];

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
        `JSON.stringify({ settings: __mod.settings ?? {}, buttons: __mod.buttons ?? [], sources: __mod.sources ?? {}, draws: typeof __mod.draw === 'function' })`, 'check.js',
      )).consume((handle) => vm.getString(handle));
      const said = JSON.parse(text) as { settings: unknown; buttons: unknown; sources: unknown; draws: boolean };
      if (!said.draws) throw new ProgramError('The program does not export a draw function.');
      return manifestOf(said);
    });
  }

  /** The HTML the program draws for this input. */
  draw(source: string, input: TileInput): Ran<string> {
    return this.run(source, (vm) => {
      const given = vm.newString(JSON.stringify(input));
      vm.setProp(vm.global, '__in', given);
      given.dispose();
      const result = vm.unwrapResult(vm.evalCode(`__tile.text(__mod.draw(__tile.prepare(JSON.parse(__in))))`, 'draw.js'));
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

function manifestOf(said: { settings: unknown; buttons: unknown; sources: unknown }): TileManifest {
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
  const buttons = Array.isArray(said.buttons)
    ? [...new Set(said.buttons.filter((b): b is string => typeof b === 'string' && !!b.trim()).map((b) => b.trim()))].slice(0, BUTTON_LIMIT)
    : [];
  const sources: Record<string, TileSource> = {};
  if (said.sources && typeof said.sources === 'object') {
    for (const [name, raw] of Object.entries(said.sources as Record<string, Record<string, unknown>>)) {
      if (!raw || typeof raw.address !== 'string' || !/^https:\/\//i.test(raw.address)) continue;
      sources[name] = { address: raw.address, ...(typeof raw.every === 'string' ? { every: raw.every } : {}) };
    }
  }
  return { settings, buttons, sources };
}
