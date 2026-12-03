/**
 * The Homecast automation editor, on every screen: the outline (When, Only
 * if, Do), steps added from a "+" in the words of what they do, blocks that
 * hold their own paths, settings beside the steps (over them on a phone), and
 * the Flow view drawn from the same automation.
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, waitForDashboard, openAutomationsPage } from './mocks';

const rows = (page: Page) => page.getByTestId('step-list').locator('[data-step-type]');
const settings = (page: Page) => page.getByTestId('config-panel');

/** ⋯ → Create → Automation: the page has no New Automation row of its own. */
async function startNewAutomation(page: Page) {
  await page.locator('[data-tour="header-menu"]').filter({ visible: true }).first().click({ force: true });
  await page.getByRole('menuitem', { name: 'Create', exact: true }).click();
  await page.getByTestId('create-dialog').getByTestId('create-automation').click();
}

async function openEditor(page: Page) {
  await openAutomationsPage(page);
  await startNewAutomation(page);
  await page.getByTestId('new-advanced-automation').click();
  await expect(page.getByTestId('automation-editor')).toBeVisible();
  await expect(page.getByTestId('step-list')).toBeVisible();
}

/** A phone shows settings over the list; put them away before reaching for the list. */
async function backToList(page: Page) {
  if (await settings(page).isVisible().catch(() => false)) await page.getByTestId('config-close').click();
  await expect(settings(page)).toHaveCount(0);
}

async function pick(page: Page, type: string) {
  await expect(page.getByTestId('step-picker')).toBeVisible();
  await page.getByTestId(`pick-${type}`).click();
  await expect(page.getByTestId('step-picker')).toHaveCount(0);
}

async function addTrigger(page: Page, type: string) {
  await backToList(page);
  await page.getByTestId('add-trigger').click();
  await pick(page, type);
}

async function addStep(page: Page, type: string) {
  await backToList(page);
  await page.getByTestId('add-step').click();
  await pick(page, type);
}

async function saveAndRead(page: Page) {
  const saved = page.waitForRequest((request) => {
    if (request.method() !== 'POST') return false;
    try { return request.postDataJSON().operationName === 'SaveHcAutomation'; } catch { return false; }
  });
  await page.getByTestId('save-button').click();
  return JSON.parse((await saved).postDataJSON().variables.data);
}

