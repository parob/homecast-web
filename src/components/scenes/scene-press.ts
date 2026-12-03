/**
 * What a press on a scene *button* does — the compact buttons in the home's
 * Scenes row.
 *
 * false (chosen, 2026-12-03): the press opens the scene's details — what it
 * sets, Edit, Pin, Hide — and the play button on the button runs it. The same
 * rule SceneTile states for the full-size tiles: running a scene changes
 * several accessories at once, so it is the deliberate press, never the
 * accidental one. It also keeps details one tap away on touch, where a scene
 * button has no right-click.
 *
 * true would make the press run it, the way Apple Home's scene buttons work,
 * with details only on a right-click.
 */
export const SCENE_PRESS_RUNS = false;
