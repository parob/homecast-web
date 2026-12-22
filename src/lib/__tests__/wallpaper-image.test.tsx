// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { useState } from 'react';
import { createWallpaperImageHolder, useWallpaperImage, type WallpaperImageHolder } from '../wallpaper-image';

afterEach(cleanup);

const image = (src: string) => Object.assign(document.createElement('img'), { src });

describe('the wallpaper holder', () => {
  it('keeps only the current image, and tells its listeners once per change', () => {
    const holder = createWallpaperImageHolder();
    const heard = vi.fn();
    const stop = holder.subscribe(heard);
    const first = image('/a.webp');
    holder.set(first);
    holder.set(first);
    expect(heard).toHaveBeenCalledTimes(1);
    holder.set(null);
    expect(holder.get()).toBeNull();
    stop();
    holder.set(first);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('reaches a tile in the same commit as the brightness reported with it', () => {
    const holder = createWallpaperImageHolder();
    const seen: string[] = [];
    let setDark!: (dark: boolean) => void;
    const Tile = ({ from, dark }: { from: WallpaperImageHolder; dark: boolean }) => {
      const current = useWallpaperImage(from);
      seen.push(`${current ? 'image' : 'none'}:${dark ? 'dark' : 'light'}`);
      return null;
    };
    const Page = () => {
      const [dark, set] = useState(false);
      setDark = set;
      return <Tile from={holder} dark={dark} />;
    };
    render(<Page />);
    act(() => { setDark(true); holder.set(image('/b.webp')); });
    expect(seen).not.toContain('none:dark');
    expect(seen).not.toContain('image:light');
    expect(seen.at(-1)).toBe('image:dark');
  });

  it('gives a tile that arrives later the image already on screen', () => {
    const holder = createWallpaperImageHolder();
    const current = image('/c.webp');
    holder.set(current);
    let got: HTMLImageElement | null = null;
    const Tile = () => { got = useWallpaperImage(holder); return null; };
    render(<Tile />);
    expect(got).toBe(current);
  });
});
