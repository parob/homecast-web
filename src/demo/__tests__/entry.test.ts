import { describe, it, expect, vi, afterEach } from 'vitest';

let community = false;
vi.mock('@/lib/config', () => ({ get isCommunity() { return community; } }));

const { canOfferDemoHome, openDemoHome, leaveDemoHome, isFramed, demoBarPlacement, DEMO_HOME_PATH, CONNECT_YOURS_PATH } = await import('../entry');

afterEach(() => { community = false; });

describe('the demo home as a destination', () => {
  it('is offered anywhere but the Mac app and Community', () => {
    expect(canOfferDemoHome(false)).toBe(true);
    // The Mac app is the relay: a page sent to the sandbox would stop relaying.
    expect(canOfferDemoHome(true)).toBe(false);
    community = true;
    expect(canOfferDemoHome(false)).toBe(false);
  });

  it('is entered by navigating to its own page, and left without staying in the history', () => {
    const location = { assign: vi.fn(), replace: vi.fn() };
    openDemoHome(location);
    expect(location.assign).toHaveBeenCalledWith(DEMO_HOME_PATH);
    expect(DEMO_HOME_PATH).toBe('/demo');
    leaveDemoHome(location);
    expect(location.replace).toHaveBeenCalledWith(CONNECT_YOURS_PATH);
    expect(CONNECT_YOURS_PATH).toBe('/portal');
  });

  it('knows a frame from a page of its own', () => {
    const top = {} as Window;
    expect(isFramed({ self: top, top } as unknown as Window)).toBe(false);
    expect(isFramed({ self: {}, top } as unknown as Window)).toBe(true);
    // A parent that cannot be compared counts as a frame: no pills in it.
    const guarded = { self: {}, get top(): Window { throw new Error('cross-origin'); } };
    expect(isFramed(guarded as unknown as Window)).toBe(true);
  });

  it('puts the pills in the header on a desktop and on the page everywhere else', () => {
    expect(demoBarPlacement({ isMobile: false, nativeHeaderActive: false })).toBe('header');
    expect(demoBarPlacement({ isMobile: true, nativeHeaderActive: false })).toBe('page');
    // Under the iOS native header the web header row is not drawn, iPad included.
    expect(demoBarPlacement({ isMobile: false, nativeHeaderActive: true })).toBe('page');
    expect(demoBarPlacement({ isMobile: true, nativeHeaderActive: true })).toBe('page');
  });
});
