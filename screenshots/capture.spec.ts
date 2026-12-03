/**
 * Playwright screenshot capture script.
 *
 * Navigates the app with mock data and captures element-level screenshots
 * for use in the documentation. Each screenshot is cropped to just the
 * relevant UI element.
 *
 * Output: docs/.vitepress/public/images/
 *
 * Run: cd app-web/screenshots && npx playwright test capture.spec.ts
 */

import { test, expect, Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setupMocks, prepareDialogScreenshot, overrideSettings, overrideEntityLayouts } from './mocks';
import { HOME_ID, SHARED_HOME_ID } from './fixtures';

const ROOMS = {
  livingRoom: 'room-living-room',
  bedroom: 'room-bedroom',
  kitchen: 'room-kitchen',
  frontDoor: 'room-front-door',
  garden: 'room-garden',
  sharedLiving: 'room-shared-living',
  sharedPatio: 'room-shared-patio',
} as const;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IMAGES_DIR = path.resolve(__dirname, '../../docs/.vitepress/public/images');
const FEATURES_DIR = path.resolve(__dirname, '../public/images/features');
const APPSTORE_DIR = path.resolve(__dirname, '../../app-ios-macos/screenshots');
const IPHONE_DIR = path.resolve(__dirname, '../../app-ios-macos/screenshots/iphone');
const IPAD_DIR = path.resolve(__dirname, '../../app-ios-macos/screenshots/ipad');

fs.mkdirSync(FEATURES_DIR, { recursive: true });
fs.mkdirSync(APPSTORE_DIR, { recursive: true });
fs.mkdirSync(IPHONE_DIR, { recursive: true });
fs.mkdirSync(IPAD_DIR, { recursive: true });

function img(name: string) {
  return path.join(IMAGES_DIR, name);
}

function featureImg(name: string) {
  return path.join(FEATURES_DIR, name);
}

function appStoreImg(name: string) {
  return path.join(APPSTORE_DIR, name);
}

function iphoneImg(name: string) {
  return path.join(IPHONE_DIR, name);
}

function ipadImg(name: string) {
  return path.join(IPAD_DIR, name);
}

/** Clip a region relative to an element's bounding box, with padding. */
async function clipAroundElement(page: Page, locator: ReturnType<Page['locator']>, opts: { padX?: number; padY?: number; width?: number; height?: number } = {}) {
  const box = await locator.boundingBox();
  if (!box) return null;
  const padX = opts.padX ?? 15;
  const padY = opts.padY ?? 15;
  return {
    x: Math.max(0, box.x - padX),
    y: Math.max(0, box.y - padY),
    width: opts.width ?? (box.width + padX * 2),
    height: opts.height ?? (box.height + padY * 2),
  };
}

/**
 * Navigate to the dashboard and ensure "My Home" is selected.
 *
 * The dashboard auto-selects homes alphabetically when homeOrder hasn't loaded,
 * which lands on "Beach House" (SHARED_HOME_ID) by default. URL params and
 * localStorage hints aren't reliable because account/accessory loading races
 * can clear pendingHomeId before the URL selection takes effect. Force-clicking
 * "My Home" guarantees the right selection regardless of load order.
 */
/**
 * Navigate to My Home, optionally selecting a specific room.
 *
 * `roomName` is the display name of the room to select (e.g. "Living Room").
 * URL-based room selection via page.goto triggers a full reload which re-hits
 * the alphabetical auto-select race, so we click the sidebar button instead.
 */
async function gotoMyHome(page: Page, roomName?: string) {
  await page.goto(`/portal?home=${HOME_ID}`);
  await page.waitForTimeout(3000);
  // Two navigations, one per layout. Desktop (and the iPad) keeps the
  // sidebar. A phone no longer has a ☰: the home name in the heading is the
  // menu — homes first, then this home's rooms, with room groups flattened
  // into the list — so the same helper opens that instead.
  const findMyHomeBtn = () => page.getByRole('button', { name: 'My Home', exact: true }).first();
  const titleMenu = () => page.locator('h2 button').first();
  const pickFromTitleMenu = async (label: string) => {
    if (!(await titleMenu().isVisible())) return false;
    await titleMenu().dispatchEvent('pointerdown', { button: 0, pointerType: 'mouse', isPrimary: true, bubbles: true });
    await page.waitForTimeout(500);
    const item = page.getByRole('menuitem', { name: label, exact: true }).first();
    if (!(await item.isVisible())) {
      await page.keyboard.press('Escape');
      return false;
    }
    await item.click();
    await page.waitForTimeout(1500);
    return true;
  };
  // Force-select My Home in case auto-selection landed on a different home
  // (Dashboard sorts alphabetically until homeOrder arrives from GetSettings).
  if (await findMyHomeBtn().isVisible()) {
    await findMyHomeBtn().click({ force: true });
    await page.waitForTimeout(1500);
  } else {
    await pickFromTitleMenu('My Home');
  }
  if (roomName) {
    const roomBtn = page.getByRole('button', { name: roomName, exact: true }).first();
    if (await roomBtn.isVisible()) {
      await roomBtn.click({ force: true });
      await page.waitForTimeout(1500);
    } else {
      await pickFromTitleMenu(roomName);
    }
  }
  // Nothing should be left open over the page. The sheet's scrim is a fixed
  // inset-0 layer that swallows every press behind it, and a menu left open
  // fails the next shot that touches the header. Escape is the one dismissal
  // Radix always honours; waiting on the scrim is the only proof it landed.
  // The home menu counts too: picking the home that is already selected
  // does not close it, and the next shot then found it open (or its own
  // press closed it and shot a bare page with a focus ring).
  const openLayer = () => page.locator('[role="menu"], div[data-aria-hidden="true"][data-state="open"], [role="dialog"][data-state="open"]').first();
  for (let i = 0; i < 3 && (await openLayer().count()); i++) {
    await page.keyboard.press('Escape');
    await openLayer().waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(300);
  }
  // Drop focus: a trigger opened by a synthetic press and closed with Escape
  // keeps keyboard focus, and the heading pill drew its focus ring in the
  // shot.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  // Reset scroll position so the header is visible in the screenshot.
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelectorAll('[class*="overflow-"]').forEach((el) => {
      (el as HTMLElement).scrollTop = 0;
    });
  });
  await page.waitForTimeout(300);
}

