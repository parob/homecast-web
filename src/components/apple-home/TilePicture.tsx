import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  GLANCE_SAFE, TILE_HEIGHT, TILE_WIDTH, describeContent, paintTile, paintTileCard, ticksEvery, tileContent,
  type CardInset, type TileContent,
} from '@/lib/apple-home/tile-render';
import type { TileDefinition } from '@/lib/apple-home/types';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { cn } from '@/lib/utils';
import { ProgramTilePicture } from '@/tiles/ProgramTilePicture';
import { isProgramTile } from '@/tiles/program';

interface Shared {
  /**
   * `picture` is the whole tile as Apple Home shows it opened. `room` is what
   * is left of it in a room in Apple Home, where the tile is cropped to its
   * middle. `card` is the tile as Homecast shows it: no name on it, filling
   * whatever it is put in, at any size.
   */
  view?: 'picture' | 'room' | 'card';
  /** `card` only: what to keep clear, in CSS pixels, where the card writes over the picture. */
  inset?: CardInset;
  /** `card` only: nothing is written beneath the drawing, so it sits in the middle of its space. */
  middle?: boolean;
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

function PartsTilePicture({ content: given, tile, accessories, view = 'picture', inset, middle, className }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useTileContent(tile, accessories);
  const content = given ?? live ?? { title: '', parts: [] };
  const signature = JSON.stringify(content);
  const card = view === 'card';
  const room = view === 'room';

  // A card fills what it is put in, so it is measured and drawn to that size.
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const element = canvas.current;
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

  const insetKey = inset ? `${inset.top ?? 0},${inset.right ?? 0},${inset.bottom ?? 0},${inset.left ?? 0}` : '';
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    if (!element || !context) return;
    if (card) {
      if (!size || size.width < 1 || size.height < 1) return;
      const scale = Math.min(3, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      const width = Math.round(size.width * scale);
      const height = Math.round(size.height * scale);
      // Setting a canvas's size clears it, so only when it has changed.
      if (element.width !== width) element.width = width;
      if (element.height !== height) element.height = height;
      paintTileCard(context, content, { width: size.width, height: size.height, scale, inset, middle });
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
  }, [signature, room, card, size?.width, size?.height, insetKey, middle]);

  if (card) {
    return (
      <canvas
        ref={canvas}
        role="img"
        aria-label={describeContent(content)}
        data-tile-picture="card"
        // Its place is set here and not by a class: a canvas left to its own
        // size takes the size it was last drawn at, and is then measured larger.
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
        className={cn('pointer-events-none bg-[#0f1217]', className)}
      />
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
