/**
 * Where you are in Analytics, as something that can be written down.
 *
 * Analytics held its place in memory: which home, which room or accessory,
 * and how far back. Nothing could say "open the bedroom over yesterday
 * evening", so the popup's Open in Analytics lost the range you had chosen,
 * Agent's charts could only land on an accessory at whatever window was up,
 * and a link could carry a room but never a time.
 *
 * An address is the home, the scope inside it, and the window: either "the
 * last so long" (which moves with now) or two fixed instants. It round-trips
 * through a query string, with the same names the standalone page has always
 * used for the scope, so older links keep working.
 *
 * Pure: no router, no clock but the one it is handed.
 */
import { RANGES, type AnalyticsCompare, type AnalyticsScope, type AnalyticsSettings } from './scope';

export type AnalyticsWindow =
  /** The last so long, up to now. */
  | { rangeMs: number }
  /** Between two instants, wherever now is. */
  | { from: number; to: number };

export interface AnalyticsAddress {
  homeId?: string;
  scope: AnalyticsScope;
  /** One measure of that scope on its own ("temperature"). Left out, the scope's whole board. */
  measure?: string;
  /** Left out, it is whatever the session is already looking at. */
  window?: AnalyticsWindow;
  /** Another stretch being read against the window. */
  compare?: AnalyticsCompare;
}

/** A window worth honouring: two real instants, in order, at least a minute apart. */
function fixedWindow(from: number, to: number): AnalyticsWindow | undefined {
  return Number.isFinite(from) && Number.isFinite(to) && to - from >= 60_000 ? { from, to } : undefined;
}

export function parseAddress(params: URLSearchParams): AnalyticsAddress {
  const address: AnalyticsAddress = { scope: { level: 'home' } };
  const home = params.get('home');
  if (home) address.homeId = home;

  const accessory = params.get('accessory');
  const group = params.get('group');
  const roomGroup = params.get('roomGroup');
  const room = params.get('room');
  // A link from before places replaced categories: honoured as the room it named.
  const preset = params.get('preset');
  if (accessory) address.scope = { level: 'accessory', accessoryId: accessory };
  else if (group) address.scope = { level: 'group', groupId: group };
  else if (roomGroup) address.scope = { level: 'roomGroup', groupId: roomGroup };
  else if (room) address.scope = { level: 'room', room };
  else if (preset?.startsWith('climate:')) address.scope = { level: 'room', room: preset.slice('climate:'.length) };

  const from = params.get('from');
  const to = params.get('to');
  const range = params.get('range');
  if (from && to) {
    address.window = fixedWindow(Date.parse(from), Date.parse(to));
  } else if (range) {
    const known = RANGES.find(r => r.label === range);
    if (known) address.window = { rangeMs: known.ms };
  }
  if (!address.window) delete address.window;

  // A measure is an identifier the app made up, never free text: anything
  // that does not look like one is not passed on to be looked up.
  const measure = params.get('measure');
  if (measure && /^[a-z0-9_]{1,40}$/.test(measure)) address.measure = measure;
  const compare = params.get('compare');
  if (compare === 'previous') address.compare = { kind: 'previous' };
  else if (compare && Number.isFinite(Date.parse(compare))) address.compare = { kind: 'from', from: Date.parse(compare) };
  return address;
}

const iso = (at: number) => new Date(at).toISOString().replace('.000Z', 'Z');

/** The address as query parameters, in a stable order. The default window (the last 24 hours) is left unsaid. */
export function addressParams(address: AnalyticsAddress): Record<string, string> {
  const params: Record<string, string> = {};
  if (address.homeId) params.home = address.homeId;
  const scope = address.scope;
  if (scope.level === 'room' && scope.room) params.room = scope.room;
  if (scope.level === 'accessory') params.accessory = scope.accessoryId;
  if (scope.level === 'group') params.group = scope.groupId;
  if (scope.level === 'roomGroup') params.roomGroup = scope.groupId;
  if (address.measure) params.measure = address.measure;
  const window = address.window;
  if (window) {
    if ('from' in window) {
      params.from = iso(window.from);
      params.to = iso(window.to);
    } else {
      const { rangeMs } = window;
      const known = RANGES.find(r => r.ms === rangeMs);
      if (known && known.label !== '24h') params.range = known.label;
    }
  }
  if (address.compare) params.compare = address.compare.kind === 'previous' ? 'previous' : iso(address.compare.from);
  return params;
}

/** The window as the session's settings: a fixed one is pinned to its end, a moving one ends now. */
export function settingsForWindow(window: AnalyticsWindow, windowEndNow: number): AnalyticsSettings {
  return 'from' in window
    ? { rangeMs: window.to - window.from, windowEnd: window.to, pinned: true }
    : { rangeMs: window.rangeMs, windowEnd: windowEndNow, pinned: false };
}

/** The window the session's settings describe. */
export function windowOfSettings(settings: AnalyticsSettings): AnalyticsWindow {
  return settings.pinned
    ? { from: settings.windowEnd - settings.rangeMs, to: settings.windowEnd }
    : { rangeMs: settings.rangeMs };
}

const day = (at: number) => new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' });
const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** A fixed window in words: "1 Dec, 20:16 to 2 Dec, 20:16", or just the times when it is within one day. */
export function windowLabel(from: number, to: number): string {
  if (new Date(from).toDateString() === new Date(to).toDateString()) return `${day(from)}, ${clock(from)} to ${clock(to)}`;
  if (to - from >= 7 * 86_400_000) return `${day(from)} to ${day(to)}`;
  return `${day(from)}, ${clock(from)} to ${day(to)}, ${clock(to)}`;
}
