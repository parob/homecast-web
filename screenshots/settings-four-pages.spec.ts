/**
 * Settings is the homes, then four pages: Appearance, Notifications, Account
 * and Advanced — and a home's Connection says what it goes through, in plain
 * words.
 *
 *  - A home's Connection: "Connected through · Your Mac · Online", and "Can add
 *    and edit accessories · No", with the way to allow it beside the No. No
 *    "relay", no "Relay operator", no "Serving device".
 *  - Account: the profile and the ways out (the plan is a row on it when the
 *    cloud package is built in; this harness has none).
 *  - Advanced: Integrations as a page that opens from it, then Developer Mode,
 *    help and the version — what App and Integrations were.
 *
 *   npx playwright test settings-four-pages.spec.ts
 *
 * Captures land in the gitignored `output/settings-four-pages/`.
 */
import { test, expect, type Page } from '@playwright/test';
import {
  setupMocks, overrideSettings, overrideEntityLayouts, overrideHomeFields, waitForDashboard,
} from './mocks';
import { HOME_ID } from './fixtures';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, 'output', 'settings-four-pages');

const labelFor = (projectName: string) => (projectName === 'iphone-screenshots' ? 'phone' : 'desktop');

async function openSettings(page: Page) {
  overrideSettings({ theme: 'dark', homeOrder: [HOME_ID], lastView: { type: 'home', homeId: HOME_ID } });
  overrideEntityLayouts({});
  // What the fixtures leave out: who serves the home, and whether it may edit.
  overrideHomeFields({
    [HOME_ID]: {
      serving: { state: 'served', by: 'mac_relay-1', kind: 'self_hosted', since: null, graceEndsAt: null },
      relayConnected: true,
      relayState: 'connected',
      relayId: 'mac_relay-1',
      isAdmin: false,
      accessoryCount: 14,
      roomCount: 5,
    },
  });
  await setupMocks(page);
  await page.goto(`/portal?home=${HOME_ID}`);
  await waitForDashboard(page);
  await page.waitForTimeout(800);
  await page.locator('[data-tour="header-menu"]').first().click({ force: true });
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  const dialog = page.locator('[role="dialog"]').first();
  await expect(dialog).toBeVisible();
  return dialog;
}

/** A page by its name: the rail on a desktop, the index on a phone. */
async function go(page: Page, mobile: boolean, name: string) {
  const dialog = page.locator('[role="dialog"]').first();
  const row = mobile
    ? dialog.getByTestId('settings-index').getByRole('button', { name: new RegExp(`^${name}`) }).first()
    : dialog.locator('nav button', { hasText: name }).first();
  await row.click();
}

