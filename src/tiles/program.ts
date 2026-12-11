/**
 * The seam between Homecast and the tile engine: drawing a program tile.
 *
 * Everything that knows both a Homecast tile and the engine is in this folder.
 * Here a stored tile and the home it is in become what the engine takes (a
 * program and plain data), and what it hands back is passed on untouched.
 */
import { kitIsNewer, settingsFor, tileEngine, type TileDrawing, type TileFormat, type TileInput, type TileManifest, type TileSize } from '@/tile-engine';
import type { TileDefinition } from '@/lib/apple-home/types';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { withChanges } from './changes';
import { tileHistory } from './history';
import { homeSnapshot, type SnapshotRoom } from './snapshot';
import { sourcesFor } from './sources';

export type ProgramTile = Pick<TileDefinition, 'kind' | 'program' | 'settings'>;

export function isProgramTile(tile: Pick<TileDefinition, 'kind' | 'program'> | null | undefined): boolean {
  return tile?.kind === 'program' && typeof tile.program?.source === 'string' && tile.program.source.length > 0;
}

/** What a device says of a tile written for a newer kit than it has. */
export const NEEDS_NEWER = 'This tile needs a newer Homecast than this device has.';

/** A tile whose program was written for a newer kit than this device's engine has. Reloading the app brings the new one. */
export function needsNewerHomecast(tile: ProgramTile | null | undefined): boolean {
  return kitIsNewer(tile?.program?.kit);
}

/** The home a tile is drawn from. Rooms not given are the ones its accessories say they are in. */
export interface TileHome {
  /** What names the home on this device. With it, states carry when they last changed, and its recorded history can be asked for. */
  id?: string;
  name?: string;
  accessories: readonly HomeKitAccessory[];
  rooms?: readonly SnapshotRoom[];
  /** Whether the home records history, where that is already known. Left out, the server is asked what the Analytics gate asks it. */
  recording?: boolean;
}

function roomsOf(home: TileHome): SnapshotRoom[] {
  if (home.rooms) return [...home.rooms];
  const rooms = new Map<string, string>();
  for (const accessory of home.accessories) {
    if (accessory.roomId && accessory.roomName && !rooms.has(accessory.roomId)) rooms.set(accessory.roomId, accessory.roomName);
  }
  return [...rooms].map(([id, name]) => ({ id, name }));
}

// What a program declares does not change while its text does not, so it is asked for once.
const manifests = new Map<string, Promise<TileManifest | null>>();
export function manifestOf(source: string): Promise<TileManifest | null> {
  let known = manifests.get(source);
  if (!known) {
    known = tileEngine().check({ source }).then((checked) => checked.manifest ?? null);
    manifests.set(source, known);
    if (manifests.size > 64) manifests.delete(manifests.keys().next().value as string);
  }
  return known;
}

/**
 * A room or an accessory chosen for a tile is stored as `{ roomId }` or
 * `{ accessoryId }`, never as a bare id: the server rewrites ids for the relay
 * by the name of the key that holds them, and a bare id under a setting's own
 * name would reach the relay as an id the relay has never heard of. A program
 * is handed the id itself.
 */
export function chosenSettings(settings: Record<string, unknown> | undefined): Record<string, unknown> {
  const chosen: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(settings ?? {})) {
    const held = value as { roomId?: unknown; accessoryId?: unknown } | null;
    chosen[name] = held && typeof held === 'object' && !Array.isArray(held)
      ? (typeof held.roomId === 'string' ? held.roomId : typeof held.accessoryId === 'string' ? held.accessoryId : value)
      : value;
  }
  return chosen;
}

/** A chosen room or accessory, in the shape it is stored in. */
export function storedSetting(kind: string, id: string | undefined): unknown {
  if (!id) return undefined;
  return kind === 'room' ? { roomId: id } : kind === 'accessory' ? { accessoryId: id } : id;
}

/** What a program tile's program is handed, at this moment. */
export async function programInput(tile: ProgramTile, home: TileHome, at: Date = new Date()): Promise<TileInput> {
  const manifest = await manifestOf(tile.program?.source ?? '');
  const chosen = chosenSettings(tile.settings);
  const rooms = roomsOf(home);
  const settings = manifest ? settingsFor(manifest, chosen) : chosen;
  // Neither is fetched by the engine, and neither holds a picture up: only a program that asks costs anything.
  const [sources, history] = await Promise.all([
    sourcesFor(home.id, manifest),
    manifest ? tileHistory(manifest, settings, { ...home, rooms }, at) : {},
  ]);
  return {
    home: withChanges(home.id ?? '', homeSnapshot(home.name ?? '', home.accessories, rooms), at.getTime()),
    settings,
    sources,
    history,
    now: { ms: at.getTime(), offsetMinutes: -at.getTimezoneOffset() },
  };
}

/** Draw a program tile. Never throws: what went wrong is in the drawing's `problems`. */
export async function drawProgramTile(tile: ProgramTile, home: TileHome, size: TileSize, format: TileFormat = 'svg', at: Date = new Date()): Promise<TileDrawing> {
  if (!isProgramTile(tile)) return { problems: [{ kind: 'error', message: 'This tile has no program.' }] };
  // Written with pieces this device does not have yet: running it would only fail somewhere inside.
  if (needsNewerHomecast(tile)) return { problems: [{ kind: 'error', message: NEEDS_NEWER }] };
  return tileEngine().draw({ source: tile.program!.source }, await programInput(tile, home, at), size, format);
}

/** What a drawn tile says, in words, for someone who cannot see it. */
export function wordsOf(html: string | undefined): string {
  if (!html) return '';
  const entities: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
  return html
    .replace(/<svg[\s\S]*?<\/svg>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => entities[entity])
    .replace(/\s+/g, ' ')
    .trim();
}

/** A picture's bytes as the bare base64 the Mac's bridge takes. */
export function base64Of(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