/**
 * Pages that open from inside a rail page rather than from the rail itself:
 * the rail page to click, then the row on it that opens the page.
 */
const INNER_PAGES: Record<string, { rail: string; row: string }> = {
  Integrations: { rail: 'Advanced', row: '[data-testid="advanced-page-integrations"]' },
  Agent: { rail: 'Advanced', row: '[data-testid="advanced-page-agent"]' },
  'This Mac': { rail: 'Advanced', row: '[data-testid="advanced-page-self-hosted-relay"]' },
  Plan: { rail: 'Account', row: '[data-testid="account-plan-row"]' },
};

/**
 * Open the settings dialog from the dashboard, optionally on a specific page
 * (by its label in the rail, or for a page inside one — Integrations, Agent,
 * This Mac, Plan — by its own name) and scrolled to one of that page's groups.
 *
 * API access and webhooks are groups on Integrations, which opens from
 * Advanced, and both need Developer Mode.
 */
async function openSettings(page: Page, tabLabel?: string, group?: string) {
  const menuTrigger = page.locator('[data-tour="header-menu"]').first();
  await menuTrigger.click({ force: true });
  await page.waitForTimeout(300);
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  await page.waitForTimeout(500);
  if (tabLabel) {
    const inner = INNER_PAGES[tabLabel];
    await page.locator('[role="dialog"] nav button', { hasText: inner?.rail ?? tabLabel }).first().click({ force: true });
    await page.waitForTimeout(400);
    if (inner) {
      await page.locator(`[role="dialog"] ${inner.row}`).first().click({ force: true });
      await page.waitForTimeout(400);
    }
  }
  if (group) {
    const target = page.locator(`[role="dialog"] [data-settings-group="${group}"]`).first();
    if (await target.count()) {
      await target.evaluate(el => el.scrollIntoView({ block: 'start' }));
      await page.waitForTimeout(300);
    }
  }
}

// ── Dashboard Screenshots ──────────────────────────────────────────────────────

