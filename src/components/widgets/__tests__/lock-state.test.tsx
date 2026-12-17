// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { LockWidget } from '../LockWidget';
import { lockStateOf, lockText } from '../shared/lockState';
import { __resetTransits, noteCharacteristic } from '@/lib/transit';
import type { HomeKitAccessory } from '@/lib/graphql/types';

window.matchMedia = window.matchMedia || (((query: string) => ({
  matches: false, media: query, onchange: null,
  addListener: () => {}, removeListener: () => {},
  addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia);

vi.mock('@/lib/config', () => ({ isCommunity: false, config: { version: 'test', isStaging: false } }));
vi.mock('@/lib/accessoryRefresh', () => ({ requestAccessoryRefresh: vi.fn() }));
vi.mock('@/contexts/DealsContext', () => ({
  useDeals: () => ({ isTracked: () => false, openPriceHistory: vi.fn() }),
}));
vi.mock('@/contexts/HistoryContext', () => ({
  useHistory: () => ({
    historyAvailable: () => true,
    analyticsAvailable: true,
    analyticsAvailableFor: () => true,
    openHistory: vi.fn(),
    openGroupHistory: vi.fn(),
    openAnalytics: vi.fn(),
  }),
}));
vi.mock('../VirtualAccessoryEditContext', () => ({
  useVirtualAccessoryEditor: () => undefined,
  useVirtualAccessoryRemover: () => undefined,
}));

/** HomeKit lock_current_state: 0 unsecured, 1 secured, 2 jammed. */
const lock = (current: unknown, target: unknown = current): HomeKitAccessory => ({
  id: 'LOCK-1', name: 'Front Door', roomName: 'Hall', isReachable: true,
  services: [{
    id: 'lk', name: 'Lock', serviceType: 'lock',
    characteristics: [
      { id: 'cs', characteristicType: 'lock_current_state', value: current, isReadable: true, isWritable: false },
      { id: 'ts', characteristicType: 'lock_target_state', value: target, isReadable: true, isWritable: true },
    ],
  }],
} as unknown as HomeKitAccessory);

/** The lock told to change, the way the cache hears it: before the value lands. */
const tell = (target: unknown, current: unknown) =>
  noteCharacteristic('LOCK-1', 'lock_target_state', target, type => (type === 'lock_current_state' ? current : undefined));

beforeEach(() => { __resetTransits(); });
afterEach(() => { cleanup(); });

describe('a lock, said once for every surface', () => {
  it('is locked or unlocked at rest', () => {
    expect(lockText(lockStateOf(lock(1)))).toBe('Locked');
    expect(lockText(lockStateOf(lock(0)))).toBe('Unlocked');
    // Some bridges send booleans, or strings of either.
    expect(lockText(lockStateOf(lock('true')))).toBe('Locked');
    expect(lockText(lockStateOf(lock(false)))).toBe('Unlocked');
  });

  it('is on its way once told, whoever told it', () => {
    tell(1, 0);
    expect(lockStateOf(lock(0, 1))).toEqual({ locked: false, jammed: false, changing: 'locking' });
    expect(lockText(lockStateOf(lock(0, 1)))).toBe('Locking…');
  });

  it('is unlocking the other way', () => {
    tell(false, 1);
    expect(lockText(lockStateOf(lock(1, 0)))).toBe('Unlocking…');
  });

  it('is not on its way merely because its target differs from its bolt', () => {
    // Nothing was asked on this screen and nothing has been heard: a target
    // left over from some earlier order is not a change in progress.
    expect(lockStateOf(lock(0, 1)).changing).toBeNull();
  });

  it('is jammed, not on its way, when the bolt did not make it', () => {
    tell(1, 0);
    expect(lockText(lockStateOf(lock(2, 1)))).toBe('Jammed');
    expect(lockStateOf(lock(2, 1)).changing).toBeNull();
  });

  it('stops being on its way the moment the bolt is there, heard or not', () => {
    // A full refresh replaces the accessory without passing the registry, so
    // the move can outlive the arrival by a moment. The bolt is believed.
    tell(1, 0);
    expect(lockStateOf(lock(1, 1)).changing).toBeNull();
  });
});

describe('the lock\'s tile and its open panel', () => {
  const reading = (root: HTMLElement) => root.querySelector('[data-tile-reading]')?.textContent ?? '';

  it('turn together — they are two copies of the widget', () => {
    // "Locking…" was a flag inside the widget, so the panel you slid said it
    // and the tile behind it went on saying "Unlocked".
    const props = { onToggle: vi.fn(), onSlider: vi.fn(), getEffectiveValue: (_a: string, _b: string, v: unknown) => v };
    const first = render(<LockWidget accessory={lock(0)} compact {...props} />);
    const second = render(<LockWidget accessory={lock(0)} compact {...props} />);
    expect(reading(first.container)).toBe('Unlocked');
    expect(reading(second.container)).toBe('Unlocked');

    // Told to lock from anywhere at all — neither copy was pressed.
    act(() => { tell(1, 0); });
    expect(reading(first.container)).toBe('Locking…');
    expect(reading(second.container)).toBe('Locking…');

    // The bolt throws.
    act(() => { noteCharacteristic('LOCK-1', 'lock_current_state', 1, () => 0); });
    first.rerender(<LockWidget accessory={lock(1)} compact {...props} />);
    second.rerender(<LockWidget accessory={lock(1)} compact {...props} />);
    expect(reading(first.container)).toBe('Locked');
    expect(reading(second.container)).toBe('Locked');
  });
});
