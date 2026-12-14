/**
 * The house style: the stylesheet every tile is drawn with.
 *
 * Every length is in em and the frame sets what an em is, so one tile is the
 * same drawing at any size: 1em is a hundredth of the picture's width. A
 * program that uses the ready pieces never writes a size; one that writes its
 * own HTML should use em for the same reason.
 */
import { FONT_FAMILIES } from './fonts';
import type { TileSize, TileTone } from '../types';

/** Every family a tile's words are looked for in: Inter, then the parts of it loaded when a tile needs them. */
const familyList = (families: readonly string[]) => families.map((family) => `'${family}'`).join(', ');

/** A whole picture is 100em by 56.25em. */
export const PICTURE_EMS = { width: 100, height: 56.25 } as const;
/** The space a tile keeps clear at its edges, in em: top and bottom, then the sides. */
const PADDING = { y: 5.5, x: 6.5 } as const;
/**
 * Apple Home crops a still to its middle: three quarters of the width and two
 * thirds of the height survive every crop. A glance is the tile drawn smaller,
 * a little inside that middle and not up to it: drawn to the line, its words
 * begin exactly at the edge of Apple Home's tile, which is what the tiles made
 * of parts learned on a real phone (`GLANCE_MARGIN` in lib/apple-home). The
 * margin is theirs: 3.75% of the width at each side, 3.33% of the height above
 * and below. The padding is in the glance's own em, so what there is room for
 * is what there was: about 88em by 44em.
 */
