/**
 * Tiles in their rooms, making one, and the switch on each accessory.
 *
 * Driven in the demo home, which is the real Dashboard on an in-page backend:
 * the home is connected to Apple Home there and starts with two tiles, one
 * that is all in the Living Room and one about the whole home.
 *
 * What is pinned: a tile is a card in its room's grid, drawn as a camera's is,
 * and not a row of its own at the top of the home; opening it gives the
 * picture the panel with the room's accessories under it; Create offers a
 * tile, which is put together from what the home has with no kind to choose
 * first; and an accessory's own menu carries Show in Apple Home, which makes a
 * tile of it in the accessory's room.
 *
 *   npx playwright test apple-home-tiles.spec.ts
 */
import { test, expect, type Locator, type Page } from '@playwright/test';

const CARD = '[data-tile-card-picture]';

async function openDemo(page: Page) {
  await page.goto('/demo');
  await expect(page.locator(CARD).first()).toBeVisible({ timeout: 40_000 });
  await page.waitForTimeout(600);
}

/** A room's section of the home: its heading and its grid. */
function room(page: Page, name: string): Locator {
  return page.locator('[data-room-container]').filter({ has: page.getByText(name, { exact: true }) });
}

async function openNewTile(page: Page) {
  await page.locator('[data-tour="header-menu"]').first().click({ force: true });
  await page.getByRole('menuitem', { name: 'Create', exact: true }).click();
  await page.getByTestId('create-dialog').getByTestId('create-tile').click();
  const dialog = page.getByTestId('tile-dialog');
  await expect(dialog.getByRole('heading', { name: 'New tile' })).toBeVisible();
  return dialog;
}

