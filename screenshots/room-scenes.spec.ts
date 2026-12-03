import { test, expect, type Page } from '@playwright/test';
import { setupMocks, overrideSettings, openAutomationsPage } from './mocks';
import { HOME_ID } from './fixtures';

const sceneName = 'Relax with warm evening lighting throughout the living room';
const hiddenSceneName = 'A hidden scene with a longer name for turning off every light and accessory throughout the whole home at the end of the evening';
async function openHome(page: Page, groupByRoom = true, revealLongHiddenScene = false) {
  overrideSettings({ compactMode: true, groupByRoom });
  await setupMocks(page);
  const saves: any[] = [];
  await page.route(/^https?:\/\/(api\.homecast\.cloud|localhost:8080)\/?$/, async route => {
    const request = route.request();
    if (request.method() !== 'POST') return route.fallback();
    const body = request.postDataJSON();
    if (revealLongHiddenScene && body.operationName === 'GetStoredEntityLayout' && body.variables.entityId === HOME_ID) return route.fulfill({ json: { data: { storedEntityLayout: {
      id: `layout-${HOME_ID}`, entityType: 'home', entityId: HOME_ID, parentId: null, dataJson: null,
      layoutJson: JSON.stringify({ visibility: { hiddenScenes: ['hidden-scene'] } }), updatedAt: new Date().toISOString(),
    } } } });
    if (body.operationName === 'GetScenes') return route.fulfill({ json: { data: { scenes: [
      ...(revealLongHiddenScene ? [{ id: 'hidden-scene', name: hiddenSceneName, actionCount: 1, actionSetType: 'HMActionSetTypeUserDefined', automationName: null, actions: JSON.stringify([{ accessoryId: 'acc-lr-lamp' }]) }] : []),
      { id: 'room-scene', name: sceneName, actionCount: 1, actionSetType: 'HMActionSetTypeUserDefined', automationName: null, actions: JSON.stringify([{ accessoryId: 'acc-lr-lamp', accessoryName: 'Floor Lamp', characteristicType: 'power_state', targetValue: true }]) },
      { id: 'home-scene', name: 'Good night everywhere', actionCount: 2, actionSetType: 'HMActionSetTypeUserDefined', automationName: null, actions: JSON.stringify([{ accessoryId: 'acc-lr-lamp' }, { accessoryId: 'acc-br-light' }]) },
    ] } } });
    if (body.operationName === 'UpdateStoredEntityLayout') {
      saves.push(body);
      return route.fulfill({ json: { data: { updateStoredEntityLayout: { success: true, entity: {
        id: `layout-${body.variables.entityId}`, ...body.variables, updatedAt: new Date().toISOString(),
      } } } } });
    }
    return route.fallback();
  });
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`/portal?home=${HOME_ID}`);
  await expect(page.getByText(sceneName, { exact: true })).toBeVisible({ timeout: 30000 });
  return { saves, errors };
}

