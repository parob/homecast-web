/**
 * Settings is the homes, then every other page by name — and a home is a few
 * pages of its own, not one long one.
 *
 *  - A desktop lists the open home's pages under its name in the menu. A phone
 *    has no side menu, so a home opens on a menu of the same pages, each row
 *    saying how things stand.
 *  - A home's Overview: "Connected through · Your Mac · Online", and "Can add
 *    and edit accessories · No", with the way to allow it beside the No. No
 *    "relay", no "Relay operator", no "Serving device".
 *  - A home's Sharing: its people, then the links into it; a link opens its
 *    own page and steps back to Sharing.
 *  - Account: who you are, your password, and the ways out.
 *  - Nothing opens from inside another page: Connected apps is in the menu,
 *    and Help & About holds the tutorial, the version and Developer Mode.
 *
 *   npx playwright test settings-menu.spec.ts
 *
 * Captures land in the gitignored `output/settings-menu/`.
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
const OUT = path.resolve(HERE, 'output', 'settings-menu');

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

/** A page by its name: the menu on a desktop, the index on a phone. */
async function go(page: Page, mobile: boolean, name: string) {
  const dialog = page.locator('[role="dialog"]').first();
  // On a phone Account is the card at the head of the index, not a row of it.
  if (mobile && name === 'Account') {
    await dialog.getByTestId('settings-index-account').click();
    return;
  }
  const row = mobile
    ? dialog.getByTestId('settings-index').getByRole('button', { name: new RegExp(`^${name}`) }).first()
    // Last of its name: the open home's own pages are listed first, and one
    // of them is called Notifications too.
    : dialog.getByTestId('settings-rail').getByRole('button', { name: new RegExp(`^${name}`) }).last();
  await row.click();
}

/**
 * One of a home's pages: the row under the home's name on a desktop; on a
 * phone, the home from the index and then the row of its menu.
 */
async function goHomePage(page: Page, mobile: boolean, home: string, homePage: string) {
  const dialog = page.locator('[role="dialog"]').first();
  if (mobile) {
    if (await dialog.getByTestId('settings-index').count()) await go(page, true, home);
    if (homePage !== 'overview') await dialog.getByTestId(`home-menu-${homePage}`).click();
  } else {
    // Settings opens on the first home, with its pages already under it.
    if (homePage !== 'overview') await dialog.getByTestId(`settings-home-page-${homePage}`).click();
  }
  await expect(dialog.getByTestId('home-settings')).toHaveAttribute('data-home-page', homePage);
}

