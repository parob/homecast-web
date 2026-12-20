// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { SecuritySystemWidget } from '../SecuritySystemWidget';
import { securityStateOf, securityText } from '../shared/securityState';
import { __resetTransits, noteCharacteristic, TRANSIT_PAIRS } from '@/lib/transit';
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

/** HomeKit: 0 home, 1 away, 2 night, 3 disarmed, 4 triggered (current only). */
const alarm = (current: unknown, target: unknown = current): HomeKitAccessory => ({
  id: 'ALARM-1', name: 'Alarm', roomName: 'Front Door', isReachable: true,
  services: [{
    id: 'ss', name: 'Alarm', serviceType: 'security_system',
    characteristics: [
      { id: 'cs', characteristicType: 'security_system_current_state', value: current, isReadable: true, isWritable: false },
      { id: 'ts', characteristicType: 'security_system_target_state', value: target, isReadable: true, isWritable: true },
    ],
  }],
} as unknown as HomeKitAccessory);

/** The alarm told to change, the way the cache hears it: before the value lands. */
const tell = (target: unknown, current: unknown, held: unknown = current) =>
  noteCharacteristic('ALARM-1', 'security_system_target_state', target, type => (
    type === 'security_system_current_state' ? current : type === 'security_system_target_state' ? held : undefined
  ));

beforeEach(() => { __resetTransits(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('an alarm, said once for every surface', () => {
  it('is armed or disarmed at rest', () => {
    expect(securityText(securityStateOf(alarm(1)))).toBe('Armed');
    expect(securityText(securityStateOf(alarm(0)))).toBe('Armed');
    expect(securityText(securityStateOf(alarm(3)))).toBe('Disarmed');
    expect(securityText(securityStateOf(alarm(4, 1)))).toBe('Triggered');
    // Some bridges send booleans, where true is armed.
    expect(securityText(securityStateOf(alarm(true)))).toBe('Armed');
    expect(securityText(securityStateOf(alarm(false)))).toBe('Disarmed');
  });

  it('is what it says it is, not what it was once told to be', () => {
    // Seen 2026-12-20: told Away at some point, never armed. Nothing
    // has been asked on this screen and nothing heard, so the target is a
    // leftover and not a change in progress.
    const stuck = securityStateOf(alarm(3, 1));
    expect(stuck).toEqual({ state: 3, armed: false, triggered: false, changing: null, mode: 3 });
    expect(securityText(stuck)).toBe('Disarmed');
    // The same the other way: armed at its own keypad, target never updated.
    expect(securityStateOf(alarm(1, 3))).toMatchObject({ armed: true, changing: null, mode: 1 });
  });

  it('is on its way once told, whoever told it', () => {
    tell(1, 3);
    expect(securityStateOf(alarm(3, 1))).toEqual({ state: 3, armed: false, triggered: false, changing: 'arming', mode: 1 });
    expect(securityText(securityStateOf(alarm(3, 1)))).toBe('Arming…');
  });

  it('is disarming the other way', () => {
    tell(3, 1);
    expect(securityStateOf(alarm(1, 3))).toMatchObject({ armed: true, changing: 'disarming', mode: 3 });
    expect(securityText(securityStateOf(alarm(1, 3)))).toBe('Disarming…');
  });

  it('is on its way when told again what it already holds and never did', () => {
    // The stuck alarm, pressed: the order is the one its target already has.
    tell(1, 3, 1);
    expect(securityStateOf(alarm(3, 1)).changing).toBe('arming');
  });

  it('stops being on its way the moment it is there, heard or not', () => {
    // A full refresh replaces the accessory without passing the registry.
    tell(1, 3);
    expect(securityStateOf(alarm(1, 1)).changing).toBeNull();
  });

  it('stops being on its way when it never gets there', () => {
    vi.useFakeTimers();
    tell(1, 3);
    vi.advanceTimersByTime(TRANSIT_PAIRS.security_system_target_state.maxMs + 1);
    expect(securityStateOf(alarm(3, 1))).toMatchObject({ changing: null, mode: 3 });
  });

  it('stays triggered while it is told to stop, and keeps the mode it was set in', () => {
    expect(securityStateOf(alarm(4, 1))).toMatchObject({ armed: true, triggered: true, changing: null, mode: 1 });
    tell(3, 4, 1);
    const stopping = securityStateOf(alarm(4, 3));
    expect(stopping).toMatchObject({ triggered: true, changing: 'disarming', mode: 3 });
    expect(securityText(stopping)).toBe('Triggered');
  });

  it('leaves Disarmed to press on a triggered alarm that ignored the order', () => {
    expect(securityStateOf(alarm(4, 3)).mode).toBeNull();
  });

  it('is taken at its word when it has no reading of its own', () => {
    const only = alarm(3, 1);
    only.services[0].characteristics = only.services[0].characteristics.filter(c => c.characteristicType !== 'security_system_current_state');
    expect(securityStateOf(only)).toMatchObject({ state: 1, armed: true, changing: null, mode: 1 });
  });
});

describe('the alarm\'s tile', () => {
  const props = { onToggle: vi.fn(), onSlider: vi.fn(), getEffectiveValue: (_a: string, _b: string, v: unknown) => v };
  const reading = (root: HTMLElement) => root.querySelector('[data-tile-reading]')?.textContent ?? '';
  const button = (root: HTMLElement, name: string) =>
    [...root.querySelectorAll('button')].find(b => b.textContent?.trim() === name) as HTMLButtonElement;

  beforeEach(() => { props.onSlider.mockClear(); });

  it('can still be armed when it holds an order to arm that it never acted on', () => {
    // Away was drawn as chosen and could not be pressed, beside a tile that
    // said Disarmed: the alarm could not be armed from here at all.
    const tile = render(<SecuritySystemWidget accessory={alarm(3, 1)} compact {...props} />);
    expect(reading(tile.container)).toBe('Disarmed');
    const { container } = render(<SecuritySystemWidget accessory={alarm(3, 1)} expanded {...props} />);
    expect(button(container, 'Disarmed').disabled).toBe(true);
    expect(button(container, 'Away Arm').disabled).toBe(false);
    button(container, 'Away Arm').click();
    expect(props.onSlider).toHaveBeenCalledWith('ALARM-1', 'security_system_target_state', 1);
  });

  it('says it is arming on both copies, then that it is armed', () => {
    const first = render(<SecuritySystemWidget accessory={alarm(3)} compact {...props} />);
    const second = render(<SecuritySystemWidget accessory={alarm(3)} expanded {...props} />);
    act(() => { tell(1, 3); });
    first.rerender(<SecuritySystemWidget accessory={alarm(3, 1)} compact {...props} />);
    second.rerender(<SecuritySystemWidget accessory={alarm(3, 1)} expanded {...props} />);
    expect(reading(first.container)).toContain('Arming…');
    // The open panel has no big reading: its words are under the name.
    expect(second.container.textContent).toContain('Arming…');
    // The mode it is heading for is the chosen one, and is not pressed twice.
    expect(button(second.container, 'Away Arm').disabled).toBe(true);
    expect(button(second.container, 'Disarmed').disabled).toBe(false);

    act(() => { noteCharacteristic('ALARM-1', 'security_system_current_state', 1, () => 3); });
    first.rerender(<SecuritySystemWidget accessory={alarm(1)} compact {...props} />);
    expect(reading(first.container)).toContain('Armed');
  });
});