test.describe('Automation Editor', () => {
  test.beforeEach(async ({ page }) => {
    await setupMocks(page);
    await page.goto('/portal');
    await waitForDashboard(page);
    // The home menu re-renders once as the dashboard settles; reaching for
    // Automations during that is what flakes.
    await page.waitForTimeout(500);
  });

  test('offers HomeKit and Homecast in the creation dialog', async ({ page }) => {
    await openAutomationsPage(page);
    await startNewAutomation(page);
    await expect(page.getByRole('dialog', { name: 'Create Automation' })).toBeVisible();
    await expect(page.getByTestId('new-homekit-automation')).toBeVisible();
    await expect(page.getByTestId('new-advanced-automation')).toBeVisible();
  });

  test('opens on the outline, and a new step goes straight into its settings', async ({ page }) => {
    await openEditor(page);
    for (const section of ['steps-when', 'steps-only-if', 'steps-do']) await expect(page.getByTestId(section)).toBeVisible();
    await addTrigger(page, 'device_changed');
    await expect(settings(page)).toBeVisible();
    await expect(page.getByTestId('config-title')).toHaveText('An accessory changes');
  });

  test('adds steps in words, and a block arrives with its paths', async ({ page }) => {
    await openEditor(page);
    await addTrigger(page, 'schedule');
    await addStep(page, 'set_device');
    await addStep(page, 'if');
    await backToList(page);
    await expect(rows(page)).toHaveCount(3);
    await expect(page.getByTestId('path-then')).toBeVisible();
    await expect(page.getByTestId('path-else')).toBeVisible();
  });

  test('adds a step to one path of a Choose', async ({ page }) => {
    await openEditor(page);
    await addTrigger(page, 'schedule');
    await addStep(page, 'choose');
    await backToList(page);
    const firstPath = page.getByTestId('path-choice').first();
    await firstPath.getByTestId('add-step-in-path').click();
    await pick(page, 'notify');
    await backToList(page);
    await expect(firstPath.locator('[data-step-type="notify"]')).toHaveCount(1);

    await page.getByTestId('automation-name-input').fill('Paths');
    const automation = await saveAndRead(page);
    const choose = automation.actions[0];
    expect(choose.type).toBe('choose');
    expect(choose.choices).toHaveLength(2);
    expect(choose.choices[0].actions.map((a: { type: string }) => a.type)).toEqual(['notify']);
  });

  test('opens the accessory picker from a Set accessory step', async ({ page }) => {
    await openEditor(page);
    await addStep(page, 'set_device');
    await page.getByTestId('select-device-button').click();
    const picker = page.getByRole('dialog', { name: 'Choose an accessory or group', exact: true });
    await expect(picker).toBeVisible();
    await picker.getByText('Ceiling Light', { exact: true }).click();
    await expect(picker).not.toBeVisible();
    await expect(page.getByTestId('select-device-button')).toContainText('Ceiling Light');
    await expect(settings(page)).toBeVisible();
  });

  test('saves the name and the steps, in order', async ({ page }) => {
    await openEditor(page);
    await page.getByTestId('automation-name-input').fill('My Test Automation');
    await addTrigger(page, 'schedule');
    await addStep(page, 'delay');
    await settings(page).locator('input[type="number"]').first().fill('5');
    const automation = await saveAndRead(page);
    expect(automation.name).toBe('My Test Automation');
    expect(automation.triggers).toHaveLength(1);
    expect(automation.actions).toEqual([expect.objectContaining({ type: 'delay', duration: { minutes: 5 } })]);
    // The canvas's hand-made layout is no longer saved.
    expect(automation.uiState?.edges).toBeUndefined();
    await expect(page.getByText('Automation saved', { exact: true })).toBeVisible();
  });

  test('opens an existing automation with its name and steps', async ({ page }) => {
    await openAutomationsPage(page);
    await page.getByText('Motion Light - Living Room', { exact: true }).click();
    await expect(page.getByTestId('automation-name-input')).toHaveValue('Motion Light - Living Room');
    await expect(rows(page)).not.toHaveCount(0);
  });

  test('removes a step from its settings', async ({ page }) => {
    await openEditor(page);
    await addTrigger(page, 'schedule');
    await settings(page).getByTestId('remove-step').click();
    await expect(rows(page)).toHaveCount(0);
  });

  test('removing an If keeps the step inside it, unless asked to take it too', async ({ page }) => {
    await openEditor(page);
    await addTrigger(page, 'schedule');
    await addStep(page, 'if');
    await backToList(page);
    await page.getByTestId('path-then').getByTestId('add-step-in-path').click();
    await pick(page, 'notify');
    await backToList(page);
    await page.locator('[data-step-type="if"]').first().click();
    await expect(settings(page).getByTestId('remove-step-with-contents')).toContainText('Remove with its step');
    await settings(page).getByTestId('remove-step').click();
    await backToList(page);
    await expect(rows(page)).toHaveCount(2);
    await expect(page.locator('[data-step-type="if"]')).toHaveCount(0);
    await expect(page.locator('[data-step-type="notify"]')).toHaveCount(1);
  });

  test('reads a schedule and a wait as sentences', async ({ page }) => {
    await openEditor(page);
    await addTrigger(page, 'schedule');
    await settings(page).locator('input[type="time"]').fill('07:30');
    await addStep(page, 'delay');
    await settings(page).locator('input[type="number"]').first().fill('5');
    await backToList(page);
    await expect(rows(page).first()).toContainText('07:30');
    await expect(rows(page).nth(1)).toContainText('Wait 5 minutes');
  });

  test('keeps a step but skips it, from More', async ({ page }) => {
    await openEditor(page);
    await addTrigger(page, 'schedule');
    await addStep(page, 'notify');
    await page.getByTestId('notify-message').fill('Hello');
    await page.getByTestId('step-more-toggle').click();
    await page.getByTestId('skip-step').click();
    await backToList(page);
    await expect(page.locator('[data-step-type="notify"]')).toContainText('Skipped');
    await page.getByTestId('automation-name-input').fill('Skips');
    const automation = await saveAndRead(page);
    expect(automation.actions[0]).toMatchObject({ type: 'notify', message: 'Hello', enabled: false });
  });

  test('the Flow view draws the same steps', async ({ page }) => {
    await openEditor(page);
    await addTrigger(page, 'schedule');
    await addStep(page, 'if');
    await backToList(page);
    const count = await rows(page).count();
    const desktopSwitch = page.getByTestId('view-flow');
    await ((await desktopSwitch.isVisible()) ? desktopSwitch : page.getByTestId('view-as-flow')).click();
    await expect(page.getByTestId('flow-view')).toBeVisible();
    await expect(page.locator('[data-testid^="flow-step-"]')).toHaveCount(count);
  });

  test('warns before discarding unsaved changes', async ({ page }) => {
    await openEditor(page);
    await addTrigger(page, 'schedule');
    await backToList(page);
    await page.getByTestId('close-editor-button').click();
    await expect(page.getByTestId('discard-changes-button')).toBeVisible();
    await page.getByTestId('discard-changes-button').click();
    await expect(page.getByTestId('automation-editor')).not.toBeVisible();
  });

  test('requires a nonblank name to save', async ({ page }) => {
    await openEditor(page);
    await addTrigger(page, 'schedule');
    await backToList(page);
    await page.getByTestId('automation-name-input').fill('   ');
    await expect(page.getByTestId('save-button')).toBeDisabled();
    await page.getByTestId('automation-name-input').fill('Test');
    await expect(page.getByTestId('save-button')).toBeEnabled();
  });
});