test.describe('Dashboard screenshots', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'screenshots', 'Desktop only');
    await setupMocks(page);
    await gotoMyHome(page);
  });

  test('dashboard overview — full page', async ({ page }) => {
    await page.screenshot({ path: img('dashboard-overview.png') });
    fs.copyFileSync(img('dashboard-overview.png'), featureImg('dashboard.png'));
  });

  test('dashboard sidebar — sidebar region only', async ({ page }) => {
    await page.screenshot({
      path: img('dashboard-sidebar.png'),
      clip: { x: 0, y: 0, width: 230, height: 530 },
    });
  });

  test('widget lightbulb — lights card with brightness and color temp', async ({ page }) => {
    const lightCard = page.getByRole('button', { name: /Ceiling Light.*brightness/ }).first();
    await lightCard.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const clip = await clipAroundElement(page, lightCard, { padX: 5, padY: 5 });
    if (clip) {
      await page.screenshot({ path: img('widget-lightbulb.png'), clip });
    }
  });

  test('widget thermostat — status badges row', async ({ page }) => {
    const tempText = page.getByText('20.5°C');
    const badge = tempText.locator('xpath=ancestor::div[contains(@class,"flex")][1]');
    const badgeBox = await badge.boundingBox();
    const anchor = badgeBox && badgeBox.height < 200 ? badge : tempText;
    const box = await anchor.boundingBox();
    if (box) {
      await page.screenshot({
        path: img('widget-thermostat.png'),
        clip: { x: Math.max(0, box.x - 10), y: Math.max(0, box.y - 10), width: Math.min(500, box.width + 300), height: box.height + 20 },
      });
    }
  });

  test('widget lock — lock card', async ({ page }) => {
    const lockCard = page.locator('div[class*="rounded-"]').filter({ hasText: 'Lock' }).filter({ hasNotText: 'All Lights' }).first();
    const clip = await clipAroundElement(page, lockCard, { padX: 5, padY: 5 });
    if (clip) {
      await page.screenshot({ path: img('widget-lock.png'), clip });
    }
  });

  test('widget blinds — blinds position card', async ({ page }) => {
    const blindsCard = page.getByRole('button', { name: /Blinds.*% Open|Close Blinds/ }).first();
    const clip = await clipAroundElement(page, blindsCard, { padX: 5, padY: 5 });
    if (clip) {
      await page.screenshot({ path: img('widget-blinds.png'), clip });
    }
  });

  test('widget sensors — front door row with lock and camera', async ({ page }) => {
    const cameraCard = page.locator('div[class*="rounded-"]').filter({ hasText: 'Doorbell' }).first();
    const box = await cameraCard.boundingBox();
    if (box) {
      await page.screenshot({
        path: img('widget-sensors.png'),
        clip: { x: box.x - 350, y: box.y - 40, width: 730, height: box.height + 60 },
      });
    }
  });

  test('sharing — context menu on home', async ({ page }) => {
    await page.locator('[data-tour=\"header-menu\"]').filter({ visible: true }).first().click({ force: true });
    await page.waitForTimeout(500);
    const menu = page.locator('[role="menu"]');
    if (await menu.isVisible()) {
      await prepareDialogScreenshot(page);
      await menu.screenshot({ path: img('sharing-members.png'), omitBackground: true });
    } else {
      await page.screenshot({ path: img('sharing-members.png') });
    }
  });

  test('collections sidebar — collection selected', async ({ page }) => {
    const collection = page.locator('button, div[class*="cursor"]').filter({ hasText: 'All Lights' }).first();
    await collection.click({ force: true });
    await page.waitForTimeout(1000);
    const collectionsLabel = page.locator('text=Collections').first();
    const box = await collectionsLabel.boundingBox();
    if (box) {
      await page.screenshot({
        path: img('collections-sidebar.png'),
        clip: { x: 0, y: box.y - 10, width: 230, height: 150 },
      });
    }
  });

  // ── Settings Dialog Screenshots ────────────────────────────────────────────

  test('settings overview — main settings dialog', async ({ page }) => {
    await openSettings(page);
    const dialog = page.locator('[role="dialog"]').first();
    if (await dialog.isVisible()) {
      await prepareDialogScreenshot(page);
      await dialog.screenshot({ path: img('settings-overview.png'), omitBackground: true });
    }
  });

  test('api endpoints — API Access dialog', async ({ page }) => {
    await openSettings(page, 'Integrations', 'endpoints');
    const dialog = page.locator('[role="dialog"]').first();
    if (await dialog.isVisible()) {
      await prepareDialogScreenshot(page);
      await dialog.screenshot({ path: img('api-endpoints.png'), omitBackground: true });
      fs.copyFileSync(img('api-endpoints.png'), featureImg('api-access.png'));
    }
  });

  test('api create token — token creation form', async ({ page }) => {
    await openSettings(page, 'Integrations', 'access-tokens');
    const createBtn = page.getByRole('button', { name: /Create Token/i });
    if (await createBtn.isVisible()) {
      await createBtn.click({ force: true });
      await page.waitForTimeout(500);
      const topDialog = page.locator('[role="dialog"]').last();
      if (await topDialog.isVisible()) {
        await prepareDialogScreenshot(page);
        await topDialog.screenshot({ path: img('api-create-token.png'), omitBackground: true });
      }
    }
  });

  test('webhooks list — webhook management', async ({ page }) => {
    await openSettings(page, 'Integrations', 'webhooks');
    const dialog = page.locator('[role="dialog"]').first();
    if (await dialog.isVisible()) {
      await prepareDialogScreenshot(page);
      await dialog.screenshot({ path: img('webhooks-list.png'), omitBackground: true });
      fs.copyFileSync(img('webhooks-list.png'), featureImg('webhooks.png'));
    }
  });

  test('share dialog — full share dialog for home', async ({ page }) => {
    // ⋯ → Share, on the home
    await page.locator('[data-tour=\"header-menu\"]').filter({ visible: true }).first().click({ force: true });
    await page.waitForTimeout(500);
    const shareItem = page.locator('[role="menuitem"]').filter({ hasText: 'Share' }).first();
    if (await shareItem.isVisible()) {
      await shareItem.click();
      await page.waitForTimeout(1000);
      const dialog = page.locator('[role="dialog"]').first();
      if (await dialog.isVisible()) {
        await prepareDialogScreenshot(page);
        await dialog.screenshot({ path: img('share-dialog.png'), omitBackground: true });
        fs.copyFileSync(img('share-dialog.png'), featureImg('sharing.png'));
      }
    }
  });

  test('share dialog members — members section cropped', async ({ page }) => {
    await page.locator('[data-tour=\"header-menu\"]').filter({ visible: true }).first().click({ force: true });
    await page.waitForTimeout(500);
    const shareItem = page.locator('[role="menuitem"]').filter({ hasText: 'Share' }).first();
    if (await shareItem.isVisible()) {
      await shareItem.click();
      await page.waitForTimeout(1000);
      // Scroll the last member into view so the dialog shows the full list
      const membersLabel = page.getByText('Members', { exact: true }).first();
      const lastMember = page.getByText('sam@example.com');
      if (await membersLabel.isVisible()) {
        await lastMember.scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        const box = await membersLabel.boundingBox();
        if (box) {
          await prepareDialogScreenshot(page);
          await page.screenshot({
            path: img('share-dialog-members.png'),
            omitBackground: true,
            fullPage: true,
            clip: { x: Math.max(0, box.x - 30), y: Math.max(0, box.y - 10), width: 450, height: 420 },
          });
        }
      }
    }
  });

  test.skip('share dialog ai — AI Assistants section cropped', async () => {
    // The "AI Assistants" section was removed from the share dialog. Feature image
    // for AI assistants is now captured via the OAuth consent test above.
  });

  test('shared items list — a home\'s people and share links', async ({ page }) => {
    // Sharing is no longer a page: a home's links are on its page, under its
    // people. Asserted, not guarded: a crash into the error boundary leaves no
    // [role="dialog"], and an `if (isVisible())` here would skip the capture
    // and still report a pass.
    await openSettings(page, 'My Home');
    const dialog = page.locator('[role="dialog"]').first();
    await expect(dialog).toBeVisible();
    const links = dialog.locator('[data-settings-group="links"]');
    await expect(links).toBeVisible();
    await dialog.locator('[data-settings-group="people"]').first().evaluate(el => el.scrollIntoView({ block: 'start' }));
    await prepareDialogScreenshot(page);
    await dialog.screenshot({ path: img('shared-items-list.png'), omitBackground: true });
  });

  test('shared items apps — connected apps on Integrations', async ({ page }) => {
    await openSettings(page, 'Integrations', 'connected-apps');
    const dialog = page.locator('[role="dialog"]').first();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('[data-settings-group="connected-apps"]')).toBeVisible();
    await prepareDialogScreenshot(page);
    await dialog.screenshot({ path: img('shared-items-apps.png'), omitBackground: true });
  });

  // ── Smart Deals Screenshots ──────────────────────────────────────────────

  test('smart deal badge — deal badge on widget', async ({ page }) => {
    // Wait for deal badges to load (GraphQL GetActiveDeals must resolve after accessories)
    const dealBadge = page.locator('button[aria-label*="available"]').first();
    await dealBadge.waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(500);
    // Find the widget card that contains the first deal badge (its parent relative container)
    const widgetCard = dealBadge.locator('xpath=ancestor::div[contains(@class,"relative")][1]');
    const clip = await clipAroundElement(page, widgetCard, { padX: 5, padY: 5 });
    if (clip) {
      await page.screenshot({ path: img('smart-deal-badge.png'), clip });
    }
  });

  test('smart deal popover — deal popover with price history', async ({ page }) => {
    // Wait for deal badges to load
    const dealBadge = page.locator('button[aria-label*="available"]').first();
    await dealBadge.waitFor({ state: 'visible', timeout: 15000 });
    await dealBadge.click({ force: true });
    await page.waitForTimeout(1500);
    const popover = page.locator('[data-radix-popper-content-wrapper]').first();
    if (await popover.isVisible()) {
      await popover.screenshot({ path: img('smart-deal-popover.png') });
      fs.copyFileSync(img('smart-deal-popover.png'), featureImg('smart-deals.png'));
    }
  });
});

