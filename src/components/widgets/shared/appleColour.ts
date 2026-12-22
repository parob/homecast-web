/**
 * The colours of a light as the Home app draws them: HomeKit's hue and
 * saturation are HSV, so a pale orange is pale here too, where the same numbers
 * read as HSL would be vivid.
 */
export interface HueSat { h: number; s: number }

export function hsvCss(h: number, s: number, v = 97): string {
  const sat = s / 100;
  const val = v / 100;
  const l = val * (1 - sat / 2);
  const sl = l === 0 || l === 1 ? 0 : (val - l) / Math.min(l, 1 - l);
  const n = (x: number) => Math.round(x * 10) / 10;
  return `hsl(${n(h)} ${n(sl * 100)}% ${n(l * 100)}%)`;
}

/** The row under a colour light's bar, read off the Home app. */
export const APPLE_LIGHT_COLOURS: ReadonlyArray<HueSat & { name: string }> = [
  { name: 'White', h: 18, s: 7 },
  { name: 'Soft white', h: 32, s: 21 },
  { name: 'Peach', h: 33, s: 43 },
  { name: 'Orange', h: 30, s: 58 },
  { name: 'Purple', h: 253, s: 64 },
];

/** A bulb rounds what it is sent, so the same colour comes back a little off. */
export function sameColour(a: HueSat, b: HueSat): boolean {
  const turn = Math.abs(a.h - b.h) % 360;
  return Math.min(turn, 360 - turn) <= 4 && Math.abs(a.s - b.s) <= 4;
}

/** The whites a bulb with a colour temperature runs through, warm to cool. */
const WHITES = [[243, 172, 101], [243, 196, 138], [248, 223, 195], [253, 243, 236], [230, 240, 255]] as const;
export const WHITE_STOPS = WHITES.length;

/** A colour temperature (mireds, which rise as the light warms) as a colour. */
export function miredCss(mired: number, min: number, max: number): string {
  const at = max > min ? Math.max(0, Math.min(1, (max - mired) / (max - min))) * (WHITES.length - 1) : 2;
  const i = Math.min(WHITES.length - 2, Math.floor(at));
  const mix = WHITES[i].map((c, k) => Math.round(c + (WHITES[i + 1][k] - c) * (at - i)));
  return `rgb(${mix.join(' ')})`;
}

/**
 * The colour field: a wheel cropped by a wide box. Hue runs round the centre
 * (blue at the top, yellow at the foot) and the colour is full from `radius`
 * out, so the ends of the box are all full colour.
 */
export function fieldToColour(dx: number, dy: number, radius: number): HueSat {
  const clockwiseFromTop = (Math.atan2(dx, -dy) * 180) / Math.PI;
  return {
    h: Math.round((240 - clockwiseFromTop + 720) % 360),
    s: Math.round(Math.min(1, Math.hypot(dx, dy) / radius) * 100),
  };
}
export function colourToField({ h, s }: HueSat, radius: number): { dx: number; dy: number } {
  const a = ((240 - h) * Math.PI) / 180;
  const r = (Math.min(100, s) / 100) * radius;
  return { dx: Math.sin(a) * r, dy: -Math.cos(a) * r };
}