test('room scenes, readable names, inline status and automation menu', async ({ page }, info) => {
  const { errors } = await openHome(page);
  const room = page.locator('[data-room-name="Living Room"]');
  await expect(room.getByText(sceneName, { exact: true })).toBeVisible();
  const wholeHome = page.locator('[data-room-container]').filter({ has: page.getByText('Good night everywhere', { exact: true }) });
  await expect(wholeHome.getByRole('button', { name: /^Scenes/ })).toBeVisible();
  const text = room.getByText(sceneName, { exact: true });
  expect(await text.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
  await expect.poll(async () => page.locator('[data-scene-tile-content]').evaluateAll(nodes => {
    const heights = nodes.map(node => node.parentElement!.getBoundingClientRect().height);
    return Math.max(...heights) - Math.min(...heights);
  })).toBeLessThanOrEqual(1);
  const status = page.locator('[aria-label="Status"]').first();
  await expect(status).toBeVisible();
  expect((await status.getByRole('button').first().boundingBox())!.height).toBeLessThanOrEqual(30);
  await status.getByRole('button').first().click();
  await expect(page.getByRole('tooltip').first()).toBeVisible();
  await page.mouse.move(0, 0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.screenshot({ path: `test-results/room-scenes-${info.project.name}.png`, fullPage: true });
  await openAutomationsPage(page);
  await expect(page.getByText('Motion Light - Living Room', { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: `test-results/automations-${info.project.name}.png` });
  expect(errors).toEqual([]);
});

test('scene location changes the grid without changing its targets', async ({ page }) => {
  const { saves } = await openHome(page);
  // A press on the tile runs the scene now. Its editor is behind the dots:
  // details first, Edit one step further in.
  await page.getByRole('button', { name: `${sceneName} details`, exact: true }).click();
  // Edit is in the sheet's ⋯, beside its close button.
  await page.getByRole('dialog').getByRole('button', { name: `More for ${sceneName}` }).click();
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Scene location').click();
  await page.getByRole('option', { name: 'Bedroom', exact: true }).click();
  // Placement is saved with the rest of the scene, in one write, not on change.
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => saves.some(s => JSON.stringify(s.variables).includes('sceneRooms'))).toBe(true);
  const saved = saves.find(s => JSON.stringify(s.variables).includes('sceneRooms'));
  expect(JSON.stringify(saved.variables)).toContain('room-bedroom');
});


test('touch editing can hide and restore an in-room scene', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone-screenshots', 'Touch editing');
  const { saves } = await openHome(page);
  const sizes = () => page.locator('[data-scene-tile-content]').evaluateAll(nodes => nodes.map(node => ({
    name: node.querySelector('h3')!.textContent,
    height: (node.parentElement as HTMLElement).offsetHeight,
    width: (node.parentElement as HTMLElement).offsetWidth,
  })));
  // SceneGridSizing sets one shared minimum height; each card animates to it.
  // Wait for that initial sizing before testing whether edit mode changes it.
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(async () => new Set((await sizes()).map(size => size.height)).size).toBe(1);
  const before = await sizes();
  await page.locator('[data-tour="header-menu"]').click();
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await expect(page.getByRole('button', { name: `Hide ${sceneName}`, exact: true })).toBeVisible();
  await expect.poll(sizes).toEqual(before);
  await page.getByRole('button', { name: `Hide ${sceneName}`, exact: true }).click();
  await expect(page.getByRole('button', { name: `Unhide ${sceneName}`, exact: true })).toBeVisible();
  await page.getByRole('button', { name: `Unhide ${sceneName}`, exact: true }).click();
  await expect(page.getByRole('button', { name: `Hide ${sceneName}`, exact: true })).toBeVisible();
  const layouts = saves.map(s => JSON.parse(s.variables.layoutJson));
  expect(layouts.some(l => l.visibility?.hiddenScenes?.includes('room-scene'))).toBe(true);
  expect(layouts.at(-1).visibility.hiddenScenes).toEqual([]);
});

// Rooms only: "Group by room" is no longer a setting (it is held on where
// stored settings are read), so a home is always grouped and there is no
// ungrouped home to reorder in.
for (const grouped of [true]) test(`desktop scenes reorder in ${grouped ? 'rooms' : 'the ungrouped home'}`, async ({ page }, info) => {
  test.skip(info.project.name !== 'screenshots', 'Mouse drag');
  const { saves } = await openHome(page, grouped);
  const source = page.getByText(sceneName, { exact: true });
  const target = page.locator(grouped ? '[data-room-name="Living Room"]' : '[data-room-name="All Accessories"]').getByRole('heading', { name: 'Ceiling Light', exact: true });
  await source.scrollIntoViewIfNeeded();
  const from = (await source.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + 8);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 8, { steps: 5 });
  await page.mouse.move(to.x + 20, to.y + 8, { steps: 20 });
  await page.mouse.up();
  await expect.poll(() => saves.some(s => s.variables.entityId === (grouped ? 'room-living-room' : HOME_ID))).toBe(true);
  const layout = JSON.parse(saves.find(s => s.variables.entityId === (grouped ? 'room-living-room' : HOME_ID)).variables.layoutJson);
  const order = grouped ? layout.itemOrder : layout.dashboardItemOrder.all;
  expect(order.indexOf('scene:room-scene')).toBeLessThan(order.indexOf('acc-lr-ceiling'));
});


test('revealing hidden scenes keeps visible scene heights unchanged', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone-screenshots', 'Touch editing');
  await openHome(page, true, true);
  const card = page.getByText(sceneName, { exact: true });
  const height = () => card.evaluate(el => (el.closest('[data-scene-tile-content]')!.parentElement as HTMLElement).offsetHeight);
  const before = await height();
  await page.locator('[data-tour="header-menu"]').click();
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await expect(page.getByText(hiddenSceneName, { exact: true })).toBeVisible();
  await expect.poll(height).toBe(before);
  const hiddenText = page.getByText(hiddenSceneName, { exact: true });
  expect(await hiddenText.evaluate(el => el.scrollHeight <= el.clientHeight)).toBe(true);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(hiddenText).toHaveCount(0);
  await expect.poll(height).toBe(before);
});
