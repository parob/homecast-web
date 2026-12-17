/**
 * Drawing a tile.
 *
 * A tile is a picture Homecast draws. In Apple Home it is shown where a camera
 * would be, so it is drawn as a JPEG at the size a camera's still is asked for,
 * by the relay Mac's own web view (which is the only thing that is always
 * running and always has the values).
 *
 * A tile is a list of parts, and the drawing lays itself out from however
 * many there are and from the room it is given: one is drawn large, a few sit
 * side by side as cells, more become rows, and what will not fit readably is
 * counted ("+3") and never shrunk until it cannot be read.
 *
 * It is painted three ways:
 *
 *   - the **picture**, shown whole when the tile is opened in Apple Home;
 *   - the **glance**, shown in a room's Cameras strip there, where a wide cell
 *     keeps only the middle two thirds of the height and a squarer one only
 *     the middle three quarters of the width (measured 2026-12-06). So the
 *     glance keeps everything inside the middle 960 by 480;
 *   - the **card**, which is how Homecast shows a tile itself: at any size,
 *     with no title, because the card it sits in carries the name.
 *
 * `tileContent` is pure and decides what a tile says; `layoutParts` is pure
 * and decides where each part goes; the painting below only puts ink there.
 */

import { tilePalette, tileArtwork, type TilePalette } from '@/tile-engine';
import { describeValue, getRecordableCharacteristics } from '@/components/automations/characteristics';
import { canonicalHistoryType } from '@/history/keys';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { SUMMARY_WORDS, namesOf, readValue as read, summarise } from './summaries';
import { mainReading, partsOf } from './tiles';
import type { TileDefinition, TilePart } from './types';

export const TILE_WIDTH = 1280;
export const TILE_HEIGHT = 720;
/** What survives every crop Apple Home applies to a still. */
export const GLANCE_SAFE = { x: 160, y: 120, width: 960, height: 480 } as const;

/** What one part of a tile says, before anything is drawn. */
export interface TileSaid {
  /** What it is: "Hall", "Lights on". */
  label: string;
  /** What is drawn largest: "20.5", "On", "3", "12:40", "All off". */
  figure: string;
  unit: string;
  /** A line beneath: the names a summary counted, the date under the time. */
  detail?: string;
  /** A timer: how far through it is, from 0 to 1. */
  progress?: number;
  /** A state that is on, or a count of things that want noticing. */
  on?: boolean;
  /** Nothing to notice or nothing readable: drawn quietly. */
  quiet?: boolean;
  /** Words to read, not a value: drawn across the tile, as large as they fit. */
  words?: string;
}

/** What a tile says, before anything is drawn. */
export interface TileContent {
  appearance?: TileDefinition['appearance'];
  title: string;
  parts: TileSaid[];
  /** Nothing could be read: said plainly, not drawn as a zero. */
  empty?: string;
  /** The tile shows the time itself, so the picture does not stamp it as well. */
  clock?: boolean;
}

const UNITS: Record<string, string> = {
  current_temperature: '°',
  target_temperature: '°',
  relative_humidity: '%',
  current_relative_humidity: '%',
  battery_level: '%',
  brightness: '%',
};

function characteristicOf(accessory: HomeKitAccessory | undefined, type: string | undefined) {
  if (!accessory) return undefined;
  // A tile made from a chart names its reading the way history does
  // ("relative_humidity"), which is not always how the accessory spells it
  // ("current_relative_humidity"). Either spelling finds it.
  const wanted = type ? canonicalHistoryType(type) : undefined;
  for (const service of accessory.services) {
    for (const characteristic of service.characteristics) {
      if (!type || characteristic.characteristicType === type || canonicalHistoryType(characteristic.characteristicType) === wanted) {
        if (characteristic.value !== undefined && characteristic.value !== null) return characteristic;
      }
    }
  }
  return undefined;
}

const ON_TYPES = ['power_state', 'on', 'active', 'occupancy_detected', 'motion_detected', 'contact_state'];

function isOn(accessory: HomeKitAccessory): boolean | undefined {
  for (const type of ON_TYPES) {
    const found = characteristicOf(accessory, type);
    if (found) {
      const value = read(found.value);
      return value === true || value === 1;
    }
  }
  return undefined;
}

/** States the dashboard's tiles say in their own words, where the shared naming would say On, Off or a number. */
const OWN_WORDS: Record<string, [on: string, off: string]> = {
  contact_state: ['Open', 'Closed'],
  contact_sensor_state: ['Open', 'Closed'],
  motion_detected: ['Motion', 'No motion'],
  occupancy_detected: ['Occupied', 'Clear'],
};

/**
 * A reading that is a state and not an amount, in the word the dashboard uses
 * for it: a lock is "Locked", not 1. Null for a reading that is an amount.
 */
