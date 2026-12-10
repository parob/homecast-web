// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { FIXED_DEVICE_SETTINGS, getDeviceSettings } from '@/lib/graphql/types';
import { AppearanceSection } from '../AppearanceSection';

/**
 * Appearance is three rows: the switches that change how everything looks.
 * The six Display used to carry beside them are fixed at their defaults where
 * stored settings are read, so a person who had changed one gets the default.
 */

function renderAppearance(props: Record<string, unknown> = {}) {
  const noop = vi.fn();
  return render(
    <AppearanceSection
      fontSize="medium"
      changeFontSize={noop}
      compactMode={false}
      toggleCompactMode={noop}
      autoBackgrounds
      toggleAutoBackgrounds={noop}
      settingSaveError={null}
      {...props}
    />,
  );
}

afterEach(cleanup);

describe('AppearanceSection', () => {
  it('has exactly three controls: text size, compact tiles and room pictures', () => {
    renderAppearance();
    expect(screen.getByRole('heading', { name: 'Appearance' })).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Text size' })).toBeTruthy();
    expect(screen.getAllByRole('switch').map(s => s.getAttribute('aria-label'))).toEqual(['Compact tiles', 'Room pictures']);
  });

  it('is one card of three plainly named rows, with no heading and no line of explanation', () => {
    renderAppearance();
    const card = within(screen.getByTestId('appearance-settings').querySelector('[data-settings-group="appearance"]') as HTMLElement);
    expect(card.queryByRole('heading')).toBeNull();
    // The old name needed a sentence under it; neither is on the page now.
    expect(screen.queryByText('Automatic backgrounds')).toBeNull();
    expect(screen.queryByText(/A picture for each room/)).toBeNull();
    expect(screen.queryByText(/A picture behind each room/)).toBeNull();
  });

  it('keeps what Room pictures means one tap away, behind its ⓘ', () => {
    renderAppearance();
    const row = screen.getByText('Room pictures').closest('div[class*="min-h"]') as HTMLElement;
    // The only row that carries one: text size and compact tiles say it all.
    expect(screen.getAllByTestId('settings-info')).toHaveLength(1);
    fireEvent.click(within(row).getByTestId('settings-info'));
    expect(screen.getByText('A picture behind each room, until you choose one of your own.')).toBeTruthy();
  });

  it('no longer offers the switches that were fixed at their defaults', () => {
    renderAppearance();
    for (const gone of ['Tab bar', 'Group by room', 'Show counts', 'Home status', 'Hide info-only accessories', 'Full width', 'Homecast scenes', 'Smart Deals']) {
      expect(screen.queryByText(gone)).toBeNull();
    }
  });

  it('changes each setting through its own control', () => {
    const changeFontSize = vi.fn();
    const toggleCompactMode = vi.fn();
    const toggleAutoBackgrounds = vi.fn();
    renderAppearance({ changeFontSize, toggleCompactMode, toggleAutoBackgrounds });
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Text size' })).getByRole('radio', { name: 'Large' }));
    expect(changeFontSize).toHaveBeenCalledWith('large');
    fireEvent.click(screen.getByRole('switch', { name: 'Compact tiles' }));
    expect(toggleCompactMode).toHaveBeenCalledWith(true);
    fireEvent.click(screen.getByRole('switch', { name: 'Room pictures' }));
    expect(toggleAutoBackgrounds).toHaveBeenCalledWith(false);
  });

  it('shows a failed save beside the setting that failed', () => {
    renderAppearance({ settingSaveError: 'compactMode' });
    const row = screen.getByText('Compact tiles').closest('div[class*="min-h"]') as HTMLElement;
    expect(within(row).getByText('Failed to save')).toBeTruthy();
    expect(screen.getAllByText('Failed to save')).toHaveLength(1);
  });
});

describe('the display settings that are no longer offered', () => {
  const changed = {
    tabBarMode: 'icon', groupByRoom: false, hideAccessoryCounts: false,
    showHomeStatus: false, hideInfoDevices: false, fullWidth: false,
  } as const;

  it('read as their defaults, whatever was stored for this device', () => {
    const display = getDeviceSettings({ devices: { d1: { ...changed, fontSize: 'large', compactMode: true } } }, 'd1');
    expect(display).toMatchObject(FIXED_DEVICE_SETTINGS);
    // The three that are still offered keep what was chosen.
    expect(display.fontSize).toBe('large');
    expect(display.compactMode).toBe(true);
  });

  it('read as their defaults from the older flat settings too', () => {
    const display = getDeviceSettings({ ...changed, autoBackgrounds: false }, 'unknown-device');
    expect(display).toMatchObject(FIXED_DEVICE_SETTINGS);
    expect(display.autoBackgrounds).toBe(false);
  });

  it('are the defaults the dashboard has always started from', () => {
    expect(FIXED_DEVICE_SETTINGS).toEqual({
      tabBarMode: 'regular', groupByRoom: true, hideAccessoryCounts: true,
      showHomeStatus: true, hideInfoDevices: true, fullWidth: true,
    });
  });
});
