/**
 * Settings → Homes shows who can use each home, and lets an owner change it.
 *
 * Members used to live only in the home's Share dialog, which is opened from a
 * sidebar menu a touch device does not have. They are now the People group of
 * the home's Sharing page in Settings.
 *
 *   npx playwright test home-members-settings.spec.ts
 *
 * Captures land in the gitignored `output/home-members/`.
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, overrideSettings, overrideEntityLayouts, waitForDashboard } from './mocks';
import { HOME_ID } from './fixtures';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, 'output', 'home-members');

async function openHomesSettings(page: Page, mobile: boolean) {
  overrideSettings({ theme: 'dark', homeOrder: [HOME_ID], lastView: { type: 'home', homeId: HOME_ID } });
  overrideEntityLayouts({});
  await setupMocks(page);
  await page.goto(`/portal?home=${HOME_ID}`);
  await waitForDashboard(page);
  await page.locator('[data-tour="header-menu"]').first().click({ force: true });
  await page.getByRole('menuitem', { name: 'Settings', exact: true }).click();
  const dialog = page.locator('[role="dialog"]').first();
  await expect(dialog).toBeVisible();
  // The menu lists the homes, and a home's people are on its Sharing page:
  // under the home's name on a desktop, a row of the home's menu on a phone.
  if (mobile) {
    await dialog.getByTestId('settings-index').getByRole('button', { name: /My Home/ }).first().click();
    await dialog.getByTestId('home-menu-sharing').click();
  } else {
    await dialog.getByTestId('settings-home-page-sharing').click();
  }
  return dialog;
}

test.describe('Settings → Homes → members', () => {
  test('each home lists its members, and the owner can manage them', async ({ page }, testInfo) => {
    const mobile = testInfo.project.name === 'iphone-screenshots';
    const shot = (name: string) => path.join(OUT, `${mobile ? 'phone' : 'desktop'}-${name}.png`);
    fs.mkdirSync(OUT, { recursive: true });

    const dialog = await openHomesSettings(page, mobile);

    // The home's page: owner first, then everyone the server lists. Riley and
    // Sam have not accepted yet.
    const members = dialog.getByTestId('home-members');
    await expect(members).toBeVisible();
    await expect(members).toContainText('alex@example.com (you)');
    await expect(members).toContainText('Owner');
    await expect(members).toContainText('Jordan');
    await expect(members).toContainText('Awaiting sign-up');
    await expect(members).toContainText('Awaiting acceptance');
    // You cannot edit your own access; everyone else has a role and a way out:
    // a member is removed, an invitation nobody has taken up is withdrawn.
    await expect(members.getByRole('button', { name: /^Remove / })).toHaveCount(1);
    await expect(members.getByRole('button', { name: /^Withdraw invitation for / })).toHaveCount(2);
    await members.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await page.screenshot({ path: shot('2-home-page') });

    // Removing asks first.
    await members.getByRole('button', { name: 'Remove Jordan' }).click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText('Remove Jordan from My Home?');
    await page.waitForTimeout(300);
    await page.screenshot({ path: shot('3-remove-confirm') });
    await confirm.getByRole('button', { name: 'Keep' }).click();
    await expect(confirm).toBeHidden();

    // Inviting.
    await members.getByRole('button', { name: 'Invite' }).click();
    const invite = page.getByRole('dialog', { name: 'Invite to My Home' });
    await expect(invite).toBeVisible();
    await invite.getByLabel('Email').fill('casey@example.com');
    await page.waitForTimeout(300);
    await page.screenshot({ path: shot('4-invite') });
  });

  test('the Share dialog says what the link does, and lists passcodes and members alike', async ({ page }, testInfo) => {
    const label = testInfo.project.name === 'iphone-screenshots' ? 'phone' : 'desktop';
    overrideSettings({ theme: 'dark', homeOrder: [HOME_ID], lastView: { type: 'home', homeId: HOME_ID } });
    overrideEntityLayouts({});
    await setupMocks(page);
    await page.goto(`/portal?home=${HOME_ID}`);
    await waitForDashboard(page);
    await page.locator('[data-tour="header-menu"]').first().click({ force: true });
    await page.getByRole('menuitem', { name: 'Share', exact: true }).click();
    fs.mkdirSync(OUT, { recursive: true });

    // One control decides what the link does, and a sentence says so.
    const link = page.getByTestId('share-link');
    await expect(link.getByRole('radiogroup', { name: 'Anyone with the link' })).toBeVisible();
    await expect(link.getByRole('radio')).toHaveText(['Off', 'View', 'Control']);
    await expect(link.getByRole('radio', { checked: true })).toHaveCount(1);
    await expect(page.getByTestId('share-link-summary')).not.toBeEmpty();
    await expect(link.getByRole('button', { name: /Copy/ })).toBeVisible();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, `${label}-5-share-dialog-top.png`) });

    // Passcodes and members wear the same heading, button and card.
    const passcodes = page.getByTestId('share-passcodes');
    await expect(passcodes.getByRole('button', { name: 'Create passcode' })).toBeVisible();
    const members = page.getByTestId('home-members');
    await expect(members).toContainText('alex@example.com (you)');
    await expect(members.getByRole('button', { name: /^Remove / })).toHaveCount(1);
    await expect(members.getByRole('button', { name: /^Withdraw invitation for / })).toHaveCount(2);
    await members.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, `${label}-6-share-dialog-lists.png`) });

    await passcodes.getByRole('button', { name: 'Create passcode' }).click();
    await expect(page.getByRole('dialog', { name: 'Create Passcode' })).toBeVisible();
  });
});
