/**
 * The tile engine's contract: everything that crosses its boundary.
 *
 * A tile is a small program. The engine runs it sealed, hands it plain data,
 * takes back HTML and draws that as a picture. Nothing here knows Homecast:
 * every shape is plain data, so it can be copied into the sealed program and
 * the same engine runs in a browser, a worker and a test.
 */

/** A tile's program: JavaScript, as a module that exports `draw`. */
export interface TileProgram {
  /** Rendering preferences. Never passed to the user program as settings. */
  appearance?: import('./appearance').TileAppearance;
  readyMade?: string;
  source: string;
}

/** How much a tile wants to be looked at. It picks the colours. */
export type TileTone = 'calm' | 'active' | 'notice' | 'alert' | 'done' | 'night';

/** One thing a program asks to be told, drawn as a row of a short form. */
export interface TileSetting {
  kind: 'text' | 'number' | 'choice' | 'switch' | 'room' | 'accessory';
  label?: string;
  default?: unknown;
  /** `choice` only. */
  choices?: string[];
}

/** An address a program wants fetched for it. The engine never fetches; its host does. */
export interface TileSource {
  address: string;
  /** How often, as "15 min", "1 h". The host may fetch less often than asked. */
  every?: string;
}

/**
 * What was fetched for a program, or why there is nothing. Always one of the
 * two, so a program never has to guess whether a field is its data or a fault.
 */
export type TileSourceData =
  | { ok: true; data: unknown; /** When it was fetched, in milliseconds since 1970. */ at: number }
  | { ok: false; reason: string };

/** What a stretch of history is of: the whole home, one room or one accessory. */
export type TileHistoryOf = 'home' | { room: string } | { accessory: string };

/** How the things a stretch of history covers are made into lines. */
export type TileHistoryAs = 'average' | 'low' | 'high' | 'total' | 'each';

/**
 * A stretch of a home's recorded history a program wants to draw. The engine
 * never fetches; its host does. A program writes `span: '24 h'` or `'7 days'`;
 * here it is hours, so no host reads the words again.
 */
export interface TileHistoryAsk {
  /** A reading by its plain name: `temperature`, `humidity`, `on`. */
  reading: string;
  /** A room or an accessory is named by its id, or by the name of a setting that holds one. */
  of: TileHistoryOf;
  hours: number;
  as: TileHistoryAs;
}

/** What a program declares about itself, read without drawing anything. */
export interface TileManifest {
  settings: Record<string, TileSetting>;
  sources: Record<string, TileSource>;
  history: Record<string, TileHistoryAsk>;
  /**
   * The views the program draws differently from its one picture. Empty for
   * nearly every tile: a tile is one picture, the same opened as it is in a
   * room and the same on a card. A program that wants one of the other two to
   * differ says which (`export const views = ['opened']`) and reads `view`.
   */
  views: OtherView[];
}

/**
 * Which picture is being drawn. `tile` is the one a tile has: what a room in
 * Apple Home shows, and by default what everything else shows too. `opened`
 * is the tile opened to the whole screen, and `card` a card on the Homecast
 * dashboard: drawn apart only for a program that asks (`TileManifest.views`).
 */
export type DrawnView = 'tile' | 'opened' | 'card';
export type OtherView = Exclude<DrawnView, 'tile'>;

/** One accessory, as a program sees it. */
export interface AccessorySnapshot {
  id: string;
  name: string;
  /** What it is, in plain words: "light", "lock", "sensor". */
  kind: string;
  roomId?: string;
  room?: string;
  reachable: boolean;
  /** Its readings by name: `on`, `temperature`, `brightness`, `locked`, `open`. */
  readings: Record<string, string | number | boolean | null>;
  /**
   * When a reading last changed, in milliseconds since 1970, for the readings
   * that are states (on, open, locked, a mode) and not amounts. Absent where
   * nobody was watching when it changed.
   */
  changed?: Record<string, number>;
}

export interface RoomSnapshot {
  id: string;
  name: string;
}

/** A home at one moment, as plain data. */
export interface HomeSnapshot {
  name: string;
  rooms: RoomSnapshot[];
  accessories: AccessorySnapshot[];
}

/** A reading at one moment. */
export interface TileHistoryPoint {
  /** Milliseconds since 1970. */
  t: number;
  v: number;
}

export interface TileHistoryLine {
  /** The room or accessory the line is of. */
  name: string;
  id?: string;
  points: TileHistoryPoint[];
}

/**
 * Why a stretch of history is not there: recording is off, nothing was
 * recorded, it is still being read (and will be there the next time the tile
 * is drawn), or it could not be read.
 */
export type TileHistoryReason = 'off' | 'none' | 'waiting' | 'unavailable';

/**
 * A stretch of recorded history, as plain data, or why there is none. A
 * stretch with nothing to draw always says so: `missing: true` with a
 * `reason`, and no points, so a program never mistakes a fault for a flat line.
 *
 * A home's history is made of its rooms, a room's of its accessories:
 * `count` says how many, and an average of several carries the lowest and
 * the highest of them beside it.
 */
