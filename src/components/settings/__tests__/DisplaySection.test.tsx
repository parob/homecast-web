// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DisplaySection } from '../DisplaySection';

/**
 * Display leads with three settings and folds the rest away. The fold is only
 * worth having if it loses nothing: every setting must still be reachable, and
 * a save that fails inside it must not fail out of sight.
 */

const TOP = ['Text size', 'Compact view', 'Tab bar'];
const MORE = [
  'Show counts',
  'Group by room',
  'Home status',
  'Full width',
  'Auto backgrounds',
  'Hide info-only accessories',
  'Smart Deals',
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
      smartDeals={{ enabled: true, locked: false, onChange: noop, onUpgrade: noop }}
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

afterEach(cleanup);

describe('DisplaySection', () => {
  it('opens on three settings, with the rest folded away', () => {
    renderDisplay();
    for (const title of TOP) expect(screen.getByText(title)).toBeTruthy();
    for (const title of MORE) expect(screen.queryByText(title)).toBeNull();
    expect(screen.getByTestId('display-more-toggle').getAttribute('aria-expanded')).toBe('false');
  });

  it('says what is inside the fold while it is closed', () => {
    renderDisplay();
    const toggle = screen.getByTestId('display-more-toggle');
    expect(toggle.textContent).toContain('info-only accessories');
    expect(toggle.textContent).toContain('Smart Deals');
  });

  it('shows every other setting once opened, and loses none', () => {
    renderDisplay();
    fireEvent.click(screen.getByTestId('display-more-toggle'));
    for (const title of [...TOP, ...MORE]) expect(screen.getByText(title)).toBeTruthy();
    expect(screen.getAllByRole('switch')).toHaveLength(1 + MORE.length);
  });

  it('leaves out what does not apply, in the fold and in its summary', () => {
    renderDisplay({ isInMacApp: true, smartDeals: null });
    const toggle = screen.getByTestId('display-more-toggle');
    expect(toggle.textContent).not.toContain('full width');
    expect(toggle.textContent).not.toContain('Smart Deals');
    fireEvent.click(toggle);
    expect(screen.queryByText('Full width')).toBeNull();
    expect(screen.queryByText('Smart Deals')).toBeNull();
  });

  it('opens itself when a save inside it fails', () => {
    renderDisplay({ settingSaveError: 'groupByRoom' });
    expect(screen.getByText('Group by room')).toBeTruthy();
    expect(screen.getByText('Failed to save')).toBeTruthy();
  });

  it('stays closed when the failed save is one of the three on top', () => {
    renderDisplay({ settingSaveError: 'compactMode' });
    expect(screen.getByText('Failed to save')).toBeTruthy();
    expect(screen.queryByText('Group by room')).toBeNull();
  });

  it('calls an accessory an accessory', () => {
    renderDisplay();
    fireEvent.click(screen.getByTestId('display-more-toggle'));
    expect(document.body.textContent).not.toMatch(/devices?\b/i);
  });
});
