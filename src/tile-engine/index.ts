/**
 * The tile engine's front door. Everything outside this folder imports from
 * here and from nowhere deeper; nothing inside it imports from outside. A
 * test (`__tests__/isolation.test.ts`) holds both.
 *
 * Nothing here loads the engine itself: `tileEngine()` starts its worker the
 * first time a tile is drawn, so an app with no tiles pays nothing for it.
 */
export type {
  AccessorySnapshot, EngineAssets, EngineLimits, HomeSnapshot, RoomSnapshot, TileChecked, TileDrawing, TileEngine, TileFormat, TileInput,
  TileHistory, TileHistoryAs, TileHistoryAsk, TileHistoryLine, TileHistoryOf, TileHistoryPoint, TileHistoryReason,
  TileManifest, TileMoment, TilePicture, TileProblem, TileProgram, TileSetting, TileSize, TileSource, TileSourceData, TileTone, TileView, DrawnView, OtherView,
} from './types';
export { DEFAULT_LIMITS } from './types';
export { HISTORY_LIMITS, settingsFor } from './manifest';
export { READY_MADE_TILES, readyMadeTile, type ReadyMadeTile } from './presets';
export { TONES } from './kit/style';
export { KIT_VERSION, kitIsNewer } from './kit/version';
export { tileEngine } from './browser';
export { NEW_TILE_APPEARANCE, TILE_THEMES, tileArtwork, defaultTheme, tilePalette, type ThemeId, type TileAppearance, type TilePalette, type ChartLayout } from './appearance';