// ── History Explorer Screenshots ─────────────────────────────────────────────
// Runs entirely on ?mockHistory=1 (deterministic fake series) — no relay
// fixtures needed, and reruns produce identical charts.

test.describe('Home Analytics screenshots', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'screenshots', 'Desktop only');
    await page.addInitScript(() => localStorage.setItem('cookie-consent', 'granted'));
  });

  test('home analytics — a room, one panel per measure', async ({ page }) => {
    // The BIG mock: a room's own two or three sensors per measure is the
    // whole story of the redesign — the home level never charts at all.
    await page.goto('/analytics?room=Bedroom%202&mockHistory=big');
    await page.getByText('Temperature').first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(1500); // charts settle
    await page.screenshot({ path: img('analytics-category.png') });
    // The marketing feature image keeps its name — the pages reference it.
    fs.copyFileSync(img('analytics-category.png'), featureImg('history.png'));
  });

  test('home analytics — the home, a card per measure', async ({ page }) => {
    await page.goto('/analytics?mockHistory=big');
    await page.getByText('Temperature').first().waitFor({ timeout: 15000 });
    await page.waitForTimeout(2000); // the cards settle
    await page.screenshot({ path: img('analytics-overview.png') });
  });
});

// ── Automation Editor Screenshot ─────────────────────────────────────────────

test.describe('Automation editor screenshot', () => {
  test('automation template picker', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'screenshots', 'Desktop only');
    await setupMocks(page);
    await page.goto('/portal');
    await page.waitForTimeout(3000);
    // Expand automations section
    const header = page.locator('button:has-text("Automations")').first();
    await header.click();
    await page.waitForTimeout(1000);
    // Click the existing "Motion Light" HC automation card to open the editor
    const motionCard = page.locator('text=Motion Light').first();
    await motionCard.click({ timeout: 5000 });
    await page.waitForTimeout(1000);
    // Capture the editor dialog showing the flow
    const dialog = page.locator('[role="dialog"]').last();
    await dialog.screenshot({ path: featureImg('automations.png') });
  });
});

// ── Features Hero Screenshot ────────────────────────────────────────────────

test.describe('Virtual accessory screenshots', () => {
  test('home-level and in-room virtual accessories', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'screenshots', 'Desktop only');
    overrideSettings({
      sidebarCollapsed: false,
      groupByRoom: true,
      hideAccessoryCounts: false,
    });
    await setupMocks(page);
    await gotoMyHome(page);
    // Helper accessories arrive through accessories.list like everything else,
    // so there is no helper-specific container to wait for — wait for the tile.
    await page.waitForSelector('text=Home Mode', { timeout: 15000 });
    await page.screenshot({ path: img('virtual-accessories.png') });
  });
});

test.describe('Features hero screenshot', () => {
  test('dashboard with beach background', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'screenshots', 'Desktop only');
    overrideSettings({
      theme: 'dark',
      sidebarCollapsed: false,
      compactMode: false,
      layoutMode: 'masonry',
      groupByRoom: true,
      groupByType: false,
      iconStyle: 'colourful',
      fontSize: 'small',
      hideInfoDevices: false,
      hideAccessoryCounts: true,
    });
    overrideEntityLayouts({
      [`home:${HOME_ID}`]: { background: { type: 'preset', presetId: 'nature-beach', blur: 15, brightness: 30 } },
      [`home:${SHARED_HOME_ID}`]: { background: { type: 'preset', presetId: 'nature-beach', blur: 15, brightness: 30 } },
    });
    await setupMocks(page);
    await gotoMyHome(page);
    await page.screenshot({ path: featureImg('dashboard.png') });
  });

  test('mobile dashboard with beach background', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone-screenshots', 'iPhone only');
    overrideSettings({
      theme: 'dark',
      sidebarCollapsed: false,
      compactMode: true,
      layoutMode: 'masonry',
      groupByRoom: true,
      groupByType: false,
      iconStyle: 'colourful',
      fontSize: 'small',
      hideInfoDevices: false,
      hideAccessoryCounts: true,
    });
    overrideEntityLayouts({
      [`home:${HOME_ID}`]: { background: { type: 'preset', presetId: 'nature-beach', blur: 15, brightness: 30 } },
      [`home:${SHARED_HOME_ID}`]: { background: { type: 'preset', presetId: 'nature-beach', blur: 15, brightness: 30 } },
    });
    await setupMocks(page);
    await gotoMyHome(page);
    await page.screenshot({ path: featureImg('dashboard-mobile.png') });
  });
});

// ── Standalone Page Screenshots ──────────────────────────────────────────────

test.describe('Standalone page screenshots', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'screenshots', 'Desktop only');
    await setupMocks(page);
  });

  test('oauth consent — authorization page', async ({ page }) => {
    // The page expects a single `oauth_params` query param containing URL-encoded inner params
    const innerParams = new URLSearchParams({
      client_id: 'claude-client-id',
      redirect_uri: 'https://claude.ai/oauth/callback',
      code_challenge: 'mock-challenge',
      code_challenge_method: 'S256',
      scope: 'homekit',
      state: 'mock-state',
      resource: 'https://api.homecast.cloud',
      client_name: 'Claude',
    });
    // Need to be authenticated for this page (setupMocks already injects auth)
    await page.goto('/portal');
    await page.waitForTimeout(2000);
    await page.goto(`/oauth/consent?oauth_params=${encodeURIComponent(innerParams.toString())}`);
    await page.waitForTimeout(2000);
    await page.screenshot({ path: img('oauth-consent.png') });
    fs.copyFileSync(img('oauth-consent.png'), featureImg('ai-assistants.png'));
  });

  test('landing page — hero section', async ({ page }) => {
    // Clear auth so we see the landing page, not redirect to portal
    await page.addInitScript(() => {
      localStorage.removeItem('homecast-token');
      localStorage.removeItem('homecast-device-id');
    });
    await page.goto('/');
    await page.waitForTimeout(3000);
    await page.screenshot({ path: img('landing-hero.png') });
  });

});

