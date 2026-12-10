/**
 * Drawing a tile.
 *
 * A tile is a picture Homecast draws. In Apple Home it is shown where a camera
 * would be, so it is drawn as a JPEG at the size a camera's still is asked for,
 * by the relay Mac's own web view (which is the only thing that is always
 * running and always has the values).
 *
 * Two drawings are made of every tile, because Apple Home shows it in two
 * places that crop differently (measured 2026-12-06):
 *
 *   - the **picture**, shown whole when the tile is opened;
 *   - the **glance**, shown in a room's Cameras strip, where a wide cell keeps
 *     only the middle two thirds of the height and a squarer one only the
 *     middle three quarters of the width. So the glance keeps everything that
 *     matters inside the middle 960 by 480, and says less.
 *
 * `tileContent` is pure and decides what a tile says; the drawing below it
 * only places that on a canvas.
 */

import { describeValue, getRecordableCharacteristics } from '@/components/automations/characteristics';
import { canonicalHistoryType } from '@/history/keys';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import type { TileDefinition } from './types';

export const TILE_WIDTH = 1280;
export const TILE_HEIGHT = 720;
/** What survives every crop Apple Home applies to a still. */
export const GLANCE_SAFE = { x: 160, y: 120, width: 960, height: 480 } as const;

export interface TileRow {
  name: string;
  state: string;
  on: boolean;
}

export interface TileCell {
  label: string;
  figure: string;
  unit: string;
}

