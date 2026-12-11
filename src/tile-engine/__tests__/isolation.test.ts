import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The engine is one folder that knows nothing about Homecast, and Homecast
 * knows it only by its front door. These two tests are what keep that true:
 * they read every import in the app.
 */
const ENGINE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = resolve(ENGINE, '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : files(path);
    return /\.(ts|tsx|js)$/.test(name) ? [path] : [];
  });
}

function imports(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  // Statements only, wherever a `from` can stand: `import x from`, `import 'x'`,
  // `export { x } from`, and the `} from` that ends an import spread over lines.
  // A program written out inside a test is not an import of ours.
  const patterns = [
    /^\s*import\s+(?:type\s+)?(?:[\w*${},\s]+\sfrom\s+)?['"]([^'"\n]+)['"]/gm,
    /^\s*export\s+(?:type\s+)?(?:\*|\{[^}\n]*\})\s*from\s+['"]([^'"\n]+)['"]/gm,
    /^\s*\}\s*from\s+['"]([^'"\n]+)['"]/gm,
  ];
  const statements = patterns.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[1]));
  const dynamic = [...text.matchAll(/^[^'"`\n]*\bimport\s*\(\s*['"]([^'"]+)['"]/gm)].map((match) => match[1]);
  return [...statements, ...dynamic];
}

/** The few packages the engine is built on. Anything else is a decision, made here. */
const ALLOWED_PACKAGES = ['quickjs-emscripten-core', '@jitl/quickjs-wasmfile-release-sync', '@takumi-rs/wasm', '@fontsource/inter', 'vitest', 'node:'];

describe('the tile engine and its seam hold only their own files', () => {
  // iCloud copies a file it cannot reconcile as "name 2.ts". Committed, a copy of a
  // ready-made tile or of a test is a second, stale one that nothing imports.
  it('has no copy of a file left beside it', () => {
    const copies = [...files(ENGINE), ...files(join(SRC, 'tiles'))].filter((file) => / \d+\.[a-z]+$/.test(file)).map((file) => relative(SRC, file));
    expect(copies).toEqual([]);
  });
});

describe('the tile engine stands alone', () => {
  it('imports nothing from the rest of the app', () => {
    const strays: string[] = [];
    for (const file of files(ENGINE)) {
      for (const what of imports(file)) {
        if (what.startsWith('.')) {
          const target = resolve(dirname(file), what.replace(/\?.*$/, ''));
          if (!target.startsWith(ENGINE)) strays.push(`${relative(SRC, file)} imports ${what}`);
        } else if (!ALLOWED_PACKAGES.some((allowed) => what.startsWith(allowed))) {
          strays.push(`${relative(SRC, file)} imports ${what}`);
        }
      }
    }
    expect(strays).toEqual([]);
  });

  it('is used by the rest of the app only through its front door', () => {
    const deep: string[] = [];
    for (const file of files(SRC)) {
      if (file.startsWith(ENGINE)) continue;
      for (const what of imports(file)) {
        const target = what.startsWith('@/') ? resolve(SRC, what.slice(2)) : what.startsWith('.') ? resolve(dirname(file), what) : null;
        if (target && target.startsWith(ENGINE) && target !== ENGINE && target !== join(ENGINE, 'index')) deep.push(`${relative(SRC, file)} imports ${what}`);
      }
    }
    expect(deep).toEqual([]);
  });
});
