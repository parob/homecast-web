// @vitest-environment jsdom
//
// A place's measures: a board of cards, and one of them opened out.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';
import RoomStackView from '../RoomStackView';
import {
  seriesCacheKey,
  seriesCacheGeneration,
  setCachedSeries,
  __resetSeriesCacheForTests,
} from '@/history/seriesCache';
import type { AccessoryInfoEntry } from '@/history/categories';
import type { HistorySeriesInfo, HistorySeriesData } from '@/lib/graphql/types';
import type { AnalyticsSettings } from '../scope';

const HOME = 'HOME-1';
const RANGE = 24 * 3_600_000;
const WINDOW_END = 1_700_000_100_000;
const FROM = WINDOW_END - RANGE;
const HOUR = 3_600_000;

const info = (accessoryId: string, characteristicType: string) => ({
  accessoryId, characteristicType, enabled: true, kind: 'numeric', unit: '°',
} as unknown as HistorySeriesInfo);

const hold = (accessoryId: string, characteristicType: string, values: number[]) => setCachedSeries(
  seriesCacheKey(HOME, accessoryId, characteristicType, FROM, WINDOW_END, 500),
  {
    accessoryId, characteristicType, kind: 'numeric', unit: '°', resolution: 'raw',
    prevValue: values[0], prevValueText: null,
    points: values.slice(1).map((v, i) => ({ ts: FROM + (i + 1) * HOUR, min: v, avg: v, max: v, last: v, count: 1 })),
    states: [], stateBuckets: [],
  } as unknown as HistorySeriesData,
  seriesCacheGeneration(),
);

const ACCESSORIES = new Map<string, AccessoryInfoEntry>([
  ['ACC-K', { name: 'Kitchen Sensor', room: 'Kitchen' } as AccessoryInfoEntry],
  ['ACC-H', { name: 'Hall Air Conditioner', room: 'Hall' } as AccessoryInfoEntry],
]);
const SERIES = [
  info('ACC-K', 'current_temperature'),
  info('ACC-H', 'current_temperature'),
  info('ACC-K', 'relative_humidity'),
  info('ACC-K', 'target_temperature'),
];

const show = (props: Partial<Parameters<typeof RoomStackView>[0]> = {}) => render(
  <MockedProvider mocks={[]}>
    <RoomStackView
      homeId={HOME}
      mock={false}
      roomSeries={SERIES}
      room={null}
      byRoom
      accessoryInfo={ACCESSORIES}
      groups={[]}
      settings={{ rangeMs: RANGE, windowEnd: WINDOW_END } as AnalyticsSettings}
      place="County Hall"
      {...props}
    />
  </MockedProvider>,
);

beforeEach(() => {
  __resetSeriesCacheForTests();
  hold('ACC-K', 'current_temperature', [18, 18.5, 19.2]);
  // An air conditioner with nothing to report says 0 between its readings.
  hold('ACC-H', 'current_temperature', [16, 0, 15.3, 0, 16]);
  hold('ACC-K', 'relative_humidity', [50, 55]);
  hold('ACC-K', 'target_temperature', [21]);
});
afterEach(cleanup);

describe('the board', () => {
  it('has a card for each thing measured, a line per room, each named with what it reads', () => {
    show();
    const temperature = within(screen.getByTestId('measure-card-temperature'));
    expect(temperature.getByText('Temperature')).toBeTruthy();
    // Lowest is the hall's real 15.3°, not the 0° it never was.
    expect(temperature.getByText('2 rooms, from 2 sensors · 15.3° to 19.2°')).toBeTruthy();
    expect(temperature.getByText('Hall').closest('li')?.textContent).toContain('16°');
    expect(temperature.getByText('Kitchen').closest('li')?.textContent).toContain('19.2°');
    // Humidity is its own card, on its own scale: never a line on this one.
    expect(screen.getByTestId('measure-card-humidity')).toBeTruthy();
    expect(temperature.queryByText(/%/)).toBeNull();
  });

  it('opens a measure from its card', () => {
    const onMeasure = vi.fn();
    show({ onMeasure });
    fireEvent.click(within(screen.getByTestId('measure-card-temperature')).getByRole('button'));
    expect(onMeasure).toHaveBeenCalledWith('temperature');
  });
});

describe('one measure opened out', () => {
  it('says where each line has been, and what it left out', () => {
    show({ measure: 'temperature' });
    const focus = within(screen.getByTestId('measure-focus-temperature'));
    expect(focus.getByText('15.3° to 16°, average 15.9°')).toBeTruthy();
    expect(focus.getByText(/2 readings of 0° left out/)).toBeTruthy();
    // Only this measure is here.
    expect(screen.queryByTestId('measure-card-humidity')).toBeNull();
  });

  it('hides and shows a line from its name, and goes back to the place', () => {
    const onMeasure = vi.fn();
    show({ measure: 'temperature', onMeasure });
    const focus = within(screen.getByTestId('measure-focus-temperature'));
    const hall = focus.getByText('Hall').closest('button')!;
    expect(hall.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(hall);
    expect(focus.getByText('Hall').closest('button')!.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(focus.getByRole('button', { name: 'County Hall' }));
    expect(onMeasure).toHaveBeenCalledWith(null);
  });

  it('offers targets where there are some, as a dashed line in the room\'s colour', () => {
    show({ measure: 'temperature' });
    const focus = within(screen.getByTestId('measure-focus-temperature'));
    expect(focus.queryByText('Kitchen target')).toBeNull();
    fireEvent.click(focus.getByRole('button', { name: 'Targets' }));
    expect(focus.getByText('Kitchen target')).toBeTruthy();
  });

  it('offers a comparison only where something can change it', () => {
    show({ measure: 'temperature' });
    expect(screen.queryByRole('button', { name: 'Compare' })).toBeNull();
    cleanup();
    const onSettings = vi.fn();
    show({ measure: 'temperature', onSettings });
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'the day before' }));
    expect(onSettings).toHaveBeenCalledWith({ compare: { kind: 'previous' } });
  });
});