/** What a tile says, before anything is drawn. */
export interface TileContent {
  title: string;
  /** `reading`: the value drawn large, and what follows it. */
  figure?: string;
  unit?: string;
  caption?: string;
  /** `list`: one row for each accessory. */
  rows?: TileRow[];
  /** `readings`: a few values, side by side. */
  cells?: TileCell[];
  /** `timer`: how far through it is, from 0 to 1. Drawn as a bar under the figure. */
  progress?: number;
  /** `message`: the words, drawn as large as they fit. */
  message?: string;
  /** Nothing could be read: said plainly, not drawn as a zero. */
  empty?: string;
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

/**
 * A characteristic's value as a value. The relay's own list carries numbers
 * and booleans; the list a dashboard holds carries them as JSON text ("true",
 * "20.5"), and read as text a light that is on drew as Off.
 */
function read(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function isOn(accessory: HomeKitAccessory): boolean | undefined {
  for (const type of ['power_state', 'on', 'active', 'occupancy_detected', 'motion_detected', 'contact_state']) {
    const found = characteristicOf(accessory, type);
    if (found) {
      const value = read(found.value);
      return value === true || value === 1;
    }
  }
  return undefined;
}

/**
 * A reading that is a state and not an amount, in the word the dashboard uses
 * for it: a lock is "Locked", not 1. Null for a reading that is an amount.
 */
function stateWord(accessory: HomeKitAccessory, characteristicType: string, value: unknown): string | null {
  const wanted = canonicalHistoryType(characteristicType);
  const known = getRecordableCharacteristics(accessory as Parameters<typeof getRecordableCharacteristics>[0])
    .find((entry) => entry.type === wanted);
  if (!known || (known.kind !== 'boolean' && known.kind !== 'enum')) return null;
  return describeValue(known, value);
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

/** What a reading of an accessory says: its figure, and the unit after it. */
function readingOf(
  accessory: HomeKitAccessory, characteristicType: string | undefined, unit: string | undefined,
): { figure: string; unit: string } | null {
  const characteristic = characteristicOf(accessory, characteristicType);
  if (!characteristic) return null;
  const value = read(characteristic.value);
  const word = stateWord(accessory, characteristic.characteristicType, value);
  return {
    figure: word ?? formatReading(value),
    unit: word ? '' : unit ?? UNITS[characteristic.characteristicType] ?? '',
  };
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

export function tileContent(tile: TileDefinition, accessories: HomeKitAccessory[], now: number = Date.now()): TileContent {
  const byId = new Map(accessories.map((accessory) => [accessory.id.toUpperCase(), accessory]));
  const find = (id: string | undefined) => (id ? byId.get(id.toUpperCase()) : undefined);

  if (tile.kind === 'readings') {
    const cells: TileCell[] = [];
    for (const reading of (tile.readings ?? []).slice(0, 4)) {
      const accessory = find(reading.accessoryId);
      if (!accessory) continue;
      const said = accessory.isReachable ? readingOf(accessory, reading.characteristicType, reading.unit) : null;
      // One that cannot be read keeps its place and says so, so the others do not move.
      cells.push({ label: reading.label ?? accessory.name, figure: said?.figure ?? '–', unit: said?.unit ?? '' });
    }
    return cells.length ? { title: tile.name, cells } : { title: tile.name, empty: 'No reading' };
  }

  if (tile.kind === 'timer') {
    const accessory = find(tile.accessoryId) as (HomeKitAccessory & TimerFields) | undefined;
    if (!accessory) return { title: tile.name, empty: 'No timer' };
    const state = accessory.virtualTimerState ?? 'idle';
    const duration = accessory.virtualDurationMs ?? 0;
    const left = state === 'active' && accessory.virtualEndsAt !== undefined
      ? accessory.virtualEndsAt - now
      : accessory.virtualRemainingMs;
    if (state === 'idle' || left === undefined) return { title: tile.name, empty: 'Not running' };
    if (left <= 0) return { title: tile.name, empty: 'Finished' };
    return {
      title: tile.name,
      ...formatTimeLeft(left),
      caption: state === 'paused' ? 'Paused' : 'left',
      progress: duration > 0 ? Math.min(1, Math.max(0, 1 - left / duration)) : undefined,
    };
  }

  if (tile.kind === 'message') {
    const accessory = find(tile.accessoryId);
    const characteristic = characteristicOf(accessory, 'virtual_text') ?? characteristicOf(accessory, undefined);
    const words = characteristic ? String(read(characteristic.value) ?? '').trim() : '';
    return words ? { title: tile.name, message: words } : { title: tile.name, empty: 'No message' };
  }

  if (tile.kind === 'list') {
    const rows: TileRow[] = [];
    for (const id of tile.accessoryIds ?? []) {
      const accessory = find(id);
      if (!accessory) continue;
      const on = isOn(accessory);
      rows.push({
        name: accessory.name,
        state: !accessory.isReachable ? 'No Response' : on === undefined ? '' : on ? 'On' : 'Off',
        on: on === true && accessory.isReachable,
      });
    }
    return rows.length ? { title: tile.name, rows } : { title: tile.name, empty: 'Nothing to show' };
  }

  const accessory = find(tile.accessoryId);
  const said = accessory ? readingOf(accessory, tile.characteristicType, tile.unit) : null;
  if (!accessory || !said) return { title: tile.name, empty: 'No reading' };
  if (!accessory.isReachable) return { title: tile.name, empty: 'No Response' };
  return { title: tile.name, ...said, caption: accessory.name };
}

// --- drawing -------------------------------------------------------------

const GROUND = '#0f1217';
const INK = '#ffffff';
const MUTED = '#9aa3b2';
const ACCENT = '#4f8cff';
const FONT = '-apple-system, "SF Pro Display", "Helvetica Neue", Arial, sans-serif';

function clip(context: CanvasRenderingContext2D, text: string, width: number): string {
  if (context.measureText(text).width <= width) return text;
  let cut = text;
  while (cut.length > 1 && context.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
  return `${cut}…`;
}

function drawInto(
  context: CanvasRenderingContext2D,
  content: TileContent,
  box: { x: number; y: number; width: number; height: number },
  stamp: string | null,
): void {
  context.fillStyle = GROUND;
  context.fillRect(0, 0, TILE_WIDTH, TILE_HEIGHT);
  const { x, y, width, height } = box;
  context.textBaseline = 'alphabetic';

  context.fillStyle = MUTED;
  context.font = `600 ${Math.round(height * 0.085)}px ${FONT}`;
  context.textAlign = 'left';
  context.fillText(clip(context, content.title, width * 0.7), x, y + height * 0.1);
  if (stamp) {
    context.textAlign = 'right';
    context.fillText(stamp, x + width, y + height * 0.1);
  }

  if (content.empty) {
    context.fillStyle = MUTED;
    context.font = `600 ${Math.round(height * 0.13)}px ${FONT}`;
    context.textAlign = 'center';
    context.fillText(content.empty, x + width / 2, y + height * 0.58);
    return;
  }

  if (content.rows) {
    const shown = content.rows.slice(0, 5);
    const rowHeight = (height * 0.8) / Math.max(shown.length, 3);
    context.font = `600 ${Math.round(Math.min(rowHeight * 0.44, height * 0.11))}px ${FONT}`;
    shown.forEach((row, index) => {
      const baseline = y + height * 0.2 + rowHeight * (index + 0.68);
      context.fillStyle = row.on ? ACCENT : '#3a4252';
      context.beginPath();
      context.arc(x + rowHeight * 0.2, baseline - rowHeight * 0.16, rowHeight * 0.13, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = INK;
      context.textAlign = 'left';
      context.fillText(clip(context, row.name, width * 0.62), x + rowHeight * 0.5, baseline);
      context.fillStyle = MUTED;
      context.textAlign = 'right';
      context.fillText(row.state, x + width, baseline);
    });
    return;
  }

  if (content.cells) {
    const cells = content.cells.slice(0, 4);
    const columns = cells.length === 1 ? 1 : 2;
    const rows = Math.ceil(cells.length / columns);
    const top = y + height * 0.18;
    const cellWidth = width / columns;
    const cellHeight = (height * 0.82) / rows;
    cells.forEach((cell, index) => {
      const left = x + cellWidth * (index % columns);
      const base = top + cellHeight * Math.floor(index / columns);
      let size = Math.round(cellHeight * (rows === 1 ? 0.5 : 0.52));
      const fits = () => {
        context.font = `700 ${size}px ${FONT}`;
        const figureWidth = context.measureText(cell.figure).width;
        context.font = `600 ${Math.round(size * 0.42)}px ${FONT}`;
        return figureWidth + (cell.unit ? context.measureText(cell.unit).width + size * 0.06 : 0) <= cellWidth * 0.9;
      };
      while (size > 28 && !fits()) size -= 6;
      const baseline = base + cellHeight * 0.6;
      context.fillStyle = INK;
      context.textAlign = 'left';
      context.font = `700 ${size}px ${FONT}`;
      context.fillText(cell.figure, left, baseline);
      if (cell.unit) {
        const figureWidth = context.measureText(cell.figure).width;
        context.fillStyle = MUTED;
        context.font = `600 ${Math.round(size * 0.42)}px ${FONT}`;
        context.fillText(cell.unit, left + figureWidth + size * 0.06, baseline);
      }
      context.fillStyle = MUTED;
      context.font = `500 ${Math.round(Math.min(cellHeight * 0.15, height * 0.075))}px ${FONT}`;
      context.fillText(clip(context, cell.label, cellWidth * 0.9), left, base + cellHeight * 0.86);
    });
    return;
  }

  if (content.message !== undefined) {
    // As large as lets the words fit in four lines; a long message ends in an ellipsis.
    const words = content.message.split(/\s+/).filter(Boolean);
    let size = Math.round(height * 0.24);
    let lines: string[] = [];
    const wrap = () => {
      context.font = `700 ${size}px ${FONT}`;
      lines = [];
      let line = '';
      for (const word of words) {
        const next = line ? `${line} ${word}` : word;
        if (line && context.measureText(next).width > width) {
          lines.push(line);
          line = word;
        } else {
          line = next;
        }
      }
      if (line) lines.push(line);
      return lines.length <= 4 && lines.every((entry) => context.measureText(entry).width <= width);
    };
    while (!wrap() && size > Math.round(height * 0.1)) size -= 6;
    if (lines.length > 4) lines = [...lines.slice(0, 3), `${lines[3]}…`];
    context.fillStyle = INK;
    context.textAlign = 'left';
    context.font = `700 ${size}px ${FONT}`;
    const lineHeight = size * 1.18;
    const first = y + height * 0.2 + ((height * 0.8) - lineHeight * lines.length) / 2 + size * 0.9;
    lines.forEach((line, index) => context.fillText(clip(context, line, width), x, first + lineHeight * index));
    return;
  }

  const figure = content.figure ?? '';
  let size = Math.round(height * (content.progress === undefined ? 0.5 : 0.42));
  context.font = `700 ${size}px ${FONT}`;
  const unitRatio = 0.42;
  const measure = () => {
    context.font = `700 ${size}px ${FONT}`;
    const figureWidth = context.measureText(figure).width;
    context.font = `600 ${Math.round(size * unitRatio)}px ${FONT}`;
    return figureWidth + (content.unit ? context.measureText(content.unit).width + size * 0.06 : 0);
  };
  while (size > 40 && measure() > width) size -= 8;
  const baseline = y + height * (content.progress === undefined ? 0.72 : 0.62);
  if (content.progress !== undefined) {
    // How far through, as a bar between the figure and what it is.
    const barTop = y + height * 0.72;
    const barHeight = Math.max(8, height * 0.045);
    context.fillStyle = '#2a3140';
    context.fillRect(x, barTop, width, barHeight);
    context.fillStyle = ACCENT;
    context.fillRect(x, barTop, width * content.progress, barHeight);
  }
  context.fillStyle = INK;
  context.textAlign = 'left';
  context.font = `700 ${size}px ${FONT}`;
  context.fillText(figure, x, baseline);
  if (content.unit) {
    const figureWidth = context.measureText(figure).width;
    context.fillStyle = MUTED;
    context.font = `600 ${Math.round(size * unitRatio)}px ${FONT}`;
    context.fillText(content.unit, x + figureWidth + size * 0.06, baseline);
  }
  if (content.caption) {
    context.fillStyle = MUTED;
    context.font = `500 ${Math.round(height * 0.075)}px ${FONT}`;
    context.fillText(clip(context, content.caption, width), x, y + height * 0.92);
  }
}

/** Where each drawing keeps what it says. */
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
 * Draw a tile onto a canvas that is `TILE_WIDTH` by `TILE_HEIGHT`.
 *
 * The one drawing: what the relay hands to Apple Home and what Homecast shows
 * of a tile on the home are both made here, so a tile looks in Homecast the
 * way it will look there.
 */
export function paintTile(
  context: CanvasRenderingContext2D, content: TileContent, variant: 'picture' | 'glance', stamp: string | null = null,
): void {
  drawInto(context, content, variant === 'glance' ? GLANCE_BOX : PICTURE_BOX, variant === 'glance' ? null : stamp);
}

function jpeg(canvas: HTMLCanvasElement): string {
  // The bridge takes a bare base64 JPEG.
  return canvas.toDataURL('image/jpeg', 0.85).replace(/^data:image\/jpeg;base64,/, '');
}

/**
 * Both drawings of a tile, as base64 JPEGs, or null where there is no canvas
 * to draw on (a test, or a web view that will not give one).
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
