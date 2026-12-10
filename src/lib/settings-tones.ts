/**
 * The colours of Settings' icon tiles on a phone.
 *
 * On a phone Settings is drawn the way iOS draws its own: a grey page, white
 * cards, and a small coloured tile at the head of each row. The colour is what
 * lets a row be found without reading — Notifications is the red one — so a
 * page keeps one colour wherever it is listed, and this file is the only place
 * a colour is written down.
 *
 * Each tone is a pair: the top of the tile and its foot. The glyph on it is
 * always white.
 */
export type SettingsTone =
  | 'orange' | 'blue' | 'red' | 'purple' | 'green'
  | 'grey' | 'mint' | 'cyan' | 'indigo' | 'graphite';

export const SETTINGS_TONE_COLOURS: Record<SettingsTone, readonly [string, string]> = {
  orange: ['#ffb84d', '#ff9500'],
  blue: ['#4aa3ff', '#0a72f5'],
  red: ['#ff6b61', '#ff3b30'],
  purple: ['#8f7dff', '#c24cf0'],
  green: ['#5bdc74', '#2fb84f'],
  grey: ['#a9a9af', '#8a8a90'],
  mint: ['#45dcd2', '#00b3a8'],
  cyan: ['#62ccfb', '#249fe0'],
  indigo: ['#7d7bee', '#5452d2'],
  graphite: ['#7d7d84', '#55555b'],
};

/** The tile's fill. Purple runs corner to corner, as the Agent's own mark does; the rest run top to foot. */
export function toneGradient(tone: SettingsTone): string {
  const [from, to] = SETTINGS_TONE_COLOURS[tone];
  return `linear-gradient(${tone === 'purple' ? '135deg' : '180deg'}, ${from}, ${to})`;
}

/** Behind the initials of whoever is signed in, at the head of Settings on a phone. */
export const ACCOUNT_AVATAR_GRADIENT = 'linear-gradient(135deg, #5aa9ff, #5452d2)';
