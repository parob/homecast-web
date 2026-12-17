// @vitest-environment jsdom
//
// The account pages start below whatever overlaps the top of the screen.
//
// The page is laid out edge to edge (`viewport-fit=cover`), and this frame
// has no AppHeader to carry the inset for it. Without one the logo was drawn
// underneath the iPhone's status bar, through the clock.
//
// jsdom does no layout and resolves no `env()`, so the assertion is on the
// inset the frame asks for; the pixels were checked in a browser.
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthShell, AuthLoading } from '../AuthShell';
import { MAC_APP_TITLEBAR_INSET_PX } from '@/lib/platform';

type NativeWindow = Window & { isHomecastMacApp?: boolean };

function renderShell(ui = <AuthShell>form</AuthShell>) {
  render(<MemoryRouter>{ui}</MemoryRouter>);
  return screen.getByTestId('auth-shell');
}

describe('AuthShell top inset', () => {
  afterEach(() => {
    cleanup();
    delete (window as NativeWindow).isHomecastMacApp;
  });

  it('starts below the status bar', () => {
    expect(renderShell().style.paddingTop).toBe('var(--safe-area-top, 0px)');
  });

  it('does the same while there is nothing to show yet', () => {
    expect(renderShell(<AuthLoading />).style.paddingTop).toBe('var(--safe-area-top, 0px)');
  });

  it('keeps clear of the home indicator and a landscape notch', () => {
    const shell = renderShell();
    expect(shell.className).toContain('safe-area-bottom');
    expect(shell.className).toContain('safe-area-x');
  });

  it('uses the title-bar inset alone in the Mac app', () => {
    (window as NativeWindow).isHomecastMacApp = true;
    expect(renderShell().style.paddingTop).toBe(`${MAC_APP_TITLEBAR_INSET_PX}px`);
  });
});
