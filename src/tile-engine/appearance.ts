/** Saved independently of the tile's program, readings and identity. */
export type ChartLayout = 'area' | 'bars' | 'dial' | 'original';
export type TileAppearance = {
  theme?: keyof typeof TILE_THEMES;
  background?: 'art' | 'gradient' | 'solid';
  artwork?: 'hills' | 'sunrise' | 'dots' | 'contours';
  automaticTones?: boolean;
  /** The separate dashboard caption under a program's drawing. */
  caption?: 'auto' | 'show' | 'hide';
  start?: string;
  end?: string;
  ink?: string;
  accent?: string;
  chart?: ChartLayout;
  detail?: 'all' | 'range' | 'simple';
  target?: [number, number];
  weight?: 400 | 600 | 700;
};

export const TILE_THEMES = {
  ember: { name: 'Ember', start: '#706d69', end: '#514e50', ink: '#ffffff', accent: '#ffc584', chart: 'area' },
  daybreak: { name: 'Daybreak', start: '#ffe8bc', end: '#ff997d', ink: '#542336', accent: '#a22d52', chart: 'area' },
  blue: { name: 'Blue hour', start: '#332fa1', end: '#07558f', ink: '#f3fbff', accent: '#82f5ec', chart: 'bars' },
  garden: { name: 'Garden', start: '#f9f5dc', end: '#b1dbb5', ink: '#143d32', accent: '#19684e', chart: 'dial' },
  iris: { name: 'Iris', start: '#f7e4ff', end: '#babaff', ink: '#301754', accent: '#692b9e', chart: 'area' },
  lagoon: { name: 'Lagoon', start: '#124d64', end: '#05645e', ink: '#f1fffb', accent: '#a3f8c6', chart: 'bars' },
  classic: { name: 'Classic', start: '#10151c', end: '#10151c', ink: '#ffffff', accent: '#6aa8ff', chart: 'original' },
} as const;

export type ThemeId = keyof typeof TILE_THEMES;

/** Save on creation only. Tiles without a saved style keep their original colours. */
export const NEW_TILE_APPEARANCE = { theme: 'ember' } as const satisfies TileAppearance;

/** Original fallback for saved tiles and imported programs. */
export function defaultTheme(preset?: string): ThemeId {
  switch (preset) {
    case 'clock': case 'rooms-compared': return 'blue';
    case 'room-now': case 'doors-and-locks': case 'batteries': return 'garden';
    case 'note': case 'room-temperatures': return 'iris';
    case 'what-needs-me': case 'warmest-rooms': return 'lagoon';
    default: return 'daybreak';
  }
}

const colour = (value: unknown, fallback: string) => typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value) ? value : fallback;
const blend = (a: string, b: string, share: number) => '#' + [1, 3, 5].map(i => {
  const channel = (s: string) => parseInt(s.slice(i, i + 2), 16);
  return Math.round(channel(a) * (1 - share) + channel(b) * share).toString(16).padStart(2, '0');
}).join('');

/** Normalise imported JSON as well as editor choices before generating CSS or SVG. */
export function tilePalette(style?: TileAppearance, fallback: ThemeId = 'daybreak') {
  const theme = typeof style?.theme === 'string' && Object.prototype.hasOwnProperty.call(TILE_THEMES, style.theme) ? style.theme : fallback;
  const base = TILE_THEMES[theme];
  const start = colour(style?.start, base.start), end = colour(style?.end, base.end);
  const ink = colour(style?.ink, base.ink), accent = colour(style?.accent, base.accent);
  const background: TileAppearance['background'] = style?.background === 'solid' || style?.background === 'gradient' ? style.background : 'art';
  const art = style?.artwork;
  const artwork: TileAppearance['artwork'] = art === 'hills' || art === 'dots' || art === 'contours' || art === 'sunrise' ? art
    : theme === 'ember' ? 'hills' : theme === 'blue' || theme === 'lagoon' ? 'dots' : theme === 'garden' || theme === 'iris' ? 'contours' : 'sunrise';
  const chart = style?.chart && ['area', 'bars', 'dial', 'original'].includes(style.chart) ? style.chart : base.chart;
  const detail: TileAppearance['detail'] = style?.detail === 'simple' || style?.detail === 'range' ? style.detail : 'all';
  const target = style?.target;
  const classic = theme === 'classic' && !style?.artwork && !style?.start && !style?.end && !style?.ink && !style?.accent;
  return {
    theme, start, end: background === 'solid' ? start : end, ink, accent, background, chart, classic,
    muted: blend(ink, start, .18), track: blend(ink, start, .82),
    detail, artwork, automaticTones: style?.automaticTones !== false,
    target: Array.isArray(target) && target.length === 2 && target.every(Number.isFinite) && target[0] < target[1] ? target : undefined,
    weight: style?.weight === 400 || style?.weight === 600 || style?.weight === 700 ? style.weight : theme === 'ember' ? 600 : 700,
  };
}
export type TilePalette = ReturnType<typeof tilePalette>;

/** The same paths in a 960 × 540 frame for the canvas and the program renderer. */
export function tileArtwork(p: TilePalette) {
  if (p.background !== 'art' || p.classic) return [];
  const layer = (d: string, color: string, opacity: number, stroke = 0) => ({ d, color, opacity, stroke });
  switch (p.artwork) {
    case 'hills':
      return [
        layer('M665 262a76 76 0 1 0 152 0a76 76 0 1 0 -152 0', p.accent, .11),
        layer('M0 312Q89 222 190 250T438 302T664 290T960 220V540H0Z', p.accent, .09),
        layer('M0 390Q182 225 328 322T523 341T709 300T960 264V540H0Z', '#ae555b', .17),
      ];
    case 'dots':
      return [layer(Array.from({ length: 15 }, (_, row) =>
        Array.from({ length: 27 }, (_, col) => 'M' + (12 + col * 36) + ' ' + (14 + row * 36) + 'v.1').join('')).join(''), p.accent, .19, 2.6)];
    case 'contours':
      return Array.from({ length: 9 }, (_, i) => layer(
        'M-20 ' + (140 + 26*i) + ' C180 ' + (100 + 23*i) + ' 70 ' + (530 + 20*i) + ' 410 ' + (461 + 17*i) +
        ' S780 ' + (45 + 28*i) + ' 990 ' + (40 + 27*i), p.accent, .105, 1.7));
    default:
      return [
        layer('M635 144a122 122 0 1 0 244 0a122 122 0 1 0 -244 0', '#fff6cf', .38),
        layer('M607 144a150 150 0 1 0 300 0a150 150 0 1 0 -300 0', '#fff6cf', .5, 1.5),
        layer('M0 369Q155 254 422 395T960 260V540H0Z', p.accent, .10),
        layer('M0 325C240 371 320 556 608 452S885 378 960 423V540H0Z', p.accent, .16),
        layer('M0 476C320 376 433 600 748 480Q870 428 960 461V540H0Z', p.accent, .38),
      ];
  }
}
