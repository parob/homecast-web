/**
 * Apple Home: a home's Homecast tiles and virtual accessories, shown in the
 * Apple Home app.
 *
 * Three separate things, kept apart everywhere:
 *
 *   1. Homecast's own things. Tiles (pictures Homecast draws) and virtual
 *      accessories are made and changed inside Homecast and work with no Apple
 *      Home at all.
 *   2. A switch on each. `appleHome: true` on a tile or a virtual accessory
 *      says it is also shown in Apple Home. It says where a thing is shown,
 *      not what it is.
 *   3. The connection. A HomeKit bridge, added to the person's Apple Home
 *      once and added empty. Whatever is switched on appears afterwards.
 *
 * This file is the shapes; nothing here knows React, Apollo or the Mac.
 */

/** How the connection stands, as the server reports it. */
export type AppleHomeState =
  | 'unavailable'      // not offered for this home (or an older server)
  | 'not_added'        // offered, never added, or removed in the Apple Home app
  | 'adding'           // the setup code is being shown
  | 'waiting_for_hub'  // the phone added it; the home's hub has not picked it up
  | 'connected'
  | 'disconnected';

/**
 * What to announce on the home's own network for Apple Home to find the
 * bridge. Not secret, and the setup code is never in it.
 */
export interface AppleHomeAnnouncement {
  name: string;
  type: string;
  /** Always numbers: a name with no number left a phone unable to add anything. */
  host: string;
  port: number;
  txt: Record<string, string>;
}

export interface AppleHomeEvent {
  kind: 'added' | 'removed' | 'connected' | 'disconnected' | 'woke_announcer' | 'told_owner' | string;
  detail?: string | null;
  at: string;
}

export interface AppleHomeInfo {
  available: boolean;
  state: AppleHomeState;
  /** Where the bridge runs: on the person's own Mac, or behind the front door. */
  hosted?: 'in_home' | 'front_door' | null;
  canManage: boolean;
  since?: string | null;
  serial?: string | null;
  /** Present only for an admin, only while the home is being added. */
  setupCode?: string | null;
  announcement?: AppleHomeAnnouncement | null;
  events: AppleHomeEvent[];
}

export const APPLE_HOME_UNAVAILABLE: AppleHomeInfo = {
  available: false, state: 'unavailable', canManage: false, events: [],
};

/**
 * How a stored tile says what it shows. Every tile saved now is `parts`: a
 * free list of things, in any mix. The five before it were one fixed shape
 * each; they are still read, as the parts they amount to (`partsOf`).
 * `program` is a tile drawn by a small program of its own, which can show
 * anything (src/tile-engine, reached through src/tiles).
 */
export type TileKind = 'reading' | 'readings' | 'list' | 'timer' | 'message' | 'parts' | 'program';

/** Every kind, for reading a stored tile: one of a kind this build does not know is not offered. */
export const TILE_KIND_NAMES: readonly TileKind[] = ['reading', 'readings', 'list', 'timer', 'message', 'parts', 'program'];

/** One reading among a few, as the tiles before parts kept it. */
export interface TileReading {
  accessoryId: string;
  characteristicType: string;
  unit?: string;
  /** What it is called on the tile. Absent means the accessory's own name. */
  label?: string;
}

/** What a summary counts. It is worked out each time the tile is drawn. */
export type TileSummaryOf = 'lights_on' | 'open' | 'unlocked' | 'motion' | 'low_battery' | 'no_response';

export const TILE_SUMMARIES: readonly TileSummaryOf[] = ['lights_on', 'open', 'unlocked', 'motion', 'low_battery', 'no_response'];

/** One thing a tile shows. */
export type TilePart =
  /** A reading of an accessory. With no `characteristicType`, the reading the accessory is mostly for. */
  | { type: 'reading'; accessoryId: string; characteristicType?: string; unit?: string; label?: string }
  /** A virtual timer's time left. */
  | { type: 'timer'; accessoryId: string; label?: string }
  /** A virtual text accessory's words, or words typed into the tile. */
  | { type: 'text'; accessoryId?: string; text?: string }
  /** The time and the date. */
  | { type: 'clock' }
  /** A count worked out when the tile is drawn. `roomId` narrows it to one room. */
  | { type: 'summary'; of: TileSummaryOf; roomId?: string; label?: string };

