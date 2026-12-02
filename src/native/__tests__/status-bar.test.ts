// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { claimStatusBarPage, paintAtTop, statusBarPaint, watchStatusBar } from '../status-bar';

/**
 * Both apps draw under a transparent status bar, and its glyphs have to
 * contrast with what is painted there. Only the dashboard used to say what
 * that was, so Settings (white, full-screen) kept the wallpaper's white
 * glyphs, and so did the sign-in page after a sign-out.
 */

type TestWindow = Window & {
  HomecastAndroid?: { setStatusBarDarkIcons?: (dark: boolean) => void };
  homecastNativeHeaderAvailable?: boolean;
  __homecastNativeHeader?: unknown;
  webkit?: { messageHandlers?: { homecast?: { postMessage: (m: unknown) => void } } };
};
const w = () => window as TestWindow;

const frame = () => new Promise((resolve) => setTimeout(resolve, 40));

function cover(height: number, background: string) {
  const el = document.createElement('div');
  el.setAttribute('role', 'dialog');
  el.setAttribute('data-state', 'open');
  el.style.backgroundColor = background;
  Object.defineProperty(el, 'offsetHeight', { value: height });
  document.body.appendChild(el);
  return el;
}

function installAndroid(): boolean[] {
  const calls: boolean[] = [];
  w().HomecastAndroid = { setStatusBarDarkIcons: (dark) => calls.push(dark) };
  return calls;
}

function installIos(): Record<string, unknown>[] {
  const sent: Record<string, unknown>[] = [];
  w().homecastNativeHeaderAvailable = true;
  w().webkit = { messageHandlers: { homecast: { postMessage: (m) => sent.push(m as Record<string, unknown>) } } };
  return sent;
}

let stops: Array<() => void> = [];

beforeEach(() => {
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  document.body.innerHTML = '';
  document.body.style.backgroundColor = '';
  delete w().HomecastAndroid;
  delete w().homecastNativeHeaderAvailable;
  delete w().__homecastNativeHeader;
  delete w().webkit;
});

afterEach(() => {
  for (const stop of stops) stop();
  stops = [];
  document.body.innerHTML = '';
});

describe('what the status bar is over', () => {
  it('reads the page straight off where nothing else says', () => {
    document.body.style.backgroundColor = 'rgb(255, 255, 255)';
    expect(paintAtTop()).toBe('light');
    document.body.style.backgroundColor = 'rgb(0, 0, 0)';
    expect(statusBarPaint()).toBe('dark');
  });

  it('takes the dashboard at its word, since its wallpaper has no colour to read', () => {
    document.body.style.backgroundColor = 'rgb(255, 255, 255)';
    const release = claimStatusBarPage(true);
    expect(statusBarPaint()).toBe('dark');
    release();
    expect(statusBarPaint()).toBe('light');
  });

  it('is the full-screen sheet over the page, whatever the wallpaper', () => {
    stops.push(claimStatusBarPage(true));
    cover(800, 'rgb(255, 255, 255)');
    expect(statusBarPaint()).toBe('light');
  });

  it('is the scrim under a centred dialog, whatever the page', () => {
    document.body.style.backgroundColor = 'rgb(255, 255, 255)';
    cover(680, 'rgb(255, 255, 255)');
    expect(statusBarPaint()).toBe('dark');
  });
});

describe('the Android app', () => {
  it('sets the icons now, flips them as a sheet opens and closes, and says each answer once', async () => {
    const calls = installAndroid();
    stops.push(claimStatusBarPage(true));
    stops.push(watchStatusBar());
    expect(calls).toEqual([false]);

    const settings = cover(800, 'rgb(255, 255, 255)');
    await frame();
    expect(calls).toEqual([false, true]);

    // Something changes inside the sheet: the answer has not, so no call.
    settings.appendChild(document.createElement('p'));
    await frame();
    expect(calls).toEqual([false, true]);

    settings.setAttribute('data-state', 'closed');
    await frame();
    expect(calls).toEqual([false, true, false]);
  });

  it('turns to the next page once the dashboard goes — the sign-in page after a sign-out', async () => {
    const calls = installAndroid();
    document.body.style.backgroundColor = 'rgb(255, 255, 255)';
    const release = claimStatusBarPage(true);
    stops.push(watchStatusBar());
    expect(calls).toEqual([false]);
    release();
    await Promise.resolve();
    expect(calls).toEqual([false, true]);
  });

  it('hears only the new answer when the wallpaper changes', async () => {
    const calls = installAndroid();
    document.body.style.backgroundColor = 'rgb(255, 255, 255)';
    const release = claimStatusBarPage(true);
    stops.push(watchStatusBar());
    // An effect re-running: release and claim in the same commit.
    release();
    stops.push(claimStatusBarPage(false));
    await Promise.resolve();
    expect(calls).toEqual([false, true]);
  });
});

describe('the iOS app', () => {
  it('tells the shell what a screen without a header paints, in both of the values builds read', async () => {
    const sent = installIos();
    document.body.style.backgroundColor = 'rgb(255, 255, 255)';
    stops.push(watchStatusBar());
    expect(sent).toEqual([{ action: 'header.setState', appearance: 'light', coverAppearance: 'light' }]);
  });

  it('leaves the status bar to a header that has installed the bridge, and picks it up again after', async () => {
    const sent = installIos();
    document.body.style.backgroundColor = 'rgb(255, 255, 255)';
    w().__homecastNativeHeader = {};
    stops.push(watchStatusBar());
    cover(800, 'rgb(0, 0, 0)');
    await frame();
    expect(sent).toEqual([]);

    delete w().__homecastNativeHeader;
    document.body.innerHTML = '';
    await frame();
    expect(sent).toEqual([{ action: 'header.setState', appearance: 'light', coverAppearance: 'light' }]);
  });
});

it('does nothing outside the apps', () => {
  const stop = watchStatusBar();
  cover(800, 'rgb(255, 255, 255)');
  expect(() => stop()).not.toThrow();
});
