/**
 * Which kit this engine has. A program is written against a kit: the helpers
 * it can call and the fields it is handed. A newer kit has more, so a program
 * written for it can call something an older engine has never heard of, and an
 * older engine is what a device has until it reloads: a phone left open for a
 * week, a relay that restarts once a day.
 *
 * So a tile's program says which kit it was written for, and an engine with an
 * older one says the device is behind instead of running it into an error.
 *
 * Bump this whenever `prelude.js` gains or changes anything a program can
 * call, or `TileInput` gains a field a program can read. Never when something
 * only looks different.
 *
 *   1  the first kit
 *   2  faces, blocks, accessory.since, sources handed over as { ok, ... }
 *   3  history, and graph, axis, daybars, days, behind, noHistory
 *   4  a timer's and a date's readings (timer, ends, finished, duration, at), a spare line
 *   5  one picture for every view, `views` and `view` for a program that wants them apart; graph `now`
 */
export const KIT_VERSION = 5;

/** Whether a program written for `kit` can be run by this engine. A program that does not say is from the first kit. */
export function kitIsNewer(kit: unknown): boolean {
  return typeof kit === 'number' && Number.isFinite(kit) && kit > KIT_VERSION;
}
