/**
 * The dashboard's left menu has to scroll when the window is too short for it.
 *
 * In the Mac app the panel is a stretched flex child, and its scroller capped
 * itself with `max-height: 100%` against a wrapper that had no height of its
 * own — so the percentage resolved to nothing, the list ran off the bottom of
 * the window and there was nothing to scroll. A browser tab never showed it:
 * there the page itself scrolls.
 *
 *   npx playwright test sidebar-short-window.spec.ts --project=screenshots
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, overrideSettings, overrideEntityLayouts, waitForDashboard } from './mocks';
import { HOME_ID } from './fixtures';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, 'output', 'sidebar-short-window');
const LABEL = process.env.SIDEBAR_LABEL || 'after';

async function openDashboard(page: Page, { macApp }: { macApp: boolean }) {
  await page.setViewportSize({ width: 1100, height: 420 });
  overrideSettings({ theme: 'dark', homeOrder: [HOME_ID], lastView: { type: 'home', homeId: HOME_ID } });
  overrideEntityLayouts({});
  if (macApp) {
    await page.addInitScript(() => { (window as unknown as { isHomecastMacApp: boolean }).isHomecastMacApp = true; });
  }
  await setupMocks(page);
  await page.goto(`/portal?home=${HOME_ID}`);
  await waitForDashboard(page);
  await page.locator('aside').first().waitFor({ state: 'visible' });
  await page.waitForTimeout(800);
}

/** Geometry of the panel's scroller and its last row, before and after scrolling to the end. */
async function measure(page: Page) {
  return page.evaluate(() => {
    const scroller = document.querySelector('aside .scroll-clip-inner') as HTMLElement;
    const rows = scroller.querySelectorAll('button');
    const last = rows[rows.length - 1] as HTMLElement;
    const before = last.getBoundingClientRect().bottom;
    scroller.scrollTop = scroller.scrollHeight;
    return {
      viewport: window.innerHeight,
      clientHeight: scroller.clientHeight,
      scrollHeight: scroller.scrollHeight,
      scrolledTo: scroller.scrollTop,
      panelBottom: scroller.getBoundingClientRect().bottom,
      lastRowBottomBefore: before,
      lastRowBottomAfter: last.getBoundingClientRect().bottom,
    };
  });
}

test.describe('Left menu in a short window', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'screenshots', 'Desktop layout only');
  });

  for (const macApp of [true, false]) {
    test(`${macApp ? 'Mac app' : 'browser'}: the last row can be scrolled into view`, async ({ page }) => {
      await openDashboard(page, { macApp });
      fs.mkdirSync(OUT, { recursive: true });
      await page.screenshot({ path: path.join(OUT, `${LABEL}-${macApp ? 'mac' : 'browser'}-top.png`) });

      const m = await measure(page);
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(OUT, `${LABEL}-${macApp ? 'mac' : 'browser'}-scrolled.png`) });
      console.log(macApp ? 'mac' : 'browser', JSON.stringify(m));

      // The fixture has to overflow at this height, or the test proves nothing.
      expect(m.lastRowBottomBefore, 'the menu fits — shorten the window').toBeGreaterThan(m.viewport);
      // The panel itself stays inside the window…
      expect(m.panelBottom).toBeLessThanOrEqual(m.viewport);
      // …and scrolling it brings the last row inside too.
      expect(m.scrolledTo).toBeGreaterThan(0);
      expect(m.lastRowBottomAfter).toBeLessThanOrEqual(m.viewport);
    });
  }
});