test.describe('tiles in their rooms', () => {
  test('a tile is a card in the room everything on it is in, and there is no row of tiles', async ({ page }) => {
    await openDemo(page);
    await expect(page.getByTestId('tiles-section')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Tiles', exact: true })).toHaveCount(0);
    await expect(page.locator(CARD)).toHaveCount(2);
    const living = room(page, 'Living Room');
    await expect(living.locator(CARD)).toHaveCount(1);
    // Drawn, not described: the picture is a canvas that says what the tile says.
    await expect(living.locator(`${CARD} canvas[role="img"]`)).toHaveAttribute('aria-label', /20\.5/);
    // The one about the whole home is in no room.
    for (const name of ['Bedroom', 'Front Door']) await expect(room(page, name).locator(CARD)).toHaveCount(0);
  });

  test('the card is the tile\'s one picture, with nothing written over it', async ({ page }) => {
    await openDemo(page);
    const living = room(page, 'Living Room');
    const card = living.locator(CARD);
    // The picture a room in Apple Home shows, placed in the card: the middle that survives every crop is wholly inside it.
    const placed = await card.locator('[data-one-picture]').evaluate((picture) => {
      const box = (picture.closest('[data-tile-card-picture]') as HTMLElement).getBoundingClientRect();
      const drawn = picture.getBoundingClientRect();
      const middle = { left: drawn.left + drawn.width / 8, right: drawn.right - drawn.width / 8, top: drawn.top + drawn.height / 6, bottom: drawn.bottom - drawn.height / 6 };
      return middle.left >= box.left - 1 && middle.right <= box.right + 1 && middle.top >= box.top - 1 && middle.bottom <= box.bottom + 1
        && Math.abs(drawn.width / drawn.height - 16 / 9) < 0.01;
    });
    expect(placed).toBe(true);
    // The picture says the tile's name itself, as it does in Apple Home: the card does not write one over it.
    await expect(card.locator('xpath=ancestor::*[@data-camera-tile-layout][1]//h3')).toBeHidden();
  });

  test('opened, the picture has the panel, with the room\'s accessories under it', async ({ page }) => {
    await openDemo(page);
    await room(page, 'Living Room').locator(CARD).click({ force: true });
    const opened = page.locator('[data-tile-opened]');
    await expect(opened).toBeVisible();
    // Opened, it is the same picture the card showed.
    await expect(opened.locator('canvas[role="img"][data-one-picture]')).toBeVisible();
    const header = page.locator('[data-tile-header]');
    await expect(header.locator('p')).toHaveText('Living Room');
    // A fixed 64px spacer let the room name spill onto the drawing at larger text sizes.
    const textSize = await page.addStyleTag({ content: 'html { font-size: 22px !important; }' });
    await expect.poll(() => opened.evaluate((picture) => {
      const top = picture.getBoundingClientRect().top;
      const controls = picture.parentElement!.querySelectorAll('[data-tile-header] :is(h3, p, button)');
      return controls.length ? Math.min(...Array.from(controls, el => top - el.getBoundingClientRect().bottom)) : 0;
    })).toBeGreaterThanOrEqual(8);
    await textSize.evaluate(el => el.remove());
    // As a camera's view has: the same room, each with its own control.
    const grid = page.locator('[data-camera-room-grid]');
    const light = grid.locator('[data-camera-room-row]').filter({ hasText: 'Ceiling Light' });
    await expect(light.locator('[data-tile-reading]')).toBeVisible();
    await light.getByRole('button', { name: 'Off', exact: true }).click();
    await expect(light.getByRole('button', { name: 'Off', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(opened).toBeVisible();
    await page.locator('[data-camera-close]').click();
    await expect(opened).toHaveCount(0);
  });
});

test.describe('making a tile', () => {
  test('scrolling appearance keeps the entire preview clear of the controls', async ({ page }) => {
    await openDemo(page);
    const dialog = await openNewTile(page);
    await dialog.getByTestId('tile-ready-made-choice').filter({ hasText: 'Home temperature' }).click();
    const preview = dialog.getByTestId('tile-previews');
    await expect(preview.locator('img').first()).toBeVisible({ timeout: 40_000 });
    await dialog.getByText('Customise', { exact: true }).click();
    const body = dialog.getByTestId('tile-editor-body');
    const before = await preview.boundingBox();
    await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect(dialog.getByTestId('tile-save')).toBeInViewport();
    expect(await body.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    const after = await preview.boundingBox();
    expect(after!.y).toBeCloseTo(before!.y, 0);
    expect((await body.boundingBox())!.y).toBeGreaterThan(after!.y + after!.height);
    // In landscape the preview must also scroll away to leave room to edit.
    await page.setViewportSize({ width: 844, height: 390 });
    // The media query can switch the scroll container a frame before dvh
    // settles. Scrolling the old, taller box stops short of the new bottom.
    await expect.poll(() => dialog.evaluate(el => el.clientHeight)).toBeLessThanOrEqual(390);
    await dialog.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect(dialog.getByTestId('tile-save')).toBeInViewport();
    await expect(preview).not.toBeInViewport();
  });

  test('Create offers a tile, put together from what the home has with no kind to choose', async ({ page }) => {
    await openDemo(page);
    const dialog = await openNewTile(page);
    // Nothing to pick a kind from: only things to start from, and Add.
    for (const kind of ['One reading', 'A few readings', 'What is on', 'Time left', 'A message']) {
      await expect(dialog.getByText(kind, { exact: true })).toHaveCount(0);
    }
    await expect(dialog.getByTestId('tile-suggestion').first()).toBeVisible();
    await dialog.getByTestId('tile-add').click();
    const choices = dialog.getByTestId('tile-choices');
    await expect(choices).toBeVisible();
    // Any mix: an accessory's reading and the time.
    await choices.getByRole('checkbox').filter({ hasText: 'Front Door Lock' }).first().click();
    await choices.getByRole('checkbox').filter({ hasText: 'The time and the date' }).click();
    await dialog.getByTestId('tile-add-done').click();
    await expect(dialog.getByTestId('tile-part')).toHaveCount(2);
    await expect(dialog.getByTestId('tile-previews').locator('canvas').first()).toBeVisible();
    await dialog.getByTestId('tile-save').click();
    await expect(dialog).toHaveCount(0);
    // Everything on it that is in a room is at the front door, so it is there.
    await expect(room(page, 'Front Door').locator(CARD)).toHaveCount(1);
    await expect(page.locator(CARD)).toHaveCount(3);
  });

  test('a tile with nothing on it cannot be saved, and the button says why', async ({ page }) => {
    await openDemo(page);
    const dialog = await openNewTile(page);
    await expect(dialog.getByTestId('tile-save')).toBeDisabled();
    await expect(dialog.getByTestId('tile-save')).toHaveText('Add something to show');
  });

  test('two clocks can be told apart by their visible and accessible names', async ({ page }) => {
    await openDemo(page);
    for (const name of ['Study time', 'Tea break']) {
      const dialog = await openNewTile(page);
      await dialog.getByTestId('tile-ready-made-choice').filter({ hasText: 'Clock' }).click();
      await dialog.getByTestId('tile-name').fill(name);
      await dialog.getByTestId('tile-save').click();
      await expect(dialog).toHaveCount(0);
    }
    for (const name of ['Study time', 'Tea break']) {
      await expect(page.locator(CARD).getByText(name, { exact: true })).toBeVisible();
      await expect(page.locator(CARD).getByRole('img', { name: new RegExp(`^${name}`) })).toHaveCount(1);
    }
  });

  test('the room is worked out unless one is chosen, and a chosen room moves the card', async ({ page }) => {
    await openDemo(page);
    const dialog = await openNewTile(page);
    await dialog.getByTestId('tile-add').click();
    await dialog.getByTestId('tile-choices').getByRole('checkbox').filter({ hasText: 'The time and the date' }).click();
    await dialog.getByTestId('tile-add-done').click();
    await dialog.getByTestId('tile-room').selectOption({ label: 'Bedroom' });
    await dialog.getByTestId('tile-save').click();
    await expect(dialog).toHaveCount(0);
    await expect(room(page, 'Bedroom').locator(CARD)).toHaveCount(1);
  });
});

test.describe('the switch on each accessory', () => {
  test('an accessory\'s own menu shows it in Apple Home, as a tile in its room', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'screenshots', 'the panel is opened with a mouse here; the menu is the same on touch');
    await openDemo(page);
    await page.getByText('Locked', { exact: true }).first().click();
    await page.locator('[data-panel-menu]').first().click();
    const item = page.getByRole('menuitemcheckbox', { name: 'Show in Apple Home' });
    await expect(item).toHaveAttribute('aria-checked', 'false');
    await item.click();
    await page.keyboard.press('Escape');
    await expect(room(page, 'Front Door').locator(CARD)).toHaveCount(1);
  });

  test('a tile\'s own menu edits it, and hides it from the room', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'screenshots', 'a right-click menu: touch edits from the opened tile and hides in Edit Layout');
    await openDemo(page);
    const living = room(page, 'Living Room');
    await living.locator(CARD).click({ button: 'right', force: true });
    await expect(page.getByRole('menuitem', { name: 'Edit Tile' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /(?:Show in|Remove from) Apple Home/ })).toHaveCount(0);
    await page.getByRole('menuitem', { name: 'Edit Tile' }).click();
    const dialog = page.getByTestId('tile-dialog');
    await expect(dialog.getByRole('switch', { name: 'Show in Apple Home' })).toBeVisible();
    await expect(dialog.getByTestId('tile-part')).toHaveCount(2);
    // The context menu and the new dialog briefly coexist during handoff.
    // Send Escape once the dialog is the only remaining dismissible layer.
    await expect(page.locator('[role="menu"]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await living.locator(CARD).click({ button: 'right', force: true });
    await page.getByRole('menuitem', { name: 'Hide Tile' }).click();
    await expect(living.locator(CARD)).toHaveCount(0);
  });
});

test.describe('a tile drawn by its own program', () => {
  test('a ready-made tile is drawn by the tile engine in the editor, and stands as a card once saved', async ({ page }) => {
    await openDemo(page);
    const dialog = await openNewTile(page);
    // The gallery's pictures are the engine's own drawings: a sealed program run and painted in a worker.
    const choices = dialog.getByTestId('tile-ready-made-choice');
    await expect(choices.first().locator('[data-tile-program="drawn"]')).toBeVisible({ timeout: 40_000 });
    // Every ready-made tile draws from the demo home, the three that graph its history among them, with nothing left waiting and nothing failed.
    await expect(choices).toHaveCount(12);
    await expect(dialog.locator('[data-tile-program="drawn"]')).toHaveCount(12, { timeout: 40_000 });
    await expect(dialog.locator('[data-tile-program="failed"]')).toHaveCount(0);

    await choices.filter({ hasText: 'Doors and locks' }).click();
    const previews = dialog.getByTestId('tile-previews');
    // One preview: a tile is one picture.
    await expect(previews.locator('[data-tile-program="drawn"]')).toHaveCount(1);
    // What it drew is said in words too: the demo's lock, and that it is locked.
    await expect(previews.locator('img').last()).toHaveAttribute('alt', /Front Door Lock.*Locked/);
    await dialog.getByTestId('tile-save').click();
    await expect(dialog).toBeHidden();

    // By what it says: the demo home may have other tiles drawn by a program.
    const card = page.locator(CARD).filter({ has: page.locator('[data-tile-program="drawn"] img[alt*="Front Door Lock"]') });
    await expect(card).toHaveCount(1);
  });
});

test.describe('a tile that shows whatever is most pressing', () => {
  test('What needs me says what the demo home needs, or that nothing does', async ({ page }) => {
    await openDemo(page);
    const dialog = await openNewTile(page);
    await dialog.getByTestId('tile-ready-made-choice').filter({ hasText: 'What needs me' }).click();
    const picture = dialog.getByTestId('tile-previews').locator('img').last();
    // Whatever the demo home is doing, the tile says one of the things it can say, in words.
    await expect(picture).toHaveAttribute('alt', /Nothing needs you|is open|is unlocked|Not responding|Battery is low|Water at/, { timeout: 40_000 });
  });

  test('its code can be read in Developer Mode, tried as it stands, and not kept unchanged', async ({ page }) => {
    // The demo's person has Developer Mode on.
    await openDemo(page);
    const dialog = await openNewTile(page);
    await dialog.getByTestId('tile-ready-made-choice').filter({ hasText: 'Clock' }).click();
    await dialog.getByTestId('tile-view-code').click();
    const code = page.getByTestId('tile-code-dialog');
    await expect(code.getByTestId('tile-code')).toHaveValue(/export function draw/);
    // The engine ran it against the demo home and found nothing wrong.
    await expect(code.getByTestId('tile-code-problems')).toContainText('Runs, and everything fits', { timeout: 40_000 });
    await expect(code.getByTestId('tile-code-keep')).toBeDisabled();
    // A program that does not parse is said to be wrong, with its line, and cannot be kept.
    await code.getByTestId('tile-code').fill('export function draw( {');
    await expect(code.getByTestId('tile-code-problems')).toContainText(/Line \d+|SyntaxError|error/i, { timeout: 20_000 });
    await expect(code.getByTestId('tile-code-keep')).toBeDisabled();
  });
});
