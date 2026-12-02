/**
 * Agent's window, docked: under the header's buttons, in the ⋯ menu's glass,
 * growing out of the Agent button the way the menu grows out of its control.
 *
 * It used to be a column from the very top of the window, and the three
 * header buttons moved left by its width to clear it — so the button you had
 * just pressed was no longer under the cursor. The buttons stay put and the
 * window starts below them. For a while a tab joined it to the button; asked
 * for the menu's look and motion instead (2026-12-02), the tab went and the
 * window took the menu's material and its open and close.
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

/** Every frame's outline of the window, from now until `ms` later. */
async function traceWindow(page: Page, ms: number) {
  await page.evaluate((ms) => {
    const w = window as unknown as { __agentTrace: Array<number[] | null> };
    w.__agentTrace = [];
    const t0 = performance.now();
    const tick = () => {
      const el = document.querySelector('[data-agent-window]');
      const r = el?.getBoundingClientRect();
      w.__agentTrace.push(r ? [r.x, r.y, r.width, r.height] : null);
      if (performance.now() - t0 < ms) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, ms);
}
const traced = (page: Page) =>
  page.evaluate(() => (window as unknown as { __agentTrace: Array<number[] | null> }).__agentTrace);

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

  test('opens under the buttons in the menu\'s glass, and the buttons stay put', async ({ page }) => {
    fs.mkdirSync(OUT, { recursive: true });
    await openDashboard(page);

    const button = page.getByRole('button', { name: 'Agent', exact: true });
    await expect(button).toBeVisible();
    const before = (await button.boundingBox())!;
    await page.screenshot({ path: path.join(OUT, 'desktop-1-closed.png') });

    await button.click();
    const win = page.locator('[data-agent-window]');
    await expect(page.locator('section[aria-label="Agent"]')).toBeVisible();
    await page.waitForTimeout(600);

    const after = (await button.boundingBox())!;
    expect(Math.abs(after.x - before.x), 'the Agent button must not move when pressed').toBeLessThan(1);
    expect(Math.abs(after.y - before.y)).toBeLessThan(1);
    const box = (await win.boundingBox())!;
    expect(box.y, 'the window starts below the button').toBeGreaterThan(after.y + after.height);

    // The ⋯ menu's material: its glass, rim, shadow and corners, read off a
    // menu opened beside it. The host draws no glass of its own underneath.
    const material = (sel: string) => page.locator(sel).first().evaluate(el => {
      const c = getComputedStyle(el);
      return { fill: c.backgroundColor, glass: c.backdropFilter || c.getPropertyValue('-webkit-backdrop-filter'), rim: c.boxShadow, radius: c.borderTopLeftRadius };
    });
    const agent = await material('[data-agent-window]');
    expect(await page.locator('section[aria-label="Agent"]').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    await page.screenshot({ path: path.join(OUT, 'desktop-2-open.png') });
    await page.locator('[data-tour="header-menu"]').click();
    await expect(page.locator('.menu-native[role="menu"]')).toBeVisible();
    await page.waitForTimeout(600);
    expect(agent).toEqual(await material('.menu-native[role="menu"]'));
    await page.screenshot({ path: path.join(OUT, 'desktop-3-beside-the-menu.png') });
  });

  test('grows out of the Agent button, and shrinks back into it', async ({ page }) => {
    await openDashboard(page);
    const button = page.getByRole('button', { name: 'Agent', exact: true });
    const b = (await button.boundingBox())!;
    const near = (r: number[] | null, label: string) => {
      expect(r, label).not.toBeNull();
      const [x, y, w, h] = r!;
      expect(Math.abs(x - b.x), `${label}: x`).toBeLessThanOrEqual(2);
      expect(Math.abs(y - b.y), `${label}: y`).toBeLessThanOrEqual(2);
      expect(Math.abs(w - b.width), `${label}: width`).toBeLessThanOrEqual(2);
      expect(Math.abs(h - b.height), `${label}: height`).toBeLessThanOrEqual(2);
    };

    await traceWindow(page, 700);
    await button.click();
    await page.waitForTimeout(800);
    const opening = (await traced(page)).filter(Boolean);
    near(opening[0], 'its first frame is the button');
    const rest = (await page.locator('[data-agent-window]').boundingBox())!;
    expect(opening.some(r => r![3] > rest.height + 4), 'it springs past its size, as the menu does').toBe(true);

    await traceWindow(page, 500);
    await button.click();
    await page.waitForTimeout(600);
    const closing = await traced(page);
    const lastSeen = [...closing].reverse().find(Boolean) ?? null;
    near(lastSeen, 'its last frame is the button');
    await expect(page.locator('[data-agent-window]')).toHaveCount(0);
  });

  test('Mac app: under the title bar, growing from the same button', async ({ page }) => {
    fs.mkdirSync(OUT, { recursive: true });
    await openDashboard(page, { macApp: true });
    const button = page.getByRole('button', { name: 'Agent', exact: true });
    const before = (await button.boundingBox())!;
    await button.click();
    await expect(page.locator('section[aria-label="Agent"]')).toBeVisible();
    await page.waitForTimeout(600);

    const after = (await button.boundingBox())!;
    expect(Math.abs(after.x - before.x)).toBeLessThan(1);
    const box = (await page.locator('[data-agent-window]').boundingBox())!;
    expect(box.y).toBeGreaterThan(after.y + after.height);
    await page.screenshot({
      path: path.join(OUT, 'desktop-5-mac-app.png'),
      clip: { x: Math.max(0, after.x - 300), y: 0, width: 480, height: 260 },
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

  test('closes from the same button, and the page gets its width back once it has gone', async ({ page }) => {
    await openDashboard(page);
    const button = page.getByRole('button', { name: 'Agent', exact: true });
    await button.click();
    await expect(page.locator('section[aria-label="Agent"]')).toBeVisible();
    await page.waitForTimeout(600);
    const column = (await page.locator('.agent-column').boundingBox())!;

    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    // Mid-close the column keeps its width, so the window shrinks into the
    // button rather than being squeezed by a page that has already widened.
    const during = await page.locator('.agent-column').boundingBox();
    expect(during && Math.abs(during.width - column.width), 'the column keeps its width while it closes').toBeLessThanOrEqual(1);
    await expect(page.locator('[data-agent-window]')).toHaveCount(0);
    await expect(page.locator('section[aria-label="Agent"]')).toHaveCount(0);
  });
});
