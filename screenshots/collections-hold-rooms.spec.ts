/**
 * One kind of group you make: a collection, which can hold whole rooms.
 *
 * A room in a collection follows whatever is in it, and its page shows each
 * room as a section under the room's name. Room Groups, and groups inside
 * collections, are gone: Create offers four things, and a collection's ⋯ adds
 * rooms and accessories rather than groups.
 *
 *   PLAYWRIGHT_PORT=8093 npx playwright test -c playwright.ci.config.ts collections-hold-rooms.spec.ts
 *
 * Captures land in the gitignored `output/collections-hold-rooms/`, or in
 * `$SHOT_DIR` when set.
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, overrideSettings, overrideEntityLayouts, waitForDashboard } from './mocks';
import { HOME_ID } from './fixtures';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = process.env.SHOT_DIR || path.resolve(HERE, 'output', 'collections-hold-rooms');

const deviceOf = (name: string) => (name === 'iphone-screenshots' ? 'phone' : 'desktop');

/** Every UpdateCollection the page sends, answered as the server would. */
async function recordUpdates(page: Page): Promise<Array<Record<string, unknown>>> {
  const sent: Array<Record<string, unknown>> = [];
  await page.route(/^https?:\/\/(api\.homecast\.cloud|localhost:8080)\/?$/, async (route) => {
    const body = route.request().postDataJSON() as { operationName?: string; variables?: Record<string, unknown> } | null;
    if (body?.operationName !== 'UpdateCollection') return route.fallback();
    sent.push(body.variables ?? {});
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: { updateCollection: {
        __typename: 'Collection', id: body.variables?.collectionId, name: 'Bedtime',
        payload: body.variables?.payload, createdAt: '2025-09-10T00:00:00Z',
      } } }),
    });
  });
  return sent;
}

async function open(page: Page, url: string) {
  // Counts on, as the mockup has them; they are off by default.
  overrideSettings({ theme: 'dark', homeOrder: [HOME_ID], lastView: { type: 'home', homeId: HOME_ID }, hideAccessoryCounts: false });
  overrideEntityLayouts({});
  await setupMocks(page);
  await page.goto(url);
  await waitForDashboard(page);
  await page.waitForTimeout(800);
}

/**
 * Open a collection the way a person does: from the home, through the left
 * menu on a desktop and the page name's menu on a phone.
 */
async function openCollection(page: Page, name: string, phone: boolean) {
  await open(page, `/portal?home=${HOME_ID}`);
  if (phone) {
    await page.locator('[data-tour="home-selector"]').filter({ visible: true }).first().click();
    await page.getByRole('menuitem', { name }).click();
  } else {
    await page.locator('aside').getByRole('button', { name: new RegExp(name) }).first().click();
  }
  await page.waitForTimeout(800);
}

async function openOverflow(page: Page) {
  await page.locator('[data-tour="header-menu"]').filter({ visible: true }).first().click({ force: true });
  await page.waitForTimeout(400);
}

