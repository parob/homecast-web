/**
 * The dashboard's two menus — the home's name and ⋯ — laid out as the iOS app
 * lays out the same two as system menus.
 *
 * The look is `.menu-native` in index.css, measured off the system menu. What
 * is pinned here is the layout that makes the two the same object:
 *
 *  - the homes are a row of cells side by side, the current one marked, and
 *    the hairline follows the row;
 *  - a tick gets a column down the leading edge, and a menu with no tick has
 *    no such column;
 *  - the titled section ends with its own last action (Refresh and Connection
 *    left the menu, 2026-12-04);
 *  - a menu opens in its control's place, on every device: ⋯ with its corner
 *    on the header capsule's, the home's name with its corner on the words'
 *    own — and the control is hidden while the menu is up. On touch it is
 *    capped at the system's height.
 *
 *   npx playwright test native-style-menus.spec.ts
 *
 * Captures land in the gitignored `output/native-style-menus/`.
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, overrideSettings, overrideEntityLayouts, waitForDashboard } from './mocks';
import { HOME_ID } from './fixtures';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, 'output', 'native-style-menus');
const labelFor = (projectName: string) => (projectName === 'iphone-screenshots' ? 'phone' : 'desktop');

async function openDashboard(page: Page) {
  overrideSettings({ theme: 'dark', homeOrder: [HOME_ID], lastView: { type: 'home', homeId: HOME_ID } });
  overrideEntityLayouts({});
  await setupMocks(page);
  await page.goto(`/portal?home=${HOME_ID}`);
  await waitForDashboard(page);
  await page.waitForTimeout(800);
}

/**
 * Press and let go where the pointer is, as a hand does: the release comes
 * 150ms after the press whatever the page is doing.
 *
 * `await page.mouse.down()` does not return until the page has finished with
 * the press, and opening a menu is the slowest thing a press does here. On a
 * slow runner that took 300ms, the release came 485ms after the press, and the
 * menu rightly read a press that long as a choice: the test failed on the
 * machine's speed, not on the app. Measured with the CPU slowed fourteen
 * times: waiting for the press, the menu stayed open 0 times in 6; released
 * like this, 6 in 6. With the guard switched off it still fails, every time.
 */
async function click(page: Page) {
  const pressed = page.mouse.down();
  await page.waitForTimeout(150);
  await page.mouse.up();
  await pressed;
}

const rect = (page: Page, selector: string) => page.evaluate((sel) => {
  const b = document.querySelector(sel)!.getBoundingClientRect();
  return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width, height: b.height };
}, selector);

