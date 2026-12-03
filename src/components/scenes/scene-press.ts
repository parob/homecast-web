/**
 * What a press on a scene *button* does — the compact buttons in the home's
 * Scenes row.
 *
 * true: the press runs it, the way Apple Home's scene buttons work. Its details
 * (what it sets, Edit, Pin, Hide) are a right-click away with a mouse. A scene
 * that asks before running (Everything off) still asks. In Edit a press does
 * nothing, as on every tile: the press that starts a drag must not also act.
 *
 * false: the press opens its details and a small play button runs it — the
 * rule SceneTile states for the full-size tiles, which still hold everywhere
 * else (a scene placed in a room, a pinned tab).
 */
export const SCENE_PRESS_RUNS = true;
