/**
 * The welcome screen asks one question — "What do you have at home?" — and
 * the empty dashboard behind it asks the same one in the same words.
 *
 * It replaced three numbered cards with a price and a "Requires…" line on
 * each. What an answer costs and needs is on the step it leads to. Every
 * answer leads somewhere: the fourth, "None of these yet", opens the demo
 * home (first-run-demo.spec.ts follows it there and back).
 *
 *   npx playwright test welcome-screen.spec.ts
 *
 * Captures land in the gitignored `output/welcome-screen/`.
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, overrideSettings, overrideEntityLayouts, overrideHomes, overrideAccountType } from './mocks';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, 'output', 'welcome-screen');

const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const MAC_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

/** A brand-new free account: signed in, no homes, never been through setup. */
async function openFirstRun(page: Page, userAgent: string) {
  overrideSettings({ theme: 'dark', onboardingCompleted: false, tutorialCompleted: true, homeOrder: [], lastView: null });
  overrideEntityLayouts({});
  overrideHomes([]);
  overrideAccountType('free');
  await setupMocks(page);
  // The order of the answers follows the device, and the test machine is
  // whatever it is. Say which device this is rather than inherit it.
  await page.addInitScript(({ ua, touch }) => {
    Object.defineProperty(navigator, 'userAgent', { get: () => ua });
    Object.defineProperty(navigator, 'maxTouchPoints', { get: () => touch });
  }, { ua: userAgent, touch: userAgent === MAC_UA ? 0 : 5 });
  await page.goto('/portal');
  const intent = page.getByTestId('setup-intent');
  await expect(intent).toBeVisible({ timeout: 20000 });
  await page.waitForTimeout(400);
  return intent;
}

const optionIds = (scope: ReturnType<Page['getByTestId']>) =>
  scope.locator('[data-testid^="setup-option-"]').evaluateAll(els => els.map(el => el.getAttribute('data-testid')));