// ── MQTT Screenshots ─────────────────────────────────────────────────────────

test.describe('MQTT screenshots', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'screenshots', 'Desktop only');
    await setupMocks(page);
  });

  test('mqtt browser — topic tree with live state', async ({ page }) => {
    // Answer the page's homes query with two MQTT-enabled homes the cloud is
    // serving, so each home's header reads Online. Also satisfy the
    // CreateMqttToken mutation so the browser thinks it has credentials.
    await page.route(/^https?:\/\/(api\.homecast\.cloud|localhost:\d+)\/?$/, async (route) => {
      const req = route.request();
      if (req.method() !== 'POST') return route.fallback();
      const body = req.postDataJSON() as { query?: string; operationName?: string };
      const opName = body.operationName ?? body.query?.match(/(?:query|mutation)\s+(\w+)/)?.[1];
      if (opName === 'GetMqttHomes') {
        const serving = { state: 'served', by: 'relay', kind: 'self_hosted', since: null, graceEndsAt: null, __typename: 'HomeServing' };
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: {
            me: { id: 'user-1', email: 'alex@example.com', name: 'Alex', accountType: 'standard', __typename: 'User' },
            cachedHomes: [
              { id: '11111111-1111-1111-1111-111111111111', hcId: null, name: 'My Home', role: 'owner', ownerEmail: null, mqttEnabled: true, serving, __typename: 'CachedHome' },
              { id: '22222222-2222-2222-2222-222222222222', hcId: null, name: 'Beach House', role: 'control', ownerEmail: 'sam@example.com', mqttEnabled: true, serving, __typename: 'CachedHome' },
            ],
          } }),
        });
      }
      if (opName === 'createMqttToken' || (body.query ?? '').includes('createMqttToken')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { createMqttToken: 'hc_mock_token_for_screenshot' } }),
        });
      }
      return route.fallback();
    });

    // Stub the mqtt.js library: load it from unpkg returns a script that
    // defines window.mqtt with a fake client. The fake client emits 'connect'
    // immediately and replays a curated set of mock topics on subscribe.
    await page.route(/^https?:\/\/unpkg\.com\/mqtt@.*$/, (route) => {
      route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: `
          (function() {
            var topics = [
              ['homecast/my-home-1111/status', 'online'],
              ['homecast/my-home-1111/living-room-a1b2/ceiling-light-c3d4', '{"brightness":80,"on":true}'],
              ['homecast/my-home-1111/living-room-a1b2/ceiling-light-c3d4/availability', 'online'],
              ['homecast/my-home-1111/living-room-a1b2/floor-lamp-e5f6', '{"brightness":45,"hue":28,"on":true,"saturation":85}'],
              ['homecast/my-home-1111/living-room-a1b2/floor-lamp-e5f6/availability', 'online'],
              ['homecast/my-home-1111/living-room-a1b2/thermostat-7890', '{"cool_target":24,"current_temp":20.5,"heat_target":20}'],
              ['homecast/my-home-1111/living-room-a1b2/thermostat-7890/availability', 'online'],
              ['homecast/my-home-1111/bedroom-aabb/bedside-lamp-ccdd', '{"brightness":40,"on":false}'],
              ['homecast/my-home-1111/bedroom-aabb/bedside-lamp-ccdd/availability', 'online'],
              ['homecast/my-home-1111/kitchen-eeff/under-cabinet-1122', '{"brightness":100,"on":true}'],
              ['homecast/my-home-1111/kitchen-eeff/under-cabinet-1122/availability', 'online'],
              ['homecast/my-home-1111/kitchen-eeff/all-kitchen-lights-3344/members', '["my-home-1111/kitchen-eeff/under-cabinet-1122"]'],
              ['homecast/my-home-1111/kitchen-eeff/all-kitchen-lights-3344', '{"on":true}'],
              ['homecast/my-home-1111/front-door-5566/door-lock-7788', '{"locked":true}'],
              ['homecast/my-home-1111/front-door-5566/door-lock-7788/availability', 'online'],
              ['homecast/my-home-1111/front-door-5566/doorbell-99aa', '{"motion":false}'],
              ['homecast/my-home-1111/front-door-5566/doorbell-99aa/availability', 'online'],
              ['homecast/beach-house-2222/status', 'online'],
              ['homecast/beach-house-2222/patio-bbcc/string-lights-ddee', '{"brightness":60,"on":true}'],
              ['homecast/beach-house-2222/patio-bbcc/string-lights-ddee/availability', 'online'],
            ];
            window.mqtt = {
              connect: function(_url, _opts) {
                var handlers = {};
                var client = {
                  on: function(ev, cb) { handlers[ev] = cb; return client; },
                  subscribe: function(_topic) {
                    setTimeout(function() {
                      topics.forEach(function(t) {
                        if (handlers.message) handlers.message(t[0], t[1]);
                      });
                    }, 80);
                  },
                  publish: function() {},
                  end: function() {},
                };
                setTimeout(function() { if (handlers.connect) handlers.connect(); }, 30);
                return client;
              }
            };
          })();
        `,
      });
    });

    await page.goto('/mqtt');
    // Wait for mqtt.js to load, connect, and topics to flush in
    await page.waitForTimeout(3500);
    // Expand "my-home-1111" so the room tree is visible. A home's header
    // folds from the button holding its name and slug.
    const myHomeRow = page.locator('button:has-text("my-home-1111")').first();
    if (await myHomeRow.isVisible()) {
      await myHomeRow.click({ force: true });
      await page.waitForTimeout(400);
    }
    // Expand a couple of rooms inside My Home
    for (const room of ['living-room-a1b2', 'kitchen-eeff', 'front-door-5566']) {
      const roomRow = page.locator(`button:has-text("${room}")`).first();
      if (await roomRow.isVisible()) {
        await roomRow.click({ force: true });
        await page.waitForTimeout(150);
      }
    }
    // Select a topic so the inspector shows its controls and payload rather
    // than the session.
    const lamp = page.locator('[data-mqtt-topic-name]', { hasText: 'floor-lamp-e5f6' });
    if (await lamp.isVisible()) await lamp.click();
    await page.waitForTimeout(500);
    // The page is one full-window frame now: topics, inspector, status bar.
    await page.screenshot({ path: img('mqtt-browser.png') });
  });

  test('mqtt setup — Home Detail with broker toggle', async ({ page }) => {
    overrideSettings({ ...BASE_SETTINGS, developerMode: true });
    // Stub the per-home MQTT queries with a sane default
    await page.route(/^https?:\/\/(api\.homecast\.cloud|localhost:8080)\/?$/, async (route) => {
      const req = route.request();
      if (req.method() !== 'POST') return route.fallback();
      const body = req.postDataJSON() as { query?: string; operationName?: string };
      const opName = body.operationName ?? body.query?.match(/(?:query|mutation)\s+(\w+)/)?.[1];
      if (opName === 'GetHomeMqttEnabled') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { homeMqttEnabled: true } }) });
      }
      if (opName === 'GetHomeMqttBrokers') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { homeMqttBrokers: [] } }) });
      }
      return route.fallback();
    });

    await gotoMyHome(page);
    await openSettings(page, 'All homes');
    // Click "My Home" in the Homes section to open its detail view
    const homeRow = page.locator('[role="dialog"] button').filter({ hasText: /My Home/ }).first();
    if (await homeRow.isVisible()) {
      await homeRow.click({ force: true });
      await page.waitForTimeout(800);
    }
    // Scroll the MQTT label into view so the toggle is visible in the screenshot
    const mqttLabel = page.locator('[role="dialog"]').getByText('MQTT', { exact: true }).first();
    if (await mqttLabel.isVisible()) {
      await mqttLabel.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
    }
    const dialog = page.locator('[role="dialog"]').first();
    await prepareDialogScreenshot(page);
    await dialog.screenshot({ path: img('mqtt-setup.png'), omitBackground: true });
  });
});

