/**
 * Trying a tile's program before it is kept.
 *
 * Someone who writes a program (Agent, or a person in the code view) needs to
 * know whether it runs and what it drew before the tile is saved. This runs
 * it against a home through the engine, as the whole picture and as the
 * glance Apple Home crops it to, and says what went wrong in each.
 *
 * Nothing is saved and nothing is shown. Pure but for the engine: the home is
 * handed in.
 */
import { KIT_VERSION, tileEngine, type TileManifest, type TileProblem, type TileSize } from '@/tile-engine';
import { drawProgramTile, programInput, wordsOf, type TileHome } from './program';
import { STILL_FETCHING } from './sources';

/** The longest program that will be tried. A tile's program is a screenful, not a library. */
export const PROGRAM_LIMIT = 20_000;

/** The size a program is tried at. Every length in a tile is in em, so one size stands for all. */
const TRIED_AT = { width: 640, height: 360 } as const;
/**
 * The three ways a tile is seen: whole, as the glance Apple Home crops it to,
 * and as a small card on a phone, with the card's own name written across its
 * foot. Five rows fit the first two and not the third.
 */
const VIEWS = ['picture', 'glance', 'card'] as const;
const SIZES: Record<(typeof VIEWS)[number], TileSize> = {
  picture: { ...TRIED_AT, view: 'picture' },
  glance: { ...TRIED_AT, view: 'glance' },
  card: { width: 172, height: 105, view: 'card', inset: { bottom: 46 } },
};

export interface TriedProblem extends TileProblem {
  /**
   * Where it went wrong: the whole picture, Apple Home's cropped glance, both of
   * those, or a small card. Absent for the program itself and for what is wrong
   * everywhere.
   */
  view?: 'picture' | 'glance' | 'both' | 'card';
}

export interface TileTry {
  /** The program ran and drew both pictures. Problems that do not stop a picture leave this true. */
  ok: boolean;
  /** What the program declares. Absent when it could not be read. */
  manifest?: TileManifest;
  problems: TriedProblem[];
  /** What the tile says, in words: for judging whether it says what was wanted. */
  words: string;
  /** The kit it was tried with, to be kept with the program: a device with an older one says it is behind. */
  kit: number;
}

const stops = (problem: TileProblem) => problem.kind === 'error' || problem.kind === 'too_slow';

/**
 * How long a trial waits for what the program asked for. A picture never
 * waits: history still being read is drawn as "Reading history" and is there
 * the next time. A trial is read once, by someone judging what the tile says,
 * so it waits for the history and the addresses to arrive, up to this long.
 */
export const SETTLE_MS = 12_000;
const SETTLE_STEP_MS = 400;

/** Wait until nothing the program asked for is still on its way, or for as long as a trial may. */
async function settled(tile: Parameters<typeof programInput>[0], home: TileHome, at: Date): Promise<void> {
  const until = Date.now() + SETTLE_MS;
  for (;;) {
    const input = await programInput(tile, home, at);
    const waiting = Object.values(input.history ?? {}).some((one) => one.missing && one.reason === 'waiting')
      || Object.values(input.sources ?? {}).some((one) => one.ok === false && one.reason === STILL_FETCHING);
    if (!waiting || Date.now() >= until) return;
    await new Promise((resolve) => setTimeout(resolve, SETTLE_STEP_MS));
  }
}

export async function tryProgram(source: unknown, settings: unknown, home: TileHome, at: Date = new Date()): Promise<TileTry> {
  if (typeof source !== 'string' || !source.trim()) {
    return { ok: false, problems: [{ kind: 'error', message: 'There is no program to try.' }], words: '', kit: KIT_VERSION };
  }
  if (source.length > PROGRAM_LIMIT) {
    return { ok: false, problems: [{ kind: 'error', message: `The program is longer than ${PROGRAM_LIMIT.toLocaleString('en-GB')} characters.` }], words: '', kit: KIT_VERSION };
  }
  const checked = await tileEngine().check({ source });
  if (!checked.manifest) return { ok: false, problems: checked.problems, words: '', kit: KIT_VERSION };

  const chosen = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings as Record<string, unknown> : {};
  const tile = { kind: 'program' as const, program: { source }, settings: chosen };
  // Only a program that asks for history or an address has anything to wait for.
  if (Object.keys(checked.manifest.history ?? {}).length || Object.keys(checked.manifest.sources ?? {}).length) {
    try { await settled(tile, home, at); } catch { /* the drawing says what went wrong */ }
  }
  const drawn = await Promise.all(VIEWS.map((view) => drawProgramTile(tile, home, SIZES[view], 'svg', at)));

  // The same thing wrong in more than one picture is said once.
  const found: { problem: TileProblem; views: Set<(typeof VIEWS)[number]> }[] = [];
  drawn.forEach((drawing, index) => {
    for (const problem of drawing.problems) {
      const same = found.find((known) => known.problem.kind === problem.kind && known.problem.message === problem.message && known.problem.line === problem.line);
      if (same) same.views.add(VIEWS[index]);
      else found.push({ problem, views: new Set([VIEWS[index]]) });
    }
  });
  const problems: TriedProblem[] = found.map(({ problem, views }) => {
    if (views.size === 1) return { ...problem, view: [...views][0] };
    if (views.size === 2 && views.has('picture') && views.has('glance')) return { ...problem, view: 'both' as const };
    return { ...problem };
  });
  return {
    ok: drawn.every((drawing) => !!drawing.picture) && !problems.some(stops),
    manifest: checked.manifest,
    problems,
    words: wordsOf(drawn[0].html ?? drawn[1].html),
    kit: KIT_VERSION,
  };
}
