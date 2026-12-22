import { describe, expect, it } from 'vitest';
import { APP_THEMES, DEFAULT_APP_THEME, isTallAppleTile, normalizeAppTheme, themeWallpaper } from '../app-theme';
import { PRESET_GRADIENTS, getGradientLuminance, isDarkLuminance } from '../colorUtils';
import { DEVICE_SETTING_KEYS } from '../graphql/types';

describe('app theme', () => {
  it('reads a stored theme, and falls back for anything it does not know', () => {
    for (const theme of APP_THEMES) expect(normalizeAppTheme(theme)).toBe(theme);
    for (const junk of [undefined, null, '', 'dark', 3]) expect(normalizeAppTheme(junk)).toBe(DEFAULT_APP_THEME);
  });

  it('is saved per device', () => {
    expect(DEVICE_SETTING_KEYS).toContain('theme');
  });

  it('brings a wallpaper that exists and takes white ink', () => {
    expect(themeWallpaper('homecast')).toBeNull();
    const gradient = PRESET_GRADIENTS[themeWallpaper('apple-home')!];
    expect(gradient).toBeTruthy();
    expect(isDarkLuminance(getGradientLuminance(gradient))).toBe(true);
  });

  it('draws climate and the alarm two rows tall, and nothing else', () => {
    expect(['thermostat', 'heater_cooler', 'security_system'].every(isTallAppleTile)).toBe(true);
    expect(['lightbulb', 'lock', undefined, null].some(isTallAppleTile)).toBe(false);
  });
});
