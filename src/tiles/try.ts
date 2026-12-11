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
import { tileEngine, type TileManifest, type TileProblem } from '@/tile-engine';
import { drawProgramTile, wordsOf, type TileHome } from './program';

/** The longest program that will be tried. A tile's program is a screenful, not a library. */
export const PROGRAM_LIMIT = 20_000;

/** The size a program is tried at. Every length in a tile is in em, so one size stands for all. */
const TRIED_AT = { width: 640, height: 360 } as const;
const VIEWS = ['picture', 'glance'] as const;

export interface TriedProblem extends TileProblem {
  /** Where it went wrong: the whole picture, Apple Home's cropped glance, or both. Absent for the program itself. */
  view?: 'picture' | 'glance' | 'both';
}

export interface TileTry {
  /** The program ran and drew both pictures. Problems that do not stop a picture leave this true. */
  ok: boolean;
  /** What the program declares. Absent when it could not be read. */
  manifest?: TileManifest;
  problems: TriedProblem[];
  /** What the tile says, in words: for judging whether it says what was wanted. */
  words: string;
}

const stops = (problem: TileProblem) => problem.kind === 'error' || problem.kind === 'too_slow';

export async function tryProgram(source: unknown, settings: unknown, home: TileHome, at: Date = new Date()): Promise<TileTry> {
  if (typeof source !== 'string' || !source.trim()) {
    return { ok: false, problems: [{ kind: 'error', message: 'There is no program to try.' }], words: '' };
  }
  if (source.length > PROGRAM_LIMIT) {
    return { ok: false, problems: [{ kind: 'error', message: `The program is longer than ${PROGRAM_LIMIT.toLocaleString('en-GB')} characters.` }], words: '' };
  }
  const checked = await tileEngine().check({ source });
  if (!checked.manifest) return { ok: false, problems: checked.problems, words: '' };

  const chosen = settings && typeof settings === 'object' && !Array.isArray(settings) ? settings as Record<string, unknown> : {};
  const tile = { kind: 'program' as const, program: { source }, settings: chosen };
  const drawn = await Promise.all(VIEWS.map((view) => drawProgramTile(tile, home, { ...TRIED_AT, view }, 'svg', at)));

  // The same thing wrong in both pictures is said once.
  const problems: TriedProblem[] = [];
  drawn.forEach((drawing, index) => {
    for (const problem of drawing.problems) {
      const same = problems.find((known) => known.kind === problem.kind && known.message === problem.message && known.line === problem.line);
      if (same) same.view = 'both';
      else problems.push({ ...problem, view: VIEWS[index] });
    }
  });
  return {
    ok: drawn.every((drawing) => !!drawing.picture) && !problems.some(stops),
    manifest: checked.manifest,
    problems,
    words: wordsOf(drawn[0].html ?? drawn[1].html),
  };
}
