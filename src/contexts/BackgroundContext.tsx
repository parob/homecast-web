import { createContext, useContext } from 'react';
import type { WallpaperImageHolder } from '@/lib/wallpaper-image';

interface BackgroundContextType {
  /** Known solid surface under controls inside a dark panel. */
  panelRgb?: readonly [number, number, number];
  /** Decoded wallpaper for sampling the area behind an individual tile. */
  wallpaperImage?: HTMLImageElement | null;
  /** The same, for a page that lives through many wallpapers. See lib/wallpaper-image. */
  wallpaperHolder?: WallpaperImageHolder;
  wallpaperBrightness?: number;
  /** Whether there's an active background image/gradient */
  hasBackground: boolean;
  /** Whether the background is dark (requires light text) */
  isDarkBackground: boolean;
  /**
   * The wallpaper's luminance, 0-1, after its brightness adjustment — or null
   * when there is nothing to measure (no wallpaper) or nothing measured yet
   * (an image still decoding).
   *
   * `isDarkBackground` is this number past a threshold, which is all a widget
   * needed while its fill was one of two fixed colours. A proportional fill has
   * to be composited over the wallpaper to know whether it takes white or black
   * ink, and that needs the number itself. Consumers must handle null —
   * `lib/widget-tint.ts` falls back to the dark flag.
   */
  effectiveLuminance: number | null;
}

export const BackgroundContext = createContext<BackgroundContextType>({
  hasBackground: false,
  isDarkBackground: false,
  effectiveLuminance: null,
});

export const useBackgroundContext = () => useContext(BackgroundContext);
