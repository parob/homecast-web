/**
 * Four places that asked a casual user to read more than they needed to.
 *
 *  - Settings → Appearance (was Display) is the three switches people change.
 *  - A tile's right-click menu names the tile and lists what you can do. The
 *    readout of raw values is a Developer Mode thing.
 *  - "Collections" is not in the left menu until you have one. The first is
 *    made from Create.
 *  - A relay with no homes says what to check, and lets you check again.
 *
 * Each has a second half: the thing folded away must still be reachable.
 *
 *   npx playwright test simpler-settings-menus.spec.ts
 *
 * Captures land in the gitignored `output/simpler-settings-menus/`.
 */
import { test, expect, type Page } from '@playwright/test';
import {
  setupMocks, overrideSettings, overrideEntityLayouts, waitForDashboard,
  overrideHomes, overrideAccountType, overrideRelaySession, overrideNoCollections,
} from './mocks';
import { HOME_ID } from './fixtures';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, 'output', 'simpler-settings-menus');

const labelFor = (projectName: string) => (projectName === 'iphone-screenshots' ? 'phone' : 'desktop');

async function openDashboard(page: Page, settings: Record<string, unknown> = {}) {
  overrideSettings({ theme: 'dark', homeOrder: [HOME_ID], lastView: { type: 'home', homeId: HOME_ID }, ...settings });
  overrideEntityLayouts({});
  await setupMocks(page);
  await page.goto(`/portal?home=${HOME_ID}`);
  await waitForDashboard(page);
  await page.waitForTimeout(800);
}

test.describe('simpler settings and menus', () => {
  test.afterEach(() => {
    overrideHomes(null);
    overrideAccountType(null);
    overrideRelaySession(false);
    overrideNoCollections(false);
  });

  test('Appearance is the three switches people change, and nothing else', async ({ page }, testInfo) => {
    const label = labelFor(testInfo.project.name);
    const mobile = label === 'phone';
    fs.mkdirSync(OUT, { recursive: true });
    await openDashboard(page);

    await page.locator('[data-tour="header-menu"]').first().click({ force: true });
    await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
    const dialog = page.locator('[role="dialog"]').first();
    await expect(dialog).toBeVisible();
    // The phone's row carries a summary after the name ("Appearance — Medium text").
    const appearanceRow = mobile
      ? dialog.getByTestId('settings-index').getByRole('button', { name: /^Appearance/ })
      : dialog.locator('nav button', { hasText: 'Appearance' }).first();
    await appearanceRow.click();

    // How text and tiles are sized, then what a home's screen shows. A row
    // is a name and a control: no line of explanation under any of them.
    const appearance = dialog.getByTestId('appearance-settings');
    await expect(appearance).toBeVisible();
    await expect(appearance.getByRole('radiogroup', { name: 'Text size' })).toBeVisible();
    for (const title of [
      'Text size', 'Compact tiles', 'Group by room', 'Show counts', 'Home status', 'Hide info-only accessories', 'Room pictures',
    ]) {
      await expect(appearance.getByText(title, { exact: true })).toBeVisible();
    }
    // The tab bar is a phone's, and the page's width a browser window's.
    await expect(appearance.getByRole('radiogroup', { name: 'Tab bar' })).toHaveCount(mobile ? 1 : 0);
    await expect(appearance.getByRole('switch', { name: 'Full width' })).toHaveCount(mobile ? 0 : 1);
    await expect(appearance.getByText('A picture for each room until you choose one')).toHaveCount(0);
    await expect(dialog.getByText('Homecast scenes', { exact: true })).toHaveCount(0);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-1-appearance.png`) });
  });

  test('a tile menu names the tile and lists actions, with no readout', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'iphone-screenshots', 'context menus are desktop-only by design');
    fs.mkdirSync(OUT, { recursive: true });
    await openDashboard(page, { developerMode: false });

    await page.getByText('Ceiling Light', { exact: true }).first().click({ button: 'right' });
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(menu.getByText(/^Ceiling Light · /)).toBeVisible();
    await expect(menu.getByText('Power State')).toHaveCount(0);
    await expect(menu.getByText('Brightness')).toHaveCount(0);
    await expect(menu.getByRole('menuitem', { name: 'Share Accessory' })).toBeVisible();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, 'desktop-3-tile-menu.png') });
  });

  test('the readout is still there with Developer Mode on', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'iphone-screenshots', 'context menus are desktop-only by design');
    await openDashboard(page, { developerMode: true });

    await page.getByText('Ceiling Light', { exact: true }).first().click({ button: 'right' });
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(menu.getByText('Power State')).toBeVisible();
    await expect(menu.getByText('Brightness')).toBeVisible();
  });

  test('no Collections heading until there is one, and Create makes the first', async ({ page }, testInfo) => {
    const label = labelFor(testInfo.project.name);
    fs.mkdirSync(OUT, { recursive: true });
    overrideNoCollections(true);
    await openDashboard(page);

    await expect(page.getByTestId('collections-section')).toHaveCount(0);
    await expect(page.getByText('No collections')).toHaveCount(0);
    if (label === 'desktop') {
      await page.screenshot({ path: path.join(OUT, 'desktop-4-left-menu-no-collections.png') });
    }

    await page.locator('[data-tour="header-menu"]').first().click({ force: true });
    await page.getByRole('menuitem', { name: 'Create', exact: true }).click();
    const chooser = page.getByTestId('create-dialog');
    await expect(chooser).toBeVisible();
    await expect(chooser.getByTestId('create-collection')).toBeVisible();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, `${label}-5-create-with-collection.png`) });

    await chooser.getByTestId('create-collection').click();
    await expect(chooser).toBeHidden();
    await expect(page.getByRole('dialog').filter({ hasText: 'New Collection' }).first()).toBeVisible();
  });

  test('the heading is there as before for an account with collections', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'iphone-screenshots', 'the left menu is a column on desktop');
    await openDashboard(page);
    const section = page.locator('aside').getByTestId('collections-section');
    await expect(section).toBeVisible();
    await expect(section.getByText('Collections', { exact: true })).toBeVisible();
    await expect(section.getByText('All Lights')).toBeVisible();
  });

  test('a relay with no homes says what to check and offers to look again', async ({ page }, testInfo) => {
    const label = labelFor(testInfo.project.name);
    fs.mkdirSync(OUT, { recursive: true });
    overrideSettings({ theme: 'dark', homeOrder: [], lastView: null });
    overrideEntityLayouts({});
    overrideHomes([]);
    overrideRelaySession(true);
    overrideNoCollections(true);
    await setupMocks(page);
    // The harness pre-selects a fixture home. With no homes that is an id
    // nothing owns, and the mocks would still serve it rooms.
    await page.addInitScript(() => localStorage.removeItem('homecast-selected-home'));
    await page.goto('/portal');

    const card = page.getByTestId('no-homes');
    await expect(card).toBeVisible({ timeout: 20000 });
    await expect(card.getByRole('heading', { name: 'Your relay has no homes yet' })).toBeVisible();
    await expect(card.getByText(/open the Home app/)).toBeVisible();
    await expect(card.getByRole('button', { name: 'Check again' })).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-6-no-homes.png`) });

    await card.getByRole('button', { name: 'Set up a different way' }).click();
    await expect(page.getByTestId('setup-intent')).toBeVisible();
  });
});
