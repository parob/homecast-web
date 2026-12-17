/**
 * The relay's side of Apple Home: what each home's bridge should hold.
 *
 * The Mac hosts the bridges (AppleHomeManager.swift). This decides what goes
 * in them. For every home it is told to host a bridge for, it works out which
 * of Homecast's own things are switched on to show there, tells the bridge,
 * keeps their values current, draws the tiles, and applies what a person
 * changes in the Apple Home app back to the virtual accessory it was.
 *
 * It holds no secrets and makes no decisions about who may do what: the
 * server tells it which bridges to host (`appleHome.serveAll`, which replaces,
 * so a relay that is standing by hosts none), and whatever a bridge reports
 * goes straight back to the server.
 *
 * Runs only where the automation engine runs: on the relay. A phone in Local
 * Mode never hosts.
 */

import { getAutomationEngine } from '../automation';
import { appleHomeValue, thingsToShow, valueFromAppleHome } from '../lib/apple-home/things';
import { TILE_HEIGHT, TILE_WIDTH, drawTile, tileContent } from '../lib/apple-home/tile-render';
import type { TileDefinition } from '../lib/apple-home/types';
import { HomeKit, type HomeKitAccessory } from '../native/homekit-bridge';
import { base64Of, drawProgramTile, isProgramTile, type TileHome } from '../tiles/program';
import { tryProgram, type TileTry, type TrialStyle } from '../tiles/try';
import { announceRelayWrite } from './relay-write';
import { applyVirtualWrite, listVirtualAccessories, VIRTUAL_CHARACTERISTIC } from './virtual-accessories';

/** How often tiles are drawn again. A tile is a glance, not a live feed. */
const DRAW_EVERY_MS = 30_000;
/** Several changes close together (a sync delivers them one after another) are told to the bridge once. */
const SETTLE_MS = 250;

/** How often the rooms Apple Home has things in are read. A person moves a thing rarely. */
const ROOMS_EVERY_MS = 60_000;

/** A thing, the room Apple Home has it in and what it is called there, as the Mac reads them from the home. */
export interface ShownRoom {
  id: string;
  room: string | null;
  roomId: string | null;
  /** What the person sees it called in the Home app. Absent from a Mac app that does not read it. */
  name?: string;
  /** In the home's own default room: Apple Home's way of saying "no room". */
  default?: boolean;
}

/** The homes this relay hosts a bridge for, by id as the server gave it, uppercase. */
const hosted = new Map<string, string>();
const tiles = new Map<string, TileDefinition>();
/** What was last drawn for each tile, so an unchanged tile is not sent again. */
const drawn = new Map<string, string>();
const currentDraw = new WeakMap<TileDefinition, symbol>();
const deliveries = new Map<string, Promise<void>>();

/** A draw starts before reading accessories. A slow read must not supersede
 * a later one, even when the definition itself is unchanged. */
function startDraw(tile: TileDefinition) {
  const ticket = Symbol();
  currentDraw.set(tile, ticket);
  return () => currentDraw.get(tile) === ticket
    && tiles.get(tile.id) === tile && hosted.has(key(tile.homeId));
}

// A non-cryptographic change detector. Compare both JPEGs, including font
// changes that leave the markup intact, without retaining large encodings.
function fingerprint(bytes: Uint8Array, html = ''): string {
  let a = 2166136261;
  let b = 5381;
  for (let i = 0; i < bytes.length + html.length; i++) {
    const n = i < bytes.length ? bytes[i] : html.charCodeAt(i - bytes.length);
    a = Math.imul(a ^ n, 16777619);
    b = Math.imul(b, 33) ^ n;
  }
  return [bytes.length, html.length, a, b].join(':');
}

/** A bridge call already in progress cannot be cancelled. Keep the next
 * delivery behind it so a late completion cannot replace newer pixels. */
async function deliver(homeId: string, tile: TileDefinition, current: () => boolean,
  signature: string, images: () => [string, string]): Promise<void> {
  const send = async () => {
    if (!current() || drawn.get(tile.id) === signature) return;
    try {
      await HomeKit.appleHomeSetPicture(homeId, tile.id, ...images());
      // Even an obsolete successful call changed native state. The next
      // queued image must be sent, even if it matches an earlier signature.
      if (current()) drawn.set(tile.id, signature);
      else drawn.delete(tile.id);
    } catch (error) {
      drawn.delete(tile.id);
      console.warn('[AppleHome] a tile was not handed over:', error);
    }
  };
  const previous = deliveries.get(tile.id);
  const next = previous ? previous.then(send, send) : send();
  deliveries.set(tile.id, next);
  try {
    await next;
  } finally {
    if (deliveries.get(tile.id) === next) deliveries.delete(tile.id);
  }
}

