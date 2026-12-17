/**
 * Where a tile is, in Homecast (Rob, 2026-12-10: "they should just appear in
 * homecast in whatever room they are in in apple home").
 */
import { describe, expect, it } from 'vitest';
import type { HomeKitAccessory } from '@/lib/graphql/types';
import { isTileAccessory, placeTile, tileOf, tilesAsAccessories } from '../tile-rooms';
import type { TileDefinition } from '../types';

const ROOMS = [{ id: 'ROOM-KITCHEN', name: 'Kitchen' }, { id: 'ROOM-HALL', name: 'Hall' }];
const accessory = (id: string, roomId?: string): HomeKitAccessory => ({ id, name: id, roomId, isReachable: true, services: [] });
const ACCESSORIES = [accessory('SENSOR', 'ROOM-KITCHEN'), accessory('LAMP', 'ROOM-KITCHEN'), accessory('DOOR', 'ROOM-HALL'), accessory('TIMER')];

const tile = (more: Partial<TileDefinition>): TileDefinition => ({ id: 'tile-1', name: 'Tile', homeId: 'HOME', kind: 'parts', ...more });

describe('the room a tile is in', () => {
  it('is the room Apple Home has it in, once it is shown there', () => {
    const placed = placeTile(tile({
      appleHome: true, appleHomeRoomId: 'room-hall', roomId: 'ROOM-KITCHEN',
      parts: [{ type: 'reading', accessoryId: 'SENSOR' }],
    }), ACCESSORIES, ROOMS);
    expect(placed).toEqual({ room: ROOMS[1], from: 'apple_home' });
  });

  it('is not Apple Home\'s once the tile is no longer shown there', () => {
    const placed = placeTile(tile({ appleHomeRoomId: 'ROOM-HALL', roomId: 'ROOM-KITCHEN' }), ACCESSORIES, ROOMS);
    expect(placed).toEqual({ room: ROOMS[0], from: 'chosen' });
  });

  it('is the room chosen for it in Homecast, whatever it shows', () => {
    const placed = placeTile(tile({ roomId: 'ROOM-HALL', parts: [{ type: 'reading', accessoryId: 'SENSOR' }] }), ACCESSORIES, ROOMS);
    expect(placed).toEqual({ room: ROOMS[1], from: 'chosen' });
  });

  it('is worked out when everything it shows is in one room', () => {
    const placed = placeTile(tile({
      parts: [{ type: 'reading', accessoryId: 'sensor' }, { type: 'reading', accessoryId: 'LAMP' }, { type: 'summary', of: 'lights_on', roomId: 'ROOM-KITCHEN' }],
    }), ACCESSORIES, ROOMS);
    expect(placed).toEqual({ room: ROOMS[0], from: 'automatic' });
  });

  it('is worked out for a tile made before tiles had parts', () => {
    expect(placeTile(tile({ kind: 'reading', accessoryId: 'DOOR', characteristicType: 'contact_state' }), ACCESSORIES, ROOMS).room).toEqual(ROOMS[1]);
    expect(placeTile(tile({ kind: 'list', accessoryIds: ['SENSOR', 'LAMP'] }), ACCESSORIES, ROOMS).room).toEqual(ROOMS[0]);
  });

  it('is settled by the things that are in a room: the time, a roomless timer and a summary of the home settle nothing', () => {
    const placed = placeTile(tile({
      parts: [{ type: 'clock' }, { type: 'timer', accessoryId: 'TIMER' }, { type: 'summary', of: 'lights_on' }, { type: 'reading', accessoryId: 'SENSOR' }],
    }), ACCESSORIES, ROOMS);
    expect(placed).toEqual({ room: ROOMS[0], from: 'automatic' });
  });

  it.each([
    ['things in two rooms', [{ type: 'reading', accessoryId: 'SENSOR' }, { type: 'reading', accessoryId: 'DOOR' }]],
    ['a room\'s reading and another room\'s summary', [{ type: 'reading', accessoryId: 'SENSOR' }, { type: 'summary', of: 'open', roomId: 'ROOM-HALL' }]],
    ['only things in no room', [{ type: 'clock' }, { type: 'summary', of: 'lights_on' }]],
  ] as const)('is the home itself for a tile showing %s', (_what, parts) => {
    expect(placeTile(tile({ parts: [...parts] }), ACCESSORIES, ROOMS)).toEqual({ room: null, from: 'none' });
  });

  it('is not decided by an accessory that has gone', () => {
    const placed = placeTile(tile({ parts: [{ type: 'reading', accessoryId: 'GONE' }, { type: 'reading', accessoryId: 'DOOR' }] }), ACCESSORIES, ROOMS);
    expect(placed.room).toEqual(ROOMS[1]);
  });

  it('falls back when the room it names no longer exists, so the tile stays reachable', () => {
    const placed = placeTile(tile({
      appleHome: true, appleHomeRoomId: 'ROOM-DELETED', roomId: 'ROOM-ALSO-DELETED',
      parts: [{ type: 'reading', accessoryId: 'SENSOR' }],
    }), ACCESSORIES, ROOMS);
    expect(placed).toEqual({ room: ROOMS[0], from: 'automatic' });
  });
});

describe('a tile in a room\'s grid', () => {
  const tiles = [
    tile({ id: 'in-kitchen', name: 'Kitchen', parts: [{ type: 'reading', accessoryId: 'SENSOR' }] }),
    tile({ id: 'on-the-home', name: 'Everything', parts: [{ type: 'clock' }] }),
  ];
  const stood = tilesAsAccessories(tiles, ACCESSORIES, ROOMS, 'HOME-AS-SHOWN');

  it('stands as an accessory of the home on screen, in its room', () => {
    expect(stood[0]).toMatchObject({ id: 'in-kitchen', name: 'Kitchen', homeId: 'HOME-AS-SHOWN', roomId: 'ROOM-KITCHEN', roomName: 'Kitchen', isReachable: true, services: [] });
  });

  it('has no room when it is about the home', () => {
    expect(stood[1].roomId).toBeUndefined();
    expect(stood[1].roomName).toBeUndefined();
  });

  it('is told from a real accessory, and gives its tile back', () => {
    expect(isTileAccessory(stood[0])).toBe(true);
    expect(tileOf(stood[0])).toBe(tiles[0]);
    expect(isTileAccessory(ACCESSORIES[0])).toBe(false);
    expect(tileOf(ACCESSORIES[0])).toBeUndefined();
    expect(tileOf(undefined)).toBeUndefined();
  });
});
