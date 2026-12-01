/**
 * Automations is a page of the home, reached like a room.
 *
 * It was a dialog behind the top-right menu. It is now a row in the home's
 * list in the left menu — and in the menu on the page's name on a phone — and
 * fills the main area.
 *
 *   npx playwright test automations-page.spec.ts
 *
 * Captures land in the gitignored `output/automations-page/`.
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, overrideSettings, overrideEntityLayouts, waitForDashboard, openAutomationsPage } from './mocks';
import { HOME_ID } from './fixtures';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, 'output', 'automations-page');

async function openDashboard(page: Page, url = `/portal?home=${HOME_ID}`) {
  overrideSettings({ theme: 'dark', homeOrder: [HOME_ID], lastView: { type: 'home', homeId: HOME_ID } });
  overrideEntityLayouts({});
  await setupMocks(page);
  await page.goto(url);
  await waitForDashboard(page);
  await page.waitForTimeout(500);
}

test.describe('Automations page', () => {
  test('opens in the main area from the navigation, not in a dialog', async ({ page }, testInfo) => {
    const phone = testInfo.project.name === 'iphone-screenshots';
    const label = phone ? 'phone' : 'desktop';
    fs.mkdirSync(OUT, { recursive: true });
    await openDashboard(page);

    // The ⋯ menu no longer carries it.
    await page.locator('[data-tour="header-menu"]').first().click({ force: true });
    await expect(page.getByRole('menuitem', { name: 'Automations', exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');

    if (phone) {
      await page.locator('[data-tour="home-selector"]').filter({ visible: true }).first().click();
      await expect(page.getByRole('menuitem', { name: 'Automations', exact: true })).toBeVisible();
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(OUT, `${label}-1-menu.png`) });
      await page.getByRole('menuitem', { name: 'Automations', exact: true }).click();
    } else {
      await openAutomationsPage(page);
    }
    const automations = page.getByTestId('automations-page');
    await expect(automations.getByText('Motion Light - Living Room', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/[?&]view=automations/);
    if (!phone) {
      await expect(page.getByTestId('sidebar-automations').filter({ visible: true })).toHaveAttribute('aria-current', 'page');
    }
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, `${label}-2-page.png`) });
  });

  test('a link to the page survives a reload, and a room leaves it', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'screenshots', 'Uses the left menu');
    await openDashboard(page, `/portal?home=${HOME_ID}&view=automations`);
    await expect(page.getByTestId('automations-page')).toBeVisible();

    // Picking a room leaves the page…
    await page.locator('aside').getByRole('button', { name: /Kitchen/ }).first().click();
    await expect(page.getByTestId('automations-page')).toHaveCount(0);
    await expect(page).not.toHaveURL(/view=automations/);

    // …and going back to the home shows the home, not Automations again.
    await page.locator('aside').getByRole('button', { name: /My Home/ }).first().click();
    await expect(page.getByTestId('automations-page')).toHaveCount(0);
    await expect(page.locator('[data-tour="widget-area"]').first()).toBeVisible();
  });
});
