/**
 * Share links must actually render under the harness, where they live now.
 *
 * There is no Sharing page any more. A home's links are on that home's page,
 * under its People, with collections grouped separately. Each opens its own
 * page with the Share dialog's editor. The apps you have signed in to are on
 * Connected apps. These assert unconditionally: a crash into the
 * error boundary takes the dialog away and fails them.
 *
 * Run: cd app-web/screenshots && npx playwright test sharing-settings.spec.ts
 */

import { test, expect, Page } from '@playwright/test';
import { setupMocks } from './mocks';
import { HOME_ID } from './fixtures';

async function gotoMyHome(page: Page) {
  await page.goto(`/portal?home=${HOME_ID}`);
  await page.waitForTimeout(3000);
  const myHome = page.getByRole('button', { name: 'My Home', exact: true }).first();
  if (await myHome.isVisible()) {
    await myHome.click({ force: true });
    await page.waitForTimeout(1500);
  }
}

async function openSettings(page: Page, railLabel: string) {
  const menuTrigger = page.locator('[data-tour="header-menu"]').first();
  await menuTrigger.click({ force: true });
  await page.waitForTimeout(300);
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  await page.waitForTimeout(500);
  const row = page.locator('[role="dialog"] nav button', { hasText: railLabel }).first();
  await expect(row).toBeVisible();
  if (await row.getAttribute('aria-expanded') !== 'true') await row.click();
}

test.describe('Settings → share links', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'screenshots', 'Desktop only');
    await setupMocks(page);
    await gotoMyHome(page);
  });

  test("a home's links render on its page, and one opens without crashing", async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (e) => pageErrors.push(e));

    // Settings opens on the first home; its links are on its Sharing page.
    await openSettings(page, 'My Home');
    await page.locator('[role="dialog"]').first().getByTestId('settings-home-page-sharing').click();

    // The settings dialog must still be on screen. The error boundary is not a
    // [role="dialog"], so a crash takes this to 0.
    const dialog = page.locator('[role="dialog"]').first();
    await expect(dialog).toBeVisible();
    const settingsPage = dialog.getByTestId('settings-page');

    // The links are the home's, right after its people.
    const links = settingsPage.locator('[data-settings-group="links"]');
    await expect(links.getByRole('heading', { name: 'Share links' })).toBeVisible();
    const row = links.getByTestId('share-link-row').first();
    await expect(row).toBeVisible();

    // And a link is a page of its own, under a breadcrumb back to Sharing.
    await row.click();
    await expect(settingsPage.getByTestId('share-editor')).toBeVisible();
    await expect(settingsPage.getByRole('radiogroup', { name: 'Anyone with the link' })).toBeVisible();
    await settingsPage.getByTestId('settings-page-header').getByRole('button', { name: 'Sharing' }).click();
    await expect(links).toBeVisible();

    // Sharing is a home's page: there is one row for it, under the open home,
    // and none among the pages that are about every home.
    await expect(dialog.locator('nav button', { hasText: 'Sharing' })).toHaveCount(1);

    expect(
      pageErrors.map((e) => e.message),
      'a share link threw while rendering',
    ).toEqual([]);
  });

  test('the apps you have signed in to render on Connected apps, a page in the menu', async ({ page }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (e) => pageErrors.push(e));

    await openSettings(page, 'Connected apps');
    const dialog = page.locator('[role="dialog"]').first();
    await expect(dialog.locator('[data-settings-group="connected-apps"]')).toBeVisible();
    await expect(dialog.locator('nav button', { hasText: 'Connected apps' }).first()).toHaveAttribute('aria-current', 'page');

    expect(pageErrors.map((e) => e.message)).toEqual([]);
  });
});
