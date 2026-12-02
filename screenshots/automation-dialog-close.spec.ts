/**
 * The Apple Home automation editor closes from the top right, like every other
 * dialog.
 *
 * `DialogContent` draws a ✕ at `right-[13px] top-[16px]` unless the caller
 * suppresses it, and almost every dialog in the app takes it. The automation
 * dialogs once opted out and put the dismiss in the footer instead, which was
 * the one place the app put it somewhere else.
 *
 * There used to be two dialogs here: a read-only one a row opened, and the
 * editor behind its Edit button. A row opens the editor now, so this checks the
 * one that is left.
 *
 * Geometry, not a snapshot: the ✕ exists, sits in the top-right quadrant, and
 * is the only thing called Close. The capture is for the eye.
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, waitForDashboard, openAutomationsPage } from './mocks';
import { HOME_ID } from './fixtures';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const out = (name: string) => path.resolve(__dirname, 'output', name);

const dialog = (page: Page) => page.locator('[role="dialog"]').last();
const closeX = (page: Page) => dialog(page).locator('button:has(> span.sr-only)').first();

async function openEditor(page: Page) {
  await setupMocks(page);
  await page.goto(`/portal?home=${HOME_ID}`);
  await waitForDashboard(page);
  await openAutomationsPage(page);
  await page.getByTestId('automation-hk-auto-1').click();
  await expect(page.getByTestId('home-automation-editor')).toBeVisible({ timeout: 20000 });
  // The dialog zooms in; measure once it has landed.
  await page.waitForTimeout(500);
}

async function box(locator: ReturnType<typeof dialog>) {
  const b = await locator.boundingBox();
  if (!b) throw new Error('element has no box');
  return b;
}

test.describe('The Apple Home automation editor', () => {
  test('opens straight from a row and closes from the top right', async ({ page }, testInfo) => {
    await openEditor(page);
    await dialog(page).screenshot({ path: out(`automation-form-${testInfo.project.name}.png`) });

    const d = await box(dialog(page));
    const x = await box(closeX(page));
    expect(x.x + x.width / 2).toBeGreaterThan(d.x + d.width / 2);
    expect(x.y + x.height / 2).toBeLessThan(d.y + d.height / 2);

    // The dismiss lives in one place only. The ✕ names itself "Close" through
    // an sr-only span, so this counts the controls a screen reader hears.
    const closes = dialog(page).getByRole('button', { name: 'Close', exact: true });
    await expect(closes).toHaveCount(1);
    expect(await closes.first().boundingBox()).toEqual(x);
  });

  test('is a page of sentences that open in place', async ({ page }) => {
    await openEditor(page);
    const editor = page.getByTestId('home-automation-editor');

    // What it says, before anything is opened.
    await expect(editor.getByTestId('home-when-row')).toContainText(/Every day at 0?7:00/);
    await expect(editor.getByTestId('home-action-row').first()).toContainText('Ceiling Light');
    await expect(editor.getByTestId('home-action-row').first()).toContainText('Turn on');
    await expect(editor.getByTestId('home-automation-only-if')).toContainText('It runs every time');

    // A row opens its own controls, and only one row is open at a time.
    await editor.getByTestId('home-when-row').click();
    await expect(editor.getByRole('button', { name: 'Daily', exact: true })).toBeVisible();
    await editor.getByTestId('home-action-row').first().click();
    await expect(editor.getByRole('button', { name: 'Daily', exact: true })).toHaveCount(0);
    await expect(editor.getByRole('button', { name: 'Remove this accessory' })).toBeVisible();

    // Its switch and Delete are here, where the dialog in between used to keep them.
    await expect(editor.getByRole('switch', { name: 'Automation on' })).toBeVisible();
    await expect(editor.getByTestId('home-delete-automation')).toBeVisible();
  });
});
