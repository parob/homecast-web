/**
 * Where the engine's files come from in the app: each is a file of its own,
 * fetched the first time a tile is drawn and kept by the browser after that.
 */
import quickjsUrl from '@jitl/quickjs-wasmfile-release-sync/wasm?url';
import takumiUrl from '@takumi-rs/wasm/takumi_wasm_bg.wasm?url';
import regular from '@fontsource/inter/files/inter-latin-400-normal.woff2?url';
import semibold from '@fontsource/inter/files/inter-latin-600-normal.woff2?url';
import bold from '@fontsource/inter/files/inter-latin-700-normal.woff2?url';
import type { EngineAssets } from './types';

async function bytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.arrayBuffer();
}

export const BROWSER_ASSETS: EngineAssets = {
  quickjs: () => bytes(quickjsUrl),
  takumi: () => bytes(takumiUrl),
  fonts: () => Promise.all([[400, regular], [600, semibold], [700, bold]].map(async ([weight, url]) => ({ name: 'Inter', weight: weight as number, data: await bytes(url as string) }))),
};
