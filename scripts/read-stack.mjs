#!/usr/bin/env node
/**
 * Turn a minified crash report back into files and lines.
 *
 *   node scripts/read-stack.mjs <maps> < stack.txt
 *
 * <maps> is the release's `crash-maps` artifact from homecast-cloud's web
 * deploy, unpacked, or dist-maps/ from a local build of the same commits
 * (see crashMapsPlugin in vite.config.ts). A frame is matched to its map by
 * the chunk's hashed name, so the wrong release finds nothing rather than
 * naming the wrong line.
 */
import { readFileSync, existsSync } from 'node:fs';
import { SourceMap } from 'node:module';
import path from 'node:path';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node scripts/read-stack.mjs <maps folder> < stack.txt');
  process.exit(1);
}

const maps = new Map();
function mapFor(chunk) {
  if (!maps.has(chunk)) {
    const file = path.join(dir, `${chunk}.map`);
    maps.set(chunk, existsSync(file) ? new SourceMap(JSON.parse(readFileSync(file, 'utf8'))) : null);
  }
  return maps.get(chunk);
}

for (const line of readFileSync(0, 'utf8').split('\n')) {
  const frame = line.match(/([\w.-]+\.js):(\d+):(\d+)/);
  const map = frame && mapFor(frame[1]);
  const at = map?.findEntry(Number(frame[2]) - 1, Number(frame[3]) - 1);
  if (!at?.originalSource) {
    console.log(frame && !map ? `${line}   (no map for ${frame[1]})` : line);
    continue;
  }
  const source = at.originalSource.replace(/^(\.\.\/)+/, '');
  console.log(`    ${source}:${at.originalLine + 1}:${at.originalColumn + 1}`);
}
