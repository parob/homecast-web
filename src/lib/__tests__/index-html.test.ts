/**
 * What index.html decides before the app runs: whether the page may be pinched,
 * and what Google is told before Analytics loads. The scripts are run as they are
 * written, in the order the browser would run them.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const html = readFileSync(path.resolve(__dirname, '../../../index.html'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => ({
  code: match[1], at: match.index!,
}));
const viewportScript = scripts.find(({ code }) => code.includes('__HOMECAST_IN_APP__ ='))!;
const consentScript = scripts.find(({ code }) => code.includes("'consent', 'default'"))!;
const analyticsScript = scripts.find(({ code }) => code.includes("gtag('config'"))!;

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/140 Mobile';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';

function open({ agent = MAC, touch = 0, marks = {}, consent = null as string | null } = {}) {
  const viewport = { content: html.match(/<meta name="viewport" content="([^"]*)"/)![1] };
  const window: Record<string, unknown> = { ...marks };
  const context = vm.createContext(Object.assign(window, {
    window,
    navigator: { userAgent: agent, maxTouchPoints: touch },
    localStorage: { getItem: () => consent },
    document: { querySelector: () => viewport },
  }));
  vm.runInContext(viewportScript.code, context);
  vm.runInContext(consentScript.code, context);
  vm.runInContext(analyticsScript.code, context);
  const layer = (window.dataLayer as ArrayLike<unknown>[]).map((entry) => Array.from(entry));
  return { viewport: viewport.content, layer };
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
  it('is loaded after consent is denied by default', () => {
    const { layer } = open();
    expect(consentScript.at).toBeLessThan(html.indexOf('https://www.googletagmanager.com'));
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
});

it("AdSense is not loaded by the page itself", () => {
  expect(html).not.toMatch(/<script[^>]*googlesyndication/);
});
