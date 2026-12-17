/**
 * The enable/disable switch on an automation's row sits on the row's own
 * middle, level with the picture the row leads with.
 *
 * It did not always. The row was once a card whose contents were top-aligned,
 * so that a name wrapping to three lines did not drag the icon down with it;
 * the switch had no height of its own there and rode ~6px above the middle of
 * every card whose name fit on one line, which was nearly all of them.
 *
 * The row is a grid now and centres its three cells, so the picture and the
 * switch share a centre however many lines the words between them take.
 *
 * Only a real browser can show this: it is resolved layout against the
 * intrinsic height of a Radix switch, and jsdom has no layout.
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, waitForDashboard, openAutomationsPage } from './mocks';
import { HOME_ID } from './fixtures';

const automationsPill = (page: Page) => page.locator('[data-tour="automations"]');
const card = (page: Page, id: string) => page.locator(`[data-testid="automation-${id}"]`);
const switchIn = (page: Page, id: string) => card(page, id).locator('button[role="switch"]');

async function centreY(locator: ReturnType<typeof automationsPill>) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('element has no box');
  return box.y + box.height / 2;
}

async function openAutomations(page: Page) {
  await setupMocks(page);
  await page.goto(`/portal?home=${HOME_ID}`);
  await waitForDashboard(page);
  await openAutomationsPage(page);
  await expect(card(page, 'hk-auto-1')).toBeVisible();
  // The section expands; measure once it has settled.
  await page.waitForTimeout(500);
}

test.describe('Automation card toggle', () => {
  for (const id of ['hk-auto-1', 'hk-auto-2']) {
    test(`is vertically centred on the card (${id})`, async ({ page }) => {
      await openAutomations(page);

      const cardCentre = await centreY(card(page, id));
      const toggleCentre = await centreY(switchIn(page, id));

      expect(
        Math.abs(toggleCentre - cardCentre),
        `toggle centre is ${(cardCentre - toggleCentre).toFixed(1)}px above the card's`,
      ).toBeLessThanOrEqual(1);
    });
  }

  test('stays level with the picture when the name wraps to several lines', async ({ page }) => {
    await openAutomations(page);

    // Same row, renamed in place to something that has to wrap. The switch and
    // the picture should still share a centre.
    await card(page, 'hk-auto-1').locator('div[title]').first().evaluate((el) => {
      el.textContent = 'Turn off the heating when a window opens anywhere in the house';
    });
    await page.waitForTimeout(200);

    const icon = await centreY(card(page, 'hk-auto-1').locator('[data-glyph]').first());
    const toggle = await centreY(switchIn(page, 'hk-auto-1'));

    expect(
      Math.abs(toggle - icon),
      `toggle centre is ${(toggle - icon).toFixed(1)}px from the icon's`,
    ).toBeLessThanOrEqual(1);
  });
});
