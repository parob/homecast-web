import { describe, expect, it } from 'vitest';
import { SETTINGS_TONE_COLOURS, toneGradient, type SettingsTone } from '../settings-tones';

describe('settings tones', () => {
  const tones = Object.keys(SETTINGS_TONE_COLOURS) as SettingsTone[];

  it('gives every tone a top and a foot, and no two tones the same pair', () => {
    for (const tone of tones) {
      expect(SETTINGS_TONE_COLOURS[tone]).toHaveLength(2);
      for (const colour of SETTINGS_TONE_COLOURS[tone]) expect(colour).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(new Set(tones.map(tone => SETTINGS_TONE_COLOURS[tone].join())).size).toBe(tones.length);
  });

  it('runs a tile top to foot, and the Agent\'s purple corner to corner', () => {
    expect(toneGradient('orange')).toBe('linear-gradient(180deg, #ffb84d, #ff9500)');
    expect(toneGradient('purple')).toBe('linear-gradient(135deg, #8f7dff, #c24cf0)');
  });
});
