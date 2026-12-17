/**
 * The left menu is for getting around; ⋯ is where you act on the page you
 * are on.
 *
 * A row's right-click menu used to offer Share, Analytics, Background, Pin and
 * more — the same things ⋯ and the dropdown on the page's name offered, three
 * places for one action. Now a home or room row offers only Hide (and Remove,
 * for a home nothing serves any more), a collection row nothing, and the
 * page's name is plain words on a desktop.
 *
 * The second half matters as much as the first: each thing removed from a row
 * must still be reachable from ⋯, or it has not been simplified, it has been
 * deleted.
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

async function openDashboard(page: Page, url = `/portal?home=${HOME_ID}`) {
  overrideSettings({ theme: 'dark', homeOrder: [HOME_ID], lastView: { type: 'home', homeId: HOME_ID } });
  overrideEntityLayouts({});
  await setupMocks(page);
  await page.goto(url);
  await waitForDashboard(page);
  await page.waitForTimeout(800);
}

const menuItems = (page: Page) =>
  page.getByRole('menu').getByRole('menuitem').evaluateAll(els => els.map(el => (el.textContent ?? '').trim()));

const openOverflow = (page: Page) =>
  page.locator('[data-tour="header-menu"]').filter({ visible: true }).first().click({ force: true });

test.describe('the left menu is for getting around', () => {
  test.skip(({ isMobile }) => !!isMobile, 'context menus are desktop-only by design');

  test('a home row offers only Hide', async ({ page }) => {
    fs.mkdirSync(OUT, { recursive: true });
    await openDashboard(page);

    await page.locator('aside').getByRole('button', { name: 'My Home', exact: true }).first().click({ button: 'right' });
    await expect(page.getByRole('menu')).toBeVisible();
    const items = await menuItems(page);
    // Remove is offered too, last, but only for a home nothing serves any
    // more — it has no other route.
    expect(items[0], items.join(' | ')).toBe('Hide My Home');
    expect(items.slice(1).every(label => label === 'Remove Home'), items.join(' | ')).toBe(true);

    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, 'desktop-1-home-menu.png') });
  });

  test('a room row offers only Hide', async ({ page }) => {
    fs.mkdirSync(OUT, { recursive: true });
    await openDashboard(page);

    await page.locator('aside').getByRole('button', { name: 'Kitchen', exact: true }).first().click({ button: 'right' });
    await expect(page.getByRole('menu')).toBeVisible();
    expect(await menuItems(page)).toEqual(['Hide Kitchen']);

    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, 'desktop-2-room-menu.png') });
  });

  test('a collection row has no menu at all', async ({ page }) => {
    await openDashboard(page);
    await page.locator('aside').getByRole('button', { name: /All Lights/ }).first().click({ button: 'right' });
    await page.waitForTimeout(300);
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  test("a room's name on the page is a heading, not a menu", async ({ page }) => {
    await openDashboard(page, `/portal?home=${HOME_ID}&room=room-kitchen`);
    const name = page.locator('main').getByText('Kitchen', { exact: true }).first();
    await expect(name).toBeVisible();
    await name.click();
    await page.waitForTimeout(300);
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  test('a tile offers Hide Accessory, with no surface in its name', async ({ page }) => {
    fs.mkdirSync(OUT, { recursive: true });
    await openDashboard(page);

    await page.getByText('Ceiling Light', { exact: true }).first().click({ button: 'right' });
    await expect(page.getByRole('menu')).toBeVisible();
    const items = await menuItems(page);
    expect(items).toContain('Hide Accessory');
    expect(items.some(label => /from (Home|Room)/.test(label))).toBe(false);

    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, 'desktop-3-tile-menu.png') });
  });
});

test.describe('everything a row lost is in ⋯', () => {
  test('on a room: Share, Background, Automations and Edit', async ({ page }, testInfo) => {
    fs.mkdirSync(OUT, { recursive: true });
    const phone = testInfo.project.name === 'iphone-screenshots';
    await openDashboard(page, `/portal?home=${HOME_ID}&room=room-kitchen`);

    await openOverflow(page);
    const items = await menuItems(page);
    for (const label of ['Create', 'Share', 'Background', 'Automations', 'Edit', 'Settings']) {
      expect(items, items.join(' | ')).toContain(label);
    }
    // One Edit on every device; no separate Show Hidden Items, no Edit Layout.
    expect(items).not.toContain('Show Hidden Items');
    expect(items).not.toContain('Edit Layout');
    // Sign Out lives in Settings → Account.
    expect(items).not.toContain('Sign Out');

    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, `${phone ? 'phone' : 'desktop'}-4-overflow.png`) });
  });

  test('on a collection: its Share, Add Rooms & Accessories, Rename and Delete', async ({ page }) => {
    await openDashboard(page, '/portal?collection=col-bedtime');
    await openOverflow(page);
    const items = await menuItems(page);
    for (const label of ['Share', 'Add Rooms & Accessories', 'Rename', 'Delete']) expect(items, items.join(' | ')).toContain(label);
    // Collections have no groups of their own any more.
    expect(items).not.toContain('Add Group');
  });
});
