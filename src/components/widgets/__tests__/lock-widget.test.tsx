// @vitest-environment jsdom
//
// A lock's tile says what pressing it will do.
//
// It used to carry a switch, and a switch on a lock asks you to work out which
// end means locked. Now the corner holds a "Lock" or "Unlock" button, and a
// lock that is not locked says so in amber — the one colour the dashboard keeps
// for something that needs you (Rob, 2026-12-03).
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { LockWidget } from '../LockWidget';
import type { WidgetProps } from '../types';

vi.mock('@/lib/config', () => ({
  isCommunity: false,
  getCommunityMode: () => null,
  isRelayMode: () => false,
  isClientMode: () => false,
  isRelaySetupComplete: () => false,
  config: { isCommunity: false, apiBase: 'https://api.test', graphqlUrl: 'https://api.test/', wsUrl: 'wss://api.test/ws' },
}));

if (!window.ResizeObserver) {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

if (!window.matchMedia) {
  window.matchMedia = ((query: string) => ({
    matches: false, media: query, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

function char(type: string, value: unknown, writable = false) {
  return {
    id: `c-${type}`, characteristicType: type, value,
    isReadable: true, isWritable: writable,
    __typename: 'HomeKitCharacteristic',
  };
}

/** `current` follows HomeKit's LockCurrentState: 0 unlocked, 1 locked, 2 jammed. */
function lock(current: number, extra: ReturnType<typeof char>[] = []) {
  return {
    id: 'acc-lock',
    name: 'Front Door',
    category: 'Lock',
    isReachable: true,
    services: [{
      id: 'acc-lock:svc',
      name: 'Front Door',
      serviceType: 'lock',
      characteristics: [
        char('lock_current_state', current),
        char('lock_target_state', current === 1 ? 1 : 0, true),
        ...extra,
      ],
      __typename: 'HomeKitService',
    }],
    __typename: 'HomeKitAccessory',
  };
}

function renderLock(current: number, extra: ReturnType<typeof char>[] = []) {
  const onToggle = vi.fn();
  const onExpandToggle = vi.fn();
  render(<LockWidget {...({
    accessory: lock(current, extra),
    onToggle,
    onExpandToggle,
    getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
    onSetValue: () => {},
    iconStyle: 'standard',
  } as unknown as WidgetProps)} />);
  return { onToggle, onExpandToggle };
}

afterEach(cleanup);

describe('LockWidget', () => {
  it('has no switch: an unlocked lock offers a Lock button', () => {
    renderLock(0);
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByRole('button', { name: 'Lock Front Door' }).textContent).toBe('Lock');
  });

  it('a locked lock offers Unlock', () => {
    renderLock(1);
    expect(screen.getByRole('button', { name: 'Unlock Front Door' }).textContent).toBe('Unlock');
  });

  it('pressing the button locks, and does not open the tile', () => {
    const { onToggle, onExpandToggle } = renderLock(0);
    fireEvent.click(screen.getByRole('button', { name: 'Lock Front Door' }));
    expect(onToggle).toHaveBeenCalledWith('acc-lock', 'lock_target_state', false);
    expect(onExpandToggle).not.toHaveBeenCalled();
  });

  it('says Unlocked in amber, and Locked in the tile’s own ink', () => {
    // The tile's reading — the large word under the name. Its amber comes from
    // the tile (--tile-alert), so it is deep on a pale tile and light on a dark
    // one; the reading only says that it wants you.
    renderLock(0);
    expect(screen.getByText('Unlocked').getAttribute('data-alert')).toBe('warn');
    cleanup();
    renderLock(1);
    const locked = screen.getByText('Locked');
    expect(locked.hasAttribute('data-alert')).toBe(false);
    expect(locked.className).toMatch(/tile-ink/);
  });

  it('draws the amber circle at full strength, not faded like an off icon', () => {
    renderLock(0);
    const circle = document.querySelector('.bg-amber-300');
    expect(circle).not.toBeNull();
    expect(circle!.className).not.toContain('opacity-70');
    cleanup();
    // A locked lock's circle is an ordinary off icon again.
    renderLock(1);
    expect(document.querySelector('.bg-amber-300')).toBeNull();
  });

  it('is never lit, locked or not: lit means something is on', () => {
    renderLock(1);
    expect(document.querySelector('[data-tile-on]')).toBeNull();
  });

  it('mentions the battery only when it is low', () => {
    renderLock(1, [char('battery_level', 97)]);
    expect(screen.queryByText(/battery/i)).toBeNull();
    cleanup();
    renderLock(1, [char('battery_level', 12)]);
    expect(screen.getByText(/Battery low/)).toBeTruthy();
  });
});
