import { describe, it, expect, vi, afterEach } from 'vitest';
import { demoRelay, onDemoBroadcast } from '../backend';
import { MY_HOME_ACCESSORIES } from '../fixtures';
import { DEMO_CAMERAS } from '../cameras';

// The demo home's cameras (Rob, 2026-12-04: "i need some demo cameras then").
// jsdom has no 2D canvas, so pictures here are the 1×1 stand-in; what matters is
// that the demo answers a camera the way the relay does.

afterEach(() => { vi.useRealTimers(); });

describe('the demo cameras', () => {
  it('are one of each shape the camera view has to fit', () => {
    const shapes = Object.values(DEMO_CAMERAS).map(c => c.width / c.height);
    expect(shapes.some(r => r < 1)).toBe(true);   // a doorbell's tall frame
    expect(shapes.some(r => r === 1)).toBe(true); // square
    expect(shapes.some(r => r > 1.7 && r < 1.8)).toBe(true); // 16:9
    expect(shapes.some(r => r >= 2)).toBe(true);  // a 360° panorama
  });

  it('are cameras in the demo home, as the relay reports one', () => {
    for (const id of Object.keys(DEMO_CAMERAS)) {
      const accessory = MY_HOME_ACCESSORIES.find(a => a.id === id) as { camera?: unknown } | undefined;
      expect(accessory?.camera, id).toEqual({ snapshot: true, stream: true });
    }
  });

  it('answer a snapshot with a picture and its size', () => {
    const shot = demoRelay('camera.snapshot', { accessoryId: 'acc-gd-camera', homeId: 'home' }) as Record<string, unknown>;
    expect(String(shot.jpeg).startsWith('/9j/')).toBe(true);
    expect([shot.width, shot.height]).toEqual([960, 540]);
    expect(shot.source).toBe('stream');
  });

  it('stream frames while watched, and stop when told', () => {
    vi.useFakeTimers();
    const heard = vi.fn();
    const stop = onDemoBroadcast(heard);
    const started = demoRelay('camera.live.start', { watchId: 'w1', accessoryId: 'acc-fd-camera', homeId: 'home' }) as Record<string, unknown>;
    expect(started.state).toBe('streaming');
    vi.advanceTimersByTime(1000);
    const frames = heard.mock.calls.map(([m]) => m).filter((m: { type: string }) => m.type === 'camera_frame');
    expect(frames.length).toBeGreaterThan(2);
    expect(frames[0]).toMatchObject({ watchId: 'w1', streamId: 'acc-fd-camera', accessoryId: 'acc-fd-camera', width: 600, height: 800 });
    expect((demoRelay('camera.live.keepalive', { watchId: 'w1' }) as Record<string, unknown>).state).toBe('streaming');

    demoRelay('camera.live.stop', { watchId: 'w1' });
    const count = heard.mock.calls.length;
    vi.advanceTimersByTime(1000);
    expect(heard.mock.calls.length).toBe(count);
    expect((demoRelay('camera.live.keepalive', { watchId: 'w1' }) as Record<string, unknown>).state).toBe('stopped');
    stop();
  });
});
