import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { TileSize } from '@/tile-engine';
import { useHistory } from '@/contexts/HistoryContext';
import { useHomeTiles } from '@/contexts/HomeTilesContext';
import type { TileDefinition } from '@/lib/apple-home/types';
import type { HomeKitAccessory } from '@/native/homekit-bridge';
import { cn } from '@/lib/utils';
import { drawProgramTile, needsNewerHomecast, wordsOf } from './program';
import { homeSnapshot } from './snapshot';

interface Props {
  tile: Pick<TileDefinition, 'kind' | 'program' | 'settings' | 'name'> & { homeId?: string; id?: string };
  accessories: HomeKitAccessory[];
  /** As `TilePicture`: the whole tile, what a room in Apple Home keeps of it, or a card of any shape. */
  view?: 'picture' | 'room' | 'card';
  inset?: TileSize['inset'];
  className?: string;
}

/** The whole picture is drawn at this size and scaled by the page: it is a vector, so any size is sharp. */
const PICTURE = { width: 640, height: 360 };
const GROUND = '#10151c';

/**
 * A program tile, drawn. The picture is made by the tile engine, the same one
 * the relay hands to Apple Home, so a tile looks here the way it looks there.
 * A picture that could not be drawn leaves the last good one in place.
 */
export function ProgramTilePicture({ tile, accessories, view = 'picture', inset, className }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const home = useHomeTiles();
  // The Analytics gate decides whether a tile may draw the home's history.
  // Its yes is taken as it is. Its no is also what it says before it has
  // heard from the server, so a no is asked of the server (the gate's own
  // question) before a tile says recording is off. A share link reads history
  // through its own documents, which a tile does not: there it is a plain no.
  const { analyticsAvailableFor, transport } = useHistory();
  const recording = transport ? false : analyticsAvailableFor(tile.homeId) ? true : undefined;
  const card = view === 'card';
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [result, setDrawn] = useState<{ identity: string; url: string; words: string } | null>(null);
  const [failed, setFailed] = useState(false);
  // The minute, so a tile that shows the time keeps it.
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60000));
  useEffect(() => {
    const timer = setInterval(() => setMinute(Math.floor(Date.now() / 60000)), 15000);
    return () => clearInterval(timer);
  }, []);

  useLayoutEffect(() => {
    const element = box.current;
    if (!card || !element) return;
    // Its laid-out size, not its size on screen: a panel that is opening is scaled.
    const measure = () => {
      const width = element.clientWidth, height = element.clientHeight;
      setSize((was) => (was && Math.abs(was.width - width) < 0.5 && Math.abs(was.height - height) < 0.5 ? was : { width, height }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [card]);

  // What the tile is drawn from, as text: a new list with the same readings draws nothing again.
  const rooms = home.rooms;
  const homeName = home.homeName;
  const seen = useMemo(() => JSON.stringify(homeSnapshot(homeName ?? '', accessories, rooms ?? [])), [accessories, rooms, homeName]);
  const source = tile.program?.source ?? '';
  const settings = JSON.stringify(tile.settings ?? {});
  const insetKey = inset ? `${inset.top ?? 0},${inset.right ?? 0},${inset.bottom ?? 0},${inset.left ?? 0}` : '';
  const width = card ? size?.width ?? 0 : PICTURE.width;
  const height = card ? size?.height ?? 0 : PICTURE.height;

  const behind = needsNewerHomecast(tile);
  const identity = JSON.stringify([tile.id, tile.homeId, source, tile.program?.kit, settings, view,
    width, height, insetKey, recording, transport?.shareHash]);
  const drawn = !behind && result?.identity === identity ? result : null;
  useEffect(() => {
    if (behind || !source || width < 1 || height < 1) {
      setDrawn(null);
      return;
    }
    let stale = false;
    const wanted: TileSize = card ? { width, height, view: 'card', inset } : { ...PICTURE, view: view === 'room' ? 'glance' : 'picture' };
    void drawProgramTile(tile, { id: tile.homeId, name: homeName, accessories, rooms, recording }, wanted, 'svg').then((drawing) => {
      if (stale) return;
      if (!drawing.picture || drawing.problems.some(problem => problem.kind === 'cannot_draw')) {
        setDrawn(null);
        setFailed(true);
        return;
      }
      setFailed(false);
      setDrawn({ identity, url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(String(drawing.picture.data))}`, words: wordsOf(drawing.html) });
    }).catch(() => {
      if (stale) return;
      setDrawn(null);
      setFailed(true);
    });
    return () => { stale = true; };
    // `seen` and `settings` stand for the lists they were made from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity, behind, seen, minute]);

  const label = [tile.name, drawn?.words].filter(Boolean).join(' · ') || 'Tile';
  const picture = drawn
    ? <img src={drawn.url} alt={label} draggable={false} className={card ? 'absolute inset-0 h-full w-full' : view === 'room' ? 'absolute left-1/2 top-0 h-full max-w-none -translate-x-1/2' : 'block h-auto w-full'} />
    : behind
      // Not a fault in the tile: this device has an older engine than the one it was made with.
      ? <span role="img" aria-label={`${tile.name || 'Tile'} needs a newer Homecast than this device has`} data-testid="tile-needs-newer" className="absolute inset-0 flex items-center justify-center px-3 text-center text-xs font-medium text-white/70">Reload Homecast to see this</span>
    : failed
      ? <span role="img" aria-label={`${tile.name || 'Tile'} could not be drawn`} className="absolute inset-0 flex items-center justify-center px-3 text-center text-xs font-medium text-white/70">Could not be drawn</span>
      : null;

  if (card) {
    return (
      <div ref={box} data-tile-picture="card" data-tile-program={failed ? 'failed' : drawn ? 'drawn' : 'waiting'}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', background: GROUND }} className={cn('pointer-events-none overflow-hidden', className)}>
        {picture}
      </div>
    );
  }
  return (
    <div ref={box} data-tile-program={failed ? 'failed' : drawn ? 'drawn' : 'waiting'}
      className={cn('relative overflow-hidden rounded-xl', className)}
      style={{ background: GROUND, aspectRatio: view === 'room' ? '960 / 720' : `${PICTURE.width} / ${PICTURE.height}` }}>
      {picture}
    </div>
  );
}