test.describe('native-style menus', () => {
  test('a dialog chosen from the menu and dismissed at once leaves the page usable', async ({ page }) => {
    // The close animation is 260ms. Played on the menu itself, the menu
    // outlived a dialog dismissed inside that window, and Radix left
    // `pointer-events: none` on the body for good: nothing could be clicked.
    await openDashboard(page);
    const trigger = page.locator('[data-tour="header-menu"]').first();
    await trigger.click({ force: true });
    await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
    await expect(page.getByRole('dialog').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => document.body.style.pointerEvents)).toBe('');
    // And the page answers: no `force`, so a blocked click would time out.
    await trigger.click();
    await expect(page.getByRole('menu')).toBeVisible();
  });

  test('the close plays on a copy, and the control comes back when it ends', async ({ page }) => {
    await openDashboard(page);
    const capsule = page.locator('[data-menu-source]:has([data-tour="header-menu"])');
    await page.locator('[data-tour="header-menu"]').first().click({ force: true });
    await expect(page.getByRole('menu')).toBeVisible();
    await page.waitForTimeout(600);
    // Read in the page, in one go: the copy lives for a quarter of a second.
    const during = await page.evaluate(async () => {
      document.querySelector<HTMLElement>('[role="menu"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const ghost = document.querySelector<HTMLElement>('[data-menu-ghost]');
      return {
        menus: document.querySelectorAll('[role="menu"]').length,
        ghost: !!ghost,
        ghostIsInert: !!ghost && ghost.hasAttribute('inert') && ghost.getAttribute('aria-hidden') === 'true' && !ghost.hasAttribute('role'),
        ghostAnimation: ghost ? getComputedStyle(ghost).animationName : '',
        capsuleHidden: !!document.querySelector('[data-menu-source][data-menu-morphed]'),
        body: document.body.style.pointerEvents,
      };
    });
    expect(during).toEqual({ menus: 0, ghost: true, ghostIsInert: true, ghostAnimation: 'mn-close', capsuleHidden: true, body: '' });
    await expect(page.locator('[data-menu-ghost]')).toHaveCount(0);
    await expect(capsule).not.toHaveAttribute('data-menu-morphed', '');
  });

  test('with a mouse, the click that opens ⋯ does not choose the row under it', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'iphone-screenshots', 'a touch is captured by the trigger; this is the mouse case');
    await openDashboard(page);
    const trigger = page.locator('[data-tour="header-menu"]').first();
    const box = (await trigger.boundingBox())!;
    // Press and release without moving: the menu opens under the pointer.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await click(page);
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await page.waitForTimeout(700);
    // Still open, and nothing was chosen: no dialog, no navigation.
    await expect(menu).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // A row still answers an ordinary click.
    await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
    await expect(page.locator('[role="dialog"]').first()).toBeVisible();
  });

  test('with a mouse, the click that opens the home menu does not choose the home under it', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'iphone-screenshots', 'a touch is captured by the trigger; this is the mouse case');
    // Narrow, so the home's name is a menu; and the menu's first row — the
    // homes — opens exactly where the name was pressed.
    await page.setViewportSize({ width: 700, height: 800 });
    await openDashboard(page);
    const words = await rect(page, '[data-tour="home-selector"] span');
    await page.mouse.move(words.left + 30, words.top + words.height / 2);
    // As long as a hand holds a click: by then the menu is under the pointer.
    await click(page);
    const menu = page.locator('[data-tour="home-navigation-menu"]');
    await expect(menu).toBeVisible();
    await page.waitForTimeout(700);
    await expect(menu).toBeVisible();
  });

  test('the ⋯ menu has no tick column, and no Refresh', async ({ page }, testInfo) => {
    const label = labelFor(testInfo.project.name);
    fs.mkdirSync(OUT, { recursive: true });
    await openDashboard(page);

    const trigger = page.locator('[data-tour="header-menu"]').first();
    await trigger.click({ force: true });
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    // Past the open animation: it overshoots its size and settles by 420ms.
    await page.waitForTimeout(600);

    const layout = await menu.evaluate((m) => {
      const o = m.getBoundingClientRect();
      const kids = [...m.children] as HTMLElement[];
      const firstSeparator = kids.findIndex(k => k.getAttribute('role') === 'separator');
      const section = kids.slice(0, firstSeparator);
      const row = section.find(k => k.getAttribute('role') === 'menuitem')!;
      const icon = row.querySelector('svg')!.getBoundingClientRect();
      const title = m.querySelector('[data-menu-label]')!;
      return {
        width: o.width,
        titleIsFirst: kids[0] === title,
        titleLead: parseFloat(getComputedStyle(title).paddingLeft),
        lastInSection: section[section.length - 1].textContent,
        iconCentre: icon.left + icon.width / 2 - o.left,
        rowLead: parseFloat(getComputedStyle(row).paddingLeft),
        ticks: m.querySelectorAll('.lucide-check').length,
      };
    });
    expect(layout.width).toBeCloseTo(250, 1);
    expect(layout.titleIsFirst).toBe(true);
    expect(layout.lastInSection).toBe('Background');
    await expect(menu.getByRole('menuitem', { name: 'Refresh' })).toHaveCount(0);
    await expect(menu.getByRole('menuitem', { name: 'Connection' })).toHaveCount(0);
    expect(layout.ticks).toBe(0);
    // No tick, so no column for one: icons centred 40pt in, titles at 28.
    expect(layout.rowLead).toBe(28);
    expect(layout.titleLead).toBe(28);
    expect(layout.iconCentre).toBeCloseTo(40, 0);

    // In the capsule's place: the same top-right corner, and the capsule gone.
    const capsule = await rect(page, '[data-menu-source]:has([data-tour="header-menu"])');
    const m = await rect(page, '[role="menu"]');
    expect(m.top).toBeCloseTo(capsule.top, 0);
    expect(m.right).toBeCloseTo(capsule.right, 0);
    await expect(page.locator('[data-menu-source]:has([data-tour="header-menu"])')).toHaveAttribute('data-menu-morphed', '');
    await expect(page.locator('[data-menu-source]:has([data-tour="header-menu"])')).toHaveCSS('opacity', '0');
    await page.screenshot({ path: path.join(OUT, `${label}-1-more-menu.png`) });

    // The row under the pointer is marked by a capsule the height of the row,
    // 10pt in from each side of the menu — not a bar across it.
    if (label === 'desktop') {
      const row = menu.getByRole('menuitem', { name: 'Share', exact: true });
      await row.hover();
      await expect(row).toHaveAttribute('data-highlighted', '');
      const pill = await row.evaluate((el) => {
        const c = getComputedStyle(el, '::before');
        return { left: c.left, right: c.right, top: c.top, bottom: c.bottom, radius: c.borderTopLeftRadius, shown: c.backgroundColor !== 'rgba(0, 0, 0, 0)', rowFill: getComputedStyle(el).backgroundColor };
      });
      expect(pill).toEqual({ left: '10px', right: '10px', top: '0px', bottom: '0px', radius: '21px', shown: true, rowFill: 'rgba(0, 0, 0, 0)' });
      await page.screenshot({ path: path.join(OUT, 'desktop-1b-row-hover.png') });
    }
  });

  test('the home menu offers the homes side by side and keeps a column for the tick', async ({ page }, testInfo) => {
    const label = labelFor(testInfo.project.name);
    // With a mouse and the left menu showing, the home's name is not a menu.
    if (label === 'desktop') await page.setViewportSize({ width: 700, height: 800 });
    fs.mkdirSync(OUT, { recursive: true });
    await openDashboard(page);

    const words = await rect(page, '[data-tour="home-selector"] span');
    await page.locator('[data-tour="home-selector"]').first().click({ force: true });
    const menu = page.locator('[data-tour="home-navigation-menu"]');
    await expect(menu).toBeVisible();
    // Past the open animation: it overshoots its size and settles by 420ms.
    await page.waitForTimeout(600);

    const layout = await menu.evaluate((m) => {
      const o = m.getBoundingClientRect();
      const row = m.querySelector('[data-menu-row]') as HTMLElement;
      const cells = [...row.querySelectorAll('[role="menuitem"]')].map((c) => {
        const b = c.getBoundingClientRect();
        return { left: b.left - o.left, top: b.top - o.top, width: b.width, height: b.height, current: c.hasAttribute('data-current'), tickShown: !!c.querySelector('.lucide-check') && getComputedStyle(c.querySelector('.lucide-check')!).display !== 'none' };
      });
      const ticked = [...m.querySelectorAll('[role="menuitem"]')].find(i => !i.closest('[data-menu-row]') && i.querySelector('.lucide-check')) as HTMLElement;
      const icon = ticked.querySelector('svg')!.getBoundingClientRect();
      const next = row.nextElementSibling as HTMLElement;
      return {
        rowIsFirst: m.firstElementChild === row,
        rowTop: row.getBoundingClientRect().top - o.top,
        cells,
        separatorFollows: next.getAttribute('role') === 'separator',
        separatorTop: next.getBoundingClientRect().top - o.top,
        tickedLead: parseFloat(getComputedStyle(ticked).paddingLeft),
        tickedIconCentre: icon.left + icon.width / 2 - o.left,
        height: o.height,
        scrollHeight: m.scrollHeight,
      };
    });
    expect(layout.rowIsFirst).toBe(true);
    expect(layout.rowTop).toBe(0);
    expect(layout.cells).toHaveLength(2);
    expect(layout.cells.map(c => c.top)).toEqual([0, 0]);
    expect(layout.cells.map(c => c.left)).toEqual([8, 125]);
    expect(layout.cells.map(c => c.width)).toEqual([117, 117]);
    expect(layout.cells.map(c => c.height)).toEqual([77, 77]);
    expect(layout.cells.map(c => c.current)).toEqual([true, false]);
    // The current home is the filled cell; no tick is drawn in the row.
    expect(layout.cells.some(c => c.tickShown)).toBe(false);
    expect(layout.separatorFollows).toBe(true);
    expect(layout.separatorTop).toBe(77);
    // "All Rooms" is ticked, so the list keeps the tick's column.
    expect(layout.tickedLead).toBe(43);
    expect(layout.tickedIconCentre).toBeCloseTo(55, 0);

    // The menu's corner on the words' corner, and the heading gone.
    const m = await rect(page, '[data-tour="home-navigation-menu"]');
    expect(m.left).toBeCloseTo(words.left, 0);
    expect(m.top).toBeCloseTo(words.top, 0);
    await expect(page.locator('[data-tour="home-selector"]').first()).toHaveAttribute('data-menu-morphed', '');
    if (label === 'phone') {
      // The system's height cap.
      expect(layout.height).toBeLessThanOrEqual(520);
    } else {
      // Not capped, not scrolling: every row is on show.
      expect(Math.round(layout.height)).toBe(layout.scrollHeight);
    }

    // Closed, the heading is back.
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(page.locator('[data-tour="home-selector"]').first()).not.toHaveAttribute('data-menu-morphed', '');
    await page.screenshot({ path: path.join(OUT, `${label}-2-home-menu.png`) });
  });
});
