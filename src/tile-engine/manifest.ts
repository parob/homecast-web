/**
 * What a program declares, and what follows from it. Kept apart from the
 * runner so the app can read a manifest without loading the engine.
 */
import type { TileManifest } from './types';

/** The most buttons a tile has. More would crowd the room they sit in. */
export const BUTTON_LIMIT = 4;

/** The settings a program is handed: what was chosen, and its own defaults for the rest. */
export function settingsFor(manifest: TileManifest, chosen: Record<string, unknown> = {}): Record<string, unknown> {
  const settings: Record<string, unknown> = {};
  for (const [name, setting] of Object.entries(manifest.settings)) {
    settings[name] = chosen[name] !== undefined ? chosen[name] : setting.default ?? null;
  }
  return settings;
}
