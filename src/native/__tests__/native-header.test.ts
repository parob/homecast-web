// @vitest-environment jsdom
/**
 * The native top chrome's handshake with the page (parob/homecast-cloud#120).
 *
 * Two things are worth pinning here, and neither is the happy path.
 *
 * **Feature detection.** The iOS app loads its UI from `homecast.cloud` at
 * runtime, so an installed build is routinely older than the page it renders.
 * Every predicate must answer `false` on a build that predates the native bar
 * rather than throwing into a bridge that isn't there — that is the repo's
 * standing rule for new bridge methods, and it is the one this module could
 * break silently.
 *
 * **Exactly one header on screen.** The native bar and the web row draw the
 * same four controls. `isNativeHeaderEnabled()` is the single predicate that
 * decides which, so the `available && enabled` conjunction is asserted from
 * both sides: an older build that somehow carries a stale `enabled` flag must
 * still render the web row, or a user on that build gets no header at all.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';

import {
  isNativeHeaderAvailable,
  isNativeHeaderEnabled,
  nativeHeaderDrawsAgent,
  publishHeaderState,
  installNativeHeaderBridge,
  findHeaderTarget,
  activateHeaderControl,
  statusDotHex,
  nativeHeaderInsets,
  watchNativeHeaderCover,
  setNativeHeaderAside,
  coverAppearance,
  __resetNativeHeaderAppearance,
  isLightPaint,
  NATIVE_HEADER_COVER_ATTR,
  publishRefreshDone,
  nativeHeaderRowCenter,
  nativeHeaderToastTop,
  NATIVE_HEADER_TOAST_GAP,
  nativeHeaderContentInset,
  isNativePageHeading,
  NATIVE_HEADER_EVENT,
  NATIVE_HEADER_TARGET_ATTR,
  type NativeHeaderControl,
} from '@/native/native-header';

interface TestWindow {
  homecastNativeHeaderAvailable?: boolean;
  homecastNativeHeaderEnabled?: boolean;
  homecastNativeHeaderAgent?: boolean;
  __homecastNativeHeader?: {
    tap: (c: string) => void;
    setEnabled: (e: boolean, bar?: number, status?: number, base?: number, eyebrow?: number) => void;
    selectHome?: (id: string) => void;
    refresh?: (kind: string) => void;
  };
  homecastNativeHeaderInsets?: { bar: number; status: number; base?: number; eyebrow?: number };
  webkit?: { messageHandlers?: { homecast?: { postMessage: (m: unknown) => void } } };
}

const w = () => window as unknown as TestWindow;

/** Stand in for the iOS build: both globals, and a handler that records. */
function installNativeBuild(): unknown[] {
  const sent: unknown[] = [];
  w().homecastNativeHeaderAvailable = true;
  w().webkit = { messageHandlers: { homecast: { postMessage: (m) => sent.push(m) } } };
  return sent;
}

