// A program printed on the site is one somebody will paste into the code view.
// Every one in a blog post is run here, as the whole picture, as Apple Home
// crops it and as a small card, against a quiet home and a busy one.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { createCoreEngine } from '../core';
import { settingsFor } from '../manifest';
import { BUSY_HOME, HOME, TEST_ASSETS, input } from './assets';

const posts = fileURLToPath(new URL('../../../content/blog/', import.meta.url));
const published = readdirSync(posts).filter((file) => file.endsWith('.md')).flatMap((file) =>
  [...readFileSync(posts + file, 'utf8').matchAll(/```js\n([\s\S]*?)```/g)]
    .map((match) => match[1])
    .filter((source) => source.includes('export function draw'))
    .map((source, index) => ({ name: `${file} #${index + 1}`, source })));

const engine = createCoreEngine(TEST_ASSETS);
afterAll(() => engine.close());

describe('the tile programs printed in blog posts', () => {
  it('are found', () => {
    expect(published.length).toBeGreaterThan(0);
  });

  it.each(published)('$name runs and fits everywhere', async ({ source }) => {
    const checked = await engine.check({ source });
    expect(checked.problems).toEqual([]);
    for (const home of [HOME, BUSY_HOME, { name: 'New home', rooms: [], accessories: [] }]) {
      const given = input({ home: structuredClone(home), settings: settingsFor(checked.manifest!) });
      for (const size of [{ width: 640, height: 360 }, { width: 640, height: 360, view: 'glance' as const }, { width: 172, height: 105, view: 'card' as const, inset: { bottom: 46 } }]) {
        const drawn = await engine.draw({ source }, given, size);
        expect({ home: home.name, size, problems: drawn.problems }).toEqual({ home: home.name, size, problems: [] });
      }
    }
  });
});