test.describe('Settings: the homes, then four pages', () => {
  test.afterEach(() => { overrideHomeFields(null); });

  test("a home's Connection says what it goes through, in plain words", async ({ page }, testInfo) => {
    const label = labelFor(testInfo.project.name);
    fs.mkdirSync(OUT, { recursive: true });
    const dialog = await openSettings(page);
    await go(page, label === 'phone', 'My Home');

    const connection = dialog.locator('[data-settings-group="connection"]');
    await expect(connection).toBeVisible();
    await expect(connection.getByText('Connected through', { exact: true })).toBeVisible();
    await expect(connection.getByTestId('home-connected-through')).toHaveText('Your Mac');
    await expect(connection.getByTestId('home-connection-status')).toHaveText('Online');
    await expect(connection.getByText('Can add and edit accessories', { exact: true })).toBeVisible();
    await expect(connection.getByTestId('home-can-edit')).toHaveText('No');
    // The words for the mechanism are Advanced's, not a home's.
    await expect(connection.getByText(/relay|Serving device/i)).toHaveCount(0);

    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-1-home-connection.png`) });

    // "No" has its fix beside it.
    await connection.getByRole('button', { name: 'Allow editing' }).click();
    await expect(page.getByRole('dialog', { name: 'Allow editing' })).toBeVisible();
  });

  test("a home's share links are under its people, and each opens its own page", async ({ page }, testInfo) => {
    const label = labelFor(testInfo.project.name);
    const mobile = label === 'phone';
    fs.mkdirSync(OUT, { recursive: true });
    const dialog = await openSettings(page);
    await go(page, mobile, 'My Home');

    // People, then the links into the home — what the Sharing page listed for it.
    const links = dialog.locator('[data-settings-group="links"]');
    await expect(links.getByTestId('share-link-row').first()).toBeVisible();
    const ids = await dialog.locator('[data-settings-group]').evaluateAll(els => els.map(el => el.getAttribute('data-settings-group')));
    expect(ids.indexOf('links')).toBe(ids.indexOf('people') + 1);
    await links.evaluate(el => el.scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-5-home-links.png`) });

    await links.getByTestId('share-link-row').first().click();
    await expect(dialog.getByTestId('share-editor')).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-6-link-page.png`) });

    // Back is to the home, one step — the phone's bar or the desktop's breadcrumb.
    if (mobile) await dialog.getByRole('button', { name: 'My Home' }).first().click();
    else await dialog.getByTestId('settings-page-header').getByRole('button', { name: 'My Home' }).click();
    await expect(dialog.locator('[data-settings-group="connection"]')).toBeVisible();
  });

  test('Account is the profile and the ways out', async ({ page }, testInfo) => {
    const label = labelFor(testInfo.project.name);
    fs.mkdirSync(OUT, { recursive: true });
    const dialog = await openSettings(page);
    if (label === 'phone') await dialog.getByTestId('settings-profile-card').click();
    else await go(page, false, 'Account');

    const account = dialog.getByTestId('account-settings');
    await expect(account).toBeVisible();
    await expect(account.locator('[data-settings-group="profile"]')).toBeVisible();
    await expect(account.getByRole('button', { name: 'Sign Out', exact: true })).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-2-account.png`) });
  });

  test('Advanced opens Integrations, and holds Developer Mode, help and the version', async ({ page }, testInfo) => {
    const label = labelFor(testInfo.project.name);
    fs.mkdirSync(OUT, { recursive: true });
    const dialog = await openSettings(page);
    await go(page, label === 'phone', 'Advanced');

    const advanced = dialog.getByTestId('advanced-settings');
    await expect(advanced).toBeVisible();
    await expect(advanced.getByTestId('advanced-page-integrations')).toBeVisible();
    await expect(advanced.getByRole('switch', { name: 'Developer Mode' })).toBeVisible();
    await expect(advanced.getByRole('button', { name: 'Replay' })).toBeVisible();
    await expect(advanced.locator('[data-settings-group="about"]')).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-3-advanced.png`) });

    // Integrations is a page of its own; back goes to Advanced.
    await advanced.getByTestId('advanced-page-integrations').click();
    await expect(dialog.locator('[data-settings-group="connected-apps"]')).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-4-integrations.png`) });
    if (label === 'phone') {
      await dialog.getByRole('button', { name: 'Advanced' }).first().click();
    } else {
      await dialog.getByTestId('settings-page-header').getByRole('button', { name: 'Advanced' }).click();
    }
    await expect(dialog.getByTestId('advanced-settings')).toBeVisible();
  });

  test('the index lists the homes, then the four pages', async ({ page }, testInfo) => {
    const label = labelFor(testInfo.project.name);
    test.skip(label !== 'phone', 'the index is the phone layout');
    fs.mkdirSync(OUT, { recursive: true });
    const dialog = await openSettings(page);
    const index = dialog.getByTestId('settings-index');
    await expect(index.getByText('You', { exact: true })).toHaveCount(0);
    for (const name of ['Appearance', 'Notifications', 'Account', 'Advanced']) {
      await expect(index.getByRole('button', { name: new RegExp(`^${name}`) })).toBeVisible();
    }
    await expect(index.getByRole('button', { name: /^Sharing/ })).toHaveCount(0);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, 'phone-0-index.png') });
  });
});