// ── Mac App Store Screenshots (2560×1600 at 2x) ─────────────────────────────

const BASE_SETTINGS = {
  theme: 'dark',
  sidebarCollapsed: false,
  compactMode: false,
  layoutMode: 'masonry',
  groupByRoom: true,
  groupByType: false,
  iconStyle: 'colourful',
  fontSize: 'small',
  hideInfoDevices: false,
  hideAccessoryCounts: true,
  developerMode: true,
  homeOrder: [HOME_ID, SHARED_HOME_ID],
};

/**
 * The iPhone and iPad sets run compact.
 *
 * A full-size widget is a whole row on a phone, so the 6.7" shots fitted four
 * accessories and read as a list of four things rather than a home. Compact
 * tiles put a room's worth on screen at once — which is what these frames need
 * to say at the thumbnail size the store renders them.
 */
const COMPACT_SETTINGS = { ...BASE_SETTINGS, compactMode: true };

test.describe('App Store screenshots', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'screenshots', 'Desktop only');
  });

  /**
   * A tighter viewport than the docs shots use, scaled up to the same
   * 2560×1600 the App Store wants.
   *
   * At 1280 wide the masonry lays out four narrow columns, so a room with five
   * devices produced one thin band of tiles across the top and two thirds of
   * the frame was empty wallpaper — and the store renders these at 800×400,
   * where that band is unreadable. Fewer, wider columns fill the frame, make
   * every label legible at thumbnail size, and give the thermostat's dial room
   * beside its name instead of squeezing it.
   *
   * Keep the product 2560×1600: the store rejects anything else for Mac.
   */
  test.use({ viewport: { width: 1000, height: 625 }, deviceScaleFactor: 2.56 });

  // 1 — Home overview with ocean gradient
  test('appstore 01 — My Home overview', async ({ page }) => {
    overrideSettings(BASE_SETTINGS);
    overrideEntityLayouts({
      [`home:${HOME_ID}`]: { background: { type: 'preset', presetId: 'gradient-ocean', blur: 20, brightness: 35 } },
    });
    await setupMocks(page);
    await gotoMyHome(page);
    await page.screenshot({ path: appStoreImg('01-home-overview.png') });
  });

  // 2 — Living Room with forest background
  test('appstore 02 — Living Room', async ({ page }) => {
    overrideSettings(BASE_SETTINGS);
    overrideEntityLayouts({
      [`room:${ROOMS.livingRoom}`]: { background: { type: 'preset', presetId: 'nature-forest', blur: 15, brightness: 30 } },
    });
    await setupMocks(page);
    await gotoMyHome(page, 'Living Room');
    await page.screenshot({ path: appStoreImg('02-living-room.png') });
  });

  // 3 — Bedroom with aurora gradient
  test('appstore 03 — Bedroom', async ({ page }) => {
    overrideSettings(BASE_SETTINGS);
    overrideEntityLayouts({
      [`room:${ROOMS.bedroom}`]: { background: { type: 'preset', presetId: 'gradient-aurora', blur: 20, brightness: 35 } },
    });
    await setupMocks(page);
    await gotoMyHome(page, 'Bedroom');
    await page.screenshot({ path: appStoreImg('03-bedroom.png') });
  });

  // 4 — Compact mode with mountains
  test('appstore 04 — Compact mode', async ({ page }) => {
    overrideSettings({ ...BASE_SETTINGS, compactMode: true });
    overrideEntityLayouts({
      [`home:${HOME_ID}`]: { background: { type: 'preset', presetId: 'nature-mountains', blur: 15, brightness: 30 } },
    });
    await setupMocks(page);
    await gotoMyHome(page);
    await page.screenshot({ path: appStoreImg('04-compact-mode.png') });
  });

  // 5 — Beach House with beach background
  test('appstore 05 — Beach House', async ({ page }) => {
    overrideSettings(BASE_SETTINGS);
    overrideEntityLayouts({
      [`home:${SHARED_HOME_ID}`]: { background: { type: 'preset', presetId: 'nature-beach', blur: 15, brightness: 30 } },
    });
    await setupMocks(page);
    await page.goto(`/portal?home=${SHARED_HOME_ID}`);
    await page.waitForTimeout(3000);
    await page.screenshot({ path: appStoreImg('05-beach-house.png') });
  });

  /**
   * The dialog shots keep the roomier viewport.
   *
   * The zoom above exists to close up dead space around a handful of tiles;
   * a settings dialog has the opposite problem. It is taller than a 625px
   * viewport, so the same zoom slices the bottom row off mid-token — and a
   * screenshot that looks cropped by accident is worse than one with margin
   * around it.
   */
  test.describe('dialogs', () => {
    test.use({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });

  // 6 — Settings dialog (Appearance — community builds have no Plan content)
  test('appstore 06 — Settings', async ({ page }) => {
    overrideSettings(BASE_SETTINGS);
    overrideEntityLayouts({
      [`home:${HOME_ID}`]: { background: { type: 'preset', presetId: 'gradient-ocean', blur: 20, brightness: 35 } },
    });
    await setupMocks(page);
    await gotoMyHome(page);
    await openSettings(page, 'Appearance');
    await page.screenshot({ path: appStoreImg('06-settings.png') });
  });

  // 7 — API access tokens
  test('appstore 07 — API access', async ({ page }) => {
    overrideSettings(BASE_SETTINGS);
    overrideEntityLayouts({
      [`home:${HOME_ID}`]: { background: { type: 'preset', presetId: 'gradient-ocean', blur: 20, brightness: 35 } },
    });
    await setupMocks(page);
    await gotoMyHome(page);
    await openSettings(page, 'Integrations', 'endpoints');
    // The endpoints are built from config.apiUrl, which on the dev server is
    // localhost:8080. Show what a signed-in user actually sees.
    await page.evaluate(() => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n.nodeValue?.includes('http://localhost:8080')) n.nodeValue = n.nodeValue.replaceAll('http://localhost:8080', 'https://api.homecast.cloud');
      }
    });
    await page.screenshot({ path: appStoreImg('07-api-access.png') });
  });

  // 8 — Webhooks
  test('appstore 08 — Webhooks', async ({ page }) => {
    overrideSettings(BASE_SETTINGS);
    overrideEntityLayouts({
      [`home:${HOME_ID}`]: { background: { type: 'preset', presetId: 'gradient-ocean', blur: 20, brightness: 35 } },
    });
    await setupMocks(page);
    await gotoMyHome(page);
    await openSettings(page, 'Integrations', 'webhooks');
    await page.screenshot({ path: appStoreImg('08-webhooks.png') });
  });

  // 9 — Share home dialog
  test('appstore 09 — Sharing', async ({ page }) => {
    overrideSettings(BASE_SETTINGS);
    overrideEntityLayouts({
      [`home:${HOME_ID}`]: { background: { type: 'preset', presetId: 'gradient-ocean', blur: 20, brightness: 35 } },
    });
    await setupMocks(page);
    await gotoMyHome(page);
    await page.locator('[data-tour=\"header-menu\"]').filter({ visible: true }).first().click({ force: true });
    await page.waitForTimeout(500);
    const shareItem = page.locator('[role="menuitem"]').filter({ hasText: 'Share' }).first();
    if (await shareItem.isVisible()) {
      await shareItem.click();
      await page.waitForTimeout(1000);
    }
    await page.screenshot({ path: appStoreImg('09-sharing.png') });
  });

  // 10 — OAuth consent page
  test('appstore 10 — OAuth consent', async ({ page }) => {
    await setupMocks(page);
    const innerParams = new URLSearchParams({
      client_id: 'claude-client-id',
      redirect_uri: 'https://claude.ai/oauth/callback',
      code_challenge: 'mock-challenge',
      code_challenge_method: 'S256',
      scope: 'homekit',
      state: 'mock-state',
      resource: 'https://api.homecast.cloud',
      client_name: 'Claude',
    });
    await page.goto('/portal');
    await page.waitForTimeout(2000);
    await page.goto(`/oauth/consent?oauth_params=${encodeURIComponent(innerParams.toString())}`);
    await page.waitForTimeout(2000);
    await page.screenshot({ path: appStoreImg('10-oauth-consent.png') });
  });
  }); // dialogs
});

