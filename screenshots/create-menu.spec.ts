/**
 * The top-right menu has one "Create", and it leads everywhere creating does.
 *
 * It replaced Create Scene, Add Room Group and Add Accessory as separate menu
 * entries, and it is the first route to a new automation that does not start
 * from the list of existing ones.
 *
 *   npx playwright test create-menu.spec.ts
 *
 * Captures land in the gitignored `output/create-menu/`.
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, overrideSettings, overrideEntityLayouts, waitForDashboard } from './mocks';
import { HOME_ID } from './fixtures';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, 'output', 'create-menu');

async function openDashboard(page: Page) {
  overrideSettings({ theme: 'dark', homeOrder: [HOME_ID], lastView: { type: 'home', homeId: HOME_ID } });
  overrideEntityLayouts({});
  await setupMocks(page);
  await page.goto(`/portal?home=${HOME_ID}`);
  await waitForDashboard(page);
  await page.waitForTimeout(500);
}

async function openCreate(page: Page) {
  await page.locator('[data-tour="header-menu"]').first().click({ force: true });
  await page.getByRole('menuitem', { name: 'Create', exact: true }).click();
  const chooser = page.getByTestId('create-dialog');
  await expect(chooser).toBeVisible();
  return chooser;
}

test.describe('Create, from the top-right menu', () => {
  test('the menu leads with one Create and no separate add items', async ({ page }, testInfo) => {
    const label = testInfo.project.name === 'iphone-screenshots' ? 'phone' : 'desktop';
    fs.mkdirSync(OUT, { recursive: true });
    await openDashboard(page);

    await page.locator('[data-tour="header-menu"]').first().click({ force: true });
    const items = page.getByRole('menuitem');
    await expect(items.first()).toHaveText('Create');
    for (const gone of ['Create Scene', 'Add Room Group', 'Add Accessory']) {
      await expect(page.getByRole('menuitem', { name: gone, exact: true })).toHaveCount(0);
    }
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-1-menu.png`) });

    await page.getByRole('menuitem', { name: 'Create', exact: true }).click();
    const chooser = page.getByTestId('create-dialog');
    // Four: a collection holds whole rooms now, so there is no Room Group.
    await expect(chooser.locator('[data-testid^="create-"]')).toHaveText([
      /Automation/, /Scene/, /Collection/, /Virtual Accessory/,
    ]);
    await expect(chooser.getByTestId('create-room-group')).toHaveCount(0);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-2-chooser.png`) });
  });

  test('Automation goes straight to the Apple Home / Homecast choice', async ({ page }, testInfo) => {
    const label = testInfo.project.name === 'iphone-screenshots' ? 'phone' : 'desktop';
    await openDashboard(page);
    const chooser = await openCreate(page);
    await chooser.getByTestId('create-automation').click();

    await expect(chooser).toBeHidden();
    // It lands on the Automations page, with the picker already open over it.
    await expect(page.getByTestId('automations-page')).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Create Automation' })).toBeVisible();
    await expect(page.getByTestId('new-homekit-automation')).toBeVisible();
    await expect(page.getByTestId('new-advanced-automation')).toBeVisible();
    await page.waitForTimeout(300);
    fs.mkdirSync(OUT, { recursive: true });
    await page.screenshot({ path: path.join(OUT, `${label}-3-automation.png`) });
  });

  for (const [id, title] of [
    // Scene lands on the Add a scene sheet: make your own, or pick from the
    // ones Homecast built — the same sheet the Scenes heading's plus opens.
    ['scene', /Add a scene/],
    ['collection', /New Collection/],
    ['virtual-accessory', /virtual accessory/i],
  ] as const) {
    test(`${id} opens its own dialog`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'screenshots', 'One layout is enough — the chooser only hands off');
      await openDashboard(page);
      const chooser = await openCreate(page);
      await chooser.getByTestId(`create-${id}`).click();
      await expect(chooser).toBeHidden();
      await expect(page.getByRole('dialog').filter({ hasText: title }).first()).toBeVisible();
    });
  }
});
