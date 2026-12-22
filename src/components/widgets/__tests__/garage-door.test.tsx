// @vitest-environment jsdom
// A garage door has states, not a position. Read as a blind it always said "Closed".
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { GarageDoorWidget } from '../GarageDoorWidget';
import { garageStateOf } from '../shared/garageState';
import { formatCharacteristicValue } from '../types';
import { formatValue } from '@/components/automations/format';
import { actionPhrase } from '@/components/automations/summary';
import { __resetTransits, noteCharacteristic } from '@/lib/transit';
import type { HomeKitAccessory } from '@/lib/graphql/types';

window.matchMedia = window.matchMedia || (((query: string) => ({
  matches: false, media: query, onchange: null,
  addListener: () => {}, removeListener: () => {},
  addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia);
vi.mock('@/lib/config', () => ({ isCommunity: false, config: { version: 'test', isStaging: false } }));
vi.mock('@/lib/accessoryRefresh', () => ({ requestAccessoryRefresh: vi.fn() }));
vi.mock('@/contexts/DealsContext', () => ({ useDeals: () => ({ isTracked: () => false, openPriceHistory: vi.fn() }) }));
vi.mock('@/contexts/HistoryContext', () => ({
  useHistory: () => ({ historyAvailable: () => false, analyticsAvailable: false, analyticsAvailableFor: () => false }),
}));
vi.mock('../VirtualAccessoryEditContext', () => ({
  useVirtualAccessoryEditor: () => undefined, useVirtualAccessoryRemover: () => undefined,
}));

const garage = (values: Record<string, unknown>): HomeKitAccessory => ({
  id: 'G1', name: 'Garage', roomName: 'Garage', isReachable: true,
  services: [{
    id: 's', name: 'Garage', serviceType: 'garage_door_opener',
    characteristics: Object.entries(values).map(([characteristicType, value]) => ({
      id: characteristicType, characteristicType, value, isReadable: true, isWritable: characteristicType.startsWith('target_'),
    })),
  }],
} as unknown as HomeKitAccessory);

const show = (accessory: HomeKitAccessory) => {
  const onSlider = vi.fn();
  render(<GarageDoorWidget accessory={accessory} expanded onSlider={onSlider} onToggle={vi.fn()} getEffectiveValue={(_a, _c, v) => v} />);
  return onSlider;
};
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

beforeEach(() => __resetTransits());
afterEach(cleanup);

describe('what a garage door is doing', () => {
  it.each([[0, 'open'], [1, 'closed'], [2, 'opening'], [3, 'closing'], [4, 'stopped'], ['0', 'open'], ['1', 'closed']])('%j is %s', (value, state) => {
    expect(garageStateOf(garage({ current_door_state: value, target_door_state: 1 })).state).toBe(state);
  });

  it.each([{}, { current_door_state: null }, { current_door_state: '' }, { current_door_state: 9 }, { target_door_state: 1 }])('%j is unknown, never closed', (values) => {
    expect(garageStateOf(garage(values)).state).toBe('unknown');
  });

  it('keeps a real position where there is no door state', () => {
    expect(garageStateOf(garage({ current_position: 40, target_position: 40 }))).toEqual({
      state: 'open', openness: 40, control: { type: 'target_position', open: 100, close: 0 },
    });
    expect(garageStateOf(garage({ current_position: 0, target_position: 0 })).state).toBe('closed');
  });

  it('is on its way from the moment it is told, until it says otherwise', () => {
    const held: Record<string, unknown> = { current_door_state: 1, target_door_state: 1 };
    noteCharacteristic('G1', 'target_door_state', 0, (type) => held[type]);
    expect(garageStateOf(garage(held)).state).toBe('opening');
    noteCharacteristic('G1', 'current_door_state', 2, (type) => held[type]);
    expect(garageStateOf(garage({ ...held, current_door_state: 2 })).state).toBe('opening');
    noteCharacteristic('G1', 'current_door_state', 4, (type) => held[type]);
    expect(garageStateOf(garage({ ...held, current_door_state: 4 })).state).toBe('stopped');
  });
});

describe('the garage door tile', () => {
  it('opens and closes through target_door_state', () => {
    const onSlider = show(garage({ current_door_state: 1, target_door_state: 1 }));
    expect(button('Close').disabled).toBe(true);
    fireEvent.click(button('Open'));
    expect(onSlider).toHaveBeenLastCalledWith('G1', 'target_door_state', 0);
    fireEvent.click(button('Closed'));
    expect(onSlider).toHaveBeenLastCalledWith('G1', 'target_door_state', 0);
  });

  it('an open door closes', () => {
    const onSlider = show(garage({ current_door_state: 0, target_door_state: 0 }));
    fireEvent.click(button('Close'));
    expect(onSlider).toHaveBeenLastCalledWith('G1', 'target_door_state', 1);
  });

  it('says so when the relay gives nothing to control it with', () => {
    const onSlider = show(garage({ current_door_state: 0 }));
    expect(screen.getByTestId('garage-read-only')).toBeTruthy();
    expect(button('Open').disabled).toBe(true);
    fireEvent.click(button('Open'));
    expect(onSlider).not.toHaveBeenCalled();
  });

  it('an unknown door offers both, and does not guess', () => {
    show(garage({ current_door_state: null, target_door_state: 1 }));
    expect(button('Unknown').disabled).toBe(true);
    expect(button('Open').disabled).toBe(false);
    expect(button('Close').disabled).toBe(false);
  });

  it('still moves one with a position', () => {
    const onSlider = show(garage({ current_position: 40, target_position: 40 }));
    fireEvent.click(button('Open'));
    expect(onSlider).toHaveBeenLastCalledWith('G1', 'target_position', 100);
  });
});

it('door states are words wherever they are listed', () => {
  expect(formatCharacteristicValue('current_door_state', 4)).toBe('Stopped');
  expect(formatValue('1', 'target_door_state')).toBe('Closed');
  expect(actionPhrase('target_door_state', '0')).toBe('Open');
  expect(actionPhrase('target_door_state', 1)).toBe('Close');
});