test.describe('a collection of whole rooms', () => {
  test('shows each room as a section under its name, holding what is in it', async ({ page }, info) => {
    fs.mkdirSync(OUT, { recursive: true });
    await openCollection(page, 'Downstairs', info.project.name === 'iphone-screenshots');

    const sections = page.getByTestId('collection-room-section');
    await expect(sections).toHaveCount(3);
    // What is in the room now — its Apple Home group as one tile, as the
    // room's own page draws it, and the rest on their own.
    await expect(sections.nth(0)).toContainText('Coffee Maker', { timeout: 15000 });
    await expect(sections.nth(0)).toContainText('All Lights');
    await page.waitForTimeout(600);
    await expect(sections.nth(0)).toContainText('Kitchen');
    await expect(sections.nth(1)).toContainText('Living Room');
    await expect(sections.nth(2)).toContainText('Front Door');
    await page.screenshot({ path: path.join(OUT, `${deviceOf(info.project.name)}-1-collection-of-rooms.png`) });
  });

  test('the left menu counts a collection of rooms in rooms', async ({ page }, info) => {
    test.skip(info.project.name === 'iphone-screenshots', 'a phone has no left menu column');
    // A window wide enough for the menu to have grown past its narrowest.
    await page.setViewportSize({ width: 1600, height: 1000 });
    await open(page, '/portal?collection=col-downstairs');
    const aside = page.locator('aside');
    await expect(aside.getByRole('button', { name: /Downstairs/ }).getByTestId('collection-count')).toHaveText('3 rooms');
    // A collection of accessories counts them, as a plain number: counts are
    // on here (Appearance → Show counts), and off by default.
    await expect(aside.getByRole('button', { name: /All Lights/ }).getByTestId('collection-count')).toHaveText(/^\d+$/);
    const box = await aside.boundingBox();
    await page.screenshot({
      path: path.join(OUT, 'desktop-2-left-menu.png'),
      clip: box ? { x: box.x, y: box.y, width: box.width, height: Math.min(box.height, 720) } : undefined,
    });
  });

  test('a room comes out again from its heading, while editing', async ({ page }, info) => {
    fs.mkdirSync(OUT, { recursive: true });
    await openCollection(page, 'Downstairs', info.project.name === 'iphone-screenshots');
    const sent = await recordUpdates(page);
    const sections = page.getByTestId('collection-room-section');
    await expect(sections.nth(0)).toContainText('Coffee Maker', { timeout: 15000 });
    await openOverflow(page);
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    const remove = page.getByRole('button', { name: 'Remove Living Room from Downstairs' });
    await expect(remove).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, `${deviceOf(info.project.name)}-5-editing.png`) });
    await remove.click();
    await expect.poll(() => sent.length).toBeGreaterThan(0);
    const items = JSON.parse(String(sent.at(-1)!.payload)).items as Array<Record<string, unknown>>;
    expect(items.map((item) => item.room_name)).toEqual(['Kitchen', 'Front Door']);
    await expect(sections).toHaveCount(2);
  });

  test('its ⋯ adds rooms and accessories, and has no groups of its own', async ({ page }) => {
    await open(page, '/portal?collection=col-downstairs');
    await openOverflow(page);
    const labels = await page.getByRole('menuitem').allTextContents();
    expect(labels).toContain('Add Rooms & Accessories');
    expect(labels.some((label) => /Group/.test(label))).toBe(false);
  });
});

test.describe('adding to a collection', () => {
  test('offers whole rooms from every home as well as accessories, and saves a room as one item', async ({ page }, info) => {
    fs.mkdirSync(OUT, { recursive: true });
    await open(page, '/portal?collection=col-bedtime');
    // After the mocks: the route registered last is asked first.
    const sent = await recordUpdates(page);
    await openOverflow(page);
    await page.getByRole('menuitem', { name: 'Add Rooms & Accessories' }).click();

    const picker = page.getByTestId('collection-picker');
    await expect(picker).toBeVisible();
    await expect(picker).toContainText('Add whole rooms, or single accessories, from any home.');
    const rooms = picker.getByTestId('picker-room');
    await expect(rooms.first()).toBeVisible({ timeout: 15000 });
    // Rooms from both homes, each saying what it is.
    await expect(picker.getByRole('button', { name: /Patio/ })).toBeVisible();
    await expect(rooms.first()).toContainText("follows what's in it");
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${deviceOf(info.project.name)}-3-picker.png`) });
    // An accessory says what it is, then where.
    await picker.getByPlaceholder('Search rooms & accessories...').fill('Coffee');
    await expect(picker.getByRole('button', { name: /Coffee Maker/ })).toContainText('Accessory · Kitchen');
    await picker.getByPlaceholder('Search rooms & accessories...').fill('');

    await picker.getByTestId('picker-room').filter({ hasText: 'Kitchen' }).first().click();
    await page.keyboard.press('Escape');
    await expect.poll(() => sent.length).toBeGreaterThan(0);
    const items = JSON.parse(String(sent.at(-1)!.payload)).items as Array<Record<string, unknown>>;
    expect(items.filter((item) => item.room_id)).toEqual([
      expect.objectContaining({ room_id: expect.any(String), room_name: 'Kitchen', home_id: expect.any(String) }),
    ]);
    // A room is one reference, not its accessories copied in.
    expect(items.filter((item) => item.room_id).every((item) => !item.accessory_id)).toBe(true);
  });
});

test.describe('Create', () => {
  test('offers four things to make, and no Room Group', async ({ page }, info) => {
    fs.mkdirSync(OUT, { recursive: true });
    await open(page, `/portal?home=${HOME_ID}`);
    await openOverflow(page);
    await page.getByRole('menuitem', { name: 'Create', exact: true }).click();
    const chooser = page.getByTestId('create-dialog');
    await expect(chooser.locator('[data-testid^="create-"]')).toHaveText([/Automation/, /Scene/, /Collection/, /Virtual Accessory/]);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${deviceOf(info.project.name)}-4-create.png`) });
  });
});
