/**
 * Where a tile is, in Homecast.
 *
 * A tile used to sit in a row of its own at the top of the home, which is not
 * where Apple Home has it: there it is in a room, among that room's cameras.
 * So in Homecast it is in a room too, in the room's own grid, and the room is
 * decided the way a virtual accessory's is:
 *
 *   1. shown in Apple Home, and a person has put it in a room there: that room;
 *   2. otherwise the room chosen for it in Homecast;
 *   3. otherwise worked out: everything it shows is in one room, so it is there;
 *   4. otherwise the home itself, with the other things that have no room.
 *
 * A room's grid is a grid of accessories, so a tile goes into it as one: the
 * smallest thing that is still an accessory to everything that orders, sizes,
 * hides and drags the grid, carrying the tile it stands for. Nothing here
 * knows React, Apollo or the Mac.
 */

import type { HomeKitAccessory } from '@/lib/graphql/types';
import { tileAccessoryIds } from './tiles';
import type { TileDefinition } from './types';

/** What a tile's stand-in says its category is. Only this module reads it. */
export const TILE_CATEGORY = 'Homecast Tile';

/** A tile, standing in a room's grid as an accessory. */
export interface TileAccessory extends HomeKitAccessory {
  homecastTile: TileDefinition;
}

export interface TileRoom {
  id: string;
  name: string;
}

/** Ids are compared as the dashboard compares a room's: case and dashes aside. */
const plain = (id: string) => id.toLowerCase().replace(/-/g, '');
const same = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && plain(a) === plain(b);

export function isTileAccessory(accessory: HomeKitAccessory | null | undefined): accessory is TileAccessory {
  return !!accessory && (accessory as Partial<TileAccessory>).homecastTile !== undefined;
}

/** The tile an accessory stands for, or undefined for a real or virtual one. */
export function tileOf(accessory: HomeKitAccessory | null | undefined): TileDefinition | undefined {
  return isTileAccessory(accessory) ? accessory.homecastTile : undefined;
}

/** Who decided the room a tile is in. */
export type TileRoomFrom = 'apple_home' | 'chosen' | 'automatic' | 'none';

/**
 * The room a tile is in and who decided it. A room that no longer exists
 * decides nothing, so a deleted room leaves its tiles on the home, reachable.
 */
export function placeTile(
  tile: TileDefinition,
  accessories: readonly HomeKitAccessory[],
  rooms: readonly TileRoom[],
): { room: TileRoom | null; from: TileRoomFrom } {
  const known = (id: string | undefined) => (id ? rooms.find((room) => same(room.id, id)) : undefined);

  const apple = tile.appleHome ? known(tile.appleHomeRoomId) : undefined;
  if (apple) return { room: apple, from: 'apple_home' };
  const chosen = known(tile.roomId);
  if (chosen) return { room: chosen, from: 'chosen' };

  // Worked out: one room holds everything it shows. Something with no room, or
  // a summary of the whole home, means the tile is about the home.
  let only: TileRoom | undefined;
  let any = false;
  const take = (roomId: string | null | undefined): boolean => {
    const room = known(roomId ?? undefined);
    if (!room) return false;
    if (only && !same(only.id, room.id)) return false;
    only = room;
    any = true;
    return true;
  };
  for (const id of tileAccessoryIds(tile)) {
    const accessory = accessories.find((entry) => entry.id.toUpperCase() === id.toUpperCase());
    // One that has gone says nothing about where the tile is.
    if (!accessory) continue;
    if (!take(accessory.roomId)) return { room: null, from: 'none' };
  }
  for (const part of tile.parts ?? []) {
    if (part.type !== 'summary') continue;
    if (!take(part.roomId)) return { room: null, from: 'none' };
  }
  return any && only ? { room: only, from: 'automatic' } : { room: null, from: 'none' };
}

/**
 * A home's tiles as the accessories a room's grid lays out, each in its room.
 * `homeId` is the id the dashboard knows the home by, so a tile's stand-in
 * belongs to the same home as the accessories beside it.
 */
export function tilesAsAccessories(
  tiles: readonly TileDefinition[],
  accessories: readonly HomeKitAccessory[],
  rooms: readonly TileRoom[],
  homeId: string,
): TileAccessory[] {
  return tiles.map((tile) => {
    const { room } = placeTile(tile, accessories, rooms);
    return {
      id: tile.id,
      name: tile.name,
      homeId,
      ...(room ? { roomId: room.id, roomName: room.name } : {}),
      category: TILE_CATEGORY,
      isReachable: true,
      services: [],
      homecastTile: tile,
    };
  });
}
