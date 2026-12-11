/**
 * What a program declares, and what follows from it. Kept apart from the
 * runner so the app can read a manifest without loading the engine.
 */
import type { TileManifest } from './types';

/** A tile's history, bounded: how many stretches, how far back, how many lines and how many points in each. */
export const HISTORY_LIMITS = { asks: 4, hours: 30 * 24, lines: 4, points: 96 } as const;

/** The settings a program is handed: what was chosen, and its own defaults for the rest. */
export function settingsFor(manifest: TileManifest, chosen: Record<string, unknown> = {}): Record<string, unknown> {
  const settings: Record<string, unknown> = {};
  for (const [name, setting] of Object.entries(manifest.settings)) {
    settings[name] = chosen[name] !== undefined ? chosen[name] : setting.default ?? null;
  }
  return settings;
}
