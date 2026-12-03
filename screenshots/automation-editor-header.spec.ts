/**
 * The flow editor's header fits the dialog at every width, and clears the
 * Mac app's title bar when it fills a narrow window.
 *
 * It folds by measuring itself (useToolbarFit): the last run, then Delete
 * into ⋯, then words, then History and Test into ⋯, then the Homecast label, Save's word and
 * undo/redo. Before that it was one fixed row, and narrower windows clipped
 * Test, Save and Close. Narrower than `sm` the
 * editor fills the window, and in the Mac app its header sat under the title
 * bar and its traffic lights — the iPhone's notch was cleared, the Mac's was
 * not.
 *
 *   npx playwright test automation-editor-header.spec.ts
 *
 * Captures land in the gitignored `output/automation-editor-header/`.
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, overrideSettings, overrideEntityLayouts, waitForDashboard, openAutomationsPage } from './mocks';
import { HOME_ID } from './fixtures';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, 'output', 'automation-editor-header');

async function openEditor(page: Page, width: number, macApp = false) {
  overrideSettings({ theme: 'dark', homeOrder: [HOME_ID], lastView: { type: 'home', homeId: HOME_ID } });
  overrideEntityLayouts({});
  await page.setViewportSize({ width, height: 800 });
  if (macApp) await page.addInitScript(() => { (window as unknown as { isHomecastMacApp: boolean }).isHomecastMacApp = true; });
  await setupMocks(page);
  await page.goto(`/portal?home=${HOME_ID}`);
  await waitForDashboard(page);
  await page.waitForTimeout(800);
  await openAutomationsPage(page);
  await page.getByTestId('automations-page').getByText('Motion Light - Living Room', { exact: true }).first().click();
  await expect(page.getByTestId('automation-toolbar')).toBeVisible();
  // Let the open animation finish: its scale would move every edge.
  await page.waitForTimeout(400);
}

test.describe('automation editor header', () => {
  test.beforeEach(({ }, testInfo) => {
    test.skip(testInfo.project.name !== 'screenshots', 'sizes its own window');
  });

  for (const width of [640, 700, 760, 900, 1024, 1100, 1280, 1440]) {
    test(`every control fits at ${width}px`, async ({ page }) => {
      fs.mkdirSync(OUT, { recursive: true });
      await openEditor(page, width);
      const toolbar = page.getByTestId('automation-toolbar');
      const bar = (await toolbar.boundingBox())!;
      // The header is the first thing in the editor: nothing above it.
      const editor = (await page.getByTestId('automation-editor').boundingBox())!;
      expect(bar.y - editor.y).toBeLessThan(2);

      const overflow = await toolbar.evaluate(el => el.scrollWidth - el.clientWidth);
      expect(overflow).toBeLessThanOrEqual(1);

      // Close, the name, the switch, Outline/Flow and Save are always in the
      // row; ⋯ is, whenever anything has gone into it.
      const historyInline = await page.getByTestId('open-history').count();
      const testInline = await page.getByTestId('test-automation').count();
      const deleteInline = await page.getByTestId('delete-automation').count();
      const anythingFolded = !historyInline || !testInline || !deleteInline;
      const always = ['save-button', 'close-editor-button', 'automation-enabled', 'view-outline', ...(anythingFolded ? ['automation-more'] : [])];
      for (const id of always) {
        const box = (await page.getByTestId(id).boundingBox())!;
        expect(box, id).toBeTruthy();
        expect(box.x + box.width, `${id} right edge`).toBeLessThanOrEqual(bar.x + bar.width + 0.5);
        expect(box.x, `${id} left edge`).toBeGreaterThanOrEqual(bar.x - 0.5);
      }

      // With room to spare, Delete is in the row, not hidden in ⋯.
      if (width >= 1440) expect(deleteInline, 'Delete in the row').toBe(1);

      // History, Test and Delete are reachable at every width: in the row, or in ⋯.
      if (anythingFolded) {
        await page.getByTestId('automation-more').click();
        if (!historyInline) await expect(page.getByTestId('menu-open-history')).toBeVisible();
        if (!testInline) await expect(page.getByTestId('menu-test-automation')).toBeVisible();
        if (!deleteInline) await expect(page.getByTestId('menu-delete-automation')).toBeVisible();
        await page.keyboard.press('Escape');
      }
      await page.screenshot({ path: path.join(OUT, `header-${width}.png`), clip: { x: 0, y: 0, width, height: 140 } });
    });
  }

  test('in a narrow Mac app window the header clears the title bar', async ({ page }) => {
    fs.mkdirSync(OUT, { recursive: true });
    await openEditor(page, 520, true);
    // And its controls still fit the window.
    const overflow = await page.getByTestId('automation-toolbar').evaluate(el => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    const inset = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--mac-app-inset').trim());
    expect(inset).toBe('33px');
    const bar = (await page.getByTestId('automation-toolbar').boundingBox())!;
    expect(bar.y).toBeGreaterThanOrEqual(33);
    await page.screenshot({ path: path.join(OUT, 'mac-narrow.png') });
  });

  test('in a wide Mac app window the dialog’s own inset is enough', async ({ page }) => {
    await openEditor(page, 1100, true);
    const editor = (await page.getByTestId('automation-editor').boundingBox())!;
    const bar = (await page.getByTestId('automation-toolbar').boundingBox())!;
    // No title-bar padding inside a dialog that already sits clear of it.
    expect(bar.y - editor.y).toBeLessThan(2);
  });
});
