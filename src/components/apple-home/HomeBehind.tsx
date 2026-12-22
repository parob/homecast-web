import React from 'react';

/** Something on the home worth seeing through the blur: its place, and what it is painted with. */
export interface HomeShape {
  x: number; y: number; width: number; height: number;
  color?: string; radius?: string;
  /** A picture, copied small: the original may be gone by the time this is drawn. */
  picture?: HTMLCanvasElement;
}

/** Copied this many pixels wide. It is only ever seen heavily blurred. */
const PICTURE_WIDTH = 24;
const isPicture = (el: Element): el is HTMLImageElement | HTMLVideoElement | HTMLCanvasElement => /^(IMG|VIDEO|CANVAS)$/.test(el.tagName);

function copyPicture(el: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement, box: DOMRect): HTMLCanvasElement | undefined {
  const canvas = document.createElement('canvas');
  canvas.width = PICTURE_WIDTH;
  canvas.height = Math.max(1, Math.round(PICTURE_WIDTH * box.height / box.width));
  try { canvas.getContext('2d')?.drawImage(el, 0, 0, canvas.width, canvas.height); } catch { return undefined; }
  return canvas;
}

/** The tiles and pictures of the home as it stands in the window. */
export function homeShapes(root: ParentNode = document): HomeShape[] {
  const shapes: HomeShape[] = [];
  for (const el of root.querySelectorAll<HTMLElement>('.room-list *')) {
    const box = el.getBoundingClientRect();
    if (box.width < 60 || box.height < 40 || box.bottom < 0 || box.top > window.innerHeight || box.left > window.innerWidth) continue;
    const place = { x: box.left, y: box.top, width: box.width, height: box.height };
    if (isPicture(el)) {
      const picture = copyPicture(el, box);
      if (picture) shapes.push({ ...place, picture });
      continue;
    }
    const style = getComputedStyle(el);
    if (style.backgroundColor === 'transparent' || style.backgroundColor === 'rgba(0, 0, 0, 0)') continue;
    shapes.push({ ...place, color: style.backgroundColor, radius: style.borderRadius });
  }
  return shapes;
}

/**
 * What a category's page lies on in the Home app: not the wallpaper alone but
 * the home it was opened from, still there, blurred and darkened.
 */
export const HomeBehind: React.FC<{ shapes: readonly HomeShape[] }> = ({ shapes }) => (
  <div aria-hidden data-testid="home-behind" className="ah-behind fixed-full-screen pointer-events-none">
    <div>
      {shapes.map(({ x, y, width, height, color, radius, picture }, i) => (
        <div key={i} style={{ left: x, top: y, width, height, backgroundColor: color, borderRadius: radius }}
          ref={picture ? (node) => { if (node && picture.parentNode !== node) node.replaceChildren(picture); } : undefined} />
      ))}
    </div>
  </div>
);
