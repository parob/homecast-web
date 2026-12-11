/**
 * Where the engine's files come from in the app: each is a file of its own,
 * fetched the first time a tile is drawn and kept by the browser after that.
 */
import quickjsUrl from '@jitl/quickjs-wasmfile-release-sync/wasm?url';
import takumiUrl from '@takumi-rs/wasm/takumi_wasm_bg.wasm?url';
import regular from '@fontsource/inter/files/inter-latin-400-normal.woff2?url';
import semibold from '@fontsource/inter/files/inter-latin-600-normal.woff2?url';
import bold from '@fontsource/inter/files/inter-latin-700-normal.woff2?url';
import latin_ext400 from '@fontsource/inter/files/inter-latin-ext-400-normal.woff2?url';
import latin_ext600 from '@fontsource/inter/files/inter-latin-ext-600-normal.woff2?url';
import latin_ext700 from '@fontsource/inter/files/inter-latin-ext-700-normal.woff2?url';
import vietnamese400 from '@fontsource/inter/files/inter-vietnamese-400-normal.woff2?url';
import vietnamese600 from '@fontsource/inter/files/inter-vietnamese-600-normal.woff2?url';
import vietnamese700 from '@fontsource/inter/files/inter-vietnamese-700-normal.woff2?url';
import cyrillic400 from '@fontsource/inter/files/inter-cyrillic-400-normal.woff2?url';
import cyrillic600 from '@fontsource/inter/files/inter-cyrillic-600-normal.woff2?url';
import cyrillic700 from '@fontsource/inter/files/inter-cyrillic-700-normal.woff2?url';
import cyrillic_ext400 from '@fontsource/inter/files/inter-cyrillic-ext-400-normal.woff2?url';
import cyrillic_ext600 from '@fontsource/inter/files/inter-cyrillic-ext-600-normal.woff2?url';
import cyrillic_ext700 from '@fontsource/inter/files/inter-cyrillic-ext-700-normal.woff2?url';
import greek400 from '@fontsource/inter/files/inter-greek-400-normal.woff2?url';
import greek600 from '@fontsource/inter/files/inter-greek-600-normal.woff2?url';
import greek700 from '@fontsource/inter/files/inter-greek-700-normal.woff2?url';
import greek_ext400 from '@fontsource/inter/files/inter-greek-ext-400-normal.woff2?url';
import greek_ext600 from '@fontsource/inter/files/inter-greek-ext-600-normal.woff2?url';
import greek_ext700 from '@fontsource/inter/files/inter-greek-ext-700-normal.woff2?url';
import type { EngineAssets } from './types';

async function bytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.arrayBuffer();
}

// The rest of the font, by part. Only their addresses are in the worker: a part is fetched when a tile needs it.
const MORE: Record<string, [number, string][]> = {
  'latin-ext': [[400, latin_ext400], [600, latin_ext600], [700, latin_ext700]],
  'vietnamese': [[400, vietnamese400], [600, vietnamese600], [700, vietnamese700]],
  'cyrillic': [[400, cyrillic400], [600, cyrillic600], [700, cyrillic700]],
  'cyrillic-ext': [[400, cyrillic_ext400], [600, cyrillic_ext600], [700, cyrillic_ext700]],
  'greek': [[400, greek400], [600, greek600], [700, greek700]],
  'greek-ext': [[400, greek_ext400], [600, greek_ext600], [700, greek_ext700]],
};

export const BROWSER_ASSETS: EngineAssets = {
  quickjs: () => bytes(quickjsUrl),
  takumi: () => bytes(takumiUrl),
  fonts: () => Promise.all([[400, regular], [600, semibold], [700, bold]].map(async ([weight, url]) => ({ name: 'Inter', weight: weight as number, data: await bytes(url as string) }))),
  moreFonts: (part) => Promise.all((MORE[part] ?? []).map(async ([weight, url]) => ({ weight, data: await bytes(url) }))),
};
