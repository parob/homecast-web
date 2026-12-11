/**
 * The house style: the stylesheet every tile is drawn with.
 *
 * Every length is in em and the frame sets what an em is, so one tile is the
 * same drawing at any size: 1em is a hundredth of the picture's width. A
 * program that uses the ready pieces never writes a size; one that writes its
 * own HTML should use em for the same reason.
 */
import type { TileSize, TileTone } from '../types';

/** A whole picture is 100em by 56.25em. */
export const PICTURE_EMS = { width: 100, height: 56.25 } as const;
/** The space a tile keeps clear at its edges, in em: top and bottom, then the sides. */
const PADDING = { y: 5.5, x: 6.5 } as const;
/**
 * Apple Home crops a still to its middle: three quarters of the width and two
 * thirds of the height survive every crop. A glance is the tile drawn a little
 * smaller, inside that middle.
 */
const GLANCE = { scale: 0.85, y: 11.2, x: 14.8 } as const;

interface Colours { ground: string; ink: string; muted: string; accent: string }
export const TONES: Record<TileTone, Colours> = {
  calm:   { ground: '#10151c', ink: '#ffffff', muted: '#a3adbd', accent: '#6aa8ff' },
  active: { ground: '#0f2140', ink: '#ffffff', muted: '#a9bbd9', accent: '#7db4ff' },
  notice: { ground: '#2e2103', ink: '#ffffff', muted: '#e3c98f', accent: '#ffc24a' },
  alert:  { ground: '#3a0f13', ink: '#ffffff', muted: '#f0b3b3', accent: '#ff8a8a' },
  done:   { ground: '#0c2a1c', ink: '#ffffff', muted: '#a8d9bf', accent: '#5fe0a0' },
  night:  { ground: '#06080b', ink: '#c3cad6', muted: '#8a93a3', accent: '#5b6b85' },
};

const BASE = `
.hc-tile { display: flex; flex-direction: column; gap: 1.5em; width: 100%; height: 100%; box-sizing: border-box; padding: ${PADDING.y}em ${PADDING.x}em; font-family: Inter; overflow: hidden; }
.hc-head { display: flex; justify-content: space-between; align-items: baseline; gap: 2em; font-size: 4.6em; font-weight: 600; white-space: nowrap; }
.hc-body { flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: center; gap: 1.8em; }
.hc-figure { display: flex; align-items: baseline; font-size: 19em; line-height: 1; font-weight: 700; letter-spacing: -0.03em; white-space: nowrap; }
.hc-unit { font-size: 0.42em; font-weight: 600; letter-spacing: 0; margin-left: 0.1em; }
.hc-words { font-size: 10.5em; line-height: 1.08; font-weight: 700; letter-spacing: -0.02em; }
.hc-line { font-size: 4.9em; line-height: 1.25; font-weight: 600; }
.hc-rows { display: flex; flex-direction: column; gap: 2.3em; }
.hc-row { display: flex; align-items: center; gap: 2.4em; }
.hc-row-lead { flex: none; font-size: 4.8em; font-weight: 700; white-space: nowrap; }
.hc-row-dot { flex: none; width: 1.8em; height: 1.8em; border-radius: 50%; }
.hc-row-name { flex: 1; min-width: 0; font-size: 4.8em; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hc-row-state { flex: none; font-size: 4.4em; font-weight: 600; white-space: nowrap; }
.hc-bars { display: flex; flex-direction: column; gap: 2.2em; }
.hc-bar { display: flex; align-items: center; gap: 2em; }
.hc-bar-label { flex: none; width: 5.5em; font-size: 4.4em; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hc-bar-track { flex: 1; display: flex; height: 3em; border-radius: 1.5em; background: rgba(255, 255, 255, 0.12); overflow: hidden; }
.hc-bar-fill { height: 100%; border-radius: 1.5em; }
.hc-bar-text { flex: none; width: 3.2em; font-size: 4.4em; font-weight: 700; text-align: right; white-space: nowrap; }
.hc-columns { display: flex; align-items: flex-end; gap: 0.9em; height: 9em; }
.hc-column { flex: 1; border-radius: 0.6em 0.6em 0 0; opacity: 0.55; }
.hc-column-now { background: #ffffff; opacity: 1; }
.hc-side { display: flex; align-items: center; gap: 4em; }
.hc-stack { display: flex; flex-direction: column; gap: 1.2em; min-width: 0; }
.hc-cells { display: flex; flex-wrap: wrap; gap: 3em 6em; }
.hc-cell { display: flex; flex-direction: column; }
.hc-cell-value { font-size: 12em; font-weight: 700; line-height: 1.05; white-space: nowrap; }
.hc-cell-label { font-size: 4.2em; font-weight: 600; white-space: nowrap; }
.hc-dots { display: flex; gap: 2.4em; }
.hc-dot { width: 5em; height: 5em; border-radius: 50%; background: rgba(255, 255, 255, 0.15); }
.hc-row-state.hc-warn { color: #ffc24a; }
.hc-row-state.hc-ok { color: #5fe0a0; }
`;