function stateWord(accessory: HomeKitAccessory, characteristicType: string, value: unknown): { word: string; on?: boolean } | null {
  const own = OWN_WORDS[characteristicType];
  if (own) {
    const on = value === true || value === 1;
    return { word: on ? own[0] : own[1], on };
  }
  const wanted = canonicalHistoryType(characteristicType);
  const known = getRecordableCharacteristics(accessory as Parameters<typeof getRecordableCharacteristics>[0])
    .find((entry) => entry.type === wanted);
  if (!known || (known.kind !== 'boolean' && known.kind !== 'enum')) return null;
  return { word: describeValue(known, value), on: known.kind === 'boolean' ? value === true || value === 1 : undefined };
}

/** A number as a person would say it: no trailing noise, at most one decimal. */
export function formatReading(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'On' : 'Off';
  if (typeof value === 'number' && Number.isFinite(value)) {
    const rounded = Math.abs(value) >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
    return String(rounded);
  }
  if (typeof value === 'string' && value) return value;
  return '';
}

/** What a reading of an accessory says: its figure, the unit after it, and whether it is a state that is on. */
function readingOf(
  accessory: HomeKitAccessory, characteristicType: string | undefined, unit: string | undefined,
): { figure: string; unit: string; on?: boolean } | null {
  // A part that names no reading shows the one the accessory is mostly for.
  const type = characteristicType ?? mainReading(accessory)?.characteristicType;
  if (!type) {
    const on = isOn(accessory);
    return on === undefined ? null : { figure: on ? 'On' : 'Off', unit: '', on };
  }
  const characteristic = characteristicOf(accessory, type);
  if (!characteristic) return null;
  const value = read(characteristic.value);
  const state = stateWord(accessory, characteristic.characteristicType, value);
  if (state) return { figure: state.word, unit: '', on: state.on };
  if (typeof value === 'boolean') return { figure: value ? 'On' : 'Off', unit: '', on: value };
  return { figure: formatReading(value), unit: unit ?? UNITS[characteristic.characteristicType] ?? '' };
}

/** A virtual timer as the relay publishes it among the home's accessories. */
interface TimerFields {
  virtualTimerState?: 'idle' | 'active' | 'paused';
  virtualDurationMs?: number;
  virtualEndsAt?: number;
  virtualRemainingMs?: number;
}

