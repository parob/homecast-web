/**
 * On a desktop the left menu can be hidden, and comes back from a ☰ in the
 * header.
 *
 * It hides completely rather than shrinking to a rail: the point is to give
 * the width to the tiles. While it is hidden the page's name is the switcher,
 * as it is on a phone, so changing room does not mean bringing the menu back
 * first. The choice is this device's and survives a reload.
 *
 *   npx playwright test left-menu-hide.spec.ts
 *
 * Captures land in the gitignored `output/left-menu-hide/`.
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, overrideSettings, overrideEntityLayouts, waitForDashboard } from './mocks';
import { HOME_ID } from './fixtures';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, 'output', 'left-menu-hide');

async function openDashboard(page: Page) {
  overrideSettings({ theme: 'dark', homeOrder: [HOME_ID], lastView: { type: 'home', homeId: HOME_ID } });
  overrideEntityLayouts({});
  await setupMocks(page);
  await page.goto(`/portal?home=${HOME_ID}`);
  await waitForDashboard(page);
  await page.waitForTimeout(800);
}

test.describe('hiding the left menu', () => {
  test('desktop: it hides, the header brings it back, and the choice survives a reload', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'iphone-screenshots', 'the menu is a column on desktop only');
    fs.mkdirSync(OUT, { recursive: true });
    await openDashboard(page);

    const menu = page.locator('aside');
    await expect(menu).toBeVisible();
    await expect(page.getByTestId('left-menu-show')).toHaveCount(0);
    const firstTile = page.locator('main').first();
    const widthBefore = (await firstTile.boundingBox())!.width;
    await page.screenshot({ path: path.join(OUT, 'desktop-1-menu-shown.png') });

    await page.getByTestId('left-menu-hide').click();
    await expect(menu).toBeHidden();
    await expect(page.getByTestId('left-menu-show')).toBeVisible();
    await page.waitForTimeout(400);
    // The width goes to the page, which is the reason to hide it.
    const widthAfter = (await firstTile.boundingBox())!.width;
    expect(widthAfter).toBeGreaterThan(widthBefore + 100);
    await page.screenshot({ path: path.join(OUT, 'desktop-2-menu-hidden.png') });

    // The page's name is the switcher while the menu is away.
    await page.locator('[data-tour="home-selector"]').first().click();
    await expect(page.getByRole('menuitem', { name: 'Kitchen' }).first()).toBeVisible();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, 'desktop-3-switcher-while-hidden.png') });
    await page.keyboard.press('Escape');

    // This device remembers.
    await page.reload();
    await waitForDashboard(page);
    await expect(page.locator('aside')).toBeHidden();
    await expect(page.getByTestId('left-menu-show')).toBeVisible();

    await page.getByTestId('left-menu-show').click();
    await expect(page.locator('aside')).toBeVisible();
    await expect(page.getByTestId('left-menu-show')).toHaveCount(0);
    await expect(page.locator('aside').getByRole('button', { name: 'Kitchen', exact: true })).toBeVisible();
  });

  test('phone: nothing changes, even on a device that hid it on a wider screen', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone-screenshots', 'phone layout only');
    await page.addInitScript(() => localStorage.setItem('homecast-left-menu-hidden', '1'));
    await openDashboard(page);
    await expect(page.getByTestId('left-menu-show')).toHaveCount(0);
    // It is in the column, and the column is not on screen at this width.
    await expect(page.getByTestId('left-menu-hide')).toBeHidden();
    await expect(page.locator('[data-tour="home-selector"]').first()).toBeVisible();
  });
});
