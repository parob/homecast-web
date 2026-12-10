/**
 * Tiles on the home, making one, and the switch on each accessory.
 *
 * Driven in the demo home, which is the real Dashboard on an in-page backend:
 * the home is connected to Apple Home there and starts with two tiles.
 *
 * What is pinned: a tile is on the home as a picture with its badge, not a row
 * of settings; New tile opens the gallery and one screen finishes a tile; a
 * tile made there joins the row; and an accessory's own menu carries Show in
 * Apple Home, which makes a tile of it.
 *
 *   npx playwright test apple-home-tiles.spec.ts
 */
import { test, expect, type Page } from '@playwright/test';

async function openDemo(page: Page) {
  await page.goto('/demo');
  await expect(page.getByTestId('tiles-section')).toBeVisible({ timeout: 40_000 });
  await page.waitForTimeout(600);
}

test.describe('tiles on the home', () => {
  test('each tile is its picture, and says when it is in Apple Home', async ({ page }) => {
    await openDemo(page);
    const row = page.getByTestId('tiles-section');
    await expect(row.getByRole('heading', { name: 'Tiles' })).toBeVisible();
    const tiles = row.getByTestId('home-tile');
    await expect(tiles).toHaveCount(2);
    // Drawn, not described: the picture is a canvas that says what the tile says.
    await expect(tiles.first().locator('canvas[role="img"]')).toBeVisible();
    await expect(tiles.first().getByText('In Apple Home')).toBeVisible();
    await expect(row.getByTestId('new-tile')).toBeVisible();
  });

  test('a tile is made from the gallery, on one screen, and joins the row', async ({ page }) => {
    await openDemo(page);
    const row = page.getByTestId('tiles-section');
    await row.getByTestId('new-tile').click();
    const dialog = page.getByTestId('tile-dialog');
    await expect(dialog.getByRole('heading', { name: 'New tile' })).toBeVisible();
    // Every kind is offered by name; the ones this home can make are drawn.
    for (const name of ['One reading', 'A few readings', 'What is on', 'Time left', 'A message']) {
      await expect(dialog.getByText(name, { exact: true })).toBeVisible();
    }
    await dialog.getByTestId('tile-kind-reading').click();
    // Two previews: as a room crops it, and whole.
    await expect(dialog.getByTestId('tile-previews').locator('canvas')).toHaveCount(2);
    await expect(dialog.getByText('In a room')).toBeVisible();
    await expect(dialog.getByText('Opened')).toBeVisible();
    await dialog.getByTestId('tile-name').fill('Upstairs');
    await dialog.getByTestId('tile-save').click();
    await expect(dialog).toHaveCount(0);
    await expect(row.getByTestId('home-tile')).toHaveCount(3);
    await expect(row.getByText('Upstairs')).toBeVisible();
  });

  test('a tile with nothing chosen cannot be saved, and the button says why', async ({ page }) => {
    await openDemo(page);
    await page.getByTestId('tiles-section').getByTestId('new-tile').click();
    const dialog = page.getByTestId('tile-dialog');
    await dialog.getByTestId('tile-kind-reading').click();
    await dialog.getByTestId('tile-name').fill('');
    await expect(dialog.getByTestId('tile-save')).toBeDisabled();
    await expect(dialog.getByTestId('tile-save')).toHaveText('Give it a name');
  });

  test('Edit arranges and hides, and a hidden tile comes back', async ({ page }) => {
    await openDemo(page);
    const row = page.getByTestId('tiles-section');
    await row.getByRole('button', { name: 'Edit', exact: true }).click();
    await row.getByRole('button', { name: 'Hide', exact: true }).first().click();
    await expect(row.getByRole('button', { name: 'Unhide', exact: true })).toHaveCount(1);
    await row.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(row.getByTestId('home-tile')).toHaveCount(1);
    // The way back is the same Edit.
    await row.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(row.getByTestId('home-tile')).toHaveCount(2);
    await row.getByRole('button', { name: 'Unhide', exact: true }).click();
    await row.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(row.getByTestId('home-tile')).toHaveCount(2);
  });
});

test.describe('the switch on each accessory', () => {
  test('an accessory\'s own menu shows it in Apple Home, as a tile of its reading', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'screenshots', 'the panel is opened with a mouse here; the menu is the same on touch');
    await openDemo(page);
    const row = page.getByTestId('tiles-section');
    await page.getByText('Locked', { exact: true }).first().click();
    await page.locator('[data-panel-menu]').first().click();
    const item = page.getByRole('menuitemcheckbox', { name: 'Show in Apple Home' });
    await expect(item).toHaveAttribute('aria-checked', 'false');
    await item.click();
    await page.keyboard.press('Escape');
    await expect(row.getByTestId('home-tile')).toHaveCount(3);
  });
});
