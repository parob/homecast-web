/**
 * The home view's room heading offers Hide on right-click, and Hide means
 * hidden everywhere: the home view, the left menu and a share link.
 *
 * There used to be three hides for a room — from the menu only, from the home
 * view only, and from both — and this spec held the home-view one apart from
 * the others. Now there is one, and a room hidden under any of the old three is
 * hidden on every surface (lib/room-visibility.ts).
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, overrideEntityLayouts } from './mocks';
import { HOME_ID } from './fixtures';

const KITCHEN = 'room-kitchen';

/** Seed the home's stored layout before the app loads it. */
function seedLayout(visibility: Record<string, unknown>) {
  overrideEntityLayouts({ [`home:${HOME_ID}`]: { visibility } });
}

/**
 * The `?home=` parameter selects the home on its own — deliberately no click on
 * the sidebar, which would collapse the room list and empty the `aside` that
 * half of these assertions read.
 */
async function gotoMyHome(page: Page) {
  await page.goto(`/portal?home=${HOME_ID}`);
  await expect(page.locator('aside').getByRole('button', { name: 'My Home', exact: true }).first())
    .toBeVisible({ timeout: 20_000 });
  // A room nothing here hides, so a room found missing is not one still to come.
  await expect(homeSection(page, 'Garden')).toHaveCount(1);
}

/**
 * The heading of one room's section on the home view.
 *
 * Addressed through `[data-room-container]` rather than by role and name: the
 * left menu carries a button with the same room name, and the heading is the
 * one inside the section.
 */
const heading = (page: Page, room: string) =>
  page.locator(`[data-room-container][data-room-name="${room}"] button`).first();

const homeSection = (page: Page, room: string) =>
  page.locator(`[data-room-container][data-room-name="${room}"]`);

const menuRow = (page: Page, name: string) =>
  page.locator('aside').getByRole('button', { name, exact: true });

const menuItem = (page: Page, name: string) =>
  page.getByRole('menuitem', { name, exact: true });

test.describe('desktop', () => {
  test.skip(({ isMobile }) => !!isMobile, 'context menus are desktop-only by design');

  test('right-click offers Hide, and it hides the room everywhere', async ({ page }) => {
    seedLayout({});
    await setupMocks(page);
    await gotoMyHome(page);

    // Present on both surfaces to start with, so neither assertion below can
    // pass because the room was never there.
    await expect(homeSection(page, 'Kitchen')).toHaveCount(1);
    await expect(menuRow(page, 'Kitchen').first()).toBeVisible();

    await heading(page, 'Kitchen').click({ button: 'right' });
    await expect(menuItem(page, 'Hide Kitchen')).toBeVisible();
    await menuItem(page, 'Hide Kitchen').click();

    await expect(homeSection(page, 'Kitchen')).toHaveCount(0);
    await expect(menuRow(page, 'Kitchen')).toHaveCount(0);
    // The absence has to be about Kitchen, not about an emptied screen.
    await expect(homeSection(page, 'Garden')).toHaveCount(1);
  });

  test('a room hidden from the home view only, before Hide was one thing, is hidden everywhere', async ({ page }) => {
    seedLayout({ hiddenRoomsHome: [KITCHEN], hiddenRoomsMenu: [] });
    await setupMocks(page);
    await gotoMyHome(page);

    await expect(homeSection(page, 'Kitchen')).toHaveCount(0);
    await expect(menuRow(page, 'Kitchen')).toHaveCount(0);
  });

  test('Edit shows a hidden room, and Unhide brings it back everywhere', async ({ page }) => {
    seedLayout({ hiddenRoomsMenu: [KITCHEN] });
    await setupMocks(page);
    await gotoMyHome(page);
    await expect(homeSection(page, 'Kitchen')).toHaveCount(0);

    await page.locator('[data-tour="header-menu"]').filter({ visible: true }).first().click({ force: true });
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    await expect(homeSection(page, 'Kitchen')).toHaveCount(1);

    await heading(page, 'Kitchen').click({ button: 'right' });
    // The label reads the stored state, not the fact that it is on screen.
    await expect(menuItem(page, 'Unhide Kitchen')).toBeVisible();
    await expect(menuItem(page, 'Hide Kitchen')).toHaveCount(0);
    await menuItem(page, 'Unhide Kitchen').click();

    await page.getByTestId('edit-layout-bar').getByRole('button', { name: 'Done' }).click();
    await expect(homeSection(page, 'Kitchen')).toHaveCount(1);
    await expect(menuRow(page, 'Kitchen').first()).toBeVisible();
  });
});

test.describe('touch', () => {
  test.skip(({ isMobile }) => !isMobile, 'this is about what touch must NOT get');

  test('no context menu on the room heading', async ({ page }) => {
    // CLAUDE.md: touch has no context menus at all. Radix opens one on its own
    // 700ms hold as well as on `contextmenu`, and an open menu puts
    // `pointer-events: none` on the body — so the trigger must not be rendered,
    // not merely be hard to reach.
    seedLayout({ hiddenRoomsHome: [], hiddenRoomsMenu: [] });
    await setupMocks(page);
    // Not `gotoMyHome`: there is no `aside` at this width, so its guard would
    // fail before the test ran.
    await page.goto(`/portal?home=${HOME_ID}`);
    await expect(homeSection(page, 'Kitchen')).toHaveCount(1, { timeout: 15_000 });

    const box = await heading(page, 'Kitchen').boundingBox();
    expect(box).not.toBeNull();
    const x = box!.x + box!.width / 2;
    const y = box!.y + box!.height / 2;

    // A real hold, well past Radix's 700ms timer.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y }],
    });
    await page.waitForTimeout(1100);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(300);

    await expect(page.locator('[role="menu"]')).toHaveCount(0);
  });
});
