// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { getDeviceSettings } from '@/lib/graphql/types';
import { AppearanceSection } from '../AppearanceSection';
import { SettingsLayoutProvider } from '../kit';

/**
 * Appearance is how this device draws Homecast: how text and tiles are sized,
 * then what a home's screen shows. For a week it was three rows, with the
 * other six held at their defaults; they are offered again, and what was
 * stored for them is read as it was saved.
 */

function renderAppearance(props: Record<string, unknown> = {}, phone = false) {
  const noop = vi.fn();
  return render(
    <SettingsLayoutProvider value={{ phone, navigate: vi.fn() }}>
      <AppearanceSection
        theme="homecast"
        changeTheme={vi.fn()}
        fontSize="medium"
        changeFontSize={noop}
        compactMode={false}
        toggleCompactMode={noop}
        tabBarMode="regular"
        changeTabBarMode={noop}
        groupByRoom
        toggleGroupByRoom={noop}
        hideAccessoryCounts
        toggleHideAccessoryCounts={noop}
        showHomeStatus
        toggleShowHomeStatus={noop}
        hideInfoDevices
        toggleHideInfoDevices={noop}
        autoBackgrounds
        toggleAutoBackgrounds={noop}
        fullWidth
        toggleFullWidth={noop}
        settingSaveError={null}
        isInMacApp={false}
        isInMobileApp={false}
        {...props}
      />
    </SettingsLayoutProvider>,
  );
}

const group = (id: string) => within(screen.getByTestId('appearance-settings').querySelector(`[data-settings-group="${id}"]`) as HTMLElement);
const switches = (id: string) => group(id).getAllByRole('switch').map(s => s.getAttribute('aria-label'));

afterEach(cleanup);

