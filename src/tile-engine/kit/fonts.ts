/**
 * Which fonts a tile's words need.
 *
 * Every tile is drawn in Inter. The letters English uses are loaded with the
 * engine. The rest of Inter comes in parts (accented Latin, Vietnamese,
 * Cyrillic, Greek) that are loaded the first time a tile has a character from
 * one: a room called "Obývací pokoj" or "Спальня" belongs to its home as
 * much as "Kitchen" does. What Inter does not draw at all (Chinese, Japanese,
 * Korean, Arabic, Hebrew, Thai, emoji) still has no font here.
 *
 * Pure.
 */
export const FONT_PARTS = ['latin-ext', 'vietnamese', 'cyrillic', 'cyrillic-ext', 'greek', 'greek-ext'] as const;
export type FontPart = (typeof FONT_PARTS)[number];

/** The family each part is registered as. One name each, so a part that is not loaded is simply passed over. */
export const fontFamilyOf = (part: FontPart): string => `Inter ${part}`;
/** Every family a tile's words are looked for in, in order. */
export const FONT_FAMILIES = ['Inter', ...FONT_PARTS.map(fontFamilyOf)];

const between = (code: number, from: number, to: number) => code >= from && code <= to;

/** The parts that might draw these characters. None for a character Inter does not have. */
export function fontPartsFor(characters: Iterable<string>): FontPart[] {
  const wanted = new Set<FontPart>();
  for (const character of characters) {
    const code = character.codePointAt(0) ?? 0;
    if (between(code, 0x0100, 0x02ff) || between(code, 0x1d00, 0x1e9f) || between(code, 0x1ef2, 0x1eff) || between(code, 0x20a0, 0x20cf) || between(code, 0x2c60, 0x2c7f) || between(code, 0xa720, 0xa7ff) || code === 0x2020 || code === 0x2113) wanted.add('latin-ext');
    // Vietnamese shares its letters with accented Latin and adds marks and a block of its own.
    if (between(code, 0x0300, 0x036f)) { wanted.add('latin-ext'); wanted.add('vietnamese'); wanted.add('cyrillic'); }
    if (between(code, 0x1ea0, 0x1ef9) || between(code, 0x01a0, 0x01b0) || code === 0x20ab) wanted.add('vietnamese');
    const cyrillic = between(code, 0x0400, 0x045f) || between(code, 0x0490, 0x0491) || between(code, 0x04b0, 0x04b1) || code === 0x2116;
    if (cyrillic) wanted.add('cyrillic');
    else if (between(code, 0x0460, 0x052f) || between(code, 0x1c80, 0x1c8a) || between(code, 0x2de0, 0x2dff) || between(code, 0xa640, 0xa69f) || code === 0x20b4) wanted.add('cyrillic-ext');
    if (between(code, 0x0370, 0x03ff)) wanted.add('greek');
    if (between(code, 0x1f00, 0x1fff)) wanted.add('greek-ext');
  }
  return FONT_PARTS.filter((part) => wanted.has(part));
}