test.describe('Settings: the homes, then every page by name', () => {
  test.afterEach(() => { overrideHomeFields(null); });

  test("a home's pages are listed under its name, or as its menu on a phone", async ({ page }, testInfo) => {
    const label = labelFor(testInfo.project.name);
    const mobile = label === 'phone';
    fs.mkdirSync(OUT, { recursive: true });
    const dialog = await openSettings(page);

    if (mobile) {
      await go(page, true, 'My Home');
      // The home's menu: the overview and a row per additional page.
      const menu = dialog.getByTestId('home-menu');
      // (MQTT because this harness has Developer Mode on.)
      await expect(menu.getByRole('button')).toHaveText([/^Sharing/, /^Analytics/, /^Cameras/, /^Notifications/, /^MQTT/]);
      await expect(dialog.getByTestId('home-menu-verdict')).toContainText('14 accessories');
      await expect(dialog.locator('[data-settings-group="connection"]')).toBeVisible();
      // A row says how things stand, so most visits end here.
      await expect(dialog.getByTestId('home-connection-status')).toContainText('Online');
      await expect(dialog.getByTestId('home-menu-sharing-value')).not.toBeEmpty();
    } else {
      const pages = dialog.getByTestId('settings-home-pages');
      // (MQTT because this harness has Developer Mode on.)
      await expect(pages.getByRole('button')).toHaveText(['Sharing', 'Analytics', 'Cameras', 'Notifications', 'MQTT']);
      const home = dialog.getByTestId('settings-home-row').first();
      await expect(home).toHaveAttribute('aria-current', 'page');
      await expect(dialog.getByTestId('settings-home-page-overview')).toHaveCount(0);
      await home.click();
      await expect(pages).toHaveCount(0);
      await home.click();
      await expect(pages).toBeVisible();
      await expect(dialog.getByTestId('home-settings')).toHaveAttribute('data-home-page', 'overview');
    }
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-0-home-menu.png`) });

    // A page holds its own thing and nothing else's.
    await goHomePage(page, mobile, 'My Home', 'analytics');
    await expect(dialog.locator('[data-home-section="analytics"]')).toBeVisible();
    await expect(dialog.locator('[data-settings-group="connection"]')).toHaveCount(0);
    await expect(dialog.locator('[data-home-section="cameras"]')).toHaveCount(0);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-1-home-analytics.png`) });

    // And the way back is the home: the phone's bar, the desktop's breadcrumb.
    if (mobile) {
      await dialog.getByRole('button', { name: 'My Home' }).first().click();
      await expect(dialog.getByTestId('home-menu')).toBeVisible();
    } else {
      await dialog.getByTestId('settings-page-header').getByRole('button', { name: 'My Home' }).click();
      await expect(dialog.getByTestId('home-settings')).toHaveAttribute('data-home-page', 'overview');
    }
  });

  test("a home's Overview says what it goes through, in plain words", async ({ page }, testInfo) => {
    const label = labelFor(testInfo.project.name);
    fs.mkdirSync(OUT, { recursive: true });
    const dialog = await openSettings(page);
    await goHomePage(page, label === 'phone', 'My Home', 'overview');

    const connection = dialog.locator('[data-settings-group="connection"]');
    await expect(connection).toBeVisible();
    await expect(connection.getByText('Connected through', { exact: true })).toBeVisible();
    await expect(connection.getByTestId('home-connected-through')).toHaveText('Your Mac');
    await expect(connection.getByTestId('home-connection-status')).toHaveText('Online');
    await expect(connection.getByText('Can add and edit accessories', { exact: true })).toBeVisible();
    await expect(connection.getByTestId('home-can-edit')).toHaveText('No');
    // The words for the mechanism are the relay page's, not a home's.
    await expect(connection.getByText(/relay|Serving device/i)).toHaveCount(0);

    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-2-home-overview.png`) });

    // "No" has its fix beside it.
    await connection.getByRole('button', { name: 'Allow editing' }).click();
    await expect(page.getByRole('dialog', { name: 'Allow editing' })).toBeVisible();
  });

  test("a home's Sharing is its people, then its links, and each link opens its own page", async ({ page }, testInfo) => {
    const label = labelFor(testInfo.project.name);
    const mobile = label === 'phone';
    fs.mkdirSync(OUT, { recursive: true });
    const dialog = await openSettings(page);
    await goHomePage(page, mobile, 'My Home', 'sharing');

    const links = dialog.locator('[data-settings-group="links"]');
    await expect(links.getByTestId('share-link-row').first()).toBeVisible();
    const ids = await dialog.locator('[data-settings-group]').evaluateAll(els => els.map(el => el.getAttribute('data-settings-group')));
    expect(ids).toEqual(['people', 'links']);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-3-home-sharing.png`) });

    await links.getByTestId('share-link-row').first().click();
    await expect(dialog.getByTestId('share-editor')).toBeVisible();
    // On a desktop Sharing stays lit: the link was opened from it.
    if (!mobile) await expect(dialog.getByTestId('settings-home-page-sharing')).toHaveAttribute('aria-current', 'page');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-4-link-page.png`) });

    // Back is to Sharing, one step — the phone's bar or the desktop's breadcrumb.
    if (mobile) await dialog.getByRole('button', { name: 'Sharing' }).first().click();
    else await dialog.getByTestId('settings-page-header').getByRole('button', { name: 'Sharing' }).click();
    await expect(dialog.getByTestId('home-settings')).toHaveAttribute('data-home-page', 'sharing');
    await expect(links).toBeVisible();
  });

  test('Account is who you are, your password, and the ways out', async ({ page }, testInfo) => {
    const label = labelFor(testInfo.project.name);
    fs.mkdirSync(OUT, { recursive: true });
    const dialog = await openSettings(page);
    await go(page, label === 'phone', 'Account');

    const account = dialog.getByTestId('account-settings');
    await expect(account).toBeVisible();
    await expect(account.getByTestId('account-identity')).toContainText('alex@example.com');
    await expect(account.getByText('Password', { exact: true })).toBeVisible();
    if (label === 'phone') {
      // Who you are heads the page; the name and password are rows beneath.
      await expect(account.getByTestId('account-name-row')).toBeVisible();
      await expect(account.getByTestId('account-sign-out')).toHaveText('Sign out');
    }
    // Plan is its own page, not a row here.
    await expect(account.getByTestId('account-plan-row')).toHaveCount(0);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-5-account.png`) });

    // Signing out asks first.
    await account.getByTestId('account-sign-out').click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText('Sign out?');
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();
  });

  test('Appearance is plainly named rows', async ({ page }, testInfo) => {
    const label = labelFor(testInfo.project.name);
    fs.mkdirSync(OUT, { recursive: true });
    const dialog = await openSettings(page);
    await go(page, label === 'phone', 'Appearance');
    const appearance = dialog.getByTestId('appearance-settings');
    await expect(appearance.getByRole('radiogroup', { name: 'Text size' })).toBeVisible();
    await expect(appearance.getByRole('switch', { name: 'Compact tiles' })).toBeVisible();
    await expect(appearance.getByRole('switch', { name: 'Room pictures' })).toBeVisible();
    await expect(appearance.getByRole('switch', { name: 'Group by room' })).toBeVisible();
    await expect(appearance.getByText('Automatic backgrounds')).toHaveCount(0);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-6-appearance.png`) });
  });

  test('Connected apps is in the menu, and Help & About holds help, the version and Developer Mode', async ({ page }, testInfo) => {
    const label = labelFor(testInfo.project.name);
    const mobile = label === 'phone';
    fs.mkdirSync(OUT, { recursive: true });
    const dialog = await openSettings(page);

    // A page of its own, one step from the menu: nothing to step back through.
    await go(page, mobile, 'Connected apps');
    await expect(dialog.locator('[data-settings-group="connected-apps"]')).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-7-connected-apps.png`) });

    // An app is the app, what it may reach in two words and when it was used;
    // its own page says the rest, and steps back to the list.
    const app = dialog.getByTestId('connected-app').first();
    await expect(app.getByTestId('connected-app-summary')).toContainText(/homes|access|only/i);
    await app.click();
    const appPage = dialog.getByTestId('connected-app-page');
    await expect(appPage.getByTestId('app-can-see')).toBeVisible();
    await expect(appPage.getByTestId('app-home').first().getByRole('radio', { name: 'Control' })).toBeVisible();
    await expect(dialog.locator('[data-settings-group="endpoints"]')).toHaveCount(0);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-14-connected-app.png`) });
    await dialog.getByRole('button', { name: 'Connected apps' }).first().click();
    await expect(dialog.locator('[data-settings-group="connected-apps"]')).toBeVisible();

    if (mobile) await dialog.getByRole('button', { name: 'Settings' }).first().click();

    await go(page, mobile, 'Help & About');
    const help = dialog.getByTestId('help-settings');
    await expect(help).toBeVisible();
    await expect(help.getByRole('button', { name: 'Replay' })).toBeVisible();
    await expect(help.locator('[data-settings-group="about"]')).toBeVisible();
    await expect(help.getByRole('switch', { name: 'Developer Mode' })).toBeVisible();
    // Help first; the developer switch is the last thing most people need.
    const ids = await help.locator('[data-settings-group]').evaluateAll(els => els.map(el => el.getAttribute('data-settings-group')));
    expect(ids).toEqual(['help', 'about', 'developer']);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-8-help.png`) });
  });

  test('the menu lists the homes, then every page, with no Advanced and nothing inside anything', async ({ page }, testInfo) => {
    const label = labelFor(testInfo.project.name);
    const mobile = label === 'phone';
    fs.mkdirSync(OUT, { recursive: true });
    const dialog = await openSettings(page);
    const menu = mobile ? dialog.getByTestId('settings-index') : dialog.getByTestId('settings-rail');
    await expect(menu.getByText('You', { exact: true })).toHaveCount(0);
    // This harness has no cloud package, so no Plan or Agent.
    // Last of its name: on a desktop the open home has a Notifications page
    // of its own, listed above under the home.
    // A phone heads its index with who is signed in, which stands for Account.
    const pages = ['Appearance', 'Notifications', ...(mobile ? [] : ['Account']), 'Connected apps', 'Help & About'];
    for (const name of pages) {
      await expect(menu.getByRole('button', { name: new RegExp(`^${name}`) }).last()).toBeVisible();
    }
    if (mobile) {
      await expect(menu.getByTestId('settings-index-account')).toContainText('alex@example.com');
      await expect(menu.getByRole('button', { name: /^Account/ })).toHaveCount(0);
    }
    await expect(menu.getByRole('button', { name: /^Advanced/ })).toHaveCount(0);
    await expect(menu.getByRole('button', { name: /^Add a home/ })).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-9-menu.png`) });

    // Add a home is a pop-up over whatever is showing, not a page to go to.
    await menu.getByRole('button', { name: /^Add a home/ }).click();
    await expect(page.getByTestId('add-home-chooser')).toBeVisible();
    await expect(dialog.getByTestId('homes-settings')).toHaveCount(0);
    if (mobile) await expect(dialog.getByTestId('settings-index')).toBeVisible();
    else await expect(dialog.getByTestId('home-settings')).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-13-add-home.png`) });
  });

  test('on a phone it is drawn as iOS draws its own Settings: a grey page, white cards, colour tiles', async ({ page }, testInfo) => {
    test.skip(labelFor(testInfo.project.name) !== 'phone', 'the grouped look is the phone layout');
    fs.mkdirSync(OUT, { recursive: true });
    const dialog = await openSettings(page);
    const bg = (el: Element) => getComputedStyle(el).backgroundColor;
    const border = (el: Element) => getComputedStyle(el).borderTopWidth;

    // The sheet is grey, as a plain background-color: iOS Safari colours its
    // bars from exactly that.
    expect(await dialog.evaluate(bg)).toBe('rgb(242, 242, 247)');
    const index = dialog.getByTestId('settings-index');
    const card = index.getByTestId('settings-index-appearance').locator('xpath=..');
    expect(await card.evaluate(bg)).toBe('rgb(255, 255, 255)');
    expect(await card.evaluate(border)).toBe('0px');

    // The navigation icons are standalone outlines. Add a home keeps its own plus.
    await expect(index.getByTestId('settings-index-home').first().locator('[data-settings-icon="homes"]')).toBeVisible();
    await expect(index.getByTestId('settings-index-notifications').locator('[data-settings-icon="notifications"]')).toBeVisible();
    await expect(index.getByTestId('settings-index-add-home').locator('[data-settings-icon]')).toHaveCount(0);

    // A line between two rows starts at the words, not at the card's edge:
    // the row's own cover hides it as far as the name.
    const second = index.getByTestId('settings-index-notifications');
    const cover = await second.evaluate(row => {
      const words = row.querySelector('span.flex-1') as HTMLElement;
      const style = getComputedStyle(words, '::before');
      return { colour: style.backgroundColor, height: style.height, left: words.getBoundingClientRect().left - row.getBoundingClientRect().left };
    });
    expect(cover.colour).toBe('rgb(255, 255, 255)');
    expect(cover.height).toBe('1px');
    expect(cover.left).toBeGreaterThan(40);
    // Long enough for the menu Settings was opened from to finish fading.
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, 'phone-10-look.png') });

    // A home is headed by itself, and the bar leaves its name to that card.
    await index.getByTestId('settings-index-home').first().click();
    await expect(dialog.getByTestId('home-menu-name')).toBeVisible();
    await expect(dialog.getByTestId('home-menu-overview')).toHaveCount(0);

    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(OUT, 'phone-11-look-home.png') });
  });
});
