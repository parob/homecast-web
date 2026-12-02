/**
 * On a phone, a Homecast automation opens as a list of steps.
 *
 * A canvas of nodes is hard to read and harder to edit at phone width. The
 * list is the automation's own shape: when, then what to do in order, with an
 * If's two paths indented under it. The canvas is still there, one tap away,
 * and both edit the same nodes.
 *
 *   npx playwright test automation-step-list.spec.ts
 *
 * Captures land in the gitignored `output/automation-step-list/`.
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, waitForDashboard, openAutomationsPage } from './mocks';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, 'output', 'automation-step-list');

const list = (page: Page) => page.getByTestId('step-list');
const doSection = (page: Page) => page.getByTestId('steps-do');
const nodes = (page: Page) => page.locator('.react-flow__node');
const edges = (page: Page) => page.locator('.react-flow__edge');

async function openExisting(page: Page) {
  await setupMocks(page);
  await page.goto('/portal');
  await waitForDashboard(page);
  await openAutomationsPage(page);
  await page.getByText('Motion Light - Living Room', { exact: true }).click();
  await expect(page.getByTestId('automation-editor')).toBeVisible();
}

test.describe('Automation step list', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone-screenshots', 'The step list is the phone layout');
    fs.mkdirSync(OUT, { recursive: true });
  });

  test('reads the automation as sentences, in order', async ({ page }) => {
    await openExisting(page);
    await expect(list(page)).toBeVisible();

    await expect(page.getByTestId('steps-when')).toContainText('Motion Sensor detects motion');
    // What it does, top to bottom — not "Set Device" three times.
    const steps = doSection(page).locator('[data-step-type]');
    await expect(steps).toHaveText([/Turn on Ceiling Light/, /Wait 5 minutes/, /Turn off Ceiling Light/]);
    // Never an id where a name belongs.
    await expect(list(page)).not.toContainText(/acc-|[0-9A-F]{8}-[0-9A-F]{4}/);
    await page.screenshot({ path: path.join(OUT, '1-list.png') });
  });

  test('adds a fork, and a step on one of its paths', async ({ page }) => {
    await openExisting(page);
    const before = await nodes(page).count();

    await page.getByTestId('add-step').click();
    await expect(page.getByTestId('step-picker')).toContainText('At the end');
    await page.screenshot({ path: path.join(OUT, '2-picker.png') });
    await page.getByTestId('pick-if').click();
    // A new step opens straight into its settings.
    await expect(page.getByTestId('config-panel')).toBeVisible();
    await page.getByTestId('config-close').click();

    await expect(page.getByTestId('path-yes')).toBeVisible();
    await expect(page.getByTestId('path-otherwise')).toContainText('Nothing yet');

    await page.getByTestId('path-yes').getByTestId('add-step-in-path').click();
    await expect(page.getByTestId('step-picker')).toContainText('If yes');
    await page.getByTestId('pick-notify').click();
    await page.getByTestId('config-close').click();

    await expect(page.getByTestId('path-yes').locator('[data-step-type="notify"]')).toBeVisible();
    await expect(page.getByTestId('path-otherwise').locator('[data-step-type]')).toHaveCount(0);
    await expect(nodes(page)).toHaveCount(before + 2);
    await page.screenshot({ path: path.join(OUT, '3-fork.png') });
  });

  test('the flow shows the same steps, and edits made in the list', async ({ page }) => {
    await openExisting(page);
    await page.getByTestId('add-step').click();
    await page.getByTestId('pick-delay').click();
    await page.getByTestId('config-close').click();

    await page.getByTestId('view-as-flow').click();
    await expect(list(page)).toHaveCount(0);
    await expect(nodes(page).first()).toBeVisible();
    // Every step is wired: the trigger and four steps make four connections.
    await expect(nodes(page)).toHaveCount(5);
    await expect(edges(page)).toHaveCount(4);
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, '4-flow.png') });

    await page.getByTestId('view-as-steps').click();
    await expect(list(page)).toBeVisible();
  });

  test('removing a step closes the list up, leaving nothing unconnected', async ({ page }) => {
    await openExisting(page);
    await doSection(page).locator('[data-step-type="delay"]').click();
    await expect(page.getByTestId('config-panel')).toBeVisible();
    await page.getByTestId('config-panel').getByRole('button', { name: /delete node/i }).click();

    const steps = doSection(page).locator('[data-step-type]');
    await expect(steps).toHaveText([/Turn on Ceiling Light/, /Turn off Ceiling Light/]);
    await expect(page.getByTestId('steps-loose')).toHaveCount(0);
  });
});
