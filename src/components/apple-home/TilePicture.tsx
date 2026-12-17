import { tilePalette } from '@/tile-engine';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  GLANCE_SAFE, TILE_HEIGHT, TILE_WIDTH, describeContent, paintTile, ticksEvery, tileContent,
  type CardInset, type TileContent,
} from '@/lib/apple-home/tile-render';
import type { TileDefinition } from '@/lib/apple-home/types';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { cn } from '@/lib/utils';
import { ProgramTilePicture } from '@/tiles/ProgramTilePicture';
import { isProgramTile, placeOnePicture } from '@/tiles/program';

interface Shared {
  /**
   * A tile is one picture, and these are the places it is shown. `picture` is
   * all of it, as Apple Home shows it opened. `room` is what a room in Apple
   * Home keeps of it, cropped to its middle. `card` and `opened` put it in a
   * box of any shape (a dashboard card, the panel a card opens to), as large
   * as it goes with that middle still whole.
   */
  view?: 'picture' | 'room' | 'card' | 'opened';
  /** `card` only, and only for a program that draws its card apart: what to keep clear, in CSS pixels. */
  inset?: CardInset;
  className?: string;
}

/**
 * Either what the tile says, worked out by the caller, or the tile and the
 * home's accessories. Given the tile, a clock or a timer on it keeps time
 * while it is on screen; given only what it said, it is drawn as it was.
 */
type Props = Shared & (
  | { content: TileContent; tile?: undefined; accessories?: undefined }
  | { tile: TileDefinition; accessories: HomeKitAccessory[]; content?: undefined }
);

/** What a tile says now, kept current while it shows the time or a timer. */
export function useTileContent(tile: TileDefinition | undefined, accessories: HomeKitAccessory[] | undefined): TileContent | null {
  const every = tile ? ticksEvery(tile) : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!every) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  if (!tile || !accessories) return null;
  return tileContent(tile, accessories, every ? now : undefined);
}

/**
 * A tile, drawn. The drawing is the one the relay hands to Apple Home, so a
 * tile looks here the way it looks there; nothing is redrawn in markup.
 */
export function TilePicture(props: Props) {
  // A tile drawn by its own program is drawn by the tile engine, not by this painter.
  if (props.tile && isProgramTile(props.tile)) {
    return <ProgramTilePicture tile={props.tile} accessories={props.accessories} view={props.view} inset={props.inset} className={props.className} />;
  }
  return <PartsTilePicture {...props} />;
}

function PartsTilePicture({ content: given, tile, accessories, view = 'picture', className }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useTileContent(tile, accessories);
  const content = given ?? live ?? { title: '', parts: [] };
  const signature = JSON.stringify(content);
  // In a box of any shape: measured, and the one picture placed in it.
  const card = view === 'card' || view === 'opened';
  const room = view === 'room';
  const frame = useRef<HTMLDivElement>(null);

  // A card fills what it is put in, so it is measured and drawn to that size.
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const element = frame.current;
    if (!card || !element) return;
    const measure = () => {
      // Its laid-out size, not its size on screen: a panel that is opening is
      // scaled up from the card it came from, and measured then, the drawing
      // was made small and stretched (it looked out of focus once open).
      const width = element.clientWidth;
      const height = element.clientHeight;
      setSize((was) => (was && Math.abs(was.width - width) < 0.5 && Math.abs(was.height - height) < 0.5 ? was : { width, height }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [card]);

  const placed = card && size && size.width >= 1 && size.height >= 1 ? placeOnePicture(size) : null;
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context) return;
    if (card) {
      if (!placed) return;
      // The same drawing Apple Home is handed for a room, at the size it is shown here.
      const scale = Math.min(3, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      const width = Math.min(TILE_WIDTH * 2, Math.round(placed.width * scale));
      const height = Math.round(width * TILE_HEIGHT / TILE_WIDTH);
      // Setting a canvas's size clears it, so only when it has changed.
      if (element.width !== width) element.width = width;
      if (element.height !== height) element.height = height;
      context.save();
      context.scale(width / TILE_WIDTH, width / TILE_WIDTH);
      paintTile(context, content, 'glance');
      context.restore();
      return;
    }
    const now = new Date();
    const stamp = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    context.save();
    // Drawn at half size: a tile in a dialog is never wider than that.
    context.scale(0.5, 0.5);
    paintTile(context, content, room ? 'glance' : 'picture', stamp);
    context.restore();
    // `content` is a new object on every render; what it says is what this follows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, room, card, placed?.width]);

  if (card) {
    return (
      <div ref={frame} data-tile-picture={view} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', background: tilePalette(content.appearance).end }} className={cn('pointer-events-none overflow-hidden bg-[#0f1217]', className)}>
        <canvas
          ref={canvas}
          role="img"
          aria-label={describeContent(content)}
          data-one-picture=""
          // Its place is set here and not by a class: a canvas left to its own
          // size takes the size it was last drawn at.
          style={placed ? { position: 'absolute', ...placed } : { position: 'absolute', visibility: 'hidden' }}
        />
      </div>
    );
  }

  const drawing = (
    <canvas
      ref={canvas}
      width={TILE_WIDTH / 2}
      height={TILE_HEIGHT / 2}
      role="img"
      aria-label={describeContent(content)}
      className={room ? 'absolute left-1/2 top-0 h-full max-w-none -translate-x-1/2' : 'block h-auto w-full'}
    />
  );
  if (!room) return <div className={cn('overflow-hidden rounded-xl bg-[#0f1217]', className)}>{drawing}</div>;
  // A room's cell is squarer than the tile and keeps its middle: everything
  // the glance says is inside that.
  return (
    <div
      className={cn('relative overflow-hidden rounded-xl bg-[#0f1217]', className)}
      style={{ aspectRatio: `${GLANCE_SAFE.width} / ${TILE_HEIGHT}` }}
    >
      {drawing}
    </div>
  );
}
