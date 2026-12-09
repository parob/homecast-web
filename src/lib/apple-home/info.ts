/**
 * Reading what the server says about a home's Apple Home connection, and the
 * few words each state is shown as. Pure.
 */

import type { AppleHomeAnnouncement, AppleHomeEvent, AppleHomeInfo, AppleHomeState, TileDefinition } from './types';
import { APPLE_HOME_UNAVAILABLE } from './types';

const STATES: ReadonlySet<string> = new Set([
  'unavailable', 'not_added', 'adding', 'waiting_for_hub', 'connected', 'disconnected',
]);

/** The `appleHome` field as it comes over GraphQL. */
export interface AppleHomeWire {
  available?: boolean | null;
  state?: string | null;
  hosted?: string | null;
  canManage?: boolean | null;
  since?: string | null;
  serial?: string | null;
  setupCode?: string | null;
  announcementJson?: string | null;
  events?: Array<{ kind: string; detail?: string | null; at: string }> | null;
}

function announcement(text: string | null | undefined): AppleHomeAnnouncement | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as Partial<AppleHomeAnnouncement>;
    if (typeof value.host !== 'string' || typeof value.port !== 'number' || !value.txt) return null;
    return {
      name: typeof value.name === 'string' ? value.name : 'Homecast',
      type: typeof value.type === 'string' ? value.type : '_hap._tcp',
      host: value.host, port: value.port, txt: value.txt,
    };
  } catch {
    return null;
  }
}

/**
 * What the server said, made safe to read. Nothing at all (an older server, a
 * failed request) and a state this build does not know both read as not
 * offered, so the feature is simply absent where it cannot be relied on.
 */
export function readAppleHome(wire: AppleHomeWire | null | undefined): AppleHomeInfo {
  if (!wire || wire.available !== true || !wire.state || !STATES.has(wire.state)) return APPLE_HOME_UNAVAILABLE;
  return {
    available: true,
    state: wire.state as AppleHomeState,
    hosted: wire.hosted === 'front_door' || wire.hosted === 'in_home' ? wire.hosted : null,
    canManage: wire.canManage === true,
    since: wire.since ?? null,
    serial: wire.serial ?? null,
    setupCode: wire.setupCode ?? null,
    announcement: announcement(wire.announcementJson),
    events: (wire.events ?? []) as AppleHomeEvent[],
  };
}

/** A state in a word or two, as a settings row's value. */
export function stateLabel(state: AppleHomeState): string {
  switch (state) {
    case 'connected': return 'Connected';
    case 'disconnected': return 'Disconnected';
    case 'waiting_for_hub': return 'Waiting for your home hub';
    case 'adding': return 'Adding';
    case 'not_added': return 'Not added';
    default: return '';
  }
}

/** How a state is coloured: fine, needs the person, or neither. */
export function stateTone(state: AppleHomeState): 'good' | 'attention' | 'quiet' {
  if (state === 'connected') return 'good';
  if (state === 'disconnected' || state === 'waiting_for_hub') return 'attention';
  return 'quiet';
}

/** One line of the history, in words. */
export function eventLabel(event: AppleHomeEvent): string {
  switch (event.kind) {
    case 'added': return 'Added to Apple Home';
    case 'removed': return event.detail === 'in Apple Home' ? 'Removed in Apple Home' : 'Removed';
    case 'connected': return 'Connected';
    case 'disconnected': return 'Disconnected';
    case 'woke_announcer': return 'Asked your devices at home to reconnect it';
    case 'told_owner': return 'Sent a notification';
    default: return '';
  }
}

/**
 * Whether this device can help the home hub find the bridge again by
 * announcing it. Only a bridge behind the front door needs announcing, only
 * while its hub is not connected, and never while it is still to be added.
 */
export function shouldAnnounce(info: AppleHomeInfo): boolean {
  return info.available && info.hosted === 'front_door' && !!info.announcement
    && (info.state === 'disconnected' || info.state === 'waiting_for_hub');
}

export type AppleHomeNotice = 'disconnected' | 'reconnecting' | 'reconnected';

/**
 * What to say on the dashboard about a home's Apple Home connection, if
 * anything. Nothing while all is well, nothing for a home that was never
 * connected (Settings says that), and nothing when a connection is simply
 * seen for the first time.
 *
 * `was` is the state this screen last saw for the same home, or null.
 */
export function appleHomeNotice(
  was: AppleHomeState | null, info: AppleHomeInfo, announcing: boolean,
): AppleHomeNotice | null {
  if (!info.available) return null;
  if (info.state === 'disconnected') return announcing ? 'reconnecting' : 'disconnected';
  if (info.state === 'connected' && was === 'disconnected') return 'reconnected';
  return null;
}

export function noticeLabel(notice: AppleHomeNotice): string {
  switch (notice) {
    case 'disconnected': return 'Apple Home tiles are disconnected';
    case 'reconnecting': return 'Reconnecting Apple Home';
    case 'reconnected': return 'Apple Home reconnected';
  }
}

/** A stored tile row's definition, or null if it is not one. */
export function readTile(dataJson: string | null | undefined, entityId: string): TileDefinition | null {
  if (!dataJson) return null;
  try {
    const value = JSON.parse(dataJson) as Partial<TileDefinition>;
    if (typeof value.name !== 'string' || typeof value.homeId !== 'string') return null;
    if (value.kind !== 'reading' && value.kind !== 'list') return null;
    return { ...(value as TileDefinition), id: value.id ?? entityId };
  } catch {
    return null;
  }
}