/** Time left, as a person would say it: minutes under an hour, then hours and minutes. */
export function formatTimeLeft(ms: number): { figure: string; unit: string } {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  if (seconds < 60) return { figure: String(seconds), unit: 'sec' };
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return { figure: String(minutes), unit: 'min' };
  const hours = Math.floor(minutes / 60);
  return { figure: `${hours}:${String(minutes % 60).padStart(2, '0')}`, unit: 'h' };
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The time as the tile's own stamp writes it, and the date beneath. */
export function clockWords(now: number): { figure: string; detail: string } {
  const at = new Date(now);
  return {
    figure: `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`,
    detail: `${DAYS[at.getDay()]} ${at.getDate()} ${MONTHS[at.getMonth()]}`,
  };
}

/** One part, and what to say when it is all the tile has and it says nothing. */
type Said = { said: TileSaid } | { nothing: string } | null;

function sayPart(part: TilePart, find: (id: string | undefined) => HomeKitAccessory | undefined, accessories: HomeKitAccessory[], now: number): Said {
  switch (part.type) {
    case 'clock': {
      const { figure, detail } = clockWords(now);
      return { said: { label: detail, figure, unit: '' } };
    }

    case 'text': {
      if (!part.accessoryId) {
        const typed = part.text?.trim() ?? '';
        return typed ? { said: { label: '', figure: '', unit: '', words: typed } } : { nothing: 'No message' };
      }
      const accessory = find(part.accessoryId);
      if (!accessory) return { nothing: 'No message' };
      const characteristic = characteristicOf(accessory, 'virtual_text') ?? characteristicOf(accessory, undefined);
      const words = characteristic ? String(read(characteristic.value) ?? '').trim() : '';
      return words ? { said: { label: accessory.name, figure: '', unit: '', words } } : { nothing: 'No message' };
    }

    case 'timer': {
      const accessory = find(part.accessoryId) as (HomeKitAccessory & TimerFields) | undefined;
      if (!accessory) return { nothing: 'No timer' };
      const label = part.label ?? accessory.name;
      const state = accessory.virtualTimerState ?? 'idle';
      const duration = accessory.virtualDurationMs ?? 0;
      const left = state === 'active' && accessory.virtualEndsAt !== undefined
        ? accessory.virtualEndsAt - now
        : accessory.virtualRemainingMs;
      if (state === 'idle' || left === undefined) return { nothing: 'Not running' };
      if (left <= 0) return { nothing: 'Finished' };
      return {
        said: {
          label, ...formatTimeLeft(left),
          detail: state === 'paused' ? 'Paused' : 'left',
          progress: duration > 0 ? Math.min(1, Math.max(0, 1 - left / duration)) : undefined,
        },
      };
    }

    case 'summary': {
      const { total, members } = summarise(part.of, accessories, part.roomId);
      const words = SUMMARY_WORDS[part.of];
      if (total === 0) return { said: { label: part.label ?? words.about, figure: words.nothing, unit: '', quiet: true } };
      if (members.length === 0) return { said: { label: part.label ?? words.about, figure: words.none, unit: '', quiet: true } };
      return { said: { label: part.label ?? words.counted, figure: String(members.length), unit: '', detail: namesOf(members), on: true } };
    }

    case 'reading': {
      const accessory = find(part.accessoryId);
      // One that is gone says nothing and takes no place.
      if (!accessory) return { nothing: 'No reading' };
      const label = part.label ?? accessory.name;
      if (!accessory.isReachable) return { nothing: 'No Response' };
      const said = readingOf(accessory, part.characteristicType, part.unit);
      return said ? { said: { label, ...said } } : { nothing: 'No reading' };
    }
  }
}

/**
 * What a tile says now.
 *
 * Alone, a part that has nothing to say makes the whole tile say why ("No
 * Response", "Not running"). Among others it keeps its place and says so
 * there, so the others do not move; only a part whose accessory has left the
 * home takes no place at all.
 */
export function tileContent(tile: TileDefinition, accessories: HomeKitAccessory[], now: number = Date.now()): TileContent {
  const content = partsContent(tile, accessories, now);
  return tile.appearance ? { ...content, appearance: tile.appearance } : content;
}

function partsContent(tile: TileDefinition, accessories: HomeKitAccessory[], now: number): TileContent {
  const byId = new Map(accessories.map((accessory) => [accessory.id.toUpperCase(), accessory]));
  const find = (id: string | undefined) => (id ? byId.get(id.toUpperCase()) : undefined);
  const parts = partsOf(tile);
  const clock = parts.some((part) => part.type === 'clock');

  if (parts.length === 1) {
    const only = sayPart(parts[0], find, accessories, now);
    if (!only) return { title: tile.name, parts: [], empty: 'Nothing to show' };
    return 'said' in only
      ? { title: tile.name, parts: [only.said], ...(clock ? { clock } : {}) }
      : { title: tile.name, parts: [], empty: only.nothing };
  }

  const said: TileSaid[] = [];
  for (const part of parts) {
    const one = sayPart(part, find, accessories, now);
    if (!one) continue;
    if ('said' in one) {
      said.push(one.said);
      continue;
    }
    const accessory = 'accessoryId' in part ? find(part.accessoryId) : undefined;
    // Gone from the home: no place. Typed words that are empty: no place either.
    if (('accessoryId' in part && part.accessoryId && !accessory) || part.type === 'text' && !part.accessoryId) continue;
    const label = ('label' in part ? part.label : undefined) ?? accessory?.name ?? '';
    // A row of states reads "No Response"; anything else that cannot be read is a dash.
    const figure = one.nothing === 'No reading' ? '–' : one.nothing;
    said.push({ label, figure, unit: '', quiet: true });
  }
  if (said.length === 0) return { title: tile.name, parts: [], empty: 'Nothing to show' };
  return { title: tile.name, parts: said, ...(clock ? { clock } : {}) };
}

/** What a tile says, in words, for someone who cannot see the picture. */
export function describeContent(content: TileContent): string {
  if (content.empty) return `${content.title}: ${content.empty}`;
  const said = content.parts.map((part) => part.words ?? [part.label, `${part.figure}${part.unit}`, part.detail].filter(Boolean).join(' '));
  return `${content.title}: ${said.join(', ')}`;
}

/** Whether what a tile says changes by itself, and so wants drawing again while it is on screen. */
export function ticksEvery(tile: TileDefinition): number | null {
  const parts = partsOf(tile);
  if (parts.some((part) => part.type === 'timer')) return 1000;
  if (parts.some((part) => part.type === 'clock')) return 5000;
  return null;
}

// --- where each part goes ---------------------------------------------------

/**
 * The smallest a part is drawn, in points (a point is a CSS pixel on a
 * screen). Below these a figure stops being readable at a glance, so a part
 * that would be smaller is not drawn and is counted instead.
 */
export const MIN_CELL = { width: 62, height: 44 } as const;
export const MIN_ROW_HEIGHT = 20;
const MIN_ROW_COLUMN = 130;
/** The strip at the end of a row of cells that says how many more there are. */
const MORE_STRIP = 30;

export interface Placed {
  /** Which part, by its place in the content; -1 for the "+N" that stands for the rest. */
  index: number;
  /** How many parts the "+N" stands for. */
  more?: number;
  as: 'solo' | 'cell' | 'row' | 'band';
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Lay a tile's parts out in a space `width` by `height`, measured in points.
 *
 * One part has the space to itself. Up to four sit as cells, in whichever
 * grid draws them largest, with words taking a band of their own. More than
 * four, or cells that would be too small, become rows (two columns of them
 * where there is the width). Whatever still does not fit is left out and
 * counted.
 */
export function layoutParts(parts: readonly Pick<TileSaid, 'words'>[], width: number, height: number): Placed[] {
  const count = parts.length;
  if (count === 0 || width <= 0 || height <= 0) return [];
  if (count === 1) return [{ index: 0, as: 'solo', x: 0, y: 0, width, height }];

  if (count <= 4) {
    const cells = layoutCells(parts, width, height);
    if (cells) return cells;
  }
  const rows = layoutRows(count, width, height);
  // Rows that hold everything beat cells that do not; otherwise, a few cells
  // and a count say more at a glance than one row and a count.
  if (rows.every((placed) => placed.index >= 0)) return rows;
  const some = layoutSomeCells(parts, width, height);
  const shown = (placed: Placed[]) => placed.filter((entry) => entry.index >= 0).length;
  return some && shown(some) >= shown(rows) ? some : rows;
}

/** Every part as a cell, or null when a cell would be too small to read. */
function layoutCells(parts: readonly Pick<TileSaid, 'words'>[], width: number, height: number): Placed[] | null {
  const bands = parts.filter((part) => part.words !== undefined).length;
  const cells = parts.length - bands;
  let best: { columns: number; score: number } | null = null;
  for (let columns = 1; columns <= Math.max(1, cells); columns += 1) {
    const rows = (cells > 0 ? Math.ceil(cells / columns) : 0) + bands;
    const cellWidth = width / columns;
    const cellHeight = height / rows;
    if (cellHeight < MIN_CELL.height || (cells > 0 && cellWidth < MIN_CELL.width)) continue;
    // The size a figure can be drawn at: held back by a narrow cell or a short one.
    const score = Math.min(cellWidth / 1.3, cellHeight);
    // One full line of cells is taken over two lines with a hole, where it costs little.
    const even = cells > 0 && cells % columns === 0;
    if (!best || score > best.score + 0.5 || (even && score >= best.score * 0.87)) best = { columns, score };
  }
  if (!best) return null;
  return placeCells(parts.map((part, index) => ({ index, band: part.words !== undefined })), best.columns, width, height);
}

function placeCells(entries: Array<{ index: number; band: boolean }>, columns: number, width: number, height: number): Placed[] {
  // Rows of the grid: a band alone, cells up to `columns` across.
  const rows: Array<Array<{ index: number; band: boolean }>> = [];
  for (const entry of entries) {
    const last = rows[rows.length - 1];
    if (entry.band || !last || last[0].band || last.length >= columns) rows.push([entry]);
    else last.push(entry);
  }
  const rowHeight = height / rows.length;
  return rows.flatMap((row, rowIndex) => row.map((entry, column): Placed => ({
    index: entry.index,
    as: entry.band ? 'band' : 'cell',
    // A last row that is not full is shared out, so nothing sits beside a hole.
    x: (width / row.length) * column,
    y: rowHeight * rowIndex,
    width: width / row.length,
    height: rowHeight,
  })));
}

/** As many cells as fit in one line, and a strip that counts the rest. */
function layoutSomeCells(parts: readonly Pick<TileSaid, 'words'>[], width: number, height: number): Placed[] | null {
  if (height < MIN_CELL.height) return null;
  const room = width - MORE_STRIP;
  const fit = Math.min(parts.length - 1, Math.floor(room / MIN_CELL.width));
  if (fit < 1) return null;
  const cellWidth = room / fit;
  const placed: Placed[] = [];
  for (let index = 0; index < fit; index += 1) {
    placed.push({ index, as: parts[index].words !== undefined ? 'band' : 'cell', x: cellWidth * index, y: 0, width: cellWidth, height });
  }
  placed.push({ index: -1, more: parts.length - fit, as: 'cell', x: room, y: 0, width: MORE_STRIP, height });
  return placed;
}

/** Rows shorter than this, in a single column, read better as two columns of taller ones. */
const COMFORTABLE_ROW = 22;

function layoutRows(count: number, width: number, height: number): Placed[] {
  const most = Math.max(1, Math.floor(height / MIN_ROW_HEIGHT));
  // One column while its rows stay comfortable: a name cut short to make room
  // for a second column says less than a slightly smaller name said whole.
  const cramped = height / count < COMFORTABLE_ROW;
  const columns = cramped && width / 2 >= MIN_ROW_COLUMN ? 2 : 1;
  const capacity = most * columns;
  const shown = count <= capacity ? count : Math.max(1, capacity - 1);
  const slots = count <= capacity ? count : shown + 1;
  const perColumn = Math.ceil(slots / columns);
  // Rows do not stretch to fill: three rows in a tall space would be shouting.
  const rowHeight = Math.min(height / Math.max(perColumn, 3), height / perColumn);
  const columnWidth = width / columns;
  const gap = columns > 1 ? columnWidth * 0.08 : 0;
  const placed: Placed[] = [];
  for (let slot = 0; slot < slots; slot += 1) {
    const column = Math.floor(slot / perColumn);
    const more = slot >= shown;
    placed.push({
      index: more ? -1 : slot,
      ...(more ? { more: count - shown } : {}),
      as: 'row',
      x: columnWidth * column + (column > 0 ? gap / 2 : 0),
      y: rowHeight * (slot % perColumn),
      width: columnWidth - (columns > 1 ? gap / 2 : 0),
      height: rowHeight,
    });
  }
  return placed;
}

// --- drawing -------------------------------------------------------------

const FONT = '-apple-system, "SF Pro Display", "Helvetica Neue", Arial, sans-serif';

type Context = CanvasRenderingContext2D;
interface Box { x: number; y: number; width: number; height: number }

function paintBackdrop(context: Context, p: TilePalette, width: number, height: number) {
  context.fillStyle = p.start;
  if (p.start !== p.end && context.createLinearGradient) {
    const gradient = context.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, p.start);
    gradient.addColorStop(1, p.end);
    context.fillStyle = gradient;
  }
  context.fillRect(0, 0, width, height);
  if (typeof Path2D === 'undefined') return;
  context.save();
  context.scale(width / 960, height / 540);
  for (const { color, d, stroke, opacity } of tileArtwork(p)) {
    context.globalAlpha = opacity;
    if (stroke) {
      context.strokeStyle = color;
      context.lineWidth = stroke;
      context.lineCap = 'round';
      context.stroke(new Path2D(d));
    } else {
      context.fillStyle = color;
      context.fill(new Path2D(d));
    }
  }
  context.restore();
}

function clip(context: Context, text: string, width: number): string {
  if (context.measureText(text).width <= width) return text;
  let cut = text;
  while (cut.length > 1 && context.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
  return `${cut}…`;
}

/** The largest size, no larger than `size`, at which a figure and its unit fit `width`. */
function fitFigure(context: Context, figure: string, unit: string, size: number, width: number, least: number): number {
  let fitted = size;
  const measure = () => {
    context.font = `700 ${fitted}px ${FONT}`;
    const figureWidth = context.measureText(figure).width;
    context.font = `600 ${Math.round(fitted * 0.42)}px ${FONT}`;
    return figureWidth + (unit ? context.measureText(unit).width + fitted * 0.06 : 0);
  };
  while (fitted > least && measure() > width) fitted -= Math.max(1, Math.round(fitted * 0.06));
  return fitted;
}

function drawFigure(p: TilePalette, context: Context, said: TileSaid, x: number, baseline: number, size: number): void {
  context.textAlign = 'left';
  context.fillStyle = said.quiet ? p.muted : p.ink;
  context.font = `${p.weight} ${size}px ${FONT}`;
  context.fillText(said.figure, x, baseline);
  if (said.unit) {
    const figureWidth = context.measureText(said.figure).width;
    context.fillStyle = p.muted;
    context.font = `600 ${Math.round(size * 0.42)}px ${FONT}`;
    context.fillText(said.unit, x + figureWidth + size * 0.06, baseline);
  }
}

/** Words, as large as lets them fit the box in a few lines; a long message ends in an ellipsis. */
function drawWords(p: TilePalette, context: Context, words: string, box: Box, pt: number, most: number): void {
  const split = words.split(/\s+/).filter(Boolean);
  const lineLimit = Math.max(1, Math.min(most, Math.floor(box.height / (13 * pt))));
  let size = Math.round(Math.min(box.height * 0.3, 56 * pt));
  const least = Math.round(11 * pt);
  let lines: string[] = [];
  const wrap = () => {
    context.font = `${p.weight} ${size}px ${FONT}`;
    lines = [];
    let line = '';
    for (const word of split) {
      const next = line ? `${line} ${word}` : word;
      if (line && context.measureText(next).width > box.width) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
    return lines.length <= lineLimit && lines.length * size * 1.18 <= box.height
      && lines.every((entry) => context.measureText(entry).width <= box.width);
  };
  while (!wrap() && size > least) size -= Math.max(1, Math.round(size * 0.08));
  const fits = Math.max(1, Math.min(lineLimit, Math.floor(box.height / (size * 1.18))));
  if (lines.length > fits) lines = [...lines.slice(0, fits - 1), `${lines[fits - 1]}…`];
  context.fillStyle = p.ink;
  context.textAlign = 'left';
  context.font = `${p.weight} ${size}px ${FONT}`;
  const lineHeight = size * 1.18;
  const first = box.y + (box.height - lineHeight * lines.length) / 2 + size * 0.9;
  lines.forEach((line, index) => context.fillText(clip(context, line, box.width), box.x, first + lineHeight * index));
}

function drawBar(p: TilePalette, context: Context, progress: number, x: number, y: number, width: number, height: number): void {
  context.fillStyle = p.track;
  context.fillRect(x, y, width, height);
  context.fillStyle = p.accent;
  context.fillRect(x, y, width * progress, height);
}

/** One part with the space to itself: the figure large, and beneath it what it is. */
function drawSolo(p: TilePalette, context: Context, said: TileSaid, box: Box, pt: number, title: string): void {
  const { x, y, width, height } = box;
  if (said.words !== undefined) {
    drawWords(p, context, said.words, box, pt, 4);
    return;
  }
  // What the tile is called is already written, on the picture or on its card.
  const label = said.label.trim().toLowerCase() === title.trim().toLowerCase() ? '' : said.label;
  const lines = [label, said.detail].filter(Boolean) as string[];
  const lineSize = Math.round(Math.max(9.5 * pt, Math.min(height * 0.085, 26 * pt)));
  // What is under the figure: a bar for a timer, then a line or two of words.
  const barHeight = said.progress === undefined ? 0 : Math.max(2 * pt, height * 0.05);
  const under = lines.length * lineSize * 1.3 + (barHeight ? barHeight + lineSize * 0.7 : 0);
  const space = height - under;
  const size = fitFigure(context, said.figure, said.unit, Math.round(space * 0.86), width, Math.round(12 * pt));
  // The figure sits on the words beneath it, not floating above them.
  const baseline = y + space - Math.max(0, (space * 0.86 - size) * 0.35) - size * 0.06;
  drawFigure(p, context, said, x, baseline, size);
  let top = y + space + lineSize * 0.25;
  if (barHeight) {
    drawBar(p, context, said.progress ?? 0, x, top, width, barHeight);
    top += barHeight + lineSize * 0.45;
  }
  context.textAlign = 'left';
  lines.forEach((line, index) => {
    context.fillStyle = p.muted;
    context.font = `${index === 0 ? 600 : 500} ${lineSize}px ${FONT}`;
    context.fillText(clip(context, line, width), x, top + lineSize * (0.85 + index * 1.3));
  });
}

/** What every cell of a grid shares, so figures and the words under them line up across it. */
interface CellMetrics {
  /** The size short figures are all drawn at: the largest that fits the tightest of them. */
  size: number;
  labelSize: number;
  /** Whether there is room for the line beneath the label, and any cell has one. */
  detail: boolean;
  bar: boolean;
  /**
   * How much of a cell's spare height goes under its figure. A card writes its
   * name beneath the drawing, so the figure sits low, near it; opened, with
   * nothing beneath, it sits in the middle.
   */
  under?: number;
}

/** A figure short enough to be a number or a word like "On": these are drawn alike. */
const isShort = (said: TileSaid) => said.figure.length <= 5;

function cellGeometry(box: Box, pt: number, metrics: Pick<CellMetrics, 'labelSize' | 'detail' | 'bar'>) {
  const pad = Math.min(box.width * 0.06, 8 * pt);
  const barHeight = metrics.bar ? Math.max(2 * pt, box.height * 0.045) : 0;
  const under = metrics.labelSize * 1.35 * (metrics.detail ? 2 : 1) + (barHeight ? barHeight + metrics.labelSize * 0.5 : 0);
  return { x: box.x + pad, width: box.width - pad * 2, barHeight, space: box.height - under - box.height * 0.06 };
}

function measureCells(context: Context, cells: Array<{ said: TileSaid; box: Box }>, pt: number): CellMetrics {
  const height = Math.min(...cells.map((cell) => cell.box.height));
  const labelSize = Math.round(Math.max(9 * pt, Math.min(height * 0.15, 15 * pt)));
  const detail = height >= 70 * pt && cells.some((cell) => !!cell.said.detail && cell.said.progress === undefined);
  const bar = cells.some((cell) => cell.said.progress !== undefined);
  let size = Infinity;
  for (const { said, box } of cells) {
    const { width, space } = cellGeometry(box, pt, { labelSize, detail, bar });
    const most = Math.round(Math.min(space * 0.9, width * 0.6));
    size = Math.min(size, isShort(said) ? fitFigure(context, said.figure, said.unit, most, width, Math.round(11 * pt)) : most);
  }
  return { size, labelSize, detail, bar };
}

/** A cell: the figure, and under it what it is. */
function drawCell(p: TilePalette, context: Context, said: TileSaid, box: Box, pt: number, metrics: CellMetrics): void {
  const { y, height } = box;
  const { labelSize } = metrics;
  const { x, width, barHeight, space } = cellGeometry(box, pt, metrics);
  // Every figure in the grid sits on the same line; a long word is drawn smaller on it.
  const size = isShort(said) ? metrics.size : fitFigure(context, said.figure, said.unit, metrics.size, width, Math.round(10 * pt));
  const baseline = y + height * 0.06 + space - Math.max(0, (space - metrics.size) * (metrics.under ?? 0.3));
  drawFigure(p, context, said, x, baseline, size);
  let top = baseline + labelSize * 0.45;
  if (barHeight) {
    if (said.progress !== undefined) drawBar(p, context, said.progress, x, top, width, barHeight);
    top += barHeight + labelSize * 0.2;
  }
  context.textAlign = 'left';
  context.fillStyle = p.muted;
  context.font = `600 ${labelSize}px ${FONT}`;
  // A timer's own word ("left", "Paused") rides with its name.
  const label = said.progress !== undefined && said.detail ? [said.label, said.detail].filter(Boolean).join(' · ') : said.label;
  context.fillText(clip(context, label, width), x, top + labelSize);
  if (metrics.detail && said.detail && said.progress === undefined) {
    context.font = `500 ${Math.round(labelSize * 0.92)}px ${FONT}`;
    context.fillText(clip(context, said.detail, width), x, top + labelSize * 2.3);
  }
}

/** A row: what it is on the left, what it says on the right. */
function drawRow(p: TilePalette, context: Context, said: TileSaid, box: Box, pt: number): void {
  const { x, y, width, height } = box;
  // No larger than lets a name of ordinary length be said whole beside its value.
  const size = Math.round(Math.max(10 * pt, Math.min(height * 0.48, 30 * pt, width / 11)));
  const baseline = y + height / 2 + size * 0.36;
  if (said.words !== undefined) {
    context.fillStyle = p.ink;
    context.textAlign = 'left';
    context.font = `600 ${size}px ${FONT}`;
    context.fillText(clip(context, said.words, width), x, baseline);
    return;
  }
  let left = x;
  if (said.on !== undefined) {
    const radius = size * 0.28;
    context.fillStyle = said.on ? p.accent : p.track;
    context.beginPath();
    context.arc(x + radius, baseline - size * 0.33, radius, 0, Math.PI * 2);
    context.fill();
    left = x + radius * 2 + size * 0.45;
  }
  context.font = `600 ${size}px ${FONT}`;
  const value = `${said.figure}${said.unit}`;
  const valueWidth = Math.min(context.measureText(value).width, width * 0.5);
  context.textAlign = 'right';
  context.fillStyle = said.quiet || said.on === false ? p.muted : p.ink;
  context.fillText(clip(context, value, width * 0.5), x + width, baseline);
  context.textAlign = 'left';
  context.fillStyle = p.ink;
  const name = said.label || said.detail || '';
  context.fillText(clip(context, name, x + width - valueWidth - size * 0.6 - left), left, baseline);
}

function drawMore(p: TilePalette, context: Context, placed: Placed, box: Box, pt: number): void {
  context.fillStyle = p.muted;
  if (placed.as === 'row') {
    const size = Math.round(Math.max(10 * pt, Math.min(box.height * 0.48, 30 * pt, box.width / 11)));
    context.font = `600 ${size}px ${FONT}`;
    context.textAlign = 'left';
    context.fillText(`+${placed.more} more`, box.x, box.y + box.height / 2 + size * 0.36);
    return;
  }
  const size = Math.round(Math.max(10 * pt, Math.min(box.width * 0.5, 15 * pt)));
  context.font = `${p.weight} ${size}px ${FONT}`;
  context.textAlign = 'right';
  context.fillText(`+${placed.more}`, box.x + box.width, box.y + box.height * 0.5 + size * 0.36);
}

/**
 * Paint a tile's parts into `box`. `pt` is how many canvas pixels a point is:
 * the picture and the glance are drawn large and shown small, so theirs is
 * well above one; a card's is the screen's own pixel ratio.
 */
function paintParts(p: TilePalette, context: Context, content: TileContent, box: Box, pt: number, middle = false): void {
  context.textBaseline = 'alphabetic';
  if (content.empty || content.parts.length === 0) {
    const words = content.empty ?? 'Nothing to show';
    const size = fitFigure(context, words, '', Math.round(Math.min(box.height * 0.24, 44 * pt)), box.width, Math.round(10 * pt));
    context.fillStyle = p.muted;
    context.font = `600 ${size}px ${FONT}`;
    context.textAlign = 'center';
    context.fillText(words, box.x + box.width / 2, box.y + box.height / 2 + size * 0.36);
    return;
  }
  const placement = layoutParts(content.parts, box.width / pt, box.height / pt);
  const boxOf = (placed: Placed): Box => ({
    x: box.x + placed.x * pt, y: box.y + placed.y * pt, width: placed.width * pt, height: placed.height * pt,
  });
  const cells = placement.filter((placed) => placed.as === 'cell' && placed.index >= 0)
    .map((placed) => ({ said: content.parts[placed.index], box: boxOf(placed) }));
  const metrics: CellMetrics | null = cells.length ? { ...measureCells(context, cells, pt), under: middle ? 0.5 : 0.3 } : null;
  for (const placed of placement) {
    const inside = boxOf(placed);
    if (placed.index < 0) {
      drawMore(p, context, placed, inside, pt);
      continue;
    }
    const said = content.parts[placed.index];
    if (placed.as === 'solo') drawSolo(p, context, said, inside, pt, content.title);
    else if (placed.as === 'row') drawRow(p, context, said, inside, pt);
    else if (placed.as === 'band') {
      const pad = Math.min(inside.width * 0.03, 8 * pt);
      drawWords(p, context, said.words ?? '', { x: inside.x + pad, y: inside.y, width: inside.width - pad * 2, height: inside.height }, pt, 3);
    } else if (metrics) drawCell(p, context, said, inside, pt, metrics);
  }
}

/** Where each of Apple Home's two drawings keeps what it says. */
const PICTURE_BOX = { x: 80, y: 60, width: TILE_WIDTH - 160, height: TILE_HEIGHT - 120 } as const;
/**
 * The glance is drawn a little inside what survives the crops, not up to it:
 * drawn to the line, its words began exactly at the cell's edge.
 */
const GLANCE_MARGIN = 48;
const GLANCE_BOX = {
  x: GLANCE_SAFE.x + GLANCE_MARGIN, y: GLANCE_SAFE.y + GLANCE_MARGIN / 2,
  width: GLANCE_SAFE.width - GLANCE_MARGIN * 2, height: GLANCE_SAFE.height - GLANCE_MARGIN,
} as const;
/**
 * How large a point is in each: an opened tile fills a phone's width, about
 * 360 points for the picture's 1280; in a room the middle 960 is shown about
 * 270 points wide.
 */
const PICTURE_PT = TILE_WIDTH / 360;
const GLANCE_PT = GLANCE_SAFE.width / 270;

/**
 * Draw a tile onto a canvas that is `TILE_WIDTH` by `TILE_HEIGHT`, as Apple
 * Home is given it: its name across the top, and what it says beneath.
 */
export function paintTile(
  context: Context, content: TileContent, variant: 'picture' | 'glance', stamp: string | null = null,
): void {
  const box = variant === 'glance' ? GLANCE_BOX : PICTURE_BOX;
  const pt = variant === 'glance' ? GLANCE_PT : PICTURE_PT;
  const p = tilePalette(content.appearance);
  paintBackdrop(context, p, TILE_WIDTH, TILE_HEIGHT);
  context.textBaseline = 'alphabetic';
  const titleSize = Math.round(box.height * 0.085);
  context.fillStyle = p.muted;
  context.font = `600 ${titleSize}px ${FONT}`;
  context.textAlign = 'left';
  context.fillText(clip(context, content.title, box.width * 0.7), box.x, box.y + box.height * 0.1);
  // The time it was drawn, unless the tile is itself showing the time.
  if (stamp && variant === 'picture' && !content.clock) {
    context.textAlign = 'right';
    context.fillText(stamp, box.x + box.width, box.y + box.height * 0.1);
  }
  const top = box.y + box.height * 0.17;
  paintParts(p, context, content, { x: box.x, y: top, width: box.width, height: box.y + box.height - top }, pt);
}

export interface CardInset { top?: number; right?: number; bottom?: number; left?: number }

/**
 * Draw a tile as Homecast shows it: no name, because the card it sits in has
 * one, filling a canvas of any size.
 *
 * `width` and `height` are the card's size in points and `scale` is how many
 * canvas pixels a point is (the screen's pixel ratio). `inset` is what to keep
 * clear, in points: a card writes its own name over part of the picture.
 * `middle` is for a drawing with nothing written beneath it, as when a tile is
 * opened: its figures sit in the middle of their space and not low in it.
 */
export function paintTileCard(
  context: Context, content: TileContent,
  size: { width: number; height: number; scale?: number; inset?: CardInset; middle?: boolean },
): void {
  const scale = size.scale ?? 1;
  const { width, height, inset = {} } = size;
  const p = tilePalette(content.appearance);
  paintBackdrop(context, p, width * scale, height * scale);
  // A margin of its own, so nothing touches the card's edge even with no inset.
  const margin = Math.max(8, Math.min(width, height) * 0.07);
  const left = Math.max(inset.left ?? 0, margin);
  const right = Math.max(inset.right ?? 0, margin);
  const top = Math.max(inset.top ?? 0, margin);
  const bottom = Math.max(inset.bottom ?? 0, margin * 0.6);
  const box = { x: left * scale, y: top * scale, width: (width - left - right) * scale, height: (height - top - bottom) * scale };
  if (box.width <= 0 || box.height <= 0) return;
  // A large card is looked at from further off: its ink grows with it, to a point.
  const grown = Math.min(2.6, Math.max(1, Math.min(width / 380, height / 215)));
  paintParts(p, context, content, box, scale * grown, size.middle === true);
}

function jpeg(canvas: HTMLCanvasElement): string {
  // The bridge takes a bare base64 JPEG.
  return canvas.toDataURL('image/jpeg', 0.85).replace(/^data:image\/jpeg;base64,/, '');
}

/**
 * Both of Apple Home's drawings of a tile, as base64 JPEGs, or null where
 * there is no canvas to draw on (a test, or a web view that will not give one).
 */
export function drawTile(content: TileContent, at: Date = new Date()): { picture: string; glance: string } | null {
  if (typeof document === 'undefined') return null;
  const stamp = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  const draw = (variant: 'picture' | 'glance') => {
    const canvas = document.createElement('canvas');
    canvas.width = TILE_WIDTH;
    canvas.height = TILE_HEIGHT;
    const context = canvas.getContext('2d');
    if (!context) return null;
    paintTile(context, content, variant, stamp);
    return jpeg(canvas);
  };
  const picture = draw('picture');
  // Apple Home puts its own "how long ago" label over the strip, so the glance carries no time.
  const glance = draw('glance');
  return picture && glance ? { picture, glance } : null;
}