const GLANCE_KEPT = { width: 3 / 4, height: 2 / 3 } as const;
const GLANCE_MARGIN = { x: 0.0375, y: 1 / 30 } as const;
const GLANCE_SCALE = 0.77;
const GLANCE = {
  scale: GLANCE_SCALE,
  x: ((1 - GLANCE_KEPT.width) / 2 + GLANCE_MARGIN.x) * PICTURE_EMS.width / GLANCE_SCALE,
  y: ((1 - GLANCE_KEPT.height) / 2 + GLANCE_MARGIN.y) * PICTURE_EMS.height / GLANCE_SCALE,
} as const;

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
.hc-tile { position: relative; display: flex; flex-direction: column; gap: 1.5em; width: 100%; height: 100%; box-sizing: border-box; padding: ${PADDING.y}em ${PADDING.x}em; overflow: hidden; }
.hc-head { position: relative; display: flex; justify-content: space-between; align-items: baseline; gap: 2em; font-size: 4.6em; font-weight: 600; white-space: nowrap; }
.hc-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.hc-right { flex: none; max-width: 60%; overflow: hidden; text-overflow: ellipsis; }
.hc-body { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: center; gap: 1.8em; }
.hc-figure { display: flex; align-items: baseline; font-size: 19em; line-height: 1; font-weight: 700; letter-spacing: -0.03em; white-space: nowrap; }
.hc-figure-m { font-size: 14em; }
.hc-figure-s { font-size: 9.5em; }
.hc-unit { font-size: 0.42em; font-weight: 600; letter-spacing: 0; margin-left: 0.1em; }
.hc-words { font-size: 10.5em; line-height: 1.08; font-weight: 700; letter-spacing: -0.02em; }
.hc-words-m { font-size: 8em; }
.hc-words-s { font-size: 6.2em; line-height: 1.12; }
.hc-line { font-size: 4.9em; line-height: 1.25; font-weight: 600; }
.hc-rows { display: flex; flex-direction: column; gap: 2.3em; }
.hc-row { display: flex; align-items: center; gap: 2.4em; }
.hc-row-lead { flex: none; font-size: 4.8em; font-weight: 700; white-space: nowrap; }
.hc-row-dot { flex: none; width: 1.8em; height: 1.8em; border-radius: 50%; }
.hc-row-name { flex: 1; min-width: 0; font-size: 4.8em; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hc-row-state { flex: none; font-size: 4.4em; font-weight: 600; white-space: nowrap; }
.hc-bars { display: flex; flex-direction: column; gap: 2.2em; }
.hc-bar { display: flex; align-items: center; gap: 2em; }
.hc-bar-label { flex: 0 1 auto; min-width: 0; font-size: 4.4em; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hc-bar-track { flex: 1 0 14em; display: flex; height: 3em; border-radius: 1.5em; background: rgba(255, 255, 255, 0.12); overflow: hidden; }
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
.hc-blocks { flex: 1; min-height: 0; display: flex; flex-wrap: wrap; justify-content: space-between; align-content: stretch; gap: 1.2em 0; }
.hc-block { min-width: 0; overflow: hidden; min-height: 12em; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 0.6em; box-sizing: border-box; padding: 1.2em 1em; border-radius: 2em; }
.hc-block-name { max-width: 100%; max-height: 2.2em; font-size: 3.8em; line-height: 1.1; font-weight: 600; color: rgba(255, 255, 255, 0.86); text-align: center; overflow: hidden; }
.hc-block-value { font-size: 5.6em; font-weight: 700; color: #ffffff; white-space: nowrap; }
.hc-dots { display: flex; gap: 2.4em; }
.hc-dot { width: 5em; height: 5em; border-radius: 50%; background: rgba(255, 255, 255, 0.15); }
.hc-reading { display: flex; flex-direction: column; gap: 1em; }
.hc-measure { display: flex; align-items: center; justify-content: space-between; }
.hc-aside { display: flex; flex-direction: column; align-items: flex-end; gap: 1.4em; max-width: 58%; }
.hc-reading-note { font-size: 3.7em; font-weight: 600; white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.hc-split { flex-direction: row; align-items: center; justify-content: space-between; }
.hc-bounds { display: flex; gap: 6em; }
.hc-bounds > div { display: flex; flex-direction: column; }
.hc-stat { display: flex; flex-direction: column; width: 50%; gap: 1.1em; }
.hc-plot { display: flex; flex-direction: column; width: 46%; gap: .8em; }
.hc-behind { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: center; gap: 1.8em; }
.hc-behind-back { position: absolute; left: 0; right: 0; top: 0; bottom: 0; display: flex; }
.hc-graph { display: flex; flex-direction: column; gap: 1.4em; }
.hc-graph-row { display: flex; align-items: flex-start; gap: 2em; }
.hc-graph-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.8em; }
.hc-graph-plot { display: block; flex: none; }
.hc-graph-ends { flex: none; display: flex; flex-direction: column; }
.hc-graph-end { flex: none; display: flex; align-items: center; gap: 1em; height: 4.4em; }
.hc-graph-end-text { font-size: 3.8em; line-height: 1.15; font-weight: 700; white-space: nowrap; }
.hc-swatch { flex: none; width: 2em; height: 2em; border-radius: 50%; }
.hc-legend { display: flex; gap: 3.5em; }
.hc-legend-item { display: flex; align-items: center; gap: 1.1em; min-width: 0; }
.hc-legend-name { min-width: 0; font-size: 3.8em; line-height: 1.15; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hc-axis { display: flex; justify-content: space-between; font-size: 3.8em; line-height: 1.15; font-weight: 600; white-space: nowrap; }
.hc-axis-cell { min-width: 0; text-align: center; overflow: hidden; }
.hc-daybars { display: flex; align-items: flex-end; gap: 1.6em; }
.hc-daybar { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 0.8em; }
.hc-daybar-value { height: 1.15em; font-size: 3.8em; line-height: 1.15; font-weight: 700; white-space: nowrap; }
.hc-daybar-track { display: flex; align-items: flex-end; width: 100%; }
.hc-daybar-fill { flex: 1; border-radius: 0.8em 0.8em 0 0; opacity: 0.55; }
.hc-daybar-now .hc-daybar-fill { opacity: 1; }
.hc-daybar-label { font-size: 3.8em; line-height: 1.15; font-weight: 600; white-space: nowrap; }
.hc-row-state.hc-warn { color: #ffc24a; }
.hc-row-state.hc-ok { color: #5fe0a0; }
`;

function toneRules(tone: TileTone, c: Colours): string {
  const t = `.hc-${tone}`;
  return `
${t} { background: ${c.ground}; color: ${c.ink}; }
${t} .hc-head, ${t} .hc-unit, ${t} .hc-row-state, ${t} .hc-cell-label, ${t} .hc-quiet, ${t} .hc-axis, ${t} .hc-legend-name, ${t} .hc-daybar-label { color: ${c.muted}; }
${t} .hc-right, ${t} .hc-line, ${t} .hc-row-lead { color: ${c.accent}; }
${t} .hc-line.hc-quiet { color: ${c.muted}; }
${t} .hc-bar-fill, ${t} .hc-column, ${t} .hc-dot-on, ${t} .hc-daybar-fill { background: ${c.accent}; }
${t} .hc-column-now, ${t} .hc-daybar-now .hc-daybar-fill { background: ${c.ink}; }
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
 * what it shows is too tall for the card. A card much wider than it is tall
 * keeps what it shows to a column no wider than `widest` em, at its left.
 */
export const CARD = { narrowest: 62, widest: 100, edge: 2.5 } as const;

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

/**
 * The smallest an em may be made for a card whose tile is too tall for it, in
 * pixels. Under it a row's words are below 8px and nobody can read them: a
 * tile that still does not fit is reported, not shrunk further.
 */
export const SMALLEST_CARD_EM = 1.65;
export function smallestCardEm(size: TileSize): number {
  return Math.min(SMALLEST_CARD_EM, emFor(size));
}

/** The rules that depend on the size: what an em is, and what to keep clear. */
/**
 * What a card leaves out when it is too small for everything: whatever a program marked as
 * spare. A tile says its main thing at any size; the line under it is there when there is room.
 */
export const LEAN_CSS = '.hc-frame .hc-spare { display: none; }';

export function frameCss(size: TileSize, em: number = emFor(size), families: readonly string[] = FONT_FAMILIES): string {
  const frame = `.hc-frame { display: flex; width: ${px(size.width)}; height: ${px(size.height)}; font-size: ${em.toFixed(4)}px; font-family: ${familyList(families)}; overflow: hidden; }`;
  if (size.view === 'glance') return `${frame}\n.hc-frame .hc-tile { padding: ${GLANCE.y.toFixed(3)}em ${GLANCE.x.toFixed(3)}em; }`;
  if (size.view === 'card') {
    // A card writes its own name, so the tile's heading is left off.
    const inset = size.inset ?? {};
    const edge = CARD.edge * em;
    return `${frame}\n.hc-frame .hc-tile { padding: ${px(edge + (inset.top ?? 0))} ${px(edge + (inset.right ?? 0))} ${px(edge + (inset.bottom ?? 0))} ${px(edge + (inset.left ?? 0))}; }\n.hc-frame .hc-head { display: none; }\n.hc-frame .hc-body { max-width: ${CARD.widest}em; }`;
  }
  return frame;
}

/**
 * Where a tile's words must stay, in pixels: clear of the picture's edge, and
 * for a glance inside the middle that survives Apple Home's crop. Words past
 * it are still drawn, but the tile is reported as not fitting.
 */
export function roomForWords(size: TileSize, em: number): { left: number; top: number; right: number; bottom: number } {
  if (size.view === 'glance') {
    // Inside what survives the crop, not up to it and never past it.
    const x = size.width * (1 - GLANCE_KEPT.width) / 2 + em, y = size.height * (1 - GLANCE_KEPT.height) / 2 + em / 2;
    return { left: x, top: y, right: size.width - x, bottom: size.height - y };
  }
  const inset = size.view === 'card' ? size.inset ?? {} : {};
  const edge = (size.view === 'card' ? 1 : 2.5) * em;
  return { left: edge + (inset.left ?? 0), top: edge + (inset.top ?? 0), right: size.width - edge - (inset.right ?? 0), bottom: size.height - edge - (inset.bottom ?? 0) };
}

/** A program's HTML, inside the frame that gives it its size. */
export function framed(html: string): string {
  return `<div class="hc-frame">${html}</div>`;
}

/** Keep alert, notice and night faces recognisable even with a custom palette. */
export function paletteCss(p: import('../appearance').TilePalette): string {
  const weight = `.hc-figure, .hc-cell-value, .hc-words, .hc-bar-text { font-weight: ${p.weight}; }`;
  if (p.classic) return weight;
  const background = p.start === p.end ? p.start : `linear-gradient(140deg, ${p.start}, ${p.end})`;
  const area = `
    .hc-landscape .hc-head { color: ${p.ink}; font-size: 5.1em; letter-spacing: -.035em; gap: .6em; }
    .hc-landscape .hc-right { color: ${p.ink}; font-size: .73em; letter-spacing: -.02em; }
    .hc-landscape .hc-reading { gap: 0; }
    .hc-landscape .hc-axis { margin-top: .45em; }
    .hc-landscape .hc-measure { margin-top: -1.2em; }
    .hc-landscape .hc-aside { gap: 1.7em; }
    .hc-landscape .hc-number { display: flex; align-items: flex-start; line-height: 1; font-weight: ${p.weight}; letter-spacing: -1.45em; }
    .hc-landscape .hc-degrees { font-size: 6.9em; font-weight: 600; letter-spacing: -.05em; margin-top: .25em; margin-left: .29em; }
    .hc-landscape .hc-trend { display: flex; align-items: center; gap: .41em; font-size: 4.2em; font-weight: 600; letter-spacing: -.026em; white-space: nowrap; }
    .hc-landscape .hc-reading-note { color: ${p.muted}; letter-spacing: -.02em; }
    .hc-landscape .hc-area .hc-axis { color: ${p.theme === 'ember' ? p.ink : '#fffaed'}; }
  `;
  return weight + (['calm', 'active', 'done'] as const).map(tone => {
    const t = '.hc-' + tone;
    return toneRules(tone, { ground: background, ...p }) + `
      ${t} .hc-bar-track, ${t} .hc-dot { background: ${p.track}; }
      ${t} .hc-dot-on { background: ${p.accent}; }
      ${t} .hc-row-state.hc-ok { color: ${p.accent}; }
      ${t} .hc-row-state.hc-warn { color: ${p.ink}; font-weight: 700; }
    `;
  }).join('') + area;
}