function toneRules(tone: TileTone, c: Colours): string {
  const t = `.hc-${tone}`;
  return `
${t} { background: ${c.ground}; color: ${c.ink}; }
${t} .hc-head, ${t} .hc-unit, ${t} .hc-row-state, ${t} .hc-cell-label, ${t} .hc-quiet { color: ${c.muted}; }
${t} .hc-right, ${t} .hc-line, ${t} .hc-row-lead { color: ${c.accent}; }
${t} .hc-line.hc-quiet { color: ${c.muted}; }
${t} .hc-bar-fill, ${t} .hc-column, ${t} .hc-dot-on { background: ${c.accent}; }
${t} .hc-column-now { background: ${c.ink}; }
${t} .hc-row-dot { background: ${c.muted}; }
`;
}

/** The stylesheet that does not change from one picture to the next. */
export const KIT_CSS = BASE + (Object.keys(TONES) as TileTone[]).map((tone) => toneRules(tone, TONES[tone])).join('');

const px = (n: number) => `${Math.max(0, n).toFixed(2)}px`;

/**
 * A card is any shape, and writes its own name over part of the tile. So a
 * card is drawn as large as what it shows allows: laid out no narrower than
 * `narrowest` em, which every ready piece fits, and made smaller only when
 * what it shows is too tall for the card (down to `widest`).
 */
export const CARD = { narrowest: 62, widest: 92, edge: 2.5 } as const;

/** The room a card leaves a tile, in pixels, once what is drawn over it and its own edge are taken off. */
export function cardSpace(size: TileSize, em: number): { width: number; height: number } {
  const inset = size.inset ?? {};
  return {
    width: size.width - (inset.left ?? 0) - (inset.right ?? 0) - 2 * CARD.edge * em,
    height: size.height - (inset.top ?? 0) - (inset.bottom ?? 0) - 2 * CARD.edge * em,
  };
}

/** What an em is for a picture of this size, in pixels. For a card, the largest it may be. */
export function emFor(size: TileSize): number {
  if (size.view === 'card') {
    const inset = size.inset ?? {};
    return Math.max(0.5, (size.width - (inset.left ?? 0) - (inset.right ?? 0)) / (CARD.narrowest + 2 * CARD.edge));
  }
  const whole = size.width / PICTURE_EMS.width;
  return size.view === 'glance' ? whole * GLANCE.scale : whole;
}

/** The smallest an em may be made for a card whose tile is too tall for it. */
export function smallestCardEm(size: TileSize): number {
  const inset = size.inset ?? {};
  return Math.max(0.5, (size.width - (inset.left ?? 0) - (inset.right ?? 0)) / (CARD.widest + 2 * CARD.edge));
}

/** The rules that depend on the size: what an em is, and what to keep clear. */
export function frameCss(size: TileSize, em: number = emFor(size)): string {
  const frame = `.hc-frame { display: flex; width: ${px(size.width)}; height: ${px(size.height)}; font-size: ${em.toFixed(4)}px; font-family: Inter; overflow: hidden; }`;
  if (size.view === 'glance') return `${frame}\n.hc-frame .hc-tile { padding: ${GLANCE.y}em ${GLANCE.x}em; }`;
  if (size.view === 'card') {
    // A card writes its own name, so the tile's heading is left off.
    const inset = size.inset ?? {};
    const edge = CARD.edge * em;
    return `${frame}\n.hc-frame .hc-tile { padding: ${px(edge + (inset.top ?? 0))} ${px(edge + (inset.right ?? 0))} ${px(edge + (inset.bottom ?? 0))} ${px(edge + (inset.left ?? 0))}; }\n.hc-frame .hc-head { display: none; }`;
  }
  return frame;
}

/** A program's HTML, inside the frame that gives it its size. */
export function framed(html: string): string {
  return `<div class="hc-frame">${html}</div>`;
}
