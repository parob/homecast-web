// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, createEvent } from '@testing-library/react';
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
} from '../dropdown-menu';
import { Button } from '../button';
import { BackgroundContext } from '@/contexts/BackgroundContext';

/**
 * A `native` menu is the web's twin of the menu iOS draws from a bar button.
 * The look is CSS (`.menu-native`, measured off the system menu); what can be
 * pinned here is the contract the CSS hangs on: the class, the appearance it
 * takes from the page, and that it leaves the page alone.
 */
function open(props: Record<string, unknown>, dark = false) {
  render(
    <BackgroundContext.Provider value={{ hasBackground: true, isDarkBackground: dark, effectiveLuminance: null }}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button aria-label="More">⋮</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent {...props}>
          <DropdownMenuLabel>My Home</DropdownMenuLabel>
          <DropdownMenuItem>Rename</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </BackgroundContext.Provider>,
  );
  fireEvent.pointerDown(screen.getByRole('button', { name: 'More' }), { button: 0, ctrlKey: false });
  return screen.getByRole('menu');
}

const scrimEl = () => document.body.querySelector<HTMLElement>('[aria-hidden="true"].fixed.inset-0');

afterEach(cleanup);

describe('native menu', () => {
  it('wears the native glass, in the page\'s own appearance', () => {
    const light = open({ native: true }, false);
    expect(light.className).toContain('menu-native');
    expect(light.getAttribute('data-appearance')).toBe('light');
    cleanup();
    const dark = open({ native: true }, true);
    expect(dark.getAttribute('data-appearance')).toBe('dark');
  });

  it('does nothing to the page behind it, even when asked for a scrim too', () => {
    open({ native: true, scrim: true });
    expect(scrimEl()).toBeNull();
  });

  it('opens over its trigger only when told to', () => {
    expect(open({ native: true }).hasAttribute('data-cover')).toBe(false);
    cleanup();
    // A bar button by default; a heading that is its own trigger says so.
    expect(open({ native: true, cover: true }).getAttribute('data-cover')).toBe('bar');
    cleanup();
    expect(open({ native: true, cover: 'text' }).getAttribute('data-cover')).toBe('text');
    cleanup();
    // `cover` is the native menu's; an ordinary dropdown ignores it.
    expect(open({ cover: true }).hasAttribute('data-cover')).toBe(false);
  });

  it('takes the place of its control while it is open, and gives it back', async () => {
    open({ native: true, cover: true });
    // The page behind an open menu is hidden from the accessibility tree.
    const trigger = screen.getByRole('button', { name: 'More', hidden: true });
    expect(trigger.hasAttribute('data-menu-morphed')).toBe(true);
    // A bare trigger is a heading's words: it gets the fade-and-settle, not
    // the morph out of a control's glass (see `data-morph` in index.css).
    expect(screen.getByRole('menu').getAttribute('data-morph')).toBe('words');
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    // Given back once the commit has shown the menu really went: a ref going
    // null is not enough, Radix re-attaches it while the menu is still open.
    await Promise.resolve();
    expect(trigger.hasAttribute('data-menu-morphed')).toBe(false);
    // The close plays on a copy of the menu; with nothing to animate (no
    // stylesheet here) the copy is not left behind.
    expect(document.querySelector('[data-menu-ghost]')).toBeNull();
    expect(screen.queryByRole('menu')).toBeNull();
    cleanup();
    // A menu that sits beside its trigger leaves the trigger showing.
    open({ native: true });
    expect(screen.getByRole('button', { name: 'More', hidden: true }).hasAttribute('data-menu-morphed')).toBe(false);
  });

  it('replaces the whole plate when its trigger is one button on it', () => {
    render(
      <BackgroundContext.Provider value={{ hasBackground: true, isDarkBackground: true, effectiveLuminance: null }}>
        <div data-menu-source="" data-testid="capsule">
          <button type="button">Search</button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button aria-label="More">⋮</Button></DropdownMenuTrigger>
            <DropdownMenuContent native cover><DropdownMenuItem>Rename</DropdownMenuItem></DropdownMenuContent>
          </DropdownMenu>
        </div>
      </BackgroundContext.Provider>,
    );
    const more = screen.getByRole('button', { name: 'More' });
    fireEvent.pointerDown(more, { button: 0, ctrlKey: false });
    expect(screen.getByTestId('capsule').hasAttribute('data-menu-morphed')).toBe(true);
    expect(more.hasAttribute('data-menu-morphed')).toBe(false);
    // A glass control the menu grows out of keeps the morph.
    expect(screen.getByRole('menu').getAttribute('data-morph')).toBe('control');
  });

  it('does not let the click that opened it choose the row underneath', () => {
    const onSelect = vi.fn();
    const mount = () => {
      render(
        <BackgroundContext.Provider value={{ hasBackground: true, isDarkBackground: true, effectiveLuminance: null }}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button aria-label="More">⋮</Button></DropdownMenuTrigger>
            <DropdownMenuContent native cover><DropdownMenuItem onSelect={onSelect}>Rename</DropdownMenuItem></DropdownMenuContent>
          </DropdownMenu>
        </BackgroundContext.Provider>,
      );
      fireEvent.pointerDown(screen.getByRole('button', { name: 'More' }), { button: 0, ctrlKey: false, clientX: 100, clientY: 20 });
    };
    // Released where it was pressed: the menu opened under the pointer, and
    // the release is the end of that click.
    mount();
    fireEvent.pointerUp(screen.getByRole('menuitem', { name: 'Rename' }), { clientX: 100, clientY: 20 });
    expect(onSelect).not.toHaveBeenCalled();
    cleanup();
    // Pressed, dragged down onto a row, released: that is a choice.
    mount();
    fireEvent.pointerUp(screen.getByRole('menuitem', { name: 'Rename' }), { clientX: 96, clientY: 70 });
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  // CI, 2026-12-06: on a page busy rendering, the release of an ordinary
  // click was handled nearly half a second after the menu opened, read as a
  // press held on purpose, and chose the home under it.
  it('times the release by when it happened, not by when a busy page got to it', () => {
    const onSelect = vi.fn();
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    try {
      render(
        <BackgroundContext.Provider value={{ hasBackground: true, isDarkBackground: true, effectiveLuminance: null }}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button aria-label="More">⋮</Button></DropdownMenuTrigger>
            <DropdownMenuContent native cover><DropdownMenuItem onSelect={onSelect}>Rename</DropdownMenuItem></DropdownMenuContent>
          </DropdownMenu>
        </BackgroundContext.Provider>,
      );
      fireEvent.pointerDown(screen.getByRole('button', { name: 'More' }), { button: 0, ctrlKey: false, clientX: 100, clientY: 20 });
      // Released 200ms after the menu opened, and handled 600ms after.
      now.mockReturnValue(1600);
      const row = screen.getByRole('menuitem', { name: 'Rename' });
      const release = createEvent.pointerUp(row, { clientX: 100, clientY: 20 });
      Object.defineProperty(release, 'timeStamp', { value: 1200 });
      fireEvent(row, release);
      expect(onSelect).not.toHaveBeenCalled();
    } finally {
      now.mockRestore();
    }
  });

  it('marks its section titles for the stylesheet', () => {
    open({ native: true });
    expect(screen.getByText('My Home').hasAttribute('data-menu-label')).toBe(true);
  });

  it('leaves an ordinary dropdown exactly as it was', () => {
    const menu = open({});
    expect(menu.className).not.toContain('menu-native');
    expect(menu.hasAttribute('data-appearance')).toBe(false);
  });
});