test.describe('The welcome screen', () => {
  test.afterEach(() => {
    overrideHomes(null);
    overrideAccountType(null);
  });

  test('asks what you have at home, with the hub first off a Mac and no prices', async ({ page }, testInfo) => {
    const label = testInfo.project.name === 'iphone-screenshots' ? 'phone' : 'desktop';
    fs.mkdirSync(OUT, { recursive: true });
    const intent = await openFirstRun(page, ANDROID_UA);
    const dialog = page.getByRole('dialog');

    await expect(dialog.getByRole('heading', { name: 'What do you have at home?' })).toBeVisible();
    expect(await optionIds(intent)).toEqual(['setup-option-hub', 'setup-option-mac', 'setup-option-invitation', 'setup-option-demo']);
    await expect(intent.getByText('An Apple TV or HomePod')).toBeVisible();
    await expect(intent.getByText('We connect your home for you.')).toBeVisible();
    await expect(intent.getByText('A Mac', { exact: true })).toBeVisible();
    await expect(intent.getByText('Free. Leave it switched on.')).toBeVisible();
    await expect(intent.getByText('An invitation')).toBeVisible();
    await expect(intent.getByText("Join someone's home.")).toBeVisible();
    // Skip is an answer now, the one anyone can pick, and it leads somewhere.
    await expect(intent.getByTestId('setup-option-demo')).toContainText('None of these yet');
    await expect(intent.getByTestId('setup-option-demo')).toContainText('Look around a demo home first.');
    await expect(dialog.getByText('Skip for now and explore')).toHaveCount(0);

    // The whole first screen, not just the rows: no price, no "Requires".
    const text = (await dialog.textContent()) ?? '';
    expect(text).not.toMatch(/[$£€]|\/mo|Requires/);

    await page.screenshot({ path: path.join(OUT, `${label}-1-welcome.png`) });
  });

  test('leads with the Mac on a Mac', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'iphone-screenshots', 'a Mac is a desktop');
    fs.mkdirSync(OUT, { recursive: true });
    const intent = await openFirstRun(page, MAC_UA);
    expect(await optionIds(intent)).toEqual(['setup-option-mac', 'setup-option-hub', 'setup-option-invitation', 'setup-option-demo']);
    await page.screenshot({ path: path.join(OUT, 'desktop-2-welcome-on-a-mac.png') });
  });

  // The app on a phone knows each home's hub. A browser does not, and says
  // what is needed instead (the test below).
  test('the cloud step says which homes have a hub, before anything is paid', async ({ page }, testInfo) => {
    const label = testInfo.project.name === 'iphone-screenshots' ? 'phone' : 'desktop';
    fs.mkdirSync(OUT, { recursive: true });
    await page.addInitScript(() => {
      const home = (id: string, name: string, homeHub: string) =>
        ({ id, name, isPrimary: false, roomCount: 3, accessoryCount: 12, isAdmin: true, homeHub });
      const w = window as unknown as Record<string, unknown>;
      w.isHomeKitLocalCapable = true;
      w.homekit = {
        call: (method: string) => method === 'homes.list'
          ? Promise.resolve([home('1', 'Harbour View', 'connected'), home('2', 'The Cabin', 'none'), home('3', 'Mill Lane', 'disconnected')])
          : Promise.reject(new Error('not in this test')),
        onEvent: () => () => {},
      };
    });
    await openFirstRun(page, ANDROID_UA);
    const dialog = page.getByRole('dialog');
    await dialog.getByTestId('setup-option-hub').click();
    const hubs = dialog.getByRole('list', { name: 'Home hubs' });
    await expect(hubs.getByRole('listitem')).toHaveCount(3);
    await expect(hubs.getByText('Home hub connected')).toBeVisible();
    await expect(hubs.getByText('No home hub. It needs an Apple TV or HomePod')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Start free trial' })).toBeEnabled();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, `${label}-5-hub-step-checked.png`) });
  });

  test('each answer leads to a step that states its price and what it needs', async ({ page }, testInfo) => {
    const label = testInfo.project.name === 'iphone-screenshots' ? 'phone' : 'desktop';
    fs.mkdirSync(OUT, { recursive: true });
    await openFirstRun(page, ANDROID_UA);
    const dialog = page.getByRole('dialog');

    // Scoped to the dialog: the empty dashboard behind it offers the same three.
    await dialog.getByTestId('setup-option-hub').click();
    await expect(dialog.getByRole('heading', { name: 'Set up your cloud relay' })).toBeVisible();
    await expect(dialog.getByText(/\/mo/)).toBeVisible();
    await expect(dialog.getByText('Requires an Apple Home Hub (Apple TV or HomePod)')).toBeVisible();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, `${label}-3-hub-step.png`) });

    await dialog.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByTestId('setup-intent')).toBeVisible();

    await dialog.getByTestId('setup-option-mac').click();
    await expect(dialog.getByRole('heading', { name: 'Set up your Mac relay' })).toBeVisible();
    await expect(dialog.getByText('Free', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Your Mac must stay on for remote access to work.')).toBeVisible();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, `${label}-4-mac-step.png`) });

    await dialog.getByRole('button', { name: 'Back' }).click();
    await dialog.getByTestId('setup-option-invitation').click();
    await expect(dialog.getByRole('heading', { name: 'Join a shared home' })).toBeVisible();
  });

  test('closing it leaves the same question on the empty dashboard', async ({ page }, testInfo) => {
    const label = testInfo.project.name === 'iphone-screenshots' ? 'phone' : 'desktop';
    fs.mkdirSync(OUT, { recursive: true });
    await openFirstRun(page, ANDROID_UA);

    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const started = page.getByTestId('get-started');
    await expect(started).toBeVisible();
    await expect(started.getByRole('heading', { name: 'What do you have at home?' })).toBeVisible();
    expect(await optionIds(started)).toEqual(['setup-option-hub', 'setup-option-mac', 'setup-option-invitation', 'setup-option-demo']);
    expect((await started.textContent()) ?? '').not.toMatch(/[$£€]|\/mo|Self-hosted|Cloud relay/);
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-5-empty-dashboard.png`) });

    // The invitation is a real answer here too, not a line of advice.
    await started.getByTestId('setup-option-invitation').click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Join a shared home' })).toBeVisible();
  });
});
