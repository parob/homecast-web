/**
 * Opening Homecast Agent from elsewhere in the app.
 *
 * Agent itself ships in the cloud package and may not exist: a Community
 * build has none, and a cloud account only has it once the server says so.
 * This module is the seam. Anything in the app may ask whether Agent is
 * available and ask for it to be opened with something to say; the dashboard,
 * which owns the panel, answers. With no Agent, `launchAgent` does nothing and
 * `useAgentAvailable` is false, so callers simply render no button.
 */

import { useSyncExternalStore } from 'react';

/**
 * The one thing Agent is opened from, when it is one thing: a tile, a
 * ready-made tile picked for a new one, or the sheet for a new tile. Agent's
 * panel shows it as a chip above the message box and sends it beside each
 * message, so "this" needs no naming.
 */
export interface AgentAbout {
  kind: 'tile' | 'ready_made' | 'new_tile';
  /** The tile's id, or the ready-made tile's. */
  id?: string;
  name?: string;
  /** The room a new tile is being made for. */
  room?: string;
  /** What was already filled in for a ready-made tile, as a tile stores it. */
  settings?: Record<string, unknown>;
  appearance?: import('@/tile-engine').TileAppearance;
  parts?: Record<string, unknown>[];
}

export interface AgentLaunch {
  /**
   * What goes in the message box. With `about`, these are the words that say
   * the same thing, used only where the panel or the server cannot take
   * `about` itself.
   */
  text: string;
  /** Send it straight away, rather than leaving it for the person to finish. */
  send?: boolean;
  about?: AgentAbout;
}

let available = false;
const availabilityListeners = new Set<() => void>();
let launchListener: ((launch: AgentLaunch) => void) | null = null;

/** Called by the dashboard once the server has said whether Agent is on. */
export function setAgentAvailable(next: boolean): void {
  if (available === next) return;
  available = next;
  for (const notify of availabilityListeners) notify();
}

export function isAgentAvailable(): boolean {
  return available;
}

/** True once Agent exists for this account. Re-renders when that changes. */
export function useAgentAvailable(): boolean {
  return useSyncExternalStore(
    (notify) => {
      availabilityListeners.add(notify);
      return () => { availabilityListeners.delete(notify); };
    },
    () => available,
    () => false,
  );
}

/** Called by the dashboard: how to open the panel. Returns the unsubscribe. */
export function onAgentLaunch(listener: (launch: AgentLaunch) => void): () => void {
  launchListener = listener;
  return () => {
    if (launchListener === listener) launchListener = null;
  };
}

/** Open Agent with something to say. Returns false when there is no Agent. */
export function launchAgent(launch: AgentLaunch): boolean {
  if (!available || !launchListener) return false;
  launchListener(launch);
  return true;
}

/**
 * Agent's column beside the dashboard: the panel, plus the gutters that mirror
 * the sidebar's on the other side.
 *
 * It sits beside the page wherever the page can spare the room, because the
 * point of it is that the home stays in view and usable while you talk. On a
 * window with plenty it takes its full width; on a narrower one (a Mac app
 * window at its usual size is about 920px) it gives some of that back to the
 * page rather than turning into a sheet over the top of it, which is what it
 * did before and what hid the home behind a scrim. Only a window too narrow
 * to hold the menu, one column of tiles and the panel gets the sheet.
 */
export const AGENT_PANE_WIDTH = 404;
export const AGENT_PANE_NARROW_WIDTH = 340;
const AGENT_COLUMN_GUTTERS = 24;
/** At this width and up the panel is its full width. */
export const AGENT_ROOMY_MIN_WIDTH = 1100;
/** Below this the panel cannot sit beside the page at all. */
export const AGENT_DOCK_MIN_WIDTH = 880;

/** How wide a column the dashboard makes for the panel, gutters included. */
export function agentColumnWidth(roomy: boolean): number {
  return (roomy ? AGENT_PANE_WIDTH : AGENT_PANE_NARROW_WIDTH) + AGENT_COLUMN_GUTTERS;
}

