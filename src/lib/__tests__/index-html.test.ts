/**
 * What index.html decides before the app runs: whether the page may be pinched,
 * and whether Google Analytics is loaded. The scripts are run as they are
 * written, in the order the browser would run them.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const html = readFileSync(path.resolve(__dirname, '../../../index.html'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => ({
  code: match[1], inHead: match.index! < html.indexOf('</head>'),
}));
const viewportScript = scripts.find(({ code }) => code.includes('__HOMECAST_IN_APP__ ='))!;
const consentScript = scripts.find(({ code }) => code.includes("'consent', 'default'"))!;
const analyticsScript = scripts.find(({ code }) => code.includes('googletagmanager.com'))!;

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/140 Mobile';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';

function open({ host = 'homecast.cloud', agent = MAC, touch = 0, marks = {}, relayMark = false, consent = null as string | null } = {}) {
  const viewport = { content: html.match(/<meta name="viewport" content="([^"]*)"/)![1] };
  const added: string[] = [];
  const window: Record<string, unknown> = { ...marks };
  const context = vm.createContext(Object.assign(window, {
    window,
    navigator: { userAgent: agent, maxTouchPoints: touch },
    location: { hostname: host },
    localStorage: { getItem: () => consent },
    document: {
      querySelector: () => viewport,
      createElement: () => ({}),
      head: { appendChild: (tag: { src: string }) => added.push(tag.src) },
    },
  }));
  vm.runInContext(viewportScript.code, context);
  vm.runInContext(consentScript.code, context);
  // Where LocalHTTPServer.swift writes it: the end of the head.
  if (relayMark) window.__HOMECAST_COMMUNITY__ = true;
  vm.runInContext(analyticsScript.code, context);
  const layer = (window.dataLayer as ArrayLike<unknown>[]).map((entry) => Array.from(entry));
  return { viewport: viewport.content, analytics: added.length > 0, layer };
}

describe('pinch to zoom', () => {
  it('is allowed in a browser', () => {
    for (const agent of [ANDROID, MAC]) expect(open({ agent }).viewport).not.toMatch(/maximum-scale|user-scalable/);
  });
  it('on an iPhone or iPad keeps only the limit that stops the zoom on tapping a field', () => {
    for (const visit of [open({ agent: IPHONE, touch: 5 }), open({ agent: MAC, touch: 5 })]) {
      expect(visit.viewport).toContain('maximum-scale=1.0');
      expect(visit.viewport).not.toContain('user-scalable');
    }
  });
  it.each([
    ['the iPhone and Mac apps', { isHomecastApp: true }],
    ['an Apple app older than that flag', { webkit: { messageHandlers: { homecast: {} } } }],
    ['the Android app', { HomecastAndroid: {} }],
    ['the Windows and Linux apps', { __TAURI_INTERNALS__: {} }],
  ])('is off in %s', (_name, marks) => {
    expect(open({ agent: IPHONE, marks }).viewport).toMatch(/maximum-scale=1\.0, user-scalable=no$/);
  });
});

describe('Google Analytics', () => {
  it('is loaded for a visitor to the website, after consent is denied by default', () => {
    const { analytics, layer } = open();
    expect(analytics).toBe(true);
    expect(consentScript.inHead).toBe(true);
    expect(layer.map((entry) => entry.slice(0, 2).map(String))).toMatchObject([
      ['consent', 'default'], ['js', expect.any(String)], ['config', 'G-DC316TN5R0'],
    ]);
    expect(layer[0][2]).toEqual({
      ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied',
    });
  });
  it('is told of an earlier yes before it starts', () => {
    expect(open({ consent: 'granted' }).layer.map((entry) => entry.slice(0, 2).map(String)).slice(0, 2))
      .toEqual([['consent', 'default'], ['consent', 'update']]);
  });
  it('is not loaded on a page a relay serves, whatever its address', () => {
    expect(open({ host: 'home.example.com', relayMark: true }).analytics).toBe(false);
    for (const host of ['localhost', '127.0.0.1', 'mac-mini.local', '192.168.1.5', '10.0.0.2', '172.16.4.4']) {
      expect(open({ host }).analytics).toBe(false);
    }
  });
  it('runs after the place a relay writes its mark', () => {
    expect(analyticsScript.inHead).toBe(false);
  });
  it('is not loaded in the apps or the demo', () => {
    for (const marks of [{ isHomecastApp: true }, { HomecastAndroid: {} }, { __TAURI_INTERNALS__: {} }, { __HOMECAST_DEMO__: true }]) {
      expect(open({ marks }).analytics).toBe(false);
    }
  });
});

it("AdSense is not loaded by the page itself", () => {
  expect(html).not.toMatch(/<script[^>]*googlesyndication/);
});
