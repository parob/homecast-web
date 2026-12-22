import { useLayoutEffect, type RefObject } from 'react';
import { packAppleTiles } from '@/lib/apple-packing';

const TALL = '[data-ah-tall], [data-camera-tile-layout]';

/**
 * Lays a room's grid out as Apple Home does (see lib/apple-packing.ts).
 *
 * Written to the DOM rather than through props: whether a tile is tall is the
 * tile's own business, several components down, and the column count is only
 * known once CSS has laid the grid out. Off, or with a tile someone has sized
 * by hand, the grid is left to its stylesheet.
 */
export function useAppleTilePacking(ref: RefObject<HTMLElement>, enabled: boolean): void {
  useLayoutEffect(() => {
    const grid = ref.current;
    if (!enabled || !grid) return;
    const pack = () => {
      const tiles = [...grid.children].filter((c): c is HTMLElement => c instanceof HTMLElement);
      const clear = () => tiles.forEach(tile => { tile.style.gridArea = ''; });
      if (tiles.some(tile => tile.style.gridColumnEnd.startsWith('span'))) return;
      // First, or a tile left in a column that no longer exists would keep it in the count.
      clear();
      const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length;
      if (!grid.clientWidth || !columns) return;
      packAppleTiles(tiles.map(tile => !!tile.querySelector(TALL)), columns).forEach((cell, i) => {
        tiles[i].style.gridArea = `${cell.row} / ${cell.column} / span ${cell.span} / auto`;
      });
    };
    pack();
    // Packing changes the grid's height, so only a new width is a reason to
    // pack again, and not inside the observer's own pass.
    let width = grid.clientWidth;
    let frame = 0;
    const resize = new ResizeObserver(() => {
      if (grid.clientWidth === width) return;
      width = grid.clientWidth;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(pack);
    });
    resize.observe(grid);
    // Tiles arrive, leave and reorder without this component rendering.
    const change = new MutationObserver(pack);
    change.observe(grid, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      change.disconnect();
      [...grid.children].forEach(tile => { (tile as HTMLElement).style.gridArea = ''; });
    };
  }, [ref, enabled]);
}
