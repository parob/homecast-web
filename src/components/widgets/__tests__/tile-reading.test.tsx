// @vitest-environment jsdom
//
// A tile's current state is the largest thing on it.
//
// Rob, 2026-12-04: "the current AC temp isnt visible enough on the widget —
// same for other widgets the current status isnt clear enough". The status
// was a 10px line under the name, and an air conditioner showed the room's
// temperature smaller than its own name, under a header that said "21° → 21°"
// in rounded figures. Of five mocked designs he picked A, "the reading, big":
// the name stays where it was and the reading takes the status line's place.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { ThermostatWidget } from '../ThermostatWidget';
import { WidgetCard } from '../WidgetCard';
import { coveringReading, levelReading, openingReading, withLowBattery } from '../shared/TileReading';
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

const readingRow = () => document.querySelector('[data-tile-reading]');

describe('the words a reading uses', () => {
  const resting = (openness: number) => ({ openness, target: openness, moving: false, opening: false, headingKnown: false });

  it('says a blind by how much of the window it covers, as the scene sheet does', () => {
    expect(coveringReading(resting(60))).toEqual({ value: '40%', detail: 'closed' });
    expect(coveringReading(resting(0))).toEqual({ value: 'Closed' });
    expect(coveringReading(resting(100))).toEqual({ value: 'Open' });
  });

  it('says where a moving blind is and where it is going', () => {
    // The reading leads and the heading follows, as a thermostat's does.
    expect(coveringReading({ openness: 60, target: 0, moving: true, opening: false, headingKnown: true }))
      .toEqual({ value: '40%', detail: '→ closed' });
    expect(coveringReading({ openness: 60, target: 100, moving: true, opening: true, headingKnown: true }))
      .toEqual({ value: '40%', detail: '→ open' });
    // At an end stop and told to leave it: a number, because "Open → closed"
    // puts the word for where it is not next to the word for where it is going.
    expect(coveringReading({ openness: 100, target: 0, moving: true, opening: false, headingKnown: true }))
      .toEqual({ value: '0%', detail: '→ closed' });
  });

  it('says only the direction when the target held is not where the blind is going', () => {
    expect(coveringReading({ openness: 60, target: 100, moving: true, opening: false, headingKnown: false }))
      .toEqual({ value: '40%', detail: 'closing' });
  });

  it('reads a door on its way by how far open it is', () => {
    expect(openingReading({ openness: 30, target: 100, opening: true, headingKnown: true }))
      .toEqual({ value: '30%', detail: '→ open' });
  });

  it('gives a level as the number alone, and Off when off', () => {
    expect(levelReading(true, 80)).toEqual({ value: '80%' });
    expect(levelReading(true, null)).toEqual({ value: 'On' });
    expect(levelReading(false, 80)).toEqual({ value: 'Off' });
  });

  it('adds a low battery after the reading, and nothing otherwise', () => {
    const plain = { value: 'Closed' };
    expect(withLowBattery(plain, false)).toBe(plain);
    render(<>{withLowBattery({ value: '40%', detail: 'closed' }, true).detail}</>);
    expect(document.body.textContent).toBe('closed · Battery low');
    // Its own colour: the tile repaints every other span grey.
    expect(screen.getByText('Battery low').hasAttribute('data-status-badge')).toBe(true);
  });
});

function tile(props: Partial<React.ComponentProps<typeof WidgetCard>> = {}) {
  render(
    <WidgetCard
      title="Front Door"
      subtitle="Unlocked · Battery 80%"
      reading={{ value: 'Unlocked', alert: 'warn' }}
      icon={<span />}
      compact
      {...props}
    />,
  );
}

describe('a tile with a reading', () => {
  it('shows the reading in place of the subtitle', () => {
    tile();
    expect(readingRow()?.textContent).toBe('Unlocked');
    expect(screen.queryByText('Unlocked · Battery 80%')).toBeNull();
  });

  it('marks a reading that wants you, so the tile can colour it', () => {
    tile();
    expect(screen.getByText('Unlocked').getAttribute('data-alert')).toBe('warn');
  });

  it('says No Response where the reading would be, without its alert', () => {
    tile({ isReachable: false });
    expect(readingRow()?.textContent).toBe('No Response');
    expect(screen.getByText('No Response').hasAttribute('data-alert')).toBe(false);
  });

  it('keeps the sentence in the open panel, where the controls show the number', () => {
    tile({ compact: false, expanded: true });
    expect(readingRow()).toBeNull();
    expect(screen.getByText('Unlocked · Battery 80%')).toBeTruthy();
  });

  it('shows the subtitle as before when it has no reading', () => {
    tile({ reading: undefined, subtitle: 'Button' });
    expect(readingRow()).toBeNull();
    expect(screen.getByText('Button')).toBeTruthy();
  });
});

function char(type: string, value: unknown, writable = true, extra: Record<string, unknown> = {}) {
  return {
    id: `c-${type}`, characteristicType: type, value,
    isReadable: true, isWritable: writable, ...extra,
    __typename: 'HomeKitCharacteristic',
  };
}

/** The review's case: an air conditioner cooling a hot room down to 24°. */
function airConditioner(active: 0 | 1, cooling = 24) {
  return {
    id: 'acc-ac',
    name: 'Living Room AC',
    category: 'AirConditioner',
    isReachable: true,
    services: [{
      id: 'acc-ac:svc',
      name: 'Living Room AC',
      serviceType: 'heater_cooler',
      characteristics: [
        char('active', active),
        char('target_heater_cooler_state', 2, true, { characteristic: { validValues: [0, 1, 2] } }),
        char('current_heater_cooler_state', active ? 3 : 0, false),
        char('current_temperature', 28.8, false),
        char('cooling_threshold', cooling, true, { characteristic: { minValue: 10, maxValue: 35 } }),
        char('heating_threshold', 20, true, { characteristic: { minValue: 10, maxValue: 35 } }),
      ],
      __typename: 'HomeKitService',
    }],
    __typename: 'HomeKitAccessory',
  };
}

function renderAc(active: 0 | 1, cooling?: number) {
  render(<ThermostatWidget {...({
    accessory: airConditioner(active, cooling),
    getEffectiveValue: (_i: string, _c: string, v: unknown) => v,
    onSetValue: () => {},
    onSlider: () => {},
    onToggle: () => {},
    iconStyle: 'colourful',
    compact: true,
  } as unknown as WidgetProps)} />);
}

describe('an air conditioner tile', () => {
  it('reads the room big, and where it is taking it small', () => {
    renderAc(1);
    expect(readingRow()?.textContent).toBe('28.8° → 24°');
    expect(screen.getByText('28.8°').className).toMatch(/text-lg/);
  });

  it('keeps a half-degree setting a half degree', () => {
    renderAc(1, 23.5);
    expect(readingRow()?.textContent).toBe('28.8° → 23.5°');
  });

  it('says it is off beside the room when it is off', () => {
    renderAc(0);
    expect(readingRow()?.textContent).toBe('28.8° Off');
  });

  it('keeps the mode in its corner, picked, while it runs', () => {
    renderAc(1);
    expect(screen.getByRole('button', { name: 'Cool' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Off' }).getAttribute('aria-pressed')).toBe('false');
    // The rounded "29° → 24°" the corner used to carry is gone.
    expect((document.body.textContent ?? '').match(/28\.8|29°/g)).toEqual(['28.8']);
  });
});
