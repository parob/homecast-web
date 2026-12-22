import { useEffect, useState } from 'react';

/**
 * The decoded wallpaper on screen, held outside React state.
 *
 * It used to be the dashboard's own state. Every render of the dashboard then
 * closed over that render's image element, and memoised callbacks keep older
 * renders alive through each other, so each change of wallpaper left an image,
 * its layer and its listeners in memory for good: 2–3 DOM nodes and a
 * listener or two for every switch between homes. A holder keeps only the
 * current one, whoever is still pointing at the holder.
 */
export interface WallpaperImageHolder {
  get: () => HTMLImageElement | null;
  set: (image: HTMLImageElement | null) => void;
  subscribe: (onChange: () => void) => () => void;
}

export function createWallpaperImageHolder(): WallpaperImageHolder {
  let current: HTMLImageElement | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set: (image) => {
      if (image === current) return;
      current = image;
      listeners.forEach((listener) => listener());
    },
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => { listeners.delete(onChange); };
    },
  };
}

/**
 * The holder's current image, for a component that draws from it.
 *
 * Plain state rather than useSyncExternalStore: that one renders ahead of
 * everything else, and the wallpaper's brightness is reported to the dashboard
 * in the same breath. The two have to land in one commit, or a tile spends a
 * frame inked for the wallpaper that just left.
 */
export function useWallpaperImage(holder: WallpaperImageHolder | undefined): HTMLImageElement | null {
  const [image, setImage] = useState<HTMLImageElement | null>(() => holder?.get() ?? null);
  useEffect(() => {
    const update = () => setImage(holder?.get() ?? null);
    update();
    return holder?.subscribe(update);
  }, [holder]);
  return image;
}
