// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { AreaSummary } from '../AreaSummary';
import type { HomeKitAccessory } from '@/native/homekit-bridge';

// Radix Popper positions tooltip content with floating-ui, which needs
// ResizeObserver (absent from jsdom).
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const motionSensor: HomeKitAccessory = {
  id: 'acc-1',
  name: 'Hallway Motion',
  roomName: 'Hallway',
  category: 'sensor',
  isReachable: true,
  services: [
    {
      id: 'svc-1',
      name: 'Motion Sensor',
      serviceType: 'motion_sensor',
      characteristics: [
        {
          id: 'char-1',
          characteristicType: 'motion_detected',
          // Moving: a still sensor draws no bubble at all now.
          value: true,
          isReadable: true,
          isWritable: false,
        },
      ],
    },
  ],
};

function getBubble() {
  return screen.getByRole('button', { name: /1 active/i });
}

function isOpen(bubble: HTMLElement) {
  return bubble.getAttribute('data-state') !== 'closed';
}

// Simulate a mouse hover long enough for Radix's 200ms open delay to elapse.
async function hoverOpen(bubble: HTMLElement) {
  fireEvent.pointerMove(bubble, { pointerType: 'mouse' });
  await act(async () => {
    vi.advanceTimersByTime(300);
  });
}

function click(bubble: HTMLElement) {
  fireEvent.pointerDown(bubble, { pointerType: 'mouse', button: 0 });
  fireEvent.click(bubble, { detail: 1 });
}

describe('AreaSummary sensor bubble tooltip', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
    // Fake Date too so advanceTimersByTime moves the click-grace window along
    // with Radix's open-delay timer.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    render(<AreaSummary accessories={[motionSensor]} />);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('opens on hover', async () => {
    const bubble = getBubble();
    expect(isOpen(bubble)).toBe(false);
    await hoverOpen(bubble);
    expect(isOpen(bubble)).toBe(true);
  });

  it('stays open when clicked right after a hover-open (no hover/click race)', async () => {
    const bubble = getBubble();
    await hoverOpen(bubble);
    await act(async () => {
      click(bubble);
    });
    expect(isOpen(bubble)).toBe(true);
  });

  it('closes on click once the grace period has passed', async () => {
    const bubble = getBubble();
    await hoverOpen(bubble);
    await act(async () => {
      vi.advanceTimersByTime(1100);
    });
    await act(async () => {
      click(bubble);
    });
    expect(isOpen(bubble)).toBe(false);
  });

  it('opens on click without hover (touch-style), then closes after the grace period', async () => {
    const bubble = getBubble();
    await act(async () => {
      click(bubble);
    });
    expect(isOpen(bubble)).toBe(true);
    await act(async () => {
      vi.advanceTimersByTime(1100);
    });
    await act(async () => {
      click(bubble);
    });
    expect(isOpen(bubble)).toBe(false);
  });

  it('still closes from non-click dismissals during the grace period (Escape)', async () => {
    const bubble = getBubble();
    await hoverOpen(bubble);
    await act(async () => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    expect(isOpen(bubble)).toBe(false);
  });

  it('offers no analytics outside a HistoryProvider', async () => {
    // This is how the shared-link views render it. The default context
    // reports no recording home, so both buttons stay away — no mode check
    // in the component, and nothing to keep in sync.
    expect(screen.queryByRole('button', { name: 'Analytics' })).toBeNull();
    await hoverOpen(getBubble());
    expect(screen.queryAllByRole('button', { name: /Analytics for/ })).toHaveLength(0);
  });
});

// ── What the row says ───────────────────────────────────────────────────────
// Readings, then only what needs you, in amber. Good news is not said
// (Rob, 2026-12-03).

const char = (id: string, characteristicType: string, value: unknown) =>
  ({ id, characteristicType, value, isReadable: true, isWritable: false });
const acc = (id: string, name: string, serviceType: string, chars: ReturnType<typeof char>[]): HomeKitAccessory => ({
  id, name, roomName: 'Hall', category: 'sensor', isReachable: true,
  services: [{ id: `${id}-s`, name, serviceType, characteristics: chars }],
} as HomeKitAccessory);

const thermometer = acc('t', 'Thermometer', 'temperature_sensor', [char('t1', 'current_temperature', 17.6)]);
const lockedLock = acc('l', 'Front Door', 'lock', [char('l1', 'lock_current_state', 1)]);
const openLock = acc('u', 'Back Door', 'lock', [char('u1', 'lock_current_state', 0)]);
const closedWindow = acc('w', 'Window', 'contact_sensor', [char('w1', 'contact_state', 0)]);
const stillMotion = acc('m', 'Motion', 'motion_sensor', [char('m1', 'motion_detected', false)]);
const lowA = acc('b1', 'Sensor A', 'contact_sensor', [char('b1c', 'contact_state', 0), char('b1b', 'status_low_battery', 1)]);
const lowB = acc('b2', 'Sensor B', 'contact_sensor', [char('b2c', 'contact_state', 0), char('b2b', 'status_low_battery', 1)]);

describe('AreaSummary: what the row says', () => {
  beforeEach(() => { vi.stubGlobal('ResizeObserver', ResizeObserverStub); });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('does not say good news: no Locked, no All closed, no No motion', () => {
    render(<AreaSummary accessories={[thermometer, lockedLock, closedWindow, stillMotion]} />);
    const row = screen.getByLabelText('Status');
    expect(row.textContent).toContain('17.6');
    expect(row.textContent).not.toMatch(/locked|closed|no motion/i);
  });

  it('says what needs you, in amber, each with its own words', () => {
    render(<AreaSummary accessories={[thermometer, openLock, lowA, lowB]} isDarkBackground appearance="inline" />);
    const unlocked = screen.getByRole('button', { name: /1 unlocked/ });
    const battery = screen.getByRole('button', { name: /2 low battery/ });
    expect(unlocked.className).toContain('text-amber-200');
    expect(battery.className).toContain('text-amber-200');
    // A reading stays in the page's ink.
    expect(screen.getByRole('button', { name: /17\.6/ }).className).not.toContain('amber');
  });

  it('shows motion as a reading while there is some, not as a warning', () => {
    const moving = acc('m', 'Motion', 'motion_sensor', [char('m1', 'motion_detected', true)]);
    render(<AreaSummary accessories={[moving]} isDarkBackground appearance="inline" />);
    expect(screen.getByRole('button', { name: /1 active/ }).className).not.toContain('amber');
  });

  it('draws nothing when there is only good news', () => {
    render(<AreaSummary accessories={[lockedLock, closedWindow, stillMotion]} />);
    expect(screen.queryByLabelText('Status')).toBeNull();
  });

  it('has no chart button at the end of the row', () => {
    render(<AreaSummary accessories={[thermometer, openLock]} />);
    expect(screen.queryByRole('button', { name: 'Analytics' })).toBeNull();
  });
});