beforeEach(() => {
  delete w().homecastNativeHeaderAvailable;
  delete w().homecastNativeHeaderEnabled;
  delete w().homecastNativeHeaderAgent;
  delete w().__homecastNativeHeader;
  delete w().homecastNativeHeaderInsets;
  delete w().webkit;
  document.body.innerHTML = '';
  __resetNativeHeaderAppearance();
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('an older build, which is the common case', () => {
  it('reports the bar unavailable when neither global is set', () => {
    expect(isNativeHeaderAvailable()).toBe(false);
    expect(isNativeHeaderEnabled()).toBe(false);
  });

  it('does not throw when asked to publish with no bridge at all', () => {
    // A browser tab: no `webkit`, no handler. This is most of the traffic.
    expect(() => publishHeaderState({ title: 'Home' })).not.toThrow();
    expect(publishHeaderState({ title: 'Home' })).toBe(false);
  });

  it('swallows a postMessage that throws rather than taking the header down', () => {
    w().homecastNativeHeaderAvailable = true;
    w().webkit = {
      messageHandlers: {
        homecast: {
          postMessage: () => {
            throw new Error('no such handler');
          },
        },
      },
    };
    expect(() => publishHeaderState({ title: 'Home' })).not.toThrow();
    expect(publishHeaderState({ title: 'Home' })).toBe(false);
  });
});

describe('which header is on screen', () => {
  it('needs BOTH available and enabled — a stale enabled flag alone is not enough', () => {
    w().homecastNativeHeaderEnabled = true;
    // `available` never set: an older build. The web row must still draw, or
    // this user has no header at all.
    expect(isNativeHeaderEnabled()).toBe(false);
  });

  it('is the web row while the preview is off on a capable build', () => {
    installNativeBuild();
    expect(isNativeHeaderAvailable()).toBe(true);
    expect(isNativeHeaderEnabled()).toBe(false);
  });

  it('is the native bar once native says so', () => {
    installNativeBuild();
    installNativeHeaderBridge({ onTap: () => {} });
    w().__homecastNativeHeader!.setEnabled(true);
    expect(isNativeHeaderEnabled()).toBe(true);
  });

  it('hands the web row back when native turns the preview off', () => {
    installNativeBuild();
    const seen: boolean[] = [];
    installNativeHeaderBridge({ onTap: () => {}, onEnabledChange: (e) => seen.push(e) });

    w().__homecastNativeHeader!.setEnabled(true);
    w().__homecastNativeHeader!.setEnabled(false);

    // Without a reload — which is what makes it usable as a preview.
    expect(seen).toEqual([true, false]);
    expect(isNativeHeaderEnabled()).toBe(false);
  });
});

describe('what the page publishes down', () => {
  it('sends ONLY the keys the caller set, so two publishers do not erase each other', () => {
    const sent = installNativeBuild();
    // `AppHeader` owns the title; `StatusBadge` owns the dot. Native merges, so
    // a title publish carrying `statusColor: undefined` would blank the dot on
    // every render — which during a pod handoff is several times a second.
    publishHeaderState({ title: 'County Hall' });
    expect(sent).toEqual([{ action: 'header.setState', title: 'County Hall' }]);
    expect(Object.keys(sent[0] as object)).not.toContain('statusColor');
  });

  it('sends an explicit null status colour, which means hide rather than unchanged', () => {
    const sent = installNativeBuild();
    publishHeaderState({ statusColor: null });
    expect(sent).toEqual([{ action: 'header.setState', statusColor: null }]);
  });

  it('carries the status colour and per-control visibility through', () => {
    const sent = installNativeBuild();
    publishHeaderState({ title: 'Kitchen', statusColor: '#22c55e', showOverflow: false });
    expect(sent[0]).toEqual({
      action: 'header.setState',
      title: 'Kitchen',
      statusColor: '#22c55e',
      showOverflow: false,
    });
  });

  it('publishes while the preview is still off, so the bar is never blank when it appears', () => {
    const sent = installNativeBuild();
    expect(isNativeHeaderEnabled()).toBe(false);
    expect(publishHeaderState({ title: 'Home' })).toBe(true);
    expect(sent).toHaveLength(1);
  });

  it('translates the web dot class to a colour UIKit can draw', () => {
    // Matched on the colour name, not the exact class, so the opacity variant
    // the good state actually uses does not fall through to grey.
    expect(statusDotHex('bg-emerald-500/60')).toBe('#10b981');
    expect(statusDotHex('bg-emerald-500')).toBe('#10b981');
    expect(statusDotHex('bg-amber-500')).toBe('#f59e0b');
    expect(statusDotHex('bg-red-500')).toBe('#ef4444');
    // A real state, not an error: connected to nothing in particular.
    expect(statusDotHex('bg-muted-foreground/40')).toBe('#8e8e93');
    expect(statusDotHex(null)).toBeNull();
    expect(statusDotHex(undefined)).toBeNull();
  });
});

describe("Agent's own button in the bar", () => {
  it('is not assumed: a build from before the button keeps Agent in the menu', () => {
    installNativeBuild();
    w().homecastNativeHeaderEnabled = true;
    expect(nativeHeaderDrawsAgent()).toBe(false);
  });

  it('is drawn by a build that says it can, while its bar is on screen', () => {
    installNativeBuild();
    w().homecastNativeHeaderAgent = true;
    // The bar is not up yet, so the web row and its own button still are.
    expect(nativeHeaderDrawsAgent()).toBe(false);
    w().homecastNativeHeaderEnabled = true;
    expect(nativeHeaderDrawsAgent()).toBe(true);
  });

  it('is asked for by the page, and only when the page says', () => {
    const sent = installNativeBuild();
    publishHeaderState({ title: 'Home' });
    publishHeaderState({ showAgent: true });
    expect(sent).toEqual([
      { action: 'header.setState', title: 'Home' },
      { action: 'header.setState', showAgent: true },
    ]);
  });

  it("a tap on it presses the page's own Agent button", () => {
    installNativeBuild();
    const button = document.createElement('button');
    button.setAttribute(NATIVE_HEADER_TARGET_ATTR, 'agent');
    let presses = 0;
    button.addEventListener('click', () => { presses += 1; });
    document.body.appendChild(button);
    installNativeHeaderBridge({ onTap: (control) => { activateHeaderControl(control); } });

    w().__homecastNativeHeader!.tap('agent');

    expect(presses).toBe(1);
  });
});

describe('a native tap reaching the real web control', () => {
  function addControl(control: NativeHeaderControl): { el: HTMLButtonElement; clicks: number[] } {
    const el = document.createElement('button');
    el.setAttribute(NATIVE_HEADER_TARGET_ATTR, control);
    const clicks: number[] = [];
    el.addEventListener('click', () => clicks.push(1));
    document.body.appendChild(el);
    return { el, clicks };
  }

  it('clicks the trigger, so Radix opens exactly as it does for a web tap', () => {
    const menu = addControl('menu');
    expect(activateHeaderControl('menu')).toBe(true);
    expect(menu.clicks).toHaveLength(1);
  });

  it('routes each control to its own target and nothing else', () => {
    const controls: NativeHeaderControl[] = ['menu', 'status', 'search', 'agent', 'overflow'];
    const added = controls.map((c) => ({ control: c, ...addControl(c) }));

    activateHeaderControl('search');

    expect(added.filter((a) => a.clicks.length > 0).map((a) => a.control)).toEqual(['search']);
  });

  it('answers false on a screen that has no such control instead of throwing', () => {
    // A share link or the login page: no ⋮ anywhere. Not a failure.
    expect(findHeaderTarget('overflow')).toBeNull();
    expect(activateHeaderControl('overflow')).toBe(false);
  });

  it('ignores a control name it has never heard of', () => {
    installNativeBuild();
    const seen: string[] = [];
    installNativeHeaderBridge({ onTap: (c) => seen.push(c) });

    // A newer build talking to this page. Throwing here would surface inside an
    // `evaluateJavaScript` whose result nothing reads.
    expect(() => w().__homecastNativeHeader!.tap('teleport')).not.toThrow();
    w().__homecastNativeHeader!.tap('status');

    expect(seen).toEqual(['status']);
  });

  it('hides the native controls when leaving a page that owns a header', () => {
    const sent = installNativeBuild();
    const teardown = installNativeHeaderBridge({ onTap: () => {} });
    expect(w().__homecastNativeHeader).toBeDefined();
    teardown();
    expect(w().__homecastNativeHeader).toBeUndefined();
    expect(sent.at(-1)).toEqual({ action: 'header.setState', covered: true });

    // Returning from sign-in mounts a fresh header, which can reveal the bar.
    const stopWatching = watchNativeHeaderCover();
    expect(sent.at(-1)).toEqual({ action: 'header.setState', covered: false, dimmed: false });
    stopWatching();
  });
});

describe('the Home-app-shaped bar (large title, title menu, native ⋯)', () => {
  it('publishes homes, the current home, the menu and the appearance', () => {
    const sent = installNativeBuild();
    publishHeaderState({
      homes: [{ id: 'h1', name: 'George Street' }],
      currentHomeId: 'h1',
      menu: [{ id: 'home', title: 'George Street', items: [{ id: 'home:share', label: 'Share', symbol: 'square.and.arrow.up' }] }],
      appearance: 'dark',
    });
    expect(sent).toHaveLength(1);
    const message = sent[0] as Record<string, unknown>;
    expect(message.action).toBe('header.setState');
    expect(message.homes).toEqual([{ id: 'h1', name: 'George Street' }]);
    expect(message.currentHomeId).toBe('h1');
    expect(message.appearance).toBe('dark');
    expect(message.menu).toHaveLength(1);
    // Absent keys stay absent — the native side merges.
    expect('title' in message).toBe(false);
  });

  it('routes a native home pick and a native menu pick to the page', () => {
    installNativeBuild();
    const homes: string[] = [];
    const actions: string[] = [];
    installNativeHeaderBridge({
      onTap: () => {},
      onSelectHome: (id) => homes.push(id),
      onMenuAction: (id) => actions.push(id),
    });
    w().__homecastNativeHeader!.selectHome!('h2');
    (w().__homecastNativeHeader as unknown as { menuAction: (id: string) => void }).menuAction('home:share');
    expect(homes).toEqual(['h2']);
    expect(actions).toEqual(['home:share']);
  });

  it('remembers the insets the shell reports and announces the change', () => {
    installNativeBuild();
    installNativeHeaderBridge({ onTap: () => {} });
    const seen: boolean[] = [];
    window.addEventListener(NATIVE_HEADER_EVENT, ((e: CustomEvent) => seen.push(e.detail.enabled)) as EventListener);
    w().__homecastNativeHeader!.setEnabled(true, 168, 62);
    expect(nativeHeaderInsets()).toEqual({ bar: 168, status: 62 });
    expect(seen).toEqual([true]);
    // Off again: the flag flips, the last insets are kept for the next on.
    w().__homecastNativeHeader!.setEnabled(false);
    expect(isNativeHeaderEnabled()).toBe(false);
    expect(nativeHeaderInsets()).toEqual({ bar: 168, status: 62 });
  });

  it('pads for the eyebrow itself when the shell reports the base band, and falls back to the whole bar when it does not', () => {
    installNativeBuild();
    installNativeHeaderBridge({ onTap: () => {} });
    // A newer shell, on a room page: the whole band is 186 (base 168 + an
    // 18pt eyebrow). The page pads by the base plus the line only while IT
    // is on a page — so a pop to the home repads in the same render.
    w().__homecastNativeHeader!.setEnabled(true, 186, 62, 168, 18);
    expect(nativeHeaderContentInset(true)).toBe(186);
    expect(nativeHeaderContentInset(false)).toBe(168);
    // The row's centre line comes from the base, so it does not move by 18
    // between the home and a room.
    expect(nativeHeaderRowCenter()).toBe(62 + (168 - 52 - 62) / 2);
    // An older shell says only what it measured, eyebrow included or not.
    w().__homecastNativeHeader!.setEnabled(true, 186, 62);
    expect(nativeHeaderContentInset(false)).toBe(186);
    expect(isNativePageHeading('Front Door', 'George Street')).toBe(true);
    expect(isNativePageHeading('George Street', 'George Street')).toBe(false);
    expect(isNativePageHeading('  ', 'George Street')).toBe(false);
  });

  it('tells the shell the page is ready once the bridge is installed', () => {
    const sent = installNativeBuild();
    installNativeHeaderBridge({ onTap: () => {} });
    expect(sent).toContainEqual({ action: 'header.ready' });
  });
});

describe('the native pull-to-refresh', () => {
  it('routes a refresh to the page and lets the page report done', () => {
    const sent = installNativeBuild();
    const kinds: string[] = [];
    installNativeHeaderBridge({ onTap: () => {}, onRefresh: (kind) => kinds.push(kind) });
    w().__homecastNativeHeader!.refresh!('soft');
    w().__homecastNativeHeader!.refresh!('hard');
    w().__homecastNativeHeader!.refresh!('sideways');
    expect(kinds).toEqual(['soft', 'hard', 'soft']);
    expect(publishRefreshDone()).toBe(true);
    expect(sent.at(-1)).toEqual({ action: 'header.refreshDone' });
  });
});

describe("where the bar's controls sit", () => {
  it('derives the bar row centre from the reported insets', () => {
    installNativeBuild();
    w().homecastNativeHeaderInsets = { bar: 165, status: 59 };
    // compact bar 59..113, centred at 86
    expect(nativeHeaderRowCenter()).toBe(86);
    // sidebar layout: no band, a standard 54pt row of buttons
    w().homecastNativeHeaderInsets = { bar: 59, status: 59 };
    expect(nativeHeaderRowCenter()).toBe(86);
  });

  /**
   * parob/homecast-cloud#164. The bar is a UINavigationBar outside the web
   * view, so anything the page draws on its line is painted over by it and no
   * `z-index` reaches. A toast therefore clears the bar's WHOLE band — the
   * controls AND the large title, which the bar draws too — rather than
   * sitting on the controls' line the way it does under the web header.
   */
  it('puts a toast below the whole band, never on the controls the bar draws', () => {
    installNativeBuild();
    // A newer shell on a room page: compact bar 59..103, large title band to
    // 155, plus the room's 18pt eyebrow = 173.
    w().homecastNativeHeaderInsets = { bar: 173, status: 59, base: 155, eyebrow: 18 };
    expect(nativeHeaderToastTop(true)).toBe(173 + NATIVE_HEADER_TOAST_GAP);
    // Popping to the home drops the eyebrow, and the toast comes up with it.
    expect(nativeHeaderToastTop(false)).toBe(155 + NATIVE_HEADER_TOAST_GAP);
    // The regression itself: the pill's top used to be the controls' line
    // less half a pill, which put all 40px of it inside the 59..103 row.
    const wasTop = nativeHeaderRowCenter() - 40 / 2;
    expect(wasTop).toBeLessThan(103);
    expect(nativeHeaderToastTop(true)).toBeGreaterThanOrEqual(103);

    // An older shell reports only what it measured, eyebrow included.
    w().homecastNativeHeaderInsets = { bar: 173, status: 59 };
    expect(nativeHeaderToastTop(true)).toBe(173 + NATIVE_HEADER_TOAST_GAP);
    expect(nativeHeaderToastTop(false)).toBe(173 + NATIVE_HEADER_TOAST_GAP);

    // Sidebar layout: no band to clear, just the floating buttons' own row.
    w().homecastNativeHeaderInsets = { bar: 59, status: 59 };
    expect(nativeHeaderToastTop(true)).toBe(59 + 54 + NATIVE_HEADER_TOAST_GAP);
  });
});

describe('stepping aside for web overlays', () => {
  it('reports covered while a Radix dialog or sheet is open, and once per change', async () => {
    const sent = installNativeBuild();
    const stop = watchNativeHeaderCover(document.body);
    // The initial check publishes the resting state exactly once (with the
    // dim flag, which rests alongside it).
    expect(sent.filter((m) => (m as { covered?: boolean }).covered !== undefined)).toEqual([
      { action: 'header.setState', covered: false, dimmed: false },
    ]);

    const sheet = document.createElement('div');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('data-state', 'open');
    document.body.appendChild(sheet);
    await Promise.resolve(); // MutationObserver delivers as a microtask
    expect(sent.at(-1)).toEqual({ action: 'header.setState', covered: true, coverAppearance: 'dark' });

    sheet.setAttribute('data-state', 'closed');
    await Promise.resolve();
    expect(sent.at(-1)).toEqual({ action: 'header.setState', covered: false });

    stop();
  });

  it('reports covered while a web bar declares itself one — Edit Layout\'s toolbar', async () => {
    const sent = installNativeBuild();
    const bar = document.createElement('div');
    bar.setAttribute(NATIVE_HEADER_COVER_ATTR, 'false');
    document.body.appendChild(bar);
    const stop = watchNativeHeaderCover(document.body);
    expect(sent.at(-1)).toEqual({ action: 'header.setState', covered: false, dimmed: false });

    bar.setAttribute(NATIVE_HEADER_COVER_ATTR, 'true');
    await Promise.resolve();
    expect(sent.at(-1)).toEqual({ action: 'header.setState', covered: true, coverAppearance: 'dark' });

    bar.setAttribute(NATIVE_HEADER_COVER_ATTR, 'false');
    await Promise.resolve();
    expect(sent.at(-1)).toEqual({ action: 'header.setState', covered: false });

    stop();
  });

  it('reports dimmed while a widget is expanded, and not covered', async () => {
    const sent = installNativeBuild();
    const stop = watchNativeHeaderCover(document.body);
    const panel = document.createElement('div');
    panel.setAttribute('data-expanded-overlay', 'open');
    document.body.appendChild(panel);
    await Promise.resolve();
    expect(sent.at(-1)).toEqual({ action: 'header.setState', dimmed: true });
    panel.setAttribute('data-expanded-overlay', 'closing');
    await Promise.resolve();
    expect(sent.at(-1)).toEqual({ action: 'header.setState', dimmed: false });
    panel.remove();
    stop();
  });

  // The status bar keeps drawing over a cover, so the shell needs to know
  // what it is over: the scrim (black) unless a cover reaches the top.
  function cover(height: number, background: string) {
    const el = document.createElement('div');
    el.setAttribute('role', 'dialog');
    el.setAttribute('data-state', 'open');
    el.style.backgroundColor = background;
    Object.defineProperty(el, 'offsetHeight', { value: height });
    document.body.appendChild(el);
    return el;
  }

  it('a centred dialog leaves the status bar over the scrim — dark', () => {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    cover(680, 'rgb(255, 255, 255)'); // 85dvh: the Automations list
    expect(coverAppearance(document.body)).toBe('dark');
  });

  it('a full-screen light cover puts the status bar over white — light', () => {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    cover(800, 'rgb(255, 255, 255)'); // the automation editor
    expect(coverAppearance(document.body)).toBe('light');
  });

  it('a full-height dark material stays dark, and the topmost tall cover wins', () => {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    cover(800, 'rgb(255, 255, 255)');
    cover(800, 'rgba(0, 0, 0, 0.4)'); // material-regular-dark, opened over it
    expect(coverAppearance(document.body)).toBe('dark');
  });

  it('publishes the paint with covered, and again when a taller cover opens', async () => {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    const sent = installNativeBuild();
    const stop = watchNativeHeaderCover(document.body);
    cover(680, 'rgb(255, 255, 255)');
    await Promise.resolve();
    expect(sent.at(-1)).toEqual({ action: 'header.setState', covered: true, coverAppearance: 'dark' });
    cover(800, 'rgb(255, 255, 255)');
    await Promise.resolve();
    expect(sent.at(-1)).toEqual({ action: 'header.setState', coverAppearance: 'light' });
    stop();
  });

  // Build 79 reads only `appearance`, so it has to carry the cover's paint
  // too, and hand the page's own back after — Settings on a phone is white
  // and full-screen, and over a dark wallpaper the clock was white on white.
  it("carries a full-screen cover's paint in appearance, and hands the page's back when it closes", async () => {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    const sent = installNativeBuild();
    publishHeaderState({ appearance: 'dark' });
    const stop = watchNativeHeaderCover(document.body);
    const settings = cover(800, 'rgb(255, 255, 255)');
    await Promise.resolve();
    expect(sent.at(-1)).toEqual({ action: 'header.setState', appearance: 'light', covered: true, coverAppearance: 'light' });

    // The page re-renders under the sheet: its word is kept, the sheet's sent.
    publishHeaderState({ title: 'Home', appearance: 'dark' });
    expect(sent.at(-1)).toEqual({ action: 'header.setState', title: 'Home', appearance: 'light' });

    settings.setAttribute('data-state', 'closed');
    await Promise.resolve();
    expect(sent.at(-1)).toEqual({ action: 'header.setState', appearance: 'dark', covered: false });
    stop();
  });

  it('leaves appearance alone under a cover until the page has said what to hand back', async () => {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    const sent = installNativeBuild();
    const stop = watchNativeHeaderCover(document.body);
    const sheet = cover(800, 'rgb(255, 255, 255)');
    await Promise.resolve();
    expect(sent.at(-1)).toEqual({ action: 'header.setState', covered: true, coverAppearance: 'light' });
    sheet.setAttribute('data-state', 'closed');
    await Promise.resolve();
    expect(sent.at(-1)).toEqual({ action: 'header.setState', covered: false });
    stop();
  });

  it('reads a translucent material as what it paints over black', () => {
    expect(isLightPaint('rgb(255, 255, 255)')).toBe(true);
    expect(isLightPaint('rgba(255, 255, 255, 0.7)')).toBe(true);  // material-regular
    expect(isLightPaint('rgba(0, 0, 0, 0.4)')).toBe(false);       // material-regular-dark
    expect(isLightPaint('rgb(255 255 255 / 0.3)')).toBe(false);   // too thin to lighten the scrim
    expect(isLightPaint('rgba(0, 0, 0, 0)')).toBe(false);
    expect(isLightPaint('transparent')).toBe(false);
  });

  it('does nothing at all on a build without the bar', () => {
    const stop = watchNativeHeaderCover(document.body);
    const sheet = document.createElement('div');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('data-state', 'open');
    document.body.appendChild(sheet);
    expect(() => stop()).not.toThrow();
  });
});

describe('standing aside for a page that draws its own header', () => {
  const sent: Array<Record<string, unknown>> = [];
  const w = window as unknown as TestWindow;
  beforeEach(() => {
    sent.length = 0;
    __resetNativeHeaderAppearance();
    w.homecastNativeHeaderAvailable = true;
    w.homecastNativeHeaderEnabled = true;
    w.webkit = { messageHandlers: { homecast: { postMessage: (m) => { sent.push(m as Record<string, unknown>); } } } };
  });
  afterEach(() => { setNativeHeaderAside(false); delete w.webkit; delete w.homecastNativeHeaderAvailable; delete w.homecastNativeHeaderEnabled; document.body.innerHTML = ''; });

  it('hands the header to the page, says so, and takes it back', () => {
    let told = 0;
    const listen = () => { told += 1; };
    window.addEventListener(NATIVE_HEADER_EVENT, listen);
    publishHeaderState({ appearance: 'dark' });
    setNativeHeaderAside(true);
    expect(isNativeHeaderEnabled()).toBe(false);
    expect(sent.at(-1)).toMatchObject({ covered: true, coverAppearance: 'dark' });
    setNativeHeaderAside(false);
    expect(isNativeHeaderEnabled()).toBe(true);
    expect(sent.at(-1)).toMatchObject({ covered: false });
    expect(told).toBe(2);
    window.removeEventListener(NATIVE_HEADER_EVENT, listen);
  });

  it('keeps the bar covered when a dialog closes, and the status bar the page’s', () => {
    setNativeHeaderAside(true);
    publishHeaderState({ covered: false, appearance: 'light' });
    expect(sent.at(-1)).toMatchObject({ covered: true, coverAppearance: 'light' });
  });
});
