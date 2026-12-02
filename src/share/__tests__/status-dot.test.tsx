// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { ShareSessionProvider, ShareStatusDot, type ShareSession } from '../ShareSession';
import { connectionPresentation } from '@/lib/connection-presentation';
import { statusDotButtonClass, statusDotClass } from '@/lib/status-dot';
import type { ConnectionQuality } from '@/server/connection-quality';

afterEach(cleanup);

const session = (quality: ConnectionQuality): ShareSession => ({
  hash: 'h1', passcode: null, kind: 'home', name: 'Home', role: 'view', homeId: 'home-1',
  analyticsEnabled: false, accessoryCount: 3, roomCount: 2, quality, canUnlock: false,
  unlock: async () => 'refused',
});

function dot(quality: ConnectionQuality, inkIsLight = true) {
  const { container } = render(
    <ShareSessionProvider value={session(quality)}>
      <ShareStatusDot inkIsLight={inkIsLight} />
    </ShareSessionProvider>,
  );
  const button = container.querySelector('button')!;
  return { button, span: button.querySelector('span')! };
}

describe("the share's status dot", () => {
  // It once wore the header icons' halo, a black drop-shadow the app's own dot
  // does not have, and glowed beside the name as a result.
  it('carries no halo, in either ink', () => {
    for (const ink of [true, false]) {
      expect(dot('good', ink).button.className).not.toMatch(/filter|drop-shadow/);
      cleanup();
    }
  });

  it('is drawn exactly as the app draws its own dot, in every state', () => {
    for (const quality of ['good', 'unknown', 'connecting', 'slow', 'stalled', 'offline'] as ConnectionQuality[]) {
      const p = connectionPresentation(quality);
      const { button, span } = dot(quality);
      expect(button.className).toBe(statusDotButtonClass(p, true));
      expect(span.className).toBe(statusDotClass(p));
      cleanup();
    }
  });
});
