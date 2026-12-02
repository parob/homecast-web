// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { wantsDarkStatusBarIcons, watchAndroidStatusBar } from '../android-status-bar';

/**
 * The Android app draws under a transparent status bar, so its icons have to
 * contrast with what is painted there. They followed the wallpaper alone, and
 * over Settings — white and full-screen on a phone — a dark wallpaper's light
 * icons were white on white.
 */

type TestWindow = Window & { HomecastAndroid?: { setStatusBarDarkIcons?: (dark: boolean) => void } };
const w = () => window as TestWindow;

function cover(height: number, background: string) {
  const el = document.createElement('div');
  el.setAttribute('role', 'dialog');
  el.setAttribute('data-state', 'open');
  el.style.backgroundColor = background;
  Object.defineProperty(el, 'offsetHeight', { value: height });
  document.body.appendChild(el);
  return el;
}

beforeEach(() => {
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  document.body.innerHTML = '';
  delete w().HomecastAndroid;
});

afterEach(() => {
  document.body.innerHTML = '';
  delete w().HomecastAndroid;
});

describe('which icons the status bar wants', () => {
  it('follows the wallpaper while nothing covers it', () => {
    expect(wantsDarkStatusBarIcons(true, document.body)).toBe(false);
    expect(wantsDarkStatusBarIcons(false, document.body)).toBe(true);
  });

  it('is dark over a full-screen light sheet, whatever the wallpaper', () => {
    cover(800, 'rgb(255, 255, 255)');
    expect(wantsDarkStatusBarIcons(true, document.body)).toBe(true);
  });

  it('is light over a centred dialog, which leaves the scrim under the status bar', () => {
    cover(680, 'rgb(255, 255, 255)');
    expect(wantsDarkStatusBarIcons(false, document.body)).toBe(false);
  });
});

describe('keeping the icons right', () => {
  it('sets them now, flips them as a sheet opens and closes, and says each answer once', async () => {
    const calls: boolean[] = [];
    w().HomecastAndroid = { setStatusBarDarkIcons: (dark) => calls.push(dark) };
    const stop = watchAndroidStatusBar(true, document.body);
    expect(calls).toEqual([false]);

    const settings = cover(800, 'rgb(255, 255, 255)');
    await Promise.resolve(); // MutationObserver delivers as a microtask
    expect(calls).toEqual([false, true]);

    // Something changes inside the sheet: the answer has not, so no call.
    settings.appendChild(document.createElement('p'));
    await Promise.resolve();
    expect(calls).toEqual([false, true]);

    settings.setAttribute('data-state', 'closed');
    await Promise.resolve();
    expect(calls).toEqual([false, true, false]);
    stop();
  });

  it('does nothing outside the Android app', () => {
    const stop = watchAndroidStatusBar(true, document.body);
    cover(800, 'rgb(255, 255, 255)');
    expect(() => stop()).not.toThrow();
  });
});
