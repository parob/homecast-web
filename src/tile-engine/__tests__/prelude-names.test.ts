import { describe, expect, it } from 'vitest';
import PRELUDE from '../kit/prelude.js?raw';

/**
 * Every name a program can call. This list is a promise to whoever writes
 * programs: the guide a model reads before writing one documents exactly these
 * (homecast-cloud `server/homecast/api/tile_program_guide.py`, `HELPERS`).
 *
 * Adding, renaming or removing a helper fails here on purpose. Change this
 * list and that guide together, or the guide teaches a helper that is not
 * there, or never mentions one that is.
 */
const NAMES = [
  'html', 'esc', 'tile', 'faces', 'figure', 'words', 'line', 'rows', 'bars', 'columns', 'ring', 'cells', 'blocks', 'dots', 'side', 'stack', 'clock', 'span', 'round',
  'behind', 'graph', 'axis', 'daybars', 'days', 'noHistory',
];

describe('what a program can call', () => {
  it('is exactly the names the guide for program writers documents', () => {
    const given = /Object\.assign\(globalThis, \{([^}]*)\}\)/.exec(PRELUDE);
    expect(given).not.toBeNull();
    const names = given![1].split(',').map((name) => name.trim()).filter(Boolean);
    expect([...names].sort()).toEqual([...NAMES].sort());
  });
});
