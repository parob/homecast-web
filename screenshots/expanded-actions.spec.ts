import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const evidence = (name: string) => path.join(__dirname, 'evidence', 'panel-menu', name);

/**
 * An open panel's actions — Analytics, Price & Deals, Edit, Share, Ask Agent,
 * Delete — live behind one ⋯ in its top corner, on every panel.
 *
 * They lived in two places: behind ⋯ on the tall panels and cameras, and as a
 * row of words at the foot of everything else. Reported as "sometimes under 3
 * dots sometimes at the bottom left sometimes not there atall" (Rob,
 * 2026-12-05), who chose ⋯ everywhere from a mock
 * (https://claude.ai/artifact/C8bzU7d8wTMWM3UQ66nMfe, option A).
 *
 * The older guards still hold, now about the menu: no Size and no Pin on the
 * panel (homecast-cloud#162, #173 — Edit Layout's badge is their route), and
 * every action named in words (#162 reported the icon-only version as
 * unreadable). They are asserted with Size and pinning ON OFFER, through
 * `?sizes=1` and the fixture's `PinnedTabsProvider`, so an absence means the
 * panel left them out rather than that nothing asked.
 */

const frame = (page: Page) => page.locator('[data-panel-frame]');
const more = (page: Page) => page.getByRole('button', { name: /^More for / });

async function open(page: Page, query: string) {
  await page.goto(`/screenshots/fixtures/expanded-actions.html?${query}`);
  await expect(more(page)).toBeVisible();
  await page.waitForTimeout(200);
}

/** The panel's own geometry, and every button in it that carries a word. */
function layout(page: Page) {
  return page.evaluate(() => {
    const card = document.querySelector('[data-panel-frame] [class*="rounded"]')!.getBoundingClientRect();
    const menu = document.querySelector('[data-panel-menu]')!.getBoundingClientRect();
    const title = document.querySelector('[data-panel-frame] h3');
    const t = title?.getBoundingClientRect();
    const worded = [...document.querySelectorAll('[data-panel-frame] button')]
      .map(b => b.textContent?.trim())
      .filter(Boolean);
    return {
      card: { left: card.left, right: card.right, top: card.top },
      menu: { left: menu.left, right: menu.right, top: menu.top, bottom: menu.bottom },
      title: t ? { top: t.top, bottom: t.bottom, width: t.width } : null,
      titleClipped: title ? title.scrollWidth > title.clientWidth + 1 : false,
      worded,
    };
  });
}

async function menuItems(page: Page) {
  await more(page).click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  return menu.getByRole('menuitem').allTextContents().then(items => items.map(i => i.trim()));
}

test.describe('an open panel’s actions', () => {
  test('are behind ⋯ in the top corner, with no row of words at the foot', async ({ page }) => {
    await open(page, 'sizes=1&virtual=1');
    const { card, menu, title, worded } = await layout(page);
    // Nothing in the panel carries a word: the row is gone.
    expect(worded).toEqual([]);
    // The corner: on the title's line, at the right-hand edge.
    expect(card.right - menu.right).toBeLessThan(32);
    expect(menu.top - card.top).toBeLessThan(40);
    expect(title).not.toBeNull();
    expect(menu.bottom).toBeGreaterThan(title!.top);
    await frame(page).screenshot({ path: evidence('panel-closed.png') });
  });

  test('name every action in words, Delete last, and offer no Size or Pin', async ({ page }) => {
    await open(page, 'sizes=1&virtual=1');
    const items = await menuItems(page);
    expect(items).toEqual(['Analytics', 'Edit', 'Share', 'Delete Virtual Accessory']);
    expect(items.some(i => /size|pin/i.test(i))).toBe(false);
    // Delete is set apart from the everyday actions.
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('separator')).toHaveCount(1);
    // Past the menu's opening animation, so the picture shows the words.
    await page.waitForTimeout(400);
    await page.screenshot({ path: evidence('panel-menu-open.png') });
  });

  test('an ordinary accessory offers what it has, behind the same ⋯', async ({ page }) => {
    await open(page, 'w=320');
    expect(await menuItems(page)).toEqual(['Analytics', 'Share']);
    await expect(page.getByRole('menu').getByRole('separator')).toHaveCount(0);
  });

  test('keeps the name whole at 320px, the narrowest phone there is', async ({ page }) => {
    await open(page, 'sizes=1&virtual=1&w=320');
    const { card, menu, titleClipped } = await layout(page);
    expect(titleClipped).toBe(false);
    expect(menu.right).toBeLessThanOrEqual(card.right);
  });

  test('moves a header Off | On under the header, so ⋯ has the corner', async ({ page }) => {
    await open(page, 'power=1&w=320');
    const powerBox = await page.locator('[data-power]').boundingBox();
    const { card, menu, title, titleClipped } = await layout(page);
    expect(powerBox).not.toBeNull();
    // Below the name, centred in the panel.
    expect(powerBox!.y).toBeGreaterThanOrEqual(title!.bottom);
    const centre = powerBox!.x + powerBox!.width / 2;
    expect(Math.abs(centre - (card.left + card.right) / 2)).toBeLessThan(24);
    expect(menu.top).toBeLessThan(powerBox!.y);
    expect(titleClipped).toBe(false);
    await frame(page).screenshot({ path: evidence('panel-power-below.png') });
  });

  test('a landscape camera keeps its name beside ⋯ and ✕', async ({ page }) => {
    // 568 is the narrowest landscape a phone actually reports. The picture is
    // the panel (camera view A, 2026-12-04), so the row on the picture is the
    // name, ⋯ and ✕.
    await open(page, 'sizes=1&virtual=1&immersive=1&w=568');
    const { card, menu, title, titleClipped, worded } = await layout(page);
    expect(worded).toEqual([]);
    expect(menu.right).toBeLessThanOrEqual(card.right);
    expect(titleClipped).toBe(false);
    expect(title!.width).toBeGreaterThan(60);
  });
});
