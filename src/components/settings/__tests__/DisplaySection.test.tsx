// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';

// The per-home Homecast scenes switch reads that home's layout. Stand the hook
// in so these tests are about the page, not about Apollo.
const updateLayout = vi.fn(() => Promise.resolve());
vi.mock('@/hooks/useEntityLayout', () => ({
  useHomeLayout: () => ({ layout: null, updateLayout, loading: false }),
}));
// Choose lists the Homecast scenes a home's accessories make possible; two
// lights are enough for "All lights" to be one of them.
vi.mock('@apollo/client/react', () => ({
  useQuery: () => ({ data: { accessories: [
    { id: 'l1', name: 'Lamp', category: 'Lightbulb', services: [{ serviceType: 'lightbulb', characteristics: [{ characteristicType: 'on', value: true, isWritable: true }] }] },
    { id: 'l2', name: 'Ceiling', category: 'Lightbulb', services: [{ serviceType: 'lightbulb', characteristics: [{ characteristicType: 'on', value: false, isWritable: true }] }] },
  ] } }),
}));

import { DisplaySection } from '../DisplaySection';

/**
 * Display is three headed groups. Grouping is only worth having if it loses
 * nothing: every setting is on the page without opening anything, and a save
 * that fails shows its error beside the setting it belongs to.
 */

const TEXT = ['Text size', 'Compact view', 'Tab bar'];
const HOME_SCREEN = [
  'Group by room',
  'Show counts',
  'Home status',
  'Hide info-only accessories',
  'Auto backgrounds',
];

function renderDisplay(props: Record<string, unknown> = {}) {
  const noop = vi.fn();
  return render(
    <DisplaySection
      hideInfoDevices={false}
      toggleHideInfoDevices={noop}
      hideAccessoryCounts={false}
      toggleHideAccessoryCounts={noop}
      groupByRoom
      toggleGroupByRoom={noop}
      showHomeStatus
      toggleShowHomeStatus={noop}
      layoutMode="masonry"
      changeLayoutMode={noop}
      fullWidth={false}
      toggleFullWidth={noop}
      compactMode={false}
      toggleCompactMode={noop}
      tabBarMode="regular"
      changeTabBarMode={noop}
      fontSize="medium"
      changeFontSize={noop}
      iconStyle="colourful"
      changeIconStyle={noop}
      autoBackgrounds
      toggleAutoBackgrounds={noop}
      settingSaveError={null}
      isInMacApp={false}
      isInMobileApp={false}
      {...props}
    />,
  );
}

const group = (id: string) => document.querySelector(`[data-settings-group="${id}"]`) as HTMLElement;

afterEach(() => { cleanup(); updateLayout.mockClear(); });

describe('DisplaySection', () => {
  it('shows every setting without opening anything', () => {
    renderDisplay();
    for (const title of [...TEXT, ...HOME_SCREEN, 'Full width']) expect(screen.getByText(title)).toBeTruthy();
    // Compact view, the five home-screen switches, and Full width.
    expect(screen.getAllByRole('switch')).toHaveLength(1 + HOME_SCREEN.length + 1);
  });

  it('puts each setting under the heading it belongs to', () => {
    renderDisplay();
    for (const title of TEXT) expect(within(group('text')).getByText(title)).toBeTruthy();
    for (const title of HOME_SCREEN) expect(within(group('home-screen')).getByText(title)).toBeTruthy();
    expect(within(group('window')).getByText('Full width')).toBeTruthy();
  });

  it('leaves out the browser window group inside an app', () => {
    renderDisplay({ isInMacApp: true });
    expect(screen.queryByText('Full width')).toBeNull();
    expect(group('window')).toBeNull();
  });

  it('no longer carries Smart Deals, which is set on Plan', () => {
    renderDisplay();
    expect(screen.queryByText('Smart Deals')).toBeNull();
  });

  it('changes text size and tab bar through one control each', () => {
    const changeFontSize = vi.fn();
    const changeTabBarMode = vi.fn();
    renderDisplay({ changeFontSize, changeTabBarMode });
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Text size' })).getByRole('radio', { name: 'Large' }));
    expect(changeFontSize).toHaveBeenCalledWith('large');
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Tab bar' })).getByRole('radio', { name: 'Icons' }));
    expect(changeTabBarMode).toHaveBeenCalledWith('icon');
  });

  it('shows a failed save beside the setting that failed', () => {
    renderDisplay({ settingSaveError: 'groupByRoom' });
    const row = screen.getByText('Group by room').closest('div[class*="min-h"]') as HTMLElement;
    expect(within(row).getByText('Failed to save')).toBeTruthy();
    expect(screen.getAllByText('Failed to save')).toHaveLength(1);
  });

  it('offers Homecast scenes as one switch when there is one home', () => {
    renderDisplay({ homes: [{ id: 'h1', name: 'County Hall' }] });
    expect(screen.getByText('Homecast scenes')).toBeTruthy();
    expect(screen.queryByText('County Hall')).toBeNull();
    expect(screen.getAllByTestId('homecast-scenes-switch')).toHaveLength(1);
  });

  it('offers Homecast scenes per home when there are several, and saves to that home', () => {
    renderDisplay({ homes: [{ id: 'h1', name: 'County Hall' }, { id: 'h2', name: 'Beach House' }] });
    expect(screen.getByText('Homecast scenes')).toBeTruthy();
    const rows = screen.getAllByTestId('homecast-scenes-switch');
    expect(rows).toHaveLength(2);
    expect(within(rows[1]).getByText('Beach House')).toBeTruthy();
    fireEvent.click(within(rows[1]).getByRole('switch'));
    expect(updateLayout).toHaveBeenCalledTimes(1);
  });

  it('chooses which Homecast scenes a home shows, from the same catalogue as the home screen', () => {
    renderDisplay({ homes: [{ id: 'h1', name: 'County Hall' }] });
    const row = screen.getByTestId('homecast-scenes-switch');
    expect(row.textContent).toMatch(/\d+ of \d+ shown/);
    fireEvent.click(within(row).getByRole('button', { name: 'Choose Homecast scenes for County Hall' }));
    expect(screen.getByRole('dialog', { name: 'Homecast scenes' })).toBeTruthy();
  });

  it('says nothing about Homecast scenes before any home is known', () => {
    renderDisplay();
    expect(screen.queryByText('Homecast scenes')).toBeNull();
  });

  it('calls an accessory an accessory', () => {
    renderDisplay({ homes: [{ id: 'h1', name: 'County Hall' }] });
    expect(document.body.textContent).not.toMatch(/devices?\b/i);
  });
});
