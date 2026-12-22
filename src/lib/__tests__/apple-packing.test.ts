import { describe, expect, it } from 'vitest';
import { packAppleTiles } from '../apple-packing';

const T = true, s = false;
const at = (tall: boolean[], columns: number) => packAppleTiles(tall, columns).map(c => `${c.row}/${c.column}/${c.span}`);

describe('packAppleTiles', () => {
  it('stacks two small tiles between two tall ones, as a living room in the Home app', () => {
    expect(at([T, s, s, T], 3)).toEqual(['1/1/2', '1/2/1', '2/2/1', '1/3/2']);
  });
  it('leaves a lone small tile at the top of its column', () => {
    expect(at([s, T], 3)).toEqual(['1/1/1', '1/2/2']);
    expect(at([T, T, s], 3)).toEqual(['1/1/2', '1/2/2', '1/3/1']);
  });
  it('runs small tiles across when nothing in the row is tall', () => {
    expect(at([s, s, s, s], 3)).toEqual(['1/1/1', '1/2/1', '1/3/1', '2/1/1']);
  });
  it('gives every tile its own cells at any width', () => {
    const tall = [s, T, s, s, s, T, T, s, s, s, s, s, T, s];
    for (let columns = 1; columns <= 6; columns++) {
      const cells = packAppleTiles(tall, columns);
      expect(cells).toHaveLength(tall.length);
      const used = cells.flatMap(c => Array.from({ length: c.span }, (_, i) => `${c.row + i}/${c.column}`));
      expect(new Set(used).size).toBe(used.length);
      expect(Math.max(...cells.map(c => c.column))).toBeLessThanOrEqual(columns);
    }
  });
  it('does not loop on a grid that has no width yet', () => {
    expect(at([T, s], 0)).toEqual(['1/1/2', '3/1/1']);
  });
});
