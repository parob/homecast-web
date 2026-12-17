// @vitest-environment jsdom
//
// The open panel of a light, fan, lock, thermostat or blind is one tall control.
//
// Rob, 2026-12-04, choosing "A · One tall control" from a mock of today's
// panels and two directions: the name never cut off, the reading said once,
// large, above one tall control, the words under it, and Analytics and the rest
// behind ⋯. These pin the parts a person would notice missing.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { LightbulbWidget } from '../LightbulbWidget';
import { FanWidget } from '../FanWidget';
import { LockWidget } from '../LockWidget';
import { ThermostatWidget } from '../ThermostatWidget';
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

afterEach(cleanup);

function acc(id: string, name: string, serviceType: string, chars: Array<[string, unknown, Record<string, unknown>?]>) {
  return {
    id, name, category: 'Other', isReachable: true, roomName: 'Living Room',
    services: [{
      id: `${id}:svc`, name, serviceType,
      characteristics: chars.map(([type, value, extra]) => ({
        id: `${id}:${type}`, characteristicType: type, value, isReadable: true, isWritable: true, ...extra,
      })),
    }],
  };
}

function open(Widget: React.FC<WidgetProps>, accessory: unknown, extra: Record<string, unknown> = {}) {
  const onToggle = vi.fn();
  const onSlider = vi.fn();
  render(<Widget {...({
    accessory,
    getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
    onSetValue: () => {},
    onToggle,
    onSlider,
    iconStyle: 'colourful',
    compact: false,
    expanded: true,
    onShare: () => {},
    ...extra,
  } as unknown as WidgetProps)} />);
  return { onToggle, onSlider };
}

const reading = () => document.querySelector('[data-panel-reading]')?.textContent;

describe('a light’s panel', () => {
  const lamp = (on: boolean) => acc('lamp', 'Ceiling Light', 'lightbulb', [
    ['power_state', on], ['brightness', 80], ['color_temperature', 300, { minValue: 140, maxValue: 500 }],
  ]);

  it('is one column: the name whole, the reading once, the control, the words', () => {
    open(LightbulbWidget, lamp(true));
    expect(document.querySelector('[data-tall-panel]')).toBeTruthy();
    expect(screen.getByText('Ceiling Light')).toBeTruthy();
    expect(screen.getByText('Living Room')).toBeTruthy();
    expect(reading()).toBe('80%');
    // Said once: not again inside the bar.
    expect(screen.getByRole('slider').textContent).toBe('');
    // Off | On, large, under the bar.
    expect(screen.getByRole('button', { name: 'On' }).className).toContain('h-[40px]');
  });

  it('keeps Share and the rest behind ⋯, off the panel', () => {
    open(LightbulbWidget, lamp(true));
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
    expect(screen.getByRole('button', { name: 'More for Ceiling Light' })).toBeTruthy();
  });

  it('offers five whites in place of the colour temperature slider', () => {
    open(LightbulbWidget, lamp(true));
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    expect(screen.queryByText('Color Temp')).toBeNull();
  });

  it('draws an off light’s bar empty, rather than at the level it was left at', () => {
    open(LightbulbWidget, lamp(false));
    expect(reading()).toBe('Off');
    expect(screen.getByRole('slider').getAttribute('aria-valuenow')).toBe('0');
  });
});

describe('a fan’s panel', () => {
  it('has its bar while off, so dragging it up starts the fan', () => {
    open(FanWidget, acc('fan', 'Ceiling Fan', 'fan', [['active', 0], ['rotation_speed', 50]]));
    expect(screen.getByRole('slider').getAttribute('aria-valuenow')).toBe('0');
    expect(reading()).toBe('Off');
  });
});

describe('a lock’s panel', () => {
  const door = (locked: boolean) => acc('front', 'Front Door', 'lock', [
    ['lock_current_state', locked ? 1 : 0], ['lock_target_state', locked ? 1 : 0],
  ]);

  it('says Locked, and offers a slide to unlock', () => {
    open(LockWidget, door(true));
    expect(reading()).toBe('Locked');
    expect(screen.getByText(/Slide up to/).textContent).toContain('unlock');
    expect(document.querySelector('[data-tall-slide]')).toBeTruthy();
  });

  it('unlocks from the keyboard, which cannot slide', () => {
    const { onToggle } = open(LockWidget, door(true));
    // A click with no pointer behind it: Enter or a screen reader.
    fireEvent.click(screen.getByRole('button', { name: 'Unlock Front Door' }), { detail: 0 });
    expect(onToggle).toHaveBeenCalledWith('front', 'lock_target_state', true);
  });

  it('says Unlocked in the colour that wants you', () => {
    open(LockWidget, door(false));
    expect(document.querySelector('[data-panel-reading] [data-alert]')?.getAttribute('data-alert')).toBe('warn');
  });
});

describe('a thermostat’s panel', () => {
  const unit = () => acc('t', 'Thermostat', 'thermostat', [
    ['heating_cooling_target', 1, { validValues: [0, 1, 2, 3] }],
    ['heating_cooling_current', 1],
    ['current_temperature', 20.5],
    ['target_temperature', 21, { minValue: 10, maxValue: 30 }],
  ]);

  it('reads the room alone, and the dial says the setting', () => {
    open(ThermostatWidget, unit());
    expect(reading()).toBe('20.5°');
    const dial = document.querySelector('[data-panel-dial]');
    expect(dial?.textContent).toContain('Heat to');
    expect(dial?.textContent).toContain('21°');
  });

  it('nudges by half a degree with + and −', () => {
    const { onSlider } = open(ThermostatWidget, unit());
    fireEvent.click(screen.getByRole('button', { name: 'Higher' }));
    expect(onSlider).toHaveBeenCalledWith('t', 'target_temperature', 21.5);
    fireEvent.click(screen.getByRole('button', { name: 'Lower' }));
    expect(onSlider).toHaveBeenCalledWith('t', 'target_temperature', 20.5);
  });

  it('says its modes in one row of words', () => {
    open(ThermostatWidget, unit());
    const heat = screen.getByRole('button', { name: 'Heat' });
    expect(heat.getAttribute('aria-pressed')).toBe('true');
    expect(heat.className).toContain('h-[40px]');
  });
});
