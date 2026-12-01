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

export interface AgentLaunch {
  /** What goes in the message box. */
  text: string;
  /** Send it straight away, rather than leaving it for the person to finish. */
  send?: boolean;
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

/**
 * What the person has open, in the words Agent is given, so "here" and "this
 * room" mean something. Built from what the dashboard already knows; names
 * only. A collection wins over a room because that is what is on screen when
 * one is open, and Analytics is a note on top of wherever they are.
 */
export interface AgentViewSource {
  homeName?: string | null;
  roomName?: string | null;
  roomGroupName?: string | null;
  collectionName?: string | null;
  automations?: boolean;
  analyticsOpen?: boolean;
}

export interface AgentViewDescription {
  page: 'home' | 'room' | 'room_group' | 'collection' | 'automations';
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
  if (source.roomGroupName) return { page: 'room_group', home, area: source.roomGroupName, ...analytics };
  if (source.roomName) return { page: 'room', home, area: source.roomName, ...analytics };
  return { page: 'home', home, ...analytics };
}