function invalidatePictures(homeId?: string): void {
  for (const tile of tiles.values()) {
    if (homeId && key(tile.homeId) !== key(homeId)) continue;
    currentDraw.delete(tile);
    drawn.delete(tile.id);
  }
}

let settle: ReturnType<typeof setTimeout> | null = null;
let drawTimer: ReturnType<typeof setInterval> | null = null;
let roomsTimer: ReturnType<typeof setInterval> | null = null;
/** What was last told to the server about each home's rooms, so the same answer is not sent again. */
const roomsTold = new Map<string, string>();
let tellRooms: ((homeId: string, rooms: ShownRoom[]) => void) | null = null;

function key(homeId: string): string {
  return homeId.toUpperCase();
}

function schedule(): void {
  if (settle) clearTimeout(settle);
  settle = setTimeout(() => {
    settle = null;
    void refreshAll();
  }, SETTLE_MS);
}

function keepDrawing(): void {
  if (hosted.size === 0) {
    if (drawTimer) clearInterval(drawTimer);
    drawTimer = null;
    if (roomsTimer) clearInterval(roomsTimer);
    roomsTimer = null;
    roomsTold.clear();
    return;
  }
  if (!drawTimer) drawTimer = setInterval(() => void drawAll(), DRAW_EVERY_MS);
  if (!roomsTimer) roomsTimer = setInterval(() => void readRooms(), ROOMS_EVERY_MS);
}

/**
 * Where the server is told which room Apple Home has each shown thing in.
 * The relay's socket to the server sets this; with none set, nothing is read.
 */
export function setRoomsReporter(report: ((homeId: string, rooms: ShownRoom[]) => void) | null): void {
  tellRooms = report;
  // A new socket has heard nothing yet.
  roomsTold.clear();
}

/**
 * Read which room Apple Home has each hosted home's things in, and tell the
 * server when that is not what it was last told.
 *
 * Once a thing is shown in Apple Home, the room it is in is Apple Home's to
 * decide, as it is for every real accessory: a person moves it in the Home
 * app, and Homecast follows. Nothing is written to Apple Home from here.
 */
export async function readRooms(): Promise<void> {
  if (!tellRooms) return;
  for (const homeId of hosted.values()) {
    const rooms = await HomeKit.appleHomeRooms(homeId);
    // Nothing read yet (the home has not read the things' serials) is not "no rooms".
    if (rooms.length === 0) continue;
    const sorted = [...rooms].sort((a, b) => a.id.localeCompare(b.id));
    // A rename in the Home app is news too: once shown there, a thing's name is Apple Home's.
    const signature = JSON.stringify(sorted.map((entry) => [entry.id, entry.roomId, entry.default === true, entry.name ?? null]));
    if (roomsTold.get(key(homeId)) === signature) continue;
    roomsTold.set(key(homeId), signature);
    tellRooms(homeId, sorted);
  }
}

/** Tell one home's bridge everything it should hold now. */
async function refresh(homeId: string): Promise<void> {
  const engine = getAutomationEngine();
  const accessories = engine?.virtualManager.getAllVirtualAccessories() ?? [];
  const states = engine?.getVirtualStates() ?? {};
  const things = thingsToShow(homeId, [...tiles.values()], accessories, states);
  try {
    await HomeKit.appleHomeSetThings(homeId, things);
  } catch (error) {
    console.warn('[AppleHome] the bridge was not told what to hold:', error);
  }
}

async function refreshAll(): Promise<void> {
  for (const homeId of hosted.values()) await refresh(homeId);
  await drawAll();
}

/**
 * The home's own accessories and Homecast's virtual ones, as one list: a tile
 * can show a virtual number, a timer's time left or a message.
 */
async function accessoriesOf(homeId: string): Promise<HomeKitAccessory[]> {
  return [
    ...await HomeKit.listAccessories({ homeId, includeValues: true }),
    ...listVirtualAccessories({ homeId }),
  ];
}

/**
 * Try a tile's program against a home this relay has, without saving or
 * showing anything: whether it runs, what it draws, and what is wrong with it.
 * This is how a program someone has just written is checked before it is kept.
 */
export async function tryTile(homeId: string, source: unknown, settings: unknown, style: TrialStyle = {}): Promise<TileTry> {
  // With the home's id, as a tile that is shown has: without it a trial had no history, no
  // outside data and no time on any state, and said "No history yet" of a home that records it.
  const home = { id: homeId, name: await nameOf(homeId), accessories: await accessoriesOf(homeId) };
  return tryProgram(source, settings, home, new Date(), style);
}

