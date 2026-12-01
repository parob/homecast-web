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
 */
export const AGENT_PANE_WIDTH = 404;
export const AGENT_COLUMN_WIDTH = AGENT_PANE_WIDTH + 24;
/**
 * The window has to be this wide for Agent to sit beside the page. Narrower,
 * and the sidebar plus the panel leave the home too little room to be worth
 * keeping in view, so the panel comes over the page as a sheet instead.
 */
export const AGENT_DOCK_MIN_WIDTH = 1100;
