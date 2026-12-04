// @vitest-environment jsdom
//
// An air conditioner's or thermostat's tile says its modes in words.
//
// Rob, 2026-12-04, from a mock of five corners: "Off | Heat | Cool, with the
// current mode picked, whether it is on or off" — in place of three icon chips
// that showed only while the unit was off. Auto stays in the open panel; three
// words is what a phone tile has room for.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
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

function char(type: string, value: unknown, writable = true, extra: Record<string, unknown> = {}) {
  return {
    id: `c-${type}`, characteristicType: type, value,
    isReadable: true, isWritable: writable, ...extra,
    __typename: 'HomeKitCharacteristic',
  };
}

/** A heater-cooler. Its modes are 0 Auto, 1 Heat, 2 Cool; on and off is `active`. */
function airConditioner(active: 0 | 1, mode: 0 | 1 | 2, validValues = [0, 1, 2]) {
  return {
    id: 'acc-ac', name: 'Living Room AC', category: 'AirConditioner', isReachable: true,
    services: [{
      id: 'acc-ac:svc', name: 'Living Room AC', serviceType: 'heater_cooler',
      characteristics: [
        char('active', active),
        // On the characteristic itself, as the relay reports it.
        char('target_heater_cooler_state', mode, true, { validValues }),
        char('current_heater_cooler_state', active ? 3 : 0, false),
        char('current_temperature', 28.8, false),
        char('cooling_threshold', 24, true, { characteristic: { minValue: 10, maxValue: 35 } }),
        char('heating_threshold', 20, true, { characteristic: { minValue: 10, maxValue: 35 } }),
      ],
      __typename: 'HomeKitService',
    }],
    __typename: 'HomeKitAccessory',
  };
}

/** A plain thermostat: one mode characteristic, 0 Off, 1 Heat, 2 Cool, 3 Auto. */
function thermostat(mode: 0 | 1 | 2 | 3, validValues?: number[]) {
  return {
    id: 'acc-boiler', name: 'Hallway Thermostat', category: 'Thermostat', isReachable: true,
    services: [{
      id: 'acc-boiler:svc', name: 'Hallway Thermostat', serviceType: 'thermostat',
      characteristics: [
        char('heating_cooling_current', mode === 0 ? 0 : 1, false),
        char('heating_cooling_target', mode, true, validValues ? { validValues } : {}),
        char('current_temperature', 19.5, false),
        char('target_temperature', 21, true, { characteristic: { minValue: 10, maxValue: 30 } }),
      ],
      __typename: 'HomeKitService',
    }],
    __typename: 'HomeKitAccessory',
  };
}

function renderTile(accessory: unknown, extra: Record<string, unknown> = {}) {
  const onToggle = vi.fn();
  const onSlider = vi.fn();
  render(<ThermostatWidget {...({
    accessory,
    getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
    onSetValue: () => {},
    onSlider,
    onToggle,
    iconStyle: 'colourful',
    compact: true,
    ...extra,
  } as unknown as WidgetProps)} />);
  return { onToggle, onSlider };
}

const word = (name: string) => screen.queryByRole('button', { name });
const picked = (name: string) => word(name)?.getAttribute('aria-pressed');
const reading = () => document.querySelector('[data-tile-reading]')?.textContent;

describe('an air conditioner tile', () => {
  it('starts in Heat from off: on first, then the mode', () => {
    const { onToggle, onSlider } = renderTile(airConditioner(0, 2));
    fireEvent.click(word('Heat')!);
    // onToggle writes the inverse of what it is handed: false here means on.
    expect(onToggle).toHaveBeenCalledWith('acc-ac', 'active', false);
    expect(onSlider).toHaveBeenCalledWith('acc-ac', 'target_heater_cooler_state', 1);
  });

  it('only changes the mode when it is already running', () => {
    const { onToggle, onSlider } = renderTile(airConditioner(1, 2));
    fireEvent.click(word('Heat')!);
    expect(onToggle).not.toHaveBeenCalled();
    expect(onSlider).toHaveBeenCalledWith('acc-ac', 'target_heater_cooler_state', 1);
  });

  it('turns off with Off, and never on', () => {
    const { onToggle } = renderTile(airConditioner(1, 2));
    fireEvent.click(word('Off')!);
    expect(onToggle).toHaveBeenCalledWith('acc-ac', 'active', true);
  });

  it('writes nothing for the word already picked', () => {
    const { onToggle, onSlider } = renderTile(airConditioner(1, 2));
    fireEvent.click(word('Cool')!);
    expect(onToggle).not.toHaveBeenCalled();
    expect(onSlider).not.toHaveBeenCalled();
  });

  it('in Auto picks neither Heat nor Cool, and the reading says Auto', () => {
    renderTile(airConditioner(1, 0));
    expect(picked('Heat')).toBe('false');
    expect(picked('Cool')).toBe('false');
    expect(picked('Off')).toBe('false');
    expect(reading()).toBe('28.8° Auto → 24°');
  });

  it('offers only what a cool-only unit can do', () => {
    renderTile(airConditioner(1, 2, [2]));
    expect(word('Off')).not.toBeNull();
    expect(word('Cool')).not.toBeNull();
    expect(word('Heat')).toBeNull();
    expect(word('Auto')).toBeNull();
  });

  it('offers Auto when Auto is all it has', () => {
    renderTile(airConditioner(1, 0, [0]));
    expect(word('Auto')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('cannot be pressed while it is not answering', () => {
    const { onToggle, onSlider } = renderTile({ ...airConditioner(1, 2), isReachable: false });
    fireEvent.click(word('Heat')!);
    expect(onToggle).not.toHaveBeenCalled();
    expect(onSlider).not.toHaveBeenCalled();
  });
});

describe('a plain thermostat tile', () => {
  it('is Off | Heat | Cool, and Off is a mode like the others', () => {
    const { onSlider } = renderTile(thermostat(1));
    expect(picked('Heat')).toBe('true');
    fireEvent.click(word('Off')!);
    expect(onSlider).toHaveBeenCalledWith('acc-boiler', 'heating_cooling_target', 0);
  });

  it('offers a heat-only boiler no Cool', () => {
    // Most UK thermostats. Offering Cool sent a write the unit could not take.
    renderTile(thermostat(1, [0, 1]));
    expect(word('Heat')).not.toBeNull();
    expect(word('Cool')).toBeNull();
  });

  it('offers a heat-only boiler no Cool in the open panel either', () => {
    renderTile(thermostat(1, [0, 1]), { compact: false, expanded: true });
    expect(screen.queryByRole('button', { name: 'Heat' })).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Cool' })).toBeNull();
  });
});