/** Draw every tile shown in a hosted home, and hand over the ones that changed. */
async function drawAll(): Promise<void> {
  for (const homeId of hosted.values()) {
    const shown = [...tiles.values()].filter((tile) => tile.appleHome && key(tile.homeId) === key(homeId));
    if (shown.length === 0) continue;
    const jobs = shown.map(tile => ({ tile, current: startDraw(tile) }));
    let accessories;
    try {
      accessories = await accessoriesOf(homeId);
    } catch {
      continue;   // the next round will have them
    }
    const now = new Date();
    for (const { tile, current } of jobs) {
      if (!current()) continue;
      // A tile drawn by its own program is drawn by the tile engine.
      if (isProgramTile(tile)) {
        try {
          await handOverProgramTile(homeId, tile, { id: homeId, name: await nameOf(homeId), accessories }, current);
        } catch {
          console.warn('[AppleHome] a tile drawing failed. Will retry.');
        }
        continue;
      }
      const content = tileContent(tile, accessories);
      // The picture carries the minute it was drawn, so that is part of what makes it new.
      const signature = `${JSON.stringify(content)}|${now.getHours()}:${now.getMinutes()}`;
      if (drawn.get(tile.id) === signature && !deliveries.has(tile.id)) continue;
      const pictures = drawTile(content, now);
      if (pictures) await deliver(homeId, tile, current, signature, () => [pictures.glance, pictures.glance]);
    }
  }
}

const homeNames = new Map<string, string>();
/** A home's name, which a program may show. Asked for once. */
async function nameOf(homeId: string): Promise<string> {
  if (!homeNames.has(key(homeId))) {
    try {
      for (const home of await HomeKit.listHomes()) homeNames.set(key(home.id), home.name);
    } catch {
      return '';
    }
  }
  return homeNames.get(key(homeId)) ?? '';
}

/**
 * Draw a program tile as Apple Home takes it and hand it over when what it
 * says has changed. Apple Home takes two pictures, one for a room and one for
 * the live view, and a tile is one picture: both are the same, unless the
 * program draws the opened view apart (the seam decides, `sizeToDraw`). A
 * program that fails hands over nothing, so Apple Home keeps the last picture
 * that could be drawn.
 */
async function handOverProgramTile(homeId: string, tile: TileDefinition, home: TileHome, current: () => boolean): Promise<void> {
  if (!current()) return;
  const size = { width: TILE_WIDTH, height: TILE_HEIGHT };
  const picture = await drawProgramTile(tile, home, { ...size, view: 'picture' }, 'jpeg');
  // One picture is drawn once. Only a program that draws its opened view apart has a second.
  if (!current()) return;
  const glance = picture.oneView ? picture : await drawProgramTile(tile, home, { ...size, view: 'glance' }, 'jpeg');
  const whole = picture.picture?.data;
  const middle = glance.picture?.data;
  if (!(whole instanceof Uint8Array) || !(middle instanceof Uint8Array)) {
    console.warn('[AppleHome] a tile could not be drawn:', (picture.problems[0] ?? glance.problems[0])?.message);
    return;
  }
  if (!current()) return;
  const signature = picture.oneView ? fingerprint(whole, picture.html)
    : fingerprint(whole, picture.html) + '|' + fingerprint(middle, glance.html);
  await deliver(homeId, tile, current, signature, () => {
    const opened = base64Of(whole);
    return [opened, picture.oneView ? opened : base64Of(middle)];
  });
}

// --- what the server tells the relay ---------------------------------------

interface Serving { homeId?: string }

/**
 * Host exactly these bridges, and none that is not listed. One left out is
 * stopped, and what the Mac keeps of it stays: a list that came up short once
 * deleted a working bridge. Only a home named in `forget`, which the server
 * names when the home has been removed from Apple Home, is forgotten.
 */
