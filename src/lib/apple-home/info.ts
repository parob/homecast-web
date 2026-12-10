/**
 * Reading what the server says about a home's Apple Home connection, and the
 * few words each state is shown as. Pure.
 */

import type { AppleHomeAnnouncement, AppleHomeEvent, AppleHomeInfo, AppleHomeReadiness, AppleHomeState, TileDefinition, TileKind } from './types';
import { APPLE_HOME_UNAVAILABLE, TILE_KIND_NAMES } from './types';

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

/**
 * Which version of its list a home's bridge holds, as its announcement says
 * it (`c#`). Null where there is no announcement to read it from.
 */
export function listVersion(info: AppleHomeInfo): string | null {
  return info.announcement?.txt['c#'] ?? null;
}

/**
 * Whether what a home shows in Apple Home has just changed, while its hub is
 * connected, so that a device at home should say so.
 *
 * A hub that is connected learns of a change only from an announcement. With
 * none, the bridge has to drop the hub's connection to make it read the list
 * again, and every change is a second of No Response. A phone at home that
 * announces the new version spares that: the hub reads the list on the
 * connection it has.
 *
 * `was` is the version this device last saw for the same bridge, or null when
 * it has seen none: a version met for the first time is not a change.
 */
export function listChanged(was: string | null, info: AppleHomeInfo): boolean {
  const now = listVersion(info);
  return info.available && info.hosted === 'front_door' && info.state === 'connected'
    && was !== null && now !== null && was !== now;
}

export interface ReadinessLine {
  /** `ok` is checked and fine, `stop` cannot go on, `ask` could not be confirmed, `plain` was not checked. */
  state: 'ok' | 'stop' | 'ask' | 'plain';
  title: string;
  detail: string;
}

export interface ReadinessVerdict {
  hub: ReadinessLine;
  wifi: ReadinessLine;
  /** Something is known to be wrong: adding now would fail. */
  blocked: boolean;
  /** Nothing is known to be wrong, and the right network could not be confirmed. */
  unsure: boolean;
}

/**
 * What to say, before a home is added, about its hub and the network.
 *
 * Only what is *known* to be wrong stops it: a home with no hub, a hub Apple
 * says is not connected, a phone on mobile data. Which network a hub is on is
 * something Apple does not say, so that is evidence either way, and evidence
 * asks; it does not refuse. A network that keeps devices from seeing each
 * other looks exactly like being somewhere else.
 *
 * `report` is null where it cannot be asked (an older app, a browser), and
 * the lines then say what is needed without claiming to have checked.
 */
export function readinessVerdict(report: AppleHomeReadiness | null): ReadinessVerdict {
  const hub: ReadinessLine = !report || report.hub === 'unknown'
    ? { state: 'plain', title: 'A home hub', detail: 'Apple TV or HomePod' }
    : report.hub === 'connected'
      ? { state: 'ok', title: 'Home hub', detail: 'Connected' }
      : report.hub === 'none'
        ? { state: 'stop', title: 'This home has no home hub', detail: 'It needs an Apple TV or HomePod' }
        : { state: 'stop', title: 'Your home hub is not responding', detail: 'Check your Apple TV or HomePod is on' };

  let wifi: ReadinessLine;
  if (!report) {
    wifi = { state: 'plain', title: 'Your home Wi-Fi', detail: 'The one your home hub is on' };
  } else if (report.wifi === false) {
    wifi = { state: 'stop', title: 'Connect to your home Wi-Fi', detail: 'This device is not on Wi-Fi' };
  } else if (report.matched.length > 0) {
    wifi = { state: 'ok', title: 'Your home Wi-Fi', detail: `${report.matched[0]} is on this network` };
  } else if (report.here.length > 0) {
    wifi = { state: 'ask', title: 'Is this your home Wi-Fi?', detail: `Found ${report.here[0].name}, which may be your home hub` };
  } else {
    wifi = { state: 'ask', title: 'Is this your home Wi-Fi?', detail: 'No Apple TV or HomePod found on this network' };
  }

  const lines = [hub, wifi];
  return {
    hub,
    wifi,
    blocked: lines.some(line => line.state === 'stop'),
    unsure: !lines.some(line => line.state === 'stop') && lines.some(line => line.state === 'ask'),
  };
}

/**
 * How long a home is out of Apple Home before Homecast says so. The server
 * sends its notification at the same moment, so the two agree.
 */
export const AWAY_BEFORE_SAYING_MS = 5 * 60_000;

/**
 * Whether the home should say it is not showing in Apple Home.
 *
 * Nothing while all is well, and nothing for an absence that has only just
 * begun: a hub drops its connection for a second whenever what is shown
 * changes, and comes back by itself from most longer ones. Only an absence
 * that has lasted is news, and it is said in one line on the home.
 */
export function saysNotShowing(info: AppleHomeInfo, now: number): boolean {
  if (!info.available || info.state !== 'disconnected') return false;
  const since = info.since ? Date.parse(info.since) : Number.NaN;
  if (!Number.isFinite(since)) return false;
  if (now - since >= AWAY_BEFORE_SAYING_MS) return true;
  // The server has already told the owner about this absence.
  return info.events.some((event) => event.kind === 'told_owner' && Date.parse(event.at) >= since);
}

/** A stored tile row's definition, or null if it is not one. */
export function readTile(dataJson: string | null | undefined, entityId: string): TileDefinition | null {
  if (!dataJson) return null;
  try {
    const value = JSON.parse(dataJson) as Partial<TileDefinition>;
    if (typeof value.name !== 'string' || typeof value.homeId !== 'string') return null;
    if (!TILE_KIND_NAMES.includes(value.kind as TileKind)) return null;
    return { ...(value as TileDefinition), id: value.id ?? entityId };
  } catch {
    return null;
  }
}
