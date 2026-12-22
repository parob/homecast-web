/**
 * Which look the app wears.
 *
 * A leaf, like `tab-bar-mode.ts`: the tiles, the settings page and the tests
 * all need the same names. Per device, with the other display settings.
 *
 * A theme is more than colours. Apple Home lays a tile out differently (the
 * icon beside the name, and the icon is the switch), so tiles read the theme
 * from ThemeContext; everything that is only paint and size is in index.css,
 * under `html[data-app-theme]`.
 */
export type AppTheme = 'homecast' | 'apple-home';

export const APP_THEMES: readonly AppTheme[] = ['homecast', 'apple-home'] as const;

export const DEFAULT_APP_THEME: AppTheme = 'homecast';

export const APP_THEME_LABELS: Record<AppTheme, string> = {
  homecast: 'Homecast',
  'apple-home': 'Apple Home',
};

/** A stored value, or the default when it names no theme this build has. */
export function normalizeAppTheme(value: unknown): AppTheme {
  return APP_THEMES.includes(value as AppTheme) ? value as AppTheme : DEFAULT_APP_THEME;
}

/** The wallpaper behind a home that has not chosen one, or null for the app's own choice. */
export function themeWallpaper(theme: AppTheme): string | null {
  return theme === 'apple-home' ? 'gradient-home' : null;
}

/**
 * Apple Home's tile paint, measured from the Home app on macOS 27 at 2x:
 * an off tile is the wallpaper at 70% (a fit over 125 border points gave
 * 0.69-0.72 per channel), an on tile is solid white, and the second line is
 * the ink at about 60%.
 */
export const APPLE_TILE = {
  off: { backgroundColor: 'rgba(0, 0, 0, 0.3)', tone: 'light', foregroundColor: '#ffffff', secondaryColor: 'rgba(255, 255, 255, 0.6)' },
  on: { backgroundColor: '#ffffff', tone: 'dark', foregroundColor: '#000000', secondaryColor: 'rgba(0, 0, 0, 0.5)' },
  /** An opened accessory: the card behind it is the glass, so nothing is painted here. */
  panel: { backgroundColor: 'transparent', tone: 'light', foregroundColor: '#ffffff', secondaryColor: 'rgba(255, 255, 255, 0.6)' },
} as const;

/** Tiles Apple Home draws two rows tall: climate, and the alarm. */
const CLIMATE_SERVICES = new Set(['thermostat', 'heater_cooler', 'climate_balanced']);

export function isTallAppleTile(serviceType: string | null | undefined): boolean {
  return isAppleClimate(serviceType) || serviceType === 'security_system';
}

/** Shows its temperature large, where the others have an icon. */
export function isAppleClimate(serviceType: string | null | undefined): boolean {
  return !!serviceType && CLIMATE_SERVICES.has(serviceType);
}

/** Glyph colour on a dark (off) tile and on a white (on) one. */
export function appleGlyphColor(serviceType: string | null | undefined, on: boolean): string {
  switch (serviceType) {
    case 'lightbulb':
    case 'outlet':
    case 'switch': return on ? '#f5c518' : '#f8d84a';
    case 'lock':
    case 'door':
    case 'window':
    case 'garage_door':
    case 'doorbell':
    case 'security_system': return on ? '#5cc8bf' : '#87e3e1';
    case 'window_covering':
    case 'thermostat':
    case 'heater_cooler':
    case 'climate_balanced':
    case 'air_purifier':
    case 'humidifier_dehumidifier':
    case 'valve':
    case 'faucet':
    case 'irrigation_system':
    case 'fan': return on ? '#3fb2ee' : '#81d0fa';
    default: return on ? '#f0963f' : '#ffffff';
  }
}

/**
 * The disc behind a lit tile's icon, which is then white. From Apple's own
 * pictures of the app: lights yellow, security teal, climate blue.
 */
export function appleDiscColor(serviceType: string | null | undefined): string {
  switch (serviceType) {
    case 'lightbulb':
    case 'outlet':
    case 'switch': return '#fecb0a';
    case 'lock':
    case 'security_system':
    case 'door':
    case 'window':
    case 'garage_door':
    case 'contact_sensor':
    case 'motion_sensor': return '#0dc5b8';
    case 'window_covering':
    case 'fan':
    case 'air_purifier':
    case 'valve':
    case 'faucet':
    case 'irrigation_system':
    case 'humidifier_dehumidifier': return '#32ade6';
    case 'speaker': return '#8e8e93';
    default: return '#ff9500';
  }
}

/** The same accessory's control when it is opened, which the Home app paints lighter than its disc. */
export function applePanelFill(serviceType: string | null | undefined): string {
  if (serviceType === 'speaker') return '#ffffff';
  switch (appleDiscColor(serviceType)) {
    case '#fecb0a': return '#ffd94a';
    case '#0dc5b8': return '#66d9c6';
    case '#32ade6': return '#6dd0f9';
    default: return '#ff9f2e';
  }
}

/** A running thermostat's temperature: orange while it heats, blue while it cools. */
export const APPLE_HEAT = '#ff9500';
export const APPLE_COOL = '#32ade6';

/** Worked with a mouse. The Apple Home theme is a Mac's there, whatever the window's width. */
export const MOUSE_QUERY = '(pointer: fine)';
/** Narrower than this, the Home app's side menu gives way to its tab bar. */
export const APPLE_MENU_MIN_WIDTH = 540;
