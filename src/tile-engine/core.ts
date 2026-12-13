/**
 * The engine itself: a program and its input in, a picture out.
 *
 * It runs wherever it is given its two WebAssembly files and its fonts: in a
 * worker for the app, and directly in a test. Loading waits until the first
 * tile is drawn, so an app with no tiles never downloads any of it.
 */
import { defaultTheme, tileArtwork, tilePalette } from './appearance';
import { readyMadeTile } from './presets';
import { Painter } from './painter';
import { ProgramRunner } from './runner';
import { DEFAULT_LIMITS, type EngineAssets, type EngineLimits, type TileChecked, type TileDrawing, type TileEngine, type TileFormat, type TileInput, type TileProgram, type TileSize } from './types';

export function createCoreEngine(assets: EngineAssets, limits: EngineLimits = DEFAULT_LIMITS): TileEngine {
  let runner: Promise<ProgramRunner> | null = null;
  let painter: Promise<Painter> | null = null;
  const theRunner = () => (runner ??= assets.quickjs().then((wasm) => ProgramRunner.load(wasm, limits)).catch((error) => { runner = null; throw error; }));
  const thePainter = () => (painter ??= Painter.load(assets).catch((error) => { painter = null; throw error; }));

  return {
    async draw(program: TileProgram, input: TileInput, size: TileSize, format: TileFormat = 'svg'): Promise<TileDrawing> {
      try {
        // Which picture this is, for a program that draws its views apart: the one a tile has unless the size asks for another.
        const view = input.view ?? (size.view === 'card' ? 'card' : size.view === 'glance' ? 'tile' : 'opened');
        const preset = readyMadeTile(program.readyMade ?? '');
        const palette = tilePalette(program.appearance, defaultTheme(preset?.id));
        const layout = preset?.source === program.source ? preset.id : undefined;
        const ran = (await theRunner()).draw(program.source, { ...input, view }, {
          ...palette, preset: layout, art: tileArtwork(palette),
          chart: size.view === 'card' ? 'original' : palette.chart,
        });
        if (ran.ok === false) return { problems: [ran.problem] };
        const { picture, problems } = await (await thePainter()).paint(ran.value, size, format, palette);
        return { picture, html: ran.value, problems };
      } catch (error) {
        return { problems: [{ kind: 'error', message: `The tile could not be drawn: ${String((error as Error)?.message ?? error).slice(0, 200)}` }] };
      }
    },
    async check(program: TileProgram): Promise<TileChecked> {
      try {
        const ran = (await theRunner()).check(program.source);
        return ran.ok === false ? { problems: [ran.problem] } : { manifest: ran.value, problems: [] };
      } catch (error) {
        return { problems: [{ kind: 'error', message: `The program could not be read: ${String((error as Error)?.message ?? error).slice(0, 200)}` }] };
      }
    },
    close(): void {
      void painter?.then((p) => p.close()).catch(() => undefined);
      runner = null;
      painter = null;
    },
  };
}