export async function serveAll(bridges: Serving[], ownSerials: string[], forget: string[] = []): Promise<{ hosting: string[] }> {
  let result: { hosting: string[] };
  try {
    result = await HomeKit.appleHomeServeAll(bridges, ownSerials, forget);
  } catch (error) {
    // Every relay is told what to host each time it connects, and for nearly
    // all of them that is nothing. A Mac app from before this existed does not
    // know the call. Told to host nothing, that is no failure: it is hosting
    // nothing. Told to host something, it is, and the server must hear so.
    if (bridges.length > 0) throw error;
    invalidatePictures();
    hosted.clear();
    keepDrawing();
    return { hosting: [] };
  }
  const next = new Set(bridges.flatMap(bridge => bridge.homeId ? [key(bridge.homeId)] : []));
  for (const id of hosted.keys()) if (!next.has(id)) invalidatePictures(id);
  for (const id of next) if (!hosted.has(id)) invalidatePictures(id);
  hosted.clear();
  for (const bridge of bridges) {
    if (typeof bridge.homeId === 'string' && bridge.homeId) hosted.set(key(bridge.homeId), bridge.homeId);
  }
  keepDrawing();
  schedule();
  return result;
}

export async function serve(serving: Serving & Record<string, unknown>): Promise<unknown> {
  const result = await HomeKit.appleHomeServe(serving);
  if (typeof serving.homeId === 'string' && serving.homeId) hosted.set(key(serving.homeId), serving.homeId);
  if (serving.homeId) invalidatePictures(serving.homeId);
  keepDrawing();
  schedule();
  return result;
}

export async function stop(homeId: string): Promise<unknown> {
  invalidatePictures(homeId);
  hosted.delete(key(homeId));
  keepDrawing();
  return HomeKit.appleHomeStop(homeId);
}

/** Every tile the relay should know of, replacing what it knew. */
export function syncTiles(list: TileDefinition[]): void {
  tiles.clear();
  for (const tile of list) {
    if (tile && typeof tile.id === 'string') tiles.set(tile.id, tile);
  }
  for (const id of [...drawn.keys()]) {
    if (!tiles.has(id)) drawn.delete(id);
  }
  schedule();
}

export function upsertTile(tile: TileDefinition): void {
  tiles.set(tile.id, tile);
  drawn.delete(tile.id);
  schedule();
}

export function removeTile(tileId: string): void {
  tiles.delete(tileId);
  drawn.delete(tileId);
  schedule();
}

// --- what changes inside Homecast -----------------------------------------

/** A virtual accessory was added, changed or removed: what is shown may have changed. */
export function definitionsChanged(): void {
  if (hosted.size > 0) schedule();
}

/** A virtual accessory's value changed: tell Apple Home, if it is shown there. */
export function valueChanged(accessoryId: string, state: unknown): void {
  if (hosted.size === 0) return;
  const accessory = getAutomationEngine()?.getVirtualAccessory(accessoryId);
  if (!accessory?.appleHome) return;
  const homeId = hosted.get(key(accessory.homeId));
  if (!homeId) return;
  const value = appleHomeValue(accessory, state);
  if (value === undefined) return;
  void HomeKit.appleHomeSetValue(homeId, accessoryId, value).catch((error) => {
    console.warn('[AppleHome] a value was not passed on:', error);
  });
}

// --- what a person does in the Apple Home app ----------------------------------

/**
 * Someone changed one of Homecast's things in the Apple Home app. It is
 * applied to the virtual accessory exactly as a change made in Homecast is,
 * so automations watching it fire the same way.
 *
 * And it is announced exactly as one is. The engine owns the value, so nothing
 * else says it changed: without this every open Homecast heard of a switch
 * flipped in the Apple Home app only when it next asked (every ten seconds, on
 * the screens that ask at all), while the same switch flipped in Homecast
 * reached Apple Home at once.
 */
export function written(id: string, value: unknown): void {
  const accessory = getAutomationEngine()?.getVirtualAccessory(id);
  if (!accessory?.appleHome) return;
  const next = valueFromAppleHome(accessory, value);
  if (next === undefined) return;
  try {
    const applied = applyVirtualWrite(id, next);
    if (!applied) return;
    announceRelayWrite([{
      accessoryId: accessory.id,
      characteristicType: VIRTUAL_CHARACTERISTIC[accessory.type] ?? 'virtual_value',
      value: applied.value,
      homeId: accessory.homeId,
    }], 'client');
  } catch (error) {
    console.warn('[AppleHome] a change made in Apple Home was not applied:', error);
  }
}

/** For tests. */
export function resetAppleHomeHost(): void {
  hosted.clear();
  tiles.clear();
  drawn.clear();
  deliveries.clear();
  if (settle) clearTimeout(settle);
  settle = null;
  if (drawTimer) clearInterval(drawTimer);
  drawTimer = null;
  if (roomsTimer) clearInterval(roomsTimer);
  roomsTimer = null;
  roomsTold.clear();
  tellRooms = null;
}

export function hostedHomes(): string[] {
  return [...hosted.values()];
}
