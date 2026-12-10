import { useEffect, useRef } from 'react';
import { GLANCE_SAFE, TILE_HEIGHT, TILE_WIDTH, paintTile, type TileContent } from '@/lib/apple-home/tile-render';
import { cn } from '@/lib/utils';

interface Props {
  content: TileContent;
  /**
   * `picture` is the whole tile, as Apple Home shows it opened and as Homecast
   * shows it on the home. `room` is what is left of it in a room in Apple
   * Home, where the tile is cropped to its middle.
   */
  view?: 'picture' | 'room';
  className?: string;
}

function label(content: TileContent): string {
  if (content.empty) return `${content.title}: ${content.empty}`;
  if (content.rows) return `${content.title}: ${content.rows.map((row) => `${row.name} ${row.state}`.trim()).join(', ')}`;
  return `${content.title}: ${content.figure ?? ''}${content.unit ?? ''}`;
}

/**
 * A tile, drawn. The drawing is the one the relay hands to Apple Home, so a
 * tile looks here the way it looks there; nothing is redrawn in markup.
 */
export function TilePicture({ content, view = 'picture', className }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const signature = JSON.stringify(content);
  const room = view === 'room';

  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    const now = new Date();
    const stamp = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    context.save();
    // Drawn at half size: a tile on the home is never wider than that.
    context.scale(0.5, 0.5);
    paintTile(context, content, room ? 'glance' : 'picture', stamp);
    context.restore();
    // `content` is a new object on every render; what it says is what this follows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, room]);

  const drawing = (
    <canvas
      ref={canvas}
      width={TILE_WIDTH / 2}
      height={TILE_HEIGHT / 2}
      role="img"
      aria-label={label(content)}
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
