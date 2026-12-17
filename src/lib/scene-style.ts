/**
 * A scene's icon and colour, as Homecast stores them.
 *
 * Apple Home has no such thing to give us: an `HMActionSet` carries a name, a
 * type and its actions, and nothing about how it is drawn. So the choice lives
 * in the home's layout blob (`HomeLayoutData.sceneStyles`), beside where the
 * scene is shown, and it is a fact about this person's home screen rather than
 * about the scene — exactly like `sceneRooms`.
 *
 * Absent means "whatever the scene's contents suggest" (see
 * `defaultSceneStyle` in components/scenes/scene-state.ts), so a home that has
 * never picked one carries no map and needs no migration.
 *
 * A leaf on purpose, for the reason `summary-sections.ts` gives: the layout
 * type is declared in two modules that may not import each other.
 */

/** Every glyph a scene can wear. The lucide mapping lives in scene-icons.ts. */
export const SCENE_ICON_ORDER = [
  'bolt', 'sunrise', 'sun', 'moon', 'home', 'leave', 'film', 'lightbulb',
  'blinds', 'lock', 'sofa', 'bed', 'utensils', 'music', 'party', 'sparkles',
  'power', 'leaf',
] as const;
export type SceneIconId = (typeof SCENE_ICON_ORDER)[number];

/**
 * Every colour a scene can wear, each borrowed from a service type's palette
 * in `iconColors.ts` so a scene chip is drawn from the same set of classes the
 * accessory tiles beside it use — on and off chip, tile tint, the lot.
 */
export const SCENE_COLOR_SERVICE = {
  amber: 'scene',
  yellow: 'lightbulb',
  orange: 'thermostat',
  rose: 'temperature_sensor',
  red: 'security_system',
  pink: 'stateless_programmable_switch',
  purple: 'speaker',
  violet: 'window_covering',
  indigo: 'door',
  blue: 'switch',
  cyan: 'fan',
  teal: 'air_quality_sensor',
  green: 'irrigation_system',
  zinc: 'lock',
} as const;
export type SceneColorId = keyof typeof SCENE_COLOR_SERVICE;
export const SCENE_COLOR_ORDER = Object.keys(SCENE_COLOR_SERVICE) as SceneColorId[];

export interface SceneStyle {
  icon: SceneIconId;
  color: SceneColorId;
}

/** What the blob holds. Loose, because a rolled-back build may have written ids this one lacks. */
export type StoredSceneStyles = Record<string, { icon?: string; color?: string } | undefined>;

/** The look a scene has when nothing is known about it — the amber bolt it always wore. */
export const NEUTRAL_SCENE_STYLE: SceneStyle = { icon: 'bolt', color: 'amber' };

const canonical = (id: string) => id.toLowerCase();

function storedFor(stored: StoredSceneStyles | undefined, sceneId: string) {
  if (!stored) return undefined;
  const wanted = canonical(sceneId);
  // UUIDs are case-insensitive and the sources disagree — see scene-rooms.ts.
  const key = Object.keys(stored).find(id => canonical(id) === wanted);
  return key ? stored[key] : undefined;
}

/**
 * The style to draw: what the user picked, piece by piece, over the fallback.
 *
 * Piece by piece so someone who only changed the colour keeps an icon that
 * still follows the scene's contents, and so an id this build does not know —
 * a newer build's glyph, after a rollback — degrades to the fallback rather
 * than to nothing.
 */
export function resolveSceneStyle(
  stored: StoredSceneStyles | undefined,
  sceneId: string,
  fallback: SceneStyle = NEUTRAL_SCENE_STYLE,
): SceneStyle {
  const picked = storedFor(stored, sceneId);
  const icon = (SCENE_ICON_ORDER as readonly string[]).includes(picked?.icon ?? '')
    ? picked!.icon as SceneIconId : fallback.icon;
  const color = (SCENE_COLOR_ORDER as readonly string[]).includes(picked?.color ?? '')
    ? picked!.color as SceneColorId : fallback.color;
  return { icon, color };
}

/** Has the user chosen anything for this scene? */
export function hasStoredSceneStyle(stored: StoredSceneStyles | undefined, sceneId: string): boolean {
  const picked = storedFor(stored, sceneId);
  return !!(picked?.icon || picked?.color);
}

/**
 * Record a choice, or forget one.
 *
 * Only the pieces that differ from the fallback are kept. Storing a choice that
 * equals the default would freeze it: the default follows what the scene
 * controls, and a scene that grows from "three lights" to "lights and blinds"
 * should be allowed to change its mind unless someone actually picked.
 */
export function withSceneStyle(
  stored: StoredSceneStyles | undefined,
  sceneId: string,
  style: SceneStyle | undefined,
  fallback: SceneStyle = NEUTRAL_SCENE_STYLE,
): StoredSceneStyles {
  const wanted = canonical(sceneId);
  const next: StoredSceneStyles = {};
  for (const [id, value] of Object.entries(stored ?? {})) {
    if (canonical(id) !== wanted && value) next[id] = value;
  }
  if (!style) return next;
  const entry: { icon?: string; color?: string } = {};
  if (style.icon !== fallback.icon) entry.icon = style.icon;
  if (style.color !== fallback.color) entry.color = style.color;
  if (entry.icon || entry.color) next[sceneId] = entry;
  return next;
}
