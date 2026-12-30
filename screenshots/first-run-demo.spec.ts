/**
 * "None of these yet" opens a demo home, and "Connect yours" comes back.
 *
 * Someone with no Mac, no Apple TV or HomePod and no invitation used to be
 * offered "Skip for now and explore", which put the same question back on an
 * empty dashboard. The fourth answer opens the real dashboard on the demo's
 * sandbox instead (src/demo/entry.ts): a page of its own, so nothing done in
 * it reaches the server or a relay, and nothing in it is kept.
 *
 *   npx playwright test first-run-demo.spec.ts
 *
 * Captures land in the gitignored `output/first-run-demo/`.
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, overrideSettings, overrideEntityLayouts, overrideHomes, overrideAccountType } from './mocks';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, 'output', 'first-run-demo');

const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

const FIRST_RUN = { theme: 'dark', onboardingCompleted: false, tutorialCompleted: true, homeOrder: [], lastView: null };

/** A brand-new free account on an Android phone: signed in, no homes, never been through setup. */
async function openFirstRun(page: Page, settings: Record<string, unknown> = FIRST_RUN) {
  overrideSettings(settings);
  overrideEntityLayouts({});
  overrideHomes([]);
  overrideAccountType('free');
  await setupMocks(page);
  await page.addInitScript((ua) => {
    Object.defineProperty(navigator, 'userAgent', { get: () => ua });
    Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 });
  }, ANDROID_UA);
  await page.goto('/portal');
}

/** The API in development and in production; the mocks answer both. */
const API_HOST = /^(localhost:8080|api\.homecast\.cloud)$/;

/**
 * While the demo is the page: every request to the API, and every socket but
 * the dev server's own hot-reload one. Counted from the moment the demo's
 * document commits, so it covers the demo starting up as well.
 */
function watchServer(page: Page, origin: string) {
  const seen: string[] = [];
  let inDemo = false;
  page.on('framenavigated', frame => {
    if (frame === page.mainFrame()) inDemo = new URL(frame.url()).pathname === '/demo';
  });
  page.on('request', request => {
    if (inDemo && API_HOST.test(new URL(request.url()).host)) seen.push(request.url());
  });
  page.on('websocket', socket => {
    if (inDemo && new URL(socket.url()).host !== new URL(origin).host) seen.push(socket.url());
  });
  return seen;
}

test.describe('The demo home', () => {
  test.afterEach(() => {
    overrideHomes(null);
    overrideAccountType(null);
  });

  test('None of these yet opens it, it changes nothing real, and Connect yours comes back', async ({ page, baseURL }, testInfo) => {
    const phone = testInfo.project.name === 'iphone-screenshots';
    const label = phone ? 'phone' : 'desktop';
    fs.mkdirSync(OUT, { recursive: true });

    await openFirstRun(page);
    const dialog = page.getByRole('dialog');
    const demoAnswer = dialog.getByTestId('setup-option-demo');
    await expect(demoAnswer).toBeVisible({ timeout: 20000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, `${label}-1-welcome.png`) });

    const toServer = watchServer(page, new URL(baseURL!).origin);
    await demoAnswer.click();
    await page.waitForURL('**/demo');

    // The pills, where this layout puts them.
    const bar = page.getByTestId('demo-home-bar');
    await expect(bar).toBeVisible({ timeout: 20000 });
    await expect(bar).toHaveAttribute('data-placement', phone ? 'page' : 'header');
    await expect(bar.getByTestId('demo-home-pill')).toHaveText('Demo home');
    await expect(bar.getByRole('button', { name: 'Connect yours' })).toBeVisible();

    // The real dashboard, on the demo household.
    await expect(page.getByRole('heading', { name: /Demo Home/ }).first()).toBeVisible();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(OUT, `${label}-2-demo-home.png`) });

    // A control works, on the sandbox's state only.
    const tile = page.locator('[aria-roledescription="sortable"]', { has: page.getByText('Ceiling Light', { exact: true }) }).first();
    await tile.scrollIntoViewIfNeeded();
    // Its Off | On: press the word it is not at, and that word becomes picked.
    const on = tile.getByRole('button', { name: 'On', exact: true });
    const wasOn = (await on.getAttribute('aria-pressed')) === 'true';
    await tile.getByRole('button', { name: wasOn ? 'Off' : 'On', exact: true }).click();
    await expect(on).toHaveAttribute('aria-pressed', wasOn ? 'false' : 'true');
    await page.waitForTimeout(500);
    expect(toServer, 'the demo reached the server or a relay').toEqual([]);

    // Still the demo after a reload; the household is as the fixtures have it again.
    await page.reload();
    await expect(page.getByTestId('demo-home-bar')).toBeVisible({ timeout: 20000 });
    expect(new URL(page.url()).pathname).toBe('/demo');

    // Connect yours: back to the app, which asks the question again.
    overrideSettings(FIRST_RUN);
    await page.getByTestId('demo-home-bar').getByRole('button', { name: 'Connect yours' }).click();
    await page.waitForURL('**/portal');
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'What do you have at home?' })).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('demo-home-bar')).toHaveCount(0);
  });

  test('Waiting for your Mac offers the same way out', async ({ page }, testInfo) => {
    const label = testInfo.project.name === 'iphone-screenshots' ? 'phone' : 'desktop';
    fs.mkdirSync(OUT, { recursive: true });
    await openFirstRun(page, { ...FIRST_RUN, onboardingCompleted: true, onboarding: { completed: true, setupPath: 'mac-relay' } });

    await expect(page.getByRole('heading', { name: 'Finish on your Mac' })).toBeVisible({ timeout: 20000 });
    const lookAround = page.getByRole('button', { name: 'Look around a demo home' });
    await lookAround.scrollIntoViewIfNeeded();
    await expect(lookAround).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-3-waiting-for-mac.png`), fullPage: true });

    await page.getByRole('button', { name: 'Email me the Mac link' }).click();
    await expect(page.getByText(/^Sent to .*Open it on your Mac\.$/)).toBeVisible();

    await page.getByRole('button', { name: 'Use an Apple TV or HomePod' }).click();
    await expect(page.getByRole('button', { name: 'Start free trial' })).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(OUT, `${label}-4-hub-trial.png`) });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    await lookAround.click();
    await page.waitForURL('**/demo');
    await expect(page.getByTestId('demo-home-bar')).toBeVisible({ timeout: 20000 });
  });
});
