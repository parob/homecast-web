// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';

const load = async () => { vi.resetModules(); return import('../mode'); };
type DemoWindow = { __HOMECAST_DEMO__?: boolean };

afterEach(() => { delete (window as unknown as DemoWindow).__HOMECAST_DEMO__; vi.unstubAllGlobals(); });

describe('demo mode', () => {
  it('is off for every ordinary page', async () => {
    const mode = await load();
    expect(mode.isDemo).toBe(false);
    expect(mode.demoUnavailable).toBe(false);
  });

  // The whole point of the marker: a frame on the same origin shares storage
  // with the real app unless it was given its own, and the demo must never run
  // against a visitor's real session.
  it('refuses to start when the page asked for it but still has real storage', async () => {
    (window as unknown as DemoWindow).__HOMECAST_DEMO__ = true;
    const mode = await load();
    expect(mode.isDemo).toBe(false);
    expect(mode.demoUnavailable).toBe(true);
  });

  it('is on once the page has in-memory storage of its own', async () => {
    (window as unknown as DemoWindow).__HOMECAST_DEMO__ = true;
    vi.stubGlobal('localStorage', { __homecastDemo: true, getItem: () => null, setItem: () => {}, removeItem: () => {} });
    const mode = await load();
    expect(mode.isDemo).toBe(true);
    expect(mode.demoUnavailable).toBe(false);
  });
});