// ── iPhone App Store Screenshots (1284×2778 at 3x) ──────────────────────────

/**
 * Open the header's ⋮ menu on the phone set.
 *
 * `click({ force: true })` stopped opening it: this project runs with
 * `hasTouch`, and a forced click skips the actionability wait, so the press
 * lands before Radix's trigger will act on it — the menu never opens. Nothing
 * asserted that it had, so `03-menu.png` quietly became a shot of the dashboard
 * with no menu in it while the test still passed.
 *
 * `tap()` is what a touch project should have been sending anyway.
 */
async function openHeaderMenu(page: Page) {
  await page.locator('[data-tour="header-menu"]').first().tap();
}

test.describe('iPhone App Store screenshots', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone-screenshots', 'iPhone only');
  });

  // 1 — Home overview with ocean gradient
  test('iphone 01 — My Home overview', async ({ page }) => {
    overrideSettings(COMPACT_SETTINGS);
    overrideEntityLayouts({
      [`home:${HOME_ID}`]: { background: { type: 'preset', presetId: 'gradient-ocean', blur: 20, brightness: 35 } },
    });
    await setupMocks(page);
    await gotoMyHome(page);
    await page.screenshot({ path: iphoneImg('01-home-overview.png') });
  });

  // 2 — Beach House (second home) with beach background
  //
  // This was the Living Room. Compact tiles are half-width, so a four-device
  // room filled a third of a 2778px-tall frame and left the rest as blurred
  // wallpaper. A whole home fills it — and shows a second, shared home.
  test('iphone 02 — Beach House', async ({ page }) => {
    overrideSettings(COMPACT_SETTINGS);
    overrideEntityLayouts({
      [`home:${SHARED_HOME_ID}`]: { background: { type: 'preset', presetId: 'nature-beach', blur: 15, brightness: 30 } },
    });
    await setupMocks(page);
    await page.goto(`/portal?home=${SHARED_HOME_ID}`);
    await page.waitForTimeout(3000);
    await page.screenshot({ path: iphoneImg('02-beach-house.png') });
  });

  // 3 — Right menu open with aurora gradient
  test('iphone 03 — Right menu', async ({ page }) => {
    overrideSettings(COMPACT_SETTINGS);
    overrideEntityLayouts({
      [`home:${HOME_ID}`]: { background: { type: 'preset', presetId: 'gradient-aurora', blur: 20, brightness: 35 } },
    });
    await setupMocks(page);
    await gotoMyHome(page);
    await openHeaderMenu(page);
    await page.waitForTimeout(500);
    await page.screenshot({ path: iphoneImg('03-menu.png') });
  });

  // 4 — Share dialog open via MoreVertical menu
  test('iphone 04 — Share dialog', async ({ page }) => {
    overrideSettings(COMPACT_SETTINGS);
    overrideEntityLayouts({
      [`home:${HOME_ID}`]: { background: { type: 'preset', presetId: 'gradient-ocean', blur: 20, brightness: 35 } },
    });
    await setupMocks(page);
    await gotoMyHome(page);
    // Open header menu → Share
    await openHeaderMenu(page);
    await page.waitForTimeout(300);
    await page.getByRole('menuitem', { name: 'Share', exact: true }).click();
    await page.waitForTimeout(1000);
    await page.screenshot({ path: iphoneImg('04-sharing.png') });
  });

  // 5 — The home menu: homes, then rooms and groups, from the heading.
  // This was the ☰ sidebar; a phone has no burger now — the home name is
  // the menu.
  test('iphone 05 — Home menu', async ({ page }) => {
    overrideSettings(COMPACT_SETTINGS);
    overrideEntityLayouts({
      [`home:${HOME_ID}`]: { background: { type: 'preset', presetId: 'gradient-ocean', blur: 20, brightness: 35 } },
    });
    await setupMocks(page);
    await gotoMyHome(page);
    const titleMenu = page.locator('h2 button').first();
    await titleMenu.dispatchEvent('pointerdown', { button: 0, pointerType: 'mouse', isPrimary: true, bubbles: true });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: iphoneImg('05-sidebar.png') });
  });
});

