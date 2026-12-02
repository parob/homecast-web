/**
 * Agent's window opens under the header's buttons, joined to the Agent button.
 *
 * It used to be a column from the very top of the window, and the three
 * header buttons moved left by its width to clear it — so the button you had
 * just pressed was no longer under the cursor. Now the buttons stay put, the
 * window starts below them, and a tab runs from the Agent button down to the
 * window's top edge so the two read as one shape.
 *
 * Agent ships in the cloud package, so these need `src/cloud/` present; a
 * checkout without it has no Agent button and the tests skip themselves.
 *
 *   npx playwright test agent-flyout.spec.ts
 *
 * Captures land in the gitignored `output/agent-flyout/`.
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, overrideSettings, overrideEntityLayouts, waitForDashboard } from './mocks';
import { HOME_ID } from './fixtures';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, 'output', 'agent-flyout');
const HAS_CLOUD = fs.existsSync(path.resolve(HERE, '..', 'src', 'cloud', 'index.ts'));

/** Agent's own REST surface: on for this person, with nothing said yet. */
async function mockAgent(page: Page) {
  // The API host only: a looser pattern also matches the dev server's own
  // `src/cloud/components/agent/*.tsx` modules and answers them with JSON.
  await page.route(/^https?:\/\/(api\.homecast\.cloud|localhost:8080)\/agent\//, async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname.endsWith('/agent/status')) return json({ enabled: true });
    if (url.pathname.endsWith('/agent/conversations') && method === 'GET') return json({ conversations: [] });
    if (url.pathname.endsWith('/agent/conversations') && method === 'POST') {
      return json({ id: 'c1', title: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    }
    if (url.pathname.endsWith('/agent/preferences')) return json({ preferences: {} });
    if (url.pathname.endsWith('/agent/homes')) return json({ homes: [] });
    if (/\/agent\/conversations\/[^/]+$/.test(url.pathname)) return json({ id: 'c1', title: null, messages: [], pending: [] });
    return json({});
  });
}

/**
 * Where the tab is on the page. The tab and the window are one element (one
 * piece of glass), so the tab has no box of its own to ask for: the element
 * says where it drew it, relative to Agent's column.
 */
async function tabBox(page: Page) {
  const column = (await page.locator('.agent-column').boundingBox())!;
  const tab = JSON.parse((await page.locator('[data-agent-glass]').getAttribute('data-agent-tab'))!) as { left: number; top: number; width: number; height: number };
  return { x: column.x + tab.left, y: column.y + tab.top, width: tab.width, height: tab.height };
}

async function openDashboard(page: Page, { macApp = false, background }: { macApp?: boolean; background?: Record<string, unknown> } = {}) {
  overrideSettings({ theme: 'dark', homeOrder: [HOME_ID], lastView: { type: 'home', homeId: HOME_ID } });
  overrideEntityLayouts(background ? { [`home:${HOME_ID}`]: { background } } : {});
  await setupMocks(page);
  await mockAgent(page);
  // The Mac app has a title bar above the header row, so the buttons and the
  // window both sit lower and the drop between them is shorter.
  if (macApp) await page.addInitScript(() => { (window as unknown as { isHomecastMacApp: boolean }).isHomecastMacApp = true; });
  await page.goto(`/portal?home=${HOME_ID}`);
  await waitForDashboard(page);
  await page.waitForTimeout(800);
}

test.describe('Agent window, docked', () => {
  test.skip(!HAS_CLOUD, 'Agent ships in the cloud package, which this checkout does not have');
  test.skip(({ isMobile }) => !!isMobile, 'a phone gets Agent as a sheet');

  test('opens under the buttons, joined to the Agent button, and the buttons stay put', async ({ page }) => {
    fs.mkdirSync(OUT, { recursive: true });
    await openDashboard(page);

    const button = page.getByRole('button', { name: 'Agent', exact: true });
    await expect(button).toBeVisible();
    const before = (await button.boundingBox())!;
    await page.screenshot({ path: path.join(OUT, 'desktop-1-closed.png') });

    await button.click();
    const pane = page.locator('section[aria-label="Agent"]');
    await expect(pane).toBeVisible();
    await page.waitForTimeout(300);

    const after = (await button.boundingBox())!;
    expect(Math.abs(after.x - before.x), 'the Agent button must not move when pressed').toBeLessThan(1);
    expect(Math.abs(after.y - before.y)).toBeLessThan(1);

    const paneBox = (await pane.boundingBox())!;
    expect(paneBox.y, 'the window starts below the button').toBeGreaterThan(after.y + after.height);

    // The tab reaches the window's top edge, and lands on it, not beside it.
    const tab = await tabBox(page);
    // Tab and window are one element, which covers exactly the two of them.
    const glass = (await page.locator('[data-agent-glass]').boundingBox())!;
    expect(Math.abs(glass.y - after.y), 'the glass starts at the top of the button').toBeLessThanOrEqual(1);
    expect(Math.abs(glass.x - paneBox.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(glass.width - paneBox.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(glass.y + glass.height - (paneBox.y + paneBox.height)), 'and ends with the window').toBeLessThanOrEqual(1);
    // The window draws no glass of its own under it: two layers would be twice as dark as the tab.
    expect(await pane.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    expect(Math.abs(tab.y + tab.height - paneBox.y), 'the tab meets the window').toBeLessThanOrEqual(1.5);
    // ...and sits exactly over the button it belongs to.
    expect(Math.abs(tab.x - after.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(tab.width - after.width)).toBeLessThanOrEqual(1);
    expect(tab.x).toBeGreaterThan(paneBox.x);
    expect(tab.x + tab.width).toBeLessThan(paneBox.x + paneBox.width);
    await page.screenshot({ path: path.join(OUT, 'desktop-2-open.png') });
    await page.screenshot({
      path: path.join(OUT, 'desktop-3-join-closeup.png'),
      clip: { x: Math.max(0, after.x - 150), y: 0, width: 330, height: 170 },
    });
  });

  test('Mac app: the same join, under the title bar', async ({ page }) => {
    fs.mkdirSync(OUT, { recursive: true });
    await openDashboard(page, { macApp: true });
    const button = page.getByRole('button', { name: 'Agent', exact: true });
    const before = (await button.boundingBox())!;
    await button.click();
    const pane = page.locator('section[aria-label="Agent"]');
    await expect(pane).toBeVisible();
    await page.waitForTimeout(600);

    const after = (await button.boundingBox())!;
    expect(Math.abs(after.x - before.x)).toBeLessThan(1);
    const paneBox = (await pane.boundingBox())!;
    expect(paneBox.y).toBeGreaterThan(after.y + after.height);
    const tab = await tabBox(page);
    expect(Math.abs(tab.y + tab.height - paneBox.y)).toBeLessThanOrEqual(1.5);
    await page.screenshot({
      path: path.join(OUT, 'desktop-5-mac-app-join.png'),
      clip: { x: Math.max(0, after.x - 150), y: 0, width: 330, height: 190 },
    });
  });

  test('opening it does not resize a single tile, menu showing or hidden', async ({ page }) => {
    // The tiles fill whatever width the page has, so a column of any old
    // width beside them changed how many fit and stretched the rest: five
    // across became two, each nearly half as wide again. The column now takes
    // whole tile-columns, and the tiles that remain keep their width exactly.
    await openDashboard(page);
    const tileWidth = () => page.evaluate(() => {
      const label = [...document.querySelectorAll('main *')]
        .find(el => el.children.length === 0 && el.textContent?.trim() === 'Ceiling Light') as HTMLElement;
      let tile: HTMLElement = label;
      while (getComputedStyle(tile.parentElement!).display !== 'grid') tile = tile.parentElement!;
      return tile.getBoundingClientRect().width;
    });
    const agent = page.getByRole('button', { name: 'Agent', exact: true });
    for (const menuHidden of [false, true]) {
      if (menuHidden) {
        await page.getByTestId('left-menu-hide').click();
        await page.waitForTimeout(300);
      }
      for (const width of [1100, 1280, 1440, 1600, 1728]) {
        await page.setViewportSize({ width, height: 800 });
        await page.waitForTimeout(350);
        const before = await tileWidth();
        await agent.click();
        await expect(page.locator('section[aria-label="Agent"]')).toBeVisible();
        await page.waitForTimeout(300);
        const after = await tileWidth();
        expect(Math.abs(after - before), `menu ${menuHidden ? 'hidden' : 'showing'}, ${width}px: ${before}px → ${after}px`).toBeLessThan(1);
        await agent.click();
        await page.waitForTimeout(200);
      }
    }
  });

  // The tab and the window were two elements with the same material, and over
  // a plain page they matched. Over a photo they did not: a blurred backdrop is
  // worked out per element, so the small tab took the colour of the sky behind
  // it and the window the colour of what was lower down, and they met in a
  // line. As one element there is nothing to meet.
  for (const [name, background] of [
    ['countryside', { type: 'preset', presetId: 'nature-countryside', blur: 0, brightness: 78 }],
    ['mountains', { type: 'preset', presetId: 'nature-mountains', blur: 0, brightness: 60 }],
  ] as Array<[string, Record<string, unknown>]>) {
    test(`over a photo (${name}) the tab runs into the window with no step in colour`, async ({ page }) => {
      fs.mkdirSync(OUT, { recursive: true });
      await openDashboard(page, { background });
      // The wallpaper decodes after the dashboard is up.
      await page.waitForTimeout(3200);
      await page.getByRole('button', { name: 'Agent', exact: true }).click();
      const pane = page.locator('section[aria-label="Agent"]');
      await expect(pane).toBeVisible();
      await page.waitForTimeout(900);
      const tab = await tabBox(page);
      const paneBox = (await pane.boundingBox())!;
      await page.screenshot({ path: path.join(OUT, `photo-${name}-join.png`), clip: { x: tab.x - 150, y: 0, width: 330, height: 190 } });

      const { data, info } = await sharp(await page.screenshot()).raw().toBuffer({ resolveWithObject: true });
      const scale = info.width / page.viewportSize()!.width;
      const at = (x: number, y: number) => {
        const i = (Math.round(y * scale) * info.width + Math.round(x * scale)) * info.channels;
        return [data[i], data[i + 1], data[i + 2]];
      };
      // Down the tab, clear of the icon, and on into the window: the largest
      // change between two samples 4px apart. Blurred glass changes slowly; a
      // join between two backdrops showed as a jump of 14 or more.
      const x = tab.x + 10;
      let step = 0;
      for (let y = tab.y + 14; y < paneBox.y + 30; y += 2) {
        const a = at(x, y); const b = at(x, y + 4);
        step = Math.max(step, Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
      }
      expect(step, 'no line where the tab meets the window').toBeLessThanOrEqual(5);
    });
  }

  test('closes from the same button, and takes the tab and the slot with it', async ({ page }) => {
    await openDashboard(page);
    const button = page.getByRole('button', { name: 'Agent', exact: true });
    await button.click();
    const pane = page.locator('section[aria-label="Agent"]');
    await expect(pane).toBeVisible();
    await expect(page.locator('.agent-capsule-glass')).toHaveCount(1);

    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(pane).toHaveCount(0);
    await expect(page.locator('[data-agent-glass]')).toHaveCount(0);
    // The header's capsule is whole again: its glass is back on the capsule.
    await expect(page.locator('.agent-capsule-glass')).toHaveCount(0);
  });
});
