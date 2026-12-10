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

/** What a tile says, before anything is drawn. */
export interface TileContent {
  title: string;
  /** `reading`: the value drawn large, and what follows it. */
  figure?: string;
  unit?: string;
  caption?: string;
  /** `list`: one row for each accessory. */
  rows?: TileRow[];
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

export function tileContent(tile: TileDefinition, accessories: HomeKitAccessory[]): TileContent {
  const byId = new Map(accessories.map((accessory) => [accessory.id.toUpperCase(), accessory]));
  const find = (id: string | undefined) => (id ? byId.get(id.toUpperCase()) : undefined);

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
  const characteristic = characteristicOf(accessory, tile.characteristicType);
  if (!accessory || !characteristic) return { title: tile.name, empty: 'No reading' };
  if (!accessory.isReachable) return { title: tile.name, empty: 'No Response' };
  const value = read(characteristic.value);
  const word = stateWord(accessory, characteristic.characteristicType, value);
  return {
    title: tile.name,
    figure: word ?? formatReading(value),
    unit: word ? '' : tile.unit ?? UNITS[characteristic.characteristicType] ?? '',
    caption: accessory.name,
  };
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

  const figure = content.figure ?? '';
  let size = Math.round(height * 0.5);
  context.font = `700 ${size}px ${FONT}`;
  const unitRatio = 0.42;
  const measure = () => {
    context.font = `700 ${size}px ${FONT}`;
    const figureWidth = context.measureText(figure).width;
    context.font = `600 ${Math.round(size * unitRatio)}px ${FONT}`;
    return figureWidth + (content.unit ? context.measureText(content.unit).width + size * 0.06 : 0);
  };
  while (size > 40 && measure() > width) size -= 8;
  const baseline = y + height * 0.72;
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
