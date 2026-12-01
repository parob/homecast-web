/**
 * Right-click menus say what can be done to the thing clicked, and no more.
 *
 * A home's menu had nine items and a room's seven. Three of them were not
 * about the row at all: Add Room Group and Add Accessory are Create's job
 * (and "Add Accessory" made a virtual accessory under a name that reads as
 * pairing a real one), and Show Hidden Items is one switch for the whole
 * dashboard that had been copied into every menu in the app.
 *
 * The second half matters as much as the first: each thing removed here must
 * still be reachable from the top-right menu, or it has not been simplified,
 * it has been deleted.
 *
 *   npx playwright test context-menus-trimmed.spec.ts
 *
 * Captures land in the gitignored `output/context-menus/`.
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, overrideSettings, overrideEntityLayouts, waitForDashboard } from './mocks';
import { HOME_ID } from './fixtures';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, 'output', 'context-menus');

const GONE = ['Add Room Group', 'Add Accessory', 'Show Hidden Items', 'Hide Hidden Items'];

async function openDashboard(page: Page) {
  overrideSettings({ theme: 'dark', homeOrder: [HOME_ID], lastView: { type: 'home', homeId: HOME_ID } });
  overrideEntityLayouts({});
  await setupMocks(page);
  await page.goto(`/portal?home=${HOME_ID}`);
  await waitForDashboard(page);
  await page.waitForTimeout(800);
}

const menuItems = (page: Page) =>
  page.getByRole('menu').getByRole('menuitem').evaluateAll(els => els.map(el => (el.textContent ?? '').trim()));

test.describe('trimmed right-click menus', () => {
  test.skip(({ isMobile }) => !!isMobile, 'context menus are desktop-only by design');

  test('a home offers only what is about that home', async ({ page }) => {
    fs.mkdirSync(OUT, { recursive: true });
    await openDashboard(page);

    await page.locator('aside').getByRole('button', { name: 'My Home', exact: true }).first().click({ button: 'right' });
    await expect(page.getByRole('menu')).toBeVisible();
    const items = await menuItems(page);

    for (const label of GONE) expect(items, `home menu: ${items.join(' | ')}`).not.toContain(label);
    expect(items).toContain('Share Home');
    expect(items).toContain('Set Home Background');
    expect(items).toContain('Hide Home');
    // Destructive last, behind a separator, not beside the wallpaper.
    if (items.includes('Remove Home')) expect(items[items.length - 1]).toBe('Remove Home');

    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, 'desktop-1-home-menu.png') });
  });

  test('a room offers only what is about that room', async ({ page }) => {
    fs.mkdirSync(OUT, { recursive: true });
    await openDashboard(page);

    await page.locator('aside').getByRole('button', { name: 'Kitchen', exact: true }).first().click({ button: 'right' });
    await expect(page.getByRole('menu')).toBeVisible();
    const items = await menuItems(page);

    for (const label of GONE) expect(items, `room menu: ${items.join(' | ')}`).not.toContain(label);
    expect(items).toContain('Share Room');
    expect(items).toContain('Set Room Background');
    expect(items).toContain('Hide Room');

    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, 'desktop-2-room-menu.png') });
  });

  test('a tile keeps Hide and drops Show Hidden Items', async ({ page }) => {
    fs.mkdirSync(OUT, { recursive: true });
    await openDashboard(page);

    await page.getByText('Ceiling Light', { exact: true }).first().click({ button: 'right' });
    await expect(page.getByRole('menu')).toBeVisible();
    const items = await menuItems(page);

    for (const label of GONE) expect(items, `tile menu: ${items.join(' | ')}`).not.toContain(label);
    // "Hide from Home" on the home view, "Hide Accessory" inside a room.
    expect(items.some(label => label.startsWith('Hide '))).toBe(true);

    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, 'desktop-3-tile-menu.png') });
  });

  test('everything removed is still one menu away', async ({ page }) => {
    fs.mkdirSync(OUT, { recursive: true });
    await openDashboard(page);

    await page.locator('[data-tour="header-menu"]').first().click();
    await expect(page.getByRole('menuitem', { name: 'Show Hidden Items', exact: true })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Create', exact: true }).click();

    const chooser = page.getByTestId('create-dialog');
    await expect(chooser).toBeVisible();
    await expect(chooser.getByTestId('create-room-group')).toBeVisible();
    await expect(chooser.getByTestId('create-virtual-accessory')).toBeVisible();
  });
});