export interface TileHistory {
  /** The stretch asked for, in milliseconds since 1970. */
  from: number;
  to: number;
  /** What it is of: the home's, the room's or the accessory's name. */
  name: string;
  id?: string;
  /** The line asked for. Empty when `each` was, and when the stretch is missing. */
  points: TileHistoryPoint[];
  /** An average of several things: the lowest and the highest of them at each moment. */
  low?: TileHistoryPoint[];
  high?: TileHistoryPoint[];
  /** `each`: a line for every room or accessory, at most four. */
  each?: TileHistoryLine[];
  /** How many rooms, or accessories, it is made of. */
  count: number;
  unit?: string;
  /** Present, and true, only where there is nothing to draw. Always with a `reason`. */
  missing?: true;
  reason?: TileHistoryReason;
}

/** The moment a tile is drawn for, in the time of the place it is shown. */
export interface TileMoment {
  /** Milliseconds since 1970. */
  ms: number;
  /** Minutes the local time is ahead of UTC. */
  offsetMinutes: number;
}

/**
 * Everything a program is handed. Plain data only.
 *
 * There is nothing here for a tile to keep between pictures, and nothing for
 * it to be pressed with. Where a tile needs either, it reads a virtual
 * accessory (a switch, a counter, a mode, a timer) that is in the home in its
 * own right, as it reads any other accessory.
 */
export interface TileInput {
  home: HomeSnapshot;
  settings: Record<string, unknown>;
  /** What its host fetched for it, by the name the program gave each source. */
  sources: Record<string, TileSourceData>;
  /** The recorded history it asked for, by the name the program gave each stretch. */
  history: Record<string, TileHistory>;
  now: TileMoment;
  /** Which picture this is. Left out, the engine says, from the size asked for. */
  view?: DrawnView;
}

/**
 * How a picture is cut. `picture` is the whole tile. `glance` keeps
 * everything inside the middle that survives the crop Apple Home applies to a
 * still. `card` fills a card of any shape and keeps `inset` clear.
 */
export type TileView = 'picture' | 'glance' | 'card';

export interface TileSize {
  width: number;
  height: number;
  view?: TileView;
  /** `card` only: space, in pixels, that something else is drawn over. */
  inset?: { top?: number; right?: number; bottom?: number; left?: number };
}

export type TileFormat = 'svg' | 'png' | 'jpeg';

/** Something wrong with a program or with what it drew. */
export interface TileProblem {
  /** `error` stops the picture; the rest are drawn anyway. */
  kind: 'error' | 'too_slow' | 'does_not_fit' | 'too_small' | 'cannot_draw';
  message: string;
  /** The line of the program, where one is known. */
  line?: number;
}

export interface TilePicture {
  format: TileFormat;
  /** SVG text, or the bytes of a PNG or JPEG. */
  data: string | Uint8Array;
  width: number;
  height: number;
}

export interface TileDrawing {
  /** Absent when the program failed. */
  picture?: TilePicture;
  /** The HTML the program returned, for a person looking at what went wrong. */
  html?: string;
  problems: TileProblem[];
}

export interface TileChecked {
  manifest?: TileManifest;
  problems: TileProblem[];
}

/** The engine, as its host sees it. */
export interface TileEngine {
  /** Run a program and draw what it returns. Never throws: what went wrong is in `problems`. */
  draw(program: TileProgram, input: TileInput, size: TileSize, format?: TileFormat): Promise<TileDrawing>;
  /** Read what a program declares, and whether it can run at all. */
  check(program: TileProgram): Promise<TileChecked>;
  /** Let go of the engine and what it loaded. */
  close(): void;
}

/** Where the engine's two WebAssembly files and its fonts come from. */
export interface EngineAssets {
  quickjs(): Promise<ArrayBuffer>;
  takumi(): Promise<ArrayBuffer>;
  fonts(): Promise<{ name: string; weight: number; data: ArrayBuffer }[]>;
  /**
   * One more part of the font (`kit/fonts.ts` names them), fetched the first time a tile has a
   * character from it. Left out, only the letters the engine loaded with are drawn.
   */
  moreFonts?(part: string): Promise<{ weight: number; data: ArrayBuffer }[]>;
}

/** How long a program may run, and how much it may hold. */
export interface EngineLimits {
  milliseconds: number;
  memoryBytes: number;
  /** The longest HTML a program may return. */
  htmlBytes: number;
}

/**
 * A program runs in well under a millisecond. The limit is generous so that a
 * slow phone or a busy machine is never mistaken for a program that will not stop.
 */
export const DEFAULT_LIMITS: EngineLimits = { milliseconds: 250, memoryBytes: 8 * 1024 * 1024, htmlBytes: 200_000 };