/** The widest the column gets when it is sized to the tiles, below. */
export const AGENT_COLUMN_MAX_WIDTH = 500;

/**
 * The column's width, sized so that opening Agent does not resize a single tile.
 *
 * The page's tiles sit in a grid that fills whatever width it is given, so a
 * column of any arbitrary width beside it changes how many fit and stretches
 * the rest to fill: tiles grew or shrank by up to a fifth the moment Agent
 * opened, by a different amount at every window size. But a grid that loses
 * exactly a whole number of its own columns (tile plus gap, `unit`) keeps
 * every remaining tile the width it was. So the column takes the fewest whole
 * tile-columns that hold the narrow panel.
 *
 * It falls back to the fixed widths when there is nothing to measure, when
 * that many tile-columns would be wider than a panel should be, or when it
 * would leave the page fewer than two columns.
 */
export function agentColumnWidthFor({ roomy, tile }: {
  roomy: boolean;
  /** The page's tile grid as it is with Agent closed: one column plus its gap, and how many there are. */
  tile: { unit: number; columns: number } | null;
}): number {
  const fixed = agentColumnWidth(roomy);
  if (!tile || !(tile.unit > 0)) return fixed;
  const taken = Math.ceil(agentColumnWidth(false) / tile.unit);
  const width = taken * tile.unit;
  if (width > AGENT_COLUMN_MAX_WIDTH) return fixed;
  if (tile.columns - taken < 2) return fixed;
  return width;
}

/**
 * The narrowest the page may be left once the panel has taken its full width:
 * three compact tiles across (3 × 180px, two 8px gaps) and the page's own
 * padding.
 */
export const AGENT_PAGE_MIN_WIDTH = 620;

/**
 * Whether the panel takes its full width.
 *
 * The window being wide is not enough. In a browser the page is capped at
 * 1280px however wide the window is, and with the left menu showing the full
 * panel left the page 604px: twelve short of a third tile, so the grid fell
 * from five across to two and every tile grew by nearly half the moment Agent
 * opened. So the question is asked of the room actually there — the layout
 * row, less the menu if it is showing — and where the full panel would leave
 * less than three tiles' worth, the narrow one is used.
 */
export function agentPaneIsRoomy({ windowRoomy, rowWidth, menuWidth }: {
  /** The window is at least AGENT_ROOMY_MIN_WIDTH. */
  windowRoomy: boolean;
  /** The layout row the menu, the page and the panel share. Null until measured. */
  rowWidth: number | null;
  /** The left menu's width in that row; 0 when it is hidden. */
  menuWidth: number;
}): boolean {
  if (!windowRoomy) return false;
  if (rowWidth == null) return true;
  return rowWidth - menuWidth - agentColumnWidth(true) >= AGENT_PAGE_MIN_WIDTH;
}

/**
 * What the person has open, in the words Agent is given, so "here" and "this
 * room" mean something. Built from what the dashboard already knows; names
 * only. A collection wins over a room because that is what is on screen when
 * one is open, and Analytics is a note on top of wherever they are.
 */
export interface AgentViewSource {
  homeName?: string | null;
  roomName?: string | null;
  collectionName?: string | null;
  automations?: boolean;
  analyticsOpen?: boolean;
}

export interface AgentViewDescription {
  page: 'home' | 'room' | 'collection' | 'automations';
  home?: string;
  area?: string;
  collection?: string;
  analytics?: boolean;
}

export function describeAgentView(source: AgentViewSource): AgentViewDescription | undefined {
  const home = source.homeName || undefined;
  const analytics = source.analyticsOpen ? { analytics: true } : {};
  if (source.collectionName) return { page: 'collection', collection: source.collectionName, ...analytics };
  if (!home) return undefined;
  if (source.automations) return { page: 'automations', home, ...analytics };
  if (source.roomName) return { page: 'room', home, area: source.roomName, ...analytics };
  return { page: 'home', home, ...analytics };
}

