// @vitest-environment jsdom
//
// The ⋯ in an open panel's corner, which is now the one place an accessory's
// actions live (Rob, 2026-12-05, option A of
// https://claude.ai/artifact/C8bzU7d8wTMWM3UQ66nMfe). They were behind ⋯ on
// some panels, a row of words at the foot of others, and on a group gone
// entirely once its members were folded away.
//
// What is pinned here: the order, so the menu reads the same on every panel;
// the words, because the row these replace was once icon-only and reported as
// unreadable (homecast-cloud#162); Delete set apart at the end, because it is
// the one action that cannot be undone; and that choosing an item does not
// also close the panel it was opened from.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { ExpandedActionMenu, type ExpandedAction } from '../ExpandedActionMenu';

afterEach(cleanup);

const ALL: ExpandedAction[] = [
  { key: 'analytics', icon: 'analytics', label: 'Analytics', onClick: () => {} },
  { key: 'prices', icon: 'prices', label: 'Prices', ariaLabel: 'Price & Deals', onClick: () => {} },
  { key: 'edit', icon: 'edit', label: 'Edit', onClick: () => {} },
  { key: 'share', icon: 'share', label: 'Share', onClick: () => {} },
  { key: 'delete', icon: 'delete', label: 'Delete', ariaLabel: 'Delete Virtual Accessory', onClick: () => {} },
];

async function open(title = 'Door Opens Today') {
  fireEvent.pointerDown(screen.getByRole('button', { name: `More for ${title}` }), { button: 0, ctrlKey: false });
  return screen.findByRole('menu');
}

describe('ExpandedActionMenu', () => {
  it('is one ⋯ named for the accessory, not a row of buttons', () => {
    render(<ExpandedActionMenu actions={ALL} title="Door Opens Today" onDark={false} />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'More for Door Opens Today' })).toBeTruthy();
  });

  it('renders nothing at all when an accessory offers no actions', () => {
    const { container } = render(<ExpandedActionMenu actions={[]} title="Doorbell" onDark={false} />);
    expect(container.innerHTML).toBe('');
  });

  it('reads top to bottom as analytics, prices, edit, share, then delete', async () => {
    render(<ExpandedActionMenu actions={ALL} title="Door Opens Today" onDark={false} />);
    const items = within(await open()).getAllByRole('menuitem').map(i => i.textContent?.trim());
    expect(items).toEqual(['Analytics', 'Price & Deals', 'Edit', 'Share', 'Delete Virtual Accessory']);
  });

  it('sets Delete apart, under a separator and in red', async () => {
    render(<ExpandedActionMenu actions={ALL} title="Door Opens Today" onDark={false} />);
    const menu = await open();
    const separator = within(menu).getByRole('separator');
    const remove = within(menu).getByRole('menuitem', { name: 'Delete Virtual Accessory' });
    // The separator comes straight before Delete, after every everyday action.
    expect(separator.nextElementSibling).toBe(remove);
    expect(remove.className).toContain('text-destructive');
    expect(within(menu).getByRole('menuitem', { name: 'Share' }).className).not.toContain('text-destructive');
  });

  it('draws no separator when there is nothing to delete', async () => {
    render(<ExpandedActionMenu actions={ALL.slice(0, 4)} title="Door Opens Today" onDark={false} />);
    expect(within(await open()).queryByRole('separator')).toBeNull();
  });

  it('runs the action without the click reaching the panel behind it', async () => {
    // The panel closes on a click, and a menu item's click reaches it through
    // the portal, since React bubbles along the component tree.
    const share = vi.fn();
    const panelClick = vi.fn();
    render(
      <div onClick={panelClick}>
        <ExpandedActionMenu
          actions={[{ key: 'share', icon: 'share', label: 'Share', onClick: share }]}
          title="Guest Staying"
          onDark={false}
        />
      </div>,
    );
    fireEvent.click(within(await open('Guest Staying')).getByRole('menuitem', { name: 'Share' }));
    expect(share).toHaveBeenCalledTimes(1);
    expect(panelClick).not.toHaveBeenCalled();
  });

  it('takes white ink only over a dark tile', () => {
    const { unmount } = render(<ExpandedActionMenu actions={ALL} title="A" onDark={false} />);
    expect(screen.getByRole('button').className).toContain('text-slate-900');
    unmount();
    render(<ExpandedActionMenu actions={ALL} title="A" onDark />);
    expect(screen.getByRole('button').className).toContain('text-white');
  });
  it('shows a switch as a ticked item that says the same words on and off', async () => {
    // "Show in Apple Home" is a switch, not a thing that is done once.
    const flip = vi.fn();
    const shown = (checked: boolean): ExpandedAction[] => [
      { key: 'apple-home', icon: 'appleHome', label: 'Show in Apple Home', checked, onClick: flip },
    ];
    const { unmount } = render(<ExpandedActionMenu actions={shown(false)} title="Wardrobe Sensor" onDark={false} />);
    const off = within(await open('Wardrobe Sensor')).getByRole('menuitemcheckbox', { name: 'Show in Apple Home' });
    expect(off.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(off);
    expect(flip).toHaveBeenCalledTimes(1);
    unmount();
    render(<ExpandedActionMenu actions={shown(true)} title="Wardrobe Sensor" onDark={false} />);
    const on = within(await open('Wardrobe Sensor')).getByRole('menuitemcheckbox', { name: 'Show in Apple Home' });
    expect(on.getAttribute('aria-checked')).toBe('true');
  });
});
