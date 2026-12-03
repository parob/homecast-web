/**
 * How a room's section on the dashboard is marked in the DOM, and found again.
 *
 * The shelf of things that belong to the home rather than a room has an
 * in-memory name that starts with a NUL character, so it can never collide
 * with a room someone really named "home-level". That name must not reach the
 * DOM: a NUL is not a legal character in XML, and the screenshot taken for a
 * problem report in a browser is made by serialising the page into an SVG.
 * With the name in an attribute every such screenshot failed, silently, and
 * reports from browsers went out without one. (Postgres rejects the same
 * byte, which is why what is stored uses a different id too.)
 *
 * So the shelf is marked with its own attribute, and real rooms by name.
 */
const HOME_LEVEL_ATTRIBUTE = 'data-room-home-level';
/** The home's Scenes row — its own section since it split from Whole home. */
const SCENES_ATTRIBUTE = 'data-room-scenes';

export function roomContainerAttributes(roomName: string, homeLevelName: string, scenesName?: string): Record<string, string> {
  if (roomName === homeLevelName) return { [HOME_LEVEL_ATTRIBUTE]: '' };
  if (scenesName !== undefined && roomName === scenesName) return { [SCENES_ATTRIBUTE]: '' };
  return { 'data-room-name': roomName };
}

export function roomContainerSelector(roomName: string, homeLevelName: string, scenesName?: string): string {
  if (roomName === homeLevelName) return `[${HOME_LEVEL_ATTRIBUTE}]`;
  if (scenesName !== undefined && roomName === scenesName) return `[${SCENES_ATTRIBUTE}]`;
  // A room can be called anything, quotes and brackets included. Inside a
  // quoted attribute value only the quote, the backslash and a line break
  // need escaping.
  const quoted = roomName.replace(/["\\]/g, '\\$&').replace(/\n/g, '\\a ');
  return `[data-room-name="${quoted}"]`;
}