/**
 * The outline of Agent's docked window together with the tab that joins it to
 * its button, as one shape.
 *
 * They are one piece of glass and so have to be one element. Drawn as two (a
 * tab and a window, each with the same material) they matched over a plain
 * page and nowhere else: a blurred backdrop is computed per element, from only
 * what lies behind that element, so over a photo the small tab took the colour
 * of the sky behind it and the window the colour of whatever was lower down,
 * and the two met in a hard line. One element clipped to this outline has one
 * backdrop, and the join is not a join at all.
 *
 * Coordinates are the element's own: it spans the window's width, from the top
 * of the tab to the bottom of the window. The tab's top corners are rounded
 * like the button it stands in for, and it lands on the window through two
 * small concave corners.
 */
export interface AgentGlassShape {
  /** The window's width, which is the element's. */
  width: number;
  /** The whole element: the tab's height plus the window's. */
  height: number;
  /** The tab, measured from the element's left edge. */
  tabLeft: number;
  tabWidth: number;
  /** From the top of the tab down to the window's top edge. */
  tabHeight: number;
  /** The window's corner radius. */
  radius: number;
}

export const AGENT_TAB_RADIUS = 16;
export const AGENT_TAB_FILLET = 12;

export function agentGlassPath(shape: AgentGlassShape): string {
  const { width: W, height: H } = shape;
  const y = Math.max(0, shape.tabHeight);
  const R = Math.max(0, Math.min(shape.radius, W / 2, (H - y) / 2));
  const n = (value: number) => Math.round(value * 100) / 100;
  const windowOnly = `M${n(R)},${n(y)} L${n(W - R)},${n(y)} A${n(R)},${n(R)} 0 0 1 ${n(W)},${n(y + R)} `
    + `L${n(W)},${n(H - R)} A${n(R)},${n(R)} 0 0 1 ${n(W - R)},${n(H)} L${n(R)},${n(H)} `
    + `A${n(R)},${n(R)} 0 0 1 0,${n(H - R)} L0,${n(y + R)} A${n(R)},${n(R)} 0 0 1 ${n(R)},${n(y)} Z`;

  const x1 = shape.tabLeft;
  const x2 = shape.tabLeft + shape.tabWidth;
  // A tab with no height, or one that would hang off the window's straight
  // top edge, is no tab: the window alone.
  if (y <= 0 || shape.tabWidth <= 0 || x1 < R || x2 > W - R) return windowOnly;
  const r = Math.min(AGENT_TAB_RADIUS, shape.tabWidth / 2, y);
  // The concave corners need room beside the tab and under its rounded top.
  const f = Math.max(0, Math.min(AGENT_TAB_FILLET, y - r, x1 - R, W - R - x2));
  return `M${n(R)},${n(y)} L${n(x1 - f)},${n(y)} A${n(f)},${n(f)} 0 0 0 ${n(x1)},${n(y - f)} `
    + `L${n(x1)},${n(r)} A${n(r)},${n(r)} 0 0 1 ${n(x1 + r)},0 L${n(x2 - r)},0 A${n(r)},${n(r)} 0 0 1 ${n(x2)},${n(r)} `
    + `L${n(x2)},${n(y - f)} A${n(f)},${n(f)} 0 0 0 ${n(x2 + f)},${n(y)} `
    + `L${n(W - R)},${n(y)} A${n(R)},${n(R)} 0 0 1 ${n(W)},${n(y + R)} `
    + `L${n(W)},${n(H - R)} A${n(R)},${n(R)} 0 0 1 ${n(W - R)},${n(H)} L${n(R)},${n(H)} `
    + `A${n(R)},${n(R)} 0 0 1 0,${n(H - R)} L0,${n(y + R)} A${n(R)},${n(R)} 0 0 1 ${n(R)},${n(y)} Z`;
}
