import { describe, expect, it } from 'vitest';
import { shardFiles } from '../../../screenshots/shards';

const split = (files: string[], seconds: Record<string, number>, total: number) =>
  Array.from({ length: total }, (_, index) => shardFiles(files, seconds, index + 1, total));

describe('splitting the browser specs', () => {
  it('runs every spec exactly once, timed or not', () => {
    const files = ['a', 'b', 'c', 'd', 'new', 'newer'];
    expect(split(files, { a: 50, b: 20, c: 20, d: 1, gone: 90 }, 3).flat().sort()).toEqual([...files].sort());
  });
  it('gives each machine about the same time, not the same number', () => {
    const seconds = { slow: 60, a: 20, b: 20, c: 20 };
    expect(split(Object.keys(seconds), seconds, 2)).toEqual([['slow'], ['a', 'b', 'c']]);
  });
  it('is the same split whatever order the files are listed in', () => {
    const seconds = { a: 5, b: 5, c: 5 };
    expect(split(['c', 'a', 'b'], seconds, 2)).toEqual(split(['a', 'b', 'c'], seconds, 2));
  });
  it('refuses a shard that would silently run nothing', () => {
    expect(() => shardFiles(['a'], {}, 5, 4)).toThrow();
    expect(() => shardFiles(['a'], {}, NaN, 4)).toThrow();
  });
});