// ── iPad App Store Screenshots (2048×2732 at 2x) ────────────────────────────

test.describe('iPad App Store screenshots', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== 'ipad-screenshots', 'iPad only');
  });

  // 1 — Home overview with ocean gradient
  test('ipad 01 — My Home overview', async ({ page }) => {
    overrideSettings(COMPACT_SETTINGS);
    overrideEntityLayouts({
      [`home:${HOME_ID}`]: { background: { type: 'preset', presetId: 'gradient-ocean', blur: 20, brightness: 35 } },
    });
    await setupMocks(page);
    await gotoMyHome(page);
    await page.screenshot({ path: ipadImg('01-home-overview.png') });
  });

  // 2 — Automations open over the home, forest background
  //
  // Was the Living Room. A four-device room is one row of compact tiles on a
  // 2732px-tall frame, which left it almost empty — and so does the Beach
  // House, the only other home in the fixtures. The automations row keeps the
  // whole home on screen and adds the one thing shot 1 doesn't show.
  test('ipad 02 — Automations', async ({ page }) => {
    overrideSettings(COMPACT_SETTINGS);
    overrideEntityLayouts({
      [`home:${HOME_ID}`]: { background: { type: 'preset', presetId: 'nature-forest', blur: 15, brightness: 30 } },
    });
    await setupMocks(page);
    await gotoMyHome(page);
    await page.getByRole('button', { name: /^Automations/ }).first().click();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: ipadImg('02-automations.png') });
  });

  // 3 — Right menu open with aurora gradient
  test('ipad 03 — Right menu', async ({ page }) => {
    overrideSettings(COMPACT_SETTINGS);
    overrideEntityLayouts({
      [`home:${HOME_ID}`]: { background: { type: 'preset', presetId: 'gradient-aurora', blur: 20, brightness: 35 } },
    });
    await setupMocks(page);
    await gotoMyHome(page);
    await page.locator('[data-tour="header-menu"]').first().click({ force: true });
    await page.waitForTimeout(500);
    await page.screenshot({ path: ipadImg('03-menu.png') });
  });

  // 4 — Share dialog open over dashboard
  test('ipad 04 — Share dialog', async ({ page }) => {
    overrideSettings(COMPACT_SETTINGS);
    overrideEntityLayouts({
      [`home:${HOME_ID}`]: { background: { type: 'preset', presetId: 'gradient-ocean', blur: 20, brightness: 35 } },
    });
    await setupMocks(page);
    await gotoMyHome(page);
    await page.locator('[data-tour="header-menu"]').first().click({ force: true });
    await page.waitForTimeout(300);
    await page.getByRole('menuitem', { name: 'Share', exact: true }).click();
    await page.waitForTimeout(1000);
    await page.screenshot({ path: ipadImg('04-sharing.png') });
  });

  // 5 — A compact tile expanded, over the compact grid, with mountains
  //
  // Compact tiles hide the sliders behind a tap, so one frame shows the tap:
  // the whole home stays on screen and the tapped accessory floats above it
  // with its full controls.
  test('ipad 05 — Expanded widget', async ({ page }) => {
    overrideSettings(COMPACT_SETTINGS);
    overrideEntityLayouts({
      [`home:${HOME_ID}`]: { background: { type: 'preset', presetId: 'nature-mountains', blur: 15, brightness: 30 } },
    });
    await setupMocks(page);
    await gotoMyHome(page);
    await page.locator('[data-expandable-widget]').filter({ hasText: 'Ceiling Light' }).first().click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: ipadImg('05-expanded-widget.png') });
  });
});