describe('AppearanceSection', () => {
  it('sizes text and tiles in a first card under no heading', () => {
    renderAppearance();
    expect(screen.getByRole('heading', { name: 'Appearance' })).toBeTruthy();
    expect(group('appearance').queryByRole('heading')).toBeNull();
    expect(group('appearance').getByRole('radiogroup', { name: 'Text size' })).toBeTruthy();
    expect(switches('appearance')).toEqual(['Compact tiles', 'Full width']);
  });

  it('offers the themes, and drops Compact tiles under the one with a single tile size', () => {
    const changeTheme = vi.fn();
    renderAppearance({ changeTheme });
    fireEvent.click(group('appearance').getByRole('radio', { name: 'Apple Home' }));
    expect(changeTheme).toHaveBeenCalledWith('apple-home');
    cleanup();
    renderAppearance({ theme: 'apple-home' });
    expect(switches('appearance')).toEqual(['Full width']);
  });

  it('lists what a home screen shows under Home screen', () => {
    renderAppearance();
    expect(group('home-screen').getByText('Home screen')).toBeTruthy();
    expect(switches('home-screen')).toEqual([
      'Group by room', 'Show counts', 'Home status', 'Hide info-only accessories', 'Room pictures',
    ]);
  });

  it('offers the tab bar on a phone, where the bar is, with what the choice draws behind its ⓘ', () => {
    renderAppearance({ tabBarMode: 'compact' }, true);
    const row = screen.getByTestId('appearance-tab-bar');
    expect(within(row).getByRole('radiogroup', { name: 'Tab bar' })).toBeTruthy();
    expect(row.textContent).not.toContain('under each icon');
    fireEvent.click(within(row).getByTestId('settings-info'));
    expect(screen.getByText('Compact: name under each icon.')).toBeTruthy();
    cleanup();
    renderAppearance();
    expect(screen.queryByTestId('appearance-tab-bar')).toBeNull();
  });

  it('offers Full width only in a browser window', () => {
    renderAppearance();
    expect(screen.getByRole('switch', { name: 'Full width' })).toBeTruthy();
    for (const where of [{ isInMacApp: true }, { isInMobileApp: true }]) {
      cleanup();
      renderAppearance(where);
      expect(screen.queryByRole('switch', { name: 'Full width' })).toBeNull();
    }
    cleanup();
    renderAppearance({}, true);
    expect(screen.queryByRole('switch', { name: 'Full width' })).toBeNull();
  });

  it('keeps every explanation one tap away, and none on the page', () => {
    renderAppearance();
    expect(screen.queryByText(/Bridges, range extenders/)).toBeNull();
    expect(screen.queryByText(/A picture behind each room/)).toBeNull();
    const row = screen.getByText('Room pictures').closest('div[class*="min-h"]') as HTMLElement;
    fireEvent.click(within(row).getByTestId('settings-info'));
    expect(screen.getByText('A picture behind each room, until you choose one of your own.')).toBeTruthy();
  });

  it('changes each setting through its own control', () => {
    const fns = {
      changeFontSize: vi.fn(), toggleCompactMode: vi.fn(), changeTabBarMode: vi.fn(), toggleGroupByRoom: vi.fn(),
      toggleHideAccessoryCounts: vi.fn(), toggleShowHomeStatus: vi.fn(), toggleHideInfoDevices: vi.fn(),
      toggleAutoBackgrounds: vi.fn(), toggleFullWidth: vi.fn(),
    };
    renderAppearance(fns);
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Text size' })).getByRole('radio', { name: 'Large' }));
    expect(fns.changeFontSize).toHaveBeenCalledWith('large');
    const flip = (name: string) => fireEvent.click(screen.getByRole('switch', { name }));
    flip('Compact tiles');
    expect(fns.toggleCompactMode).toHaveBeenCalledWith(true);
    flip('Full width');
    expect(fns.toggleFullWidth).toHaveBeenCalledWith(false);
    flip('Group by room');
    expect(fns.toggleGroupByRoom).toHaveBeenCalledWith(false);
    flip('Home status');
    expect(fns.toggleShowHomeStatus).toHaveBeenCalledWith(false);
    flip('Hide info-only accessories');
    expect(fns.toggleHideInfoDevices).toHaveBeenCalledWith(false);
    flip('Room pictures');
    expect(fns.toggleAutoBackgrounds).toHaveBeenCalledWith(false);
    cleanup();
    renderAppearance(fns, true);
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Tab bar' })).getByRole('radio', { name: 'Icons' }));
    expect(fns.changeTabBarMode).toHaveBeenCalledWith('icon');
  });

  it('shows counts when they are not hidden: the switch is the opposite of what is stored', () => {
    const toggleHideAccessoryCounts = vi.fn();
    renderAppearance({ hideAccessoryCounts: true, toggleHideAccessoryCounts });
    const counts = screen.getByRole('switch', { name: 'Show counts' });
    expect(counts.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(counts);
    expect(toggleHideAccessoryCounts).toHaveBeenCalledWith(false);
  });

  it('shows a failed save beside the setting that failed', () => {
    renderAppearance({ settingSaveError: 'groupByRoom' });
    const row = screen.getByText('Group by room').closest('div[class*="min-h"]') as HTMLElement;
    expect(within(row).getByText('Failed to save')).toBeTruthy();
    expect(screen.getAllByText('Failed to save')).toHaveLength(1);
  });
});

describe('stored display settings', () => {
  const changed = {
    tabBarMode: 'icon', groupByRoom: false, hideAccessoryCounts: false,
    showHomeStatus: false, hideInfoDevices: false, fullWidth: false,
  } as const;

  it('are read as they were saved for this device', () => {
    const display = getDeviceSettings({ devices: { d1: { ...changed, fontSize: 'large', compactMode: true } } }, 'd1');
    expect(display).toMatchObject({ ...changed, fontSize: 'large', compactMode: true });
  });

  it('are read as they were saved in the older flat settings too', () => {
    const display = getDeviceSettings({ ...changed, autoBackgrounds: false }, 'unknown-device');
    expect(display).toMatchObject({ ...changed, autoBackgrounds: false });
  });

  it('say nothing for a setting that was never saved, which leaves the dashboard at its default', () => {
    expect(getDeviceSettings({ devices: { d1: { fontSize: 'small' } } }, 'd1')).toEqual({ fontSize: 'small' });
  });
});