/** The most parts a tile holds. More would not be readable at the size a tile is shown. */
export const TILE_PART_LIMIT = 8;

/**
 * A tile: a picture Homecast draws, shown wherever a picture can be shown.
 * It is Homecast's own, like a virtual accessory, and stored the same way.
 */
export interface TileDefinition {
  appearance?: import('@/tile-engine').TileAppearance;
  /** Original server version. Sent as a precondition, never as part of the tile JSON. */
  updatedAt?: string;
  id: string;
  name: string;
  homeId: string;
  kind: TileKind;
  /** The name was worked out from what the tile shows, and follows it until a person types one. */
  nameIsAutomatic?: boolean;
  /** Apple Home has named it: the name is Apple Home's from then on. Written only by the server. */
  nameFromAppleHome?: boolean;
  /** Show it in Apple Home as well. Absent means no. */
  appleHome?: boolean;
  /** `parts`: what it shows, in order. */
  parts?: TilePart[];
  /**
   * `program`: the small program that draws it (src/tile-engine). `readyMade`
   * says it IS that ready-made tile, unaltered, and it is called by that
   * tile's name. `basedOn` says it started as one and has been changed since
   * (Agent does this): it is its own tile now, and only remembers where from.
   */
  program?: { source: string; readyMade?: string; basedOn?: string; /** The kit it was written for (tile-engine/kit/version.ts). Absent means the first. */ kit?: number };
  /** `program`: what was chosen for the things the program asks to be told. */
  settings?: Record<string, unknown>;
  /** The room a person put it in, in Homecast. Absent means wherever what it shows is. */
  roomId?: string;
  /** The room Apple Home has it in. Written only by the server, from the home itself. */
  appleHomeRoomId?: string;
  /**
   * The tiles before parts. `reading`: the one value drawn large. `timer`:
   * the virtual timer whose time left is drawn. `message`: the virtual text
   * accessory whose words are.
   */
  accessoryId?: string;
  characteristicType?: string;
  unit?: string;
  /** `list`: the accessories listed with whether each is on. */
  accessoryIds?: string[];
  /** `readings`: up to four values, side by side. */
  readings?: TileReading[];
}

/** One thing as the Mac's bridge is told to declare it. */
export interface AppleHomeThing {
  id: string;
  name: string;
  kind: 'tile' | 'switch' | 'sensor' | 'mode' | 'number';
  choices?: string[];
  minimum?: number;
  maximum?: number;
  live?: boolean;
  /** Its value now, in the shape the bridge takes for its kind. */
  value?: unknown;
}

/**
 * What an iPhone can tell, before anything is created, about whether a home
 * can be added to Apple Home from where it is.
 */
export interface AppleHomeReadiness {
  /** The home's hub, as Apple reports it. Unknown when this device has not matched the home. */
  hub: 'connected' | 'disconnected' | 'none' | 'unknown';
  /** On Wi-Fi, not mobile data. Null when it could not be told. */
  wifi: boolean | null;
  /** Apple TVs and HomePods seen on this network. Only these can be a home hub. */
  here: Array<{ name: string; model: string }>;
  /** Those of them whose name is a thing in this home: the home's own. */
  matched: string[];
}

/** What the Mac says about a bridge it hosts. */
export interface AppleHomeBridgeReport {
  homeId: string;
  running: boolean;
  hosted?: 'in_home' | 'front_door';
  paired?: boolean;
  controllers?: number;
  /** Sessions that have lasted a minute or more: how a hub is told from a phone looking at a tile. */
  steady?: number;
  supported?: boolean;
  sessions?: number;
  serial?: string;
  setupCode?: string;
  setupURI?: string;
  announcement?: { name: string; port: number; txt: Record<string, string> };
  shown?: string[];
  state?: unknown;
}
