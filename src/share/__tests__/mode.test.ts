// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';

const load = async () => { vi.resetModules(); return import('../mode'); };
type ShareWindow = { __HOMECAST_SHARE__?: { hash?: unknown } };
const w = () => window as unknown as ShareWindow;

afterEach(() => { delete w().__HOMECAST_SHARE__; vi.unstubAllGlobals(); });

describe('share mode', () => {
  it('is off for every ordinary page', async () => {
    const mode = await load();
    expect(mode.isShare).toBe(false);
    expect(mode.shareHash).toBeNull();
    expect(mode.shareUnavailable).toBe(false);
  });

  // The point of the marker: a link opened in a browser that is also signed in
  // shares storage with that session unless the page was given its own.
  it('refuses to start on a share page that still has real storage', async () => {
    w().__HOMECAST_SHARE__ = { hash: 'abc123' };
    const mode = await load();
    expect(mode.isShare).toBe(false);
    expect(mode.shareHash).toBeNull();
    expect(mode.shareUnavailable).toBe(true);
  });

  it('is on once the page has storage of its own', async () => {
    w().__HOMECAST_SHARE__ = { hash: 'abc123' };
    vi.stubGlobal('localStorage', { __homecastShare: true, getItem: () => null, setItem: () => {}, removeItem: () => {} });
    const mode = await load();
    expect(mode.isShare).toBe(true);
    expect(mode.shareHash).toBe('abc123');
    expect(mode.shareUnavailable).toBe(false);
  });

  it('is not started by a marker that carries no hash', async () => {
    w().__HOMECAST_SHARE__ = { hash: '' };
    vi.stubGlobal('localStorage', { __homecastShare: true, getItem: () => null, setItem: () => {}, removeItem: () => {} });
    const mode = await load();
    expect(mode.isShare).toBe(false);
    expect(mode.shareUnavailable).toBe(false);
  });
});
