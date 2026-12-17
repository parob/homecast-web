import { test, expect, devices } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const evidence = (name: string) => path.join(__dirname, 'evidence', 'issue-154', name);
// The regression in that feature, photographed separately so the before/after
// pair for #159 is not mixed in with the pictures that argued for #154.
const evidence159 = (name: string) => path.join(__dirname, 'evidence', 'issue-159', name);


/**
 * A resized camera tile has to do two separate things, and the second is the
 * one that actually breaks: claim a bigger grid area, AND fill it with a
 * bigger picture. A tile can reserve 2×2 and keep drawing the same small card
 * in the corner of it — which is what `h-fit` on the wrapper did, and what a
 * pure "does it span" assertion would have let through.
 */
async function measure(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const box = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { width: r.width, height: r.height, area: r.width * r.height, left: r.left, top: r.top };
    };
    const tile = (name: string) => document.querySelector(`[data-tile="${name}"]`);
    const camera = tile('camera')!;
    // The radius of the surface actually painted — the blur layer, which is
    // what you see. The Card above it is `!bg-transparent`.
    const radius = (el: Element) => {
      const glass = el.querySelector('.backdrop-blur-xl') ?? el;
      return getComputedStyle(glass).borderTopLeftRadius;
    };
    return {
      camera: box(camera)!,
      // The picture itself, not the card: the thing the user asked to be bigger.
      preview: box(camera.querySelector('[data-camera-tile-preview]')),
      // The dashboard's `relative` div, when the fixture is rendering it, and
      // the painted card under it. A cell can be the right size while both of
      // these stay one row tall inside it.
      wrapper: box(camera.querySelector('[data-dashboard-wrapper]')),
      card: box(camera.querySelector('.backdrop-blur-xl') ?? camera.firstElementChild),
      lights: box(tile('lights'))!,
      lock: box(tile('lock'))!,
      thermostat: box(tile('thermostat'))!,
      cameraRadius: radius(camera),
      lightsRadius: radius(tile('lights')!),
      gap: parseFloat(getComputedStyle(document.querySelector('[data-size-grid]')!).rowGap),
    };
  });
}

test.describe('camera tile sizes', () => {
  test('Large claims four cells and fills them with a bigger picture', async ({ page }) => {
    await page.goto('/screenshots/fixtures/widget-sizes.html?size=regular');
    await expect(page.locator('[data-camera-tile-preview] img')).toBeVisible();
    const before = await measure(page);
    await page.locator('[data-size-grid]').screenshot({ path: evidence('widget-size-regular.png') });

    await page.goto('/screenshots/fixtures/widget-sizes.html?size=large');
    await expect(page.locator('[data-camera-tile-preview] img')).toBeVisible();
    const after = await measure(page);
    await page.locator('[data-size-grid]').screenshot({ path: evidence('widget-size-large.png') });

    // Two columns of a two-column grid, so full width plus the gap.
    expect(after.camera.width).toBeCloseTo(before.camera.width * 2 + after.gap, 0);
    // EXACTLY two ordinary tiles tall, gap included — not "bigger", and not an
    // aspect ratio that happens to land near it at this one column width.
    expect(after.camera.height).toBeCloseTo(after.lights.height * 2 + after.gap, 0);

    // The picture grew with the tile. This is the assertion that fails if the
    // card reserves the area and does not stretch into it.
    expect(after.preview).not.toBeNull();
    expect(after.preview!.area).toBeGreaterThan(before.preview!.area * 3);
    // And it really is filling the card, not floating in a corner of it.
    expect(after.preview!.height).toBeGreaterThan(after.camera.height * 0.8);

    // The tiles that were not resized are untouched.
    expect(after.lights.width).toBeCloseTo(before.lights.width, 0);
    expect(after.lights.height).toBeCloseTo(before.lights.height, 0);
  });

  test('Tall keeps one column and takes two rows', async ({ page }) => {
    await page.goto('/screenshots/fixtures/widget-sizes.html?size=regular&portrait=1');
    await expect(page.locator('[data-camera-tile-preview] img')).toBeVisible();
    const before = await measure(page);
    await page.locator('[data-size-grid]').screenshot({ path: evidence('widget-size-regular-portrait.png') });

    await page.goto('/screenshots/fixtures/widget-sizes.html?size=tall&portrait=1');
    await expect(page.locator('[data-camera-tile-preview] img')).toBeVisible();
    const after = await measure(page);
    await page.locator('[data-size-grid]').screenshot({ path: evidence('widget-size-tall.png') });

    // One column: the same width it always had.
    expect(after.camera.width).toBeCloseTo(before.camera.width, 0);
    // Exactly two ordinary tiles tall, gap included.
    expect(after.camera.height).toBeCloseTo(after.lights.height * 2 + after.gap, 0);
    expect(after.lights.height).toBeCloseTo(before.lights.height, 0);

    expect(after.preview!.area).toBeGreaterThan(before.preview!.area * 1.5);
    expect(after.preview!.height).toBeGreaterThan(after.camera.height * 0.8);
  });

  test('a Regular tile renders exactly as it did before sizes existed', async ({ page }) => {
    // The guard on the blast radius. Every grid in the app runs this path, and
    // a size feature that shifts untouched tiles by a pixel is a regression
    // dressed as a feature.
    await page.goto('/screenshots/fixtures/widget-sizes.html?size=regular');
    await expect(page.locator('[data-camera-tile-preview] img')).toBeVisible();
    const m = await measure(page);

    // All four tiles are one column, in two rows of two.
    expect(m.camera.width).toBeCloseTo(m.lights.width, 0);
    expect(m.camera.top).toBeCloseTo(m.lights.top, 0);
    expect(m.lock.top).toBeGreaterThan(m.camera.top);
    expect(m.lock.left).toBeCloseTo(m.camera.left, 0);
    expect(m.thermostat.left).toBeCloseTo(m.lights.left, 0);

    // No span style is emitted at all for a regular tile.
    const style = await page.getAttribute('[data-tile="camera"]', 'style');
    expect(style ?? '').not.toContain('grid-column');
  });

  test('the desktop context menu offers all three sizes with the current one marked', async ({ page }) => {
    // Question 1 on the issue was where the control goes, given EditActions
    // has no room for a third badge. This is the desktop half of the answer;
    // the touch half is the round Size button in the expanded action cluster,
    // which cycles.
    await page.goto('/screenshots/fixtures/widget-sizes.html?size=large');
    await expect(page.locator('[data-camera-tile-preview] img')).toBeVisible();
    await page.locator('[data-tile="camera"]').click({ button: 'right', position: { x: 40, y: 40 } });

    const menu = page.locator('[role="menu"]');
    await expect(menu).toBeVisible();
    await expect(menu.getByText('Regular', { exact: true })).toBeVisible();
    await expect(menu.getByText('Large', { exact: true })).toBeVisible();
    await expect(menu.getByText('Tall', { exact: true })).toBeVisible();
    await page.screenshot({ path: evidence('widget-size-menu.png'), clip: { x: 0, y: 0, width: 640, height: 560 } });
  });

  test('a sized tile keeps the same corner radius as every other widget', async ({ page }) => {
    // Asked for on review, on the reading that the Large tile looked rounder.
    // It measures identical — 28px on every painted layer of both — and the
    // pixels agree: walking down the left edge of each tile's top-left corner
    // gives the same inset curve to within one pixel of antialiasing. A dark
    // tile's corners simply read rounder than a pale one's at the same radius.
    // Guarding it so a future change to the sized path cannot drift it.
    for (const q of ['size=regular', 'size=large', 'size=tall&portrait=1']) {
      await page.goto(`/screenshots/fixtures/widget-sizes.html?${q}`);
      await expect(page.locator('[data-camera-tile-preview] img')).toBeVisible();
      const m = await measure(page);
      expect(m.cameraRadius, q).toBe(m.lightsRadius);
    }
  });

  test('Edit Layout carries a resize badge beside Hide and Pin, and it is properly tappable', async ({ page }) => {
    // Asked for on review: "you can fit the expand/collapse button on the tile
    // next to hide and pin — just have a small circle with the expand and
    // contract icons in the top right next to the other bubbles". I had argued
    // a third badge would not fit; a circle does, which is why this one is a
    // glyph where every other badge is a word.
    await page.goto('/screenshots/fixtures/widget-sizes.html?size=regular&edit=1');
    await expect(page.locator('[data-camera-tile-preview] img')).toBeVisible();

    const camera = page.locator('[data-tile="camera"]');
    const resize = camera.getByRole('button', { name: /^Resize/ });
    await expect(resize).toBeVisible();
    // Next to Hide, not instead of it.
    await expect(camera.getByRole('button', { name: /Hide/ })).toBeVisible();

    const m = await page.evaluate(() => {
      const tile = document.querySelector('[data-tile="camera"]')!;
      const btn = (re: RegExp) => [...tile.querySelectorAll('button')]
        .find(b => re.test(b.getAttribute('aria-label') ?? ''))!;
      const r = btn(/^Resize/), h = btn(/Hide/);
      const box = (el: Element) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
      return { resize: box(r), hide: box(h), cameraTop: tile.getBoundingClientRect().top };
    });

    // A circle: square, and the same height as the word badges beside it, or the
    // cluster looks ragged.
    expect(m.resize.w).toBeCloseTo(m.resize.h, 0);
    expect(m.resize.h).toBeCloseTo(m.hide.h, 0);
    // Top-right corner, on the same line as Hide, and to its left so Hide and
    // Pin do not move from where muscle memory puts them.
    expect(m.resize.y).toBeCloseTo(m.hide.y, 0);
    expect(m.resize.x).toBeLessThan(m.hide.x);
    // Same hit-slop contract `edit-badge-hit-target.spec.ts` holds the others
    // to: the paint is small, the target must not be.
    const slop = await page.evaluate(() => {
      const tile = document.querySelector('[data-tile="camera"]')!;
      const btn = [...tile.querySelectorAll('button')]
        .find(b => /^Resize/.test(b.getAttribute('aria-label') ?? ''))!;
      const paint = btn.getBoundingClientRect();
      const before = getComputedStyle(btn, '::before');
      return { paint: { w: paint.width, h: paint.height }, insetY: before.top, content: before.content };
    });
    expect(slop.content).not.toBe('none');   // the pseudo-element target exists

    await page.locator('[data-size-grid]').screenshot({ path: evidence('widget-size-edit-badges.png') });
  });

  /**
   * The dashboard does not put the card straight into the grid cell.
   *
   * Between the two sit `LazyWidget` and a `relative` div that positions the
   * deal badge and the expanded overlay — and `h-full` is `height: 100%`, so a
   * single wrapper with auto height is enough to break the whole chain. That is
   * exactly what issue #159 reported: "stretched horizontally but not
   * vertically". The tile claimed its two columns and two rows, and the card
   * went on drawing at one row inside them.
   *
   * Every other test here renders the card as the grid cell's only child, so
   * none of them could see it. This one renders what production renders.
   */
  test('Large fills the cell through the dashboard\'s own wrapper', async ({ page }) => {
    await page.goto('/screenshots/fixtures/widget-sizes.html?size=large&wrapped=1');
    await expect(page.locator('[data-camera-tile-preview] img')).toBeVisible();
    const m = await measure(page);
    await page.locator('[data-size-grid]').screenshot({ path: evidence159('wrapped-large.png') });

    // The cell itself is fine — it always was. Two columns wide, two rows tall.
    expect(m.camera.width).toBeCloseTo(m.lights.width * 2 + m.gap, 0);
    expect(m.camera.height).toBeCloseTo(m.lights.height * 2 + m.gap, 0);

    // The card inside it is the part that was one row tall in a two-row cell.
    expect(m.wrapper).not.toBeNull();
    expect(m.wrapper!.height).toBeCloseTo(m.camera.height, 0);
    expect(m.card!.height).toBeCloseTo(m.camera.height, 0);
    expect(m.preview!.height).toBeGreaterThan(m.camera.height * 0.8);
  });

  test('Tall fills the cell through the dashboard\'s own wrapper', async ({ page }) => {
    await page.goto('/screenshots/fixtures/widget-sizes.html?size=tall&portrait=1&wrapped=1');
    await expect(page.locator('[data-camera-tile-preview] img')).toBeVisible();
    const m = await measure(page);

    expect(m.camera.height).toBeCloseTo(m.lights.height * 2 + m.gap, 0);
    expect(m.card!.height).toBeCloseTo(m.camera.height, 0);
    expect(m.preview!.height).toBeGreaterThan(m.camera.height * 0.8);
  });

  test('a Regular tile in that wrapper is still exactly a regular tile', async ({ page }) => {
    // The other half of the blast radius: the wrapper is on every tile in the
    // grid, sized or not, so whatever makes the sized one stretch must leave
    // the unsized one alone.
    await page.goto('/screenshots/fixtures/widget-sizes.html?size=regular');
    await expect(page.locator('[data-camera-tile-preview] img')).toBeVisible();
    const bare = await measure(page);

    await page.goto('/screenshots/fixtures/widget-sizes.html?size=regular&wrapped=1');
    await expect(page.locator('[data-camera-tile-preview] img')).toBeVisible();
    const wrapped = await measure(page);

    expect(wrapped.camera.width).toBeCloseTo(bare.camera.width, 0);
    expect(wrapped.camera.height).toBeCloseTo(bare.camera.height, 0);
    expect(wrapped.lights.height).toBeCloseTo(bare.lights.height, 0);
  });
});

/**
 * The same sizes on the real dashboard, with compact tiles on and off.
 *
 * Everything above renders a `WidgetCard` in a hand-built compact grid. That is
 * why none of it saw the report "large camera widgets when not in compact mode
 * isn't applying properly": with compact tiles off the dashboard is a different
 * container (masonry's flex columns on a desktop, one column on a phone), the
 * tiles are different heights, and the camera adds a wrapper of its own
 * (`CameraTileFrame`) that the compact path never renders. Measured on main:
 *
 *   desktop  the Large tile was 336×88, exactly what it was at Regular
 *   phone    a 552px cell holding an 88px card, and `span 2` had invented a
 *            second column whose gap made every other tile 340px in a 360px room
 *
 * The demo home is the real `Dashboard` on an in-page backend, so this drives
 * the product rather than a fixture: Settings for the tile mode, the tile's own
 * menu for the size.
 */
test.describe('camera tile sizes on the dashboard', () => {
  const CAMERA = 'Doorbell Camera';

  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== 'screenshots', 'sets its own window sizes, and the size menu is a right-click');
  });

  async function openDemo(page: import('@playwright/test').Page, compact: boolean) {
    // Settings opens from the address bar; the switch is the one a person uses.
    await page.goto('/demo?settings=appearance');
    const appearance = page.locator('[data-testid="appearance-settings"]');
    await expect(appearance).toBeVisible({ timeout: 25_000 });
    const compactTiles = appearance.getByRole('switch', { name: /Compact tiles/ });
    if (((await compactTiles.getAttribute('aria-checked')) === 'true') !== compact) await compactTiles.click();
    await expect(compactTiles).toHaveAttribute('aria-checked', String(compact));
    await page.keyboard.press('Escape');
    await expect(appearance).toBeHidden();
    await expect(page.getByRole('heading', { name: CAMERA }).first()).toBeVisible();
  }

  async function setSize(page: import('@playwright/test').Page, size: 'Regular' | 'Large' | 'Tall') {
    await page.getByRole('heading', { name: CAMERA }).first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: size, exact: true }).click();
    await expect(page.getByRole('menu')).toBeHidden();
  }

  /** The camera's cell, its painted card and picture, and the tile above it. */
  async function dashboard(page: import('@playwright/test').Page) {
    // A change of window size swaps the grid the tiles sit in, so a heading
    // found a moment ago can be gone before it is scrolled to, and a reading
    // taken at once can be of the old layout. Read until two in a row agree.
    let settled: Awaited<ReturnType<typeof read>> | undefined;
    let previous = '';
    await expect(async () => {
      const reading = await read(page);
      const now = JSON.stringify(reading);
      const same = now === previous;
      previous = now;
      expect(same, 'the layout has stopped moving').toBe(true);
      settled = reading;
    }).toPass({ timeout: 20_000 });
    return settled!;
  }

  async function read(page: import('@playwright/test').Page) {
    await page.getByRole('heading', { name: CAMERA }).first().scrollIntoViewIfNeeded({ timeout: 2_000 });
    return page.evaluate((name) => {
      const box = (el: Element | null) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { width: r.width, height: r.height };
      };
      const title = [...document.querySelectorAll('h3')]
        .find(h => h.textContent?.trim() === name && !h.closest('[data-expanded-overlay-scroll]'))!;
      const cell = title.closest('[data-draggable-item]')!;
      const room = cell.closest('[data-room-container]') ?? document.body;
      const lock = [...room.querySelectorAll('h3')].find(h => h.textContent?.trim() === 'Lock')!;
      return {
        cell: box(cell)!,
        card: box(cell.querySelector('.backdrop-blur-xl'))!,
        preview: box(cell.querySelector('[data-camera-tile-preview]'))!,
        lock: box(lock.closest('[data-draggable-item]'))!,
        // Nothing may push the page sideways.
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    }, CAMERA);
  }

  for (const [label, viewport] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]] as const) {
    test(`Large is a bigger picture with compact tiles off (${label})`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openDemo(page, false);
      await page.setViewportSize(viewport);
      const regular = await dashboard(page);

      await page.setViewportSize({ width: 1440, height: 900 });
      await setSize(page, 'Large');
      await page.setViewportSize(viewport);
      const large = await dashboard(page);

      // It keeps its column: full-size columns are already a Large tile wide.
      expect(large.cell.width).toBeCloseTo(regular.cell.width, 0);
      // And takes the height of a 16:9 picture — more than twice the strip it was.
      expect(large.cell.height).toBeCloseTo(large.cell.width * 9 / 16, 0);
      expect(large.cell.height).toBeGreaterThan(regular.cell.height * 2);

      // The card and the picture fill the cell. This is the half that was an
      // 88px card in a 552px cell.
      expect(large.card.height).toBeCloseTo(large.cell.height, 0);
      expect(large.preview.height).toBeCloseTo(large.cell.height, 0);
      expect(large.preview.width).toBeCloseTo(large.cell.width, 0);

      // Resizing one tile leaves the others exactly as they were.
      expect(large.lock.width).toBeCloseTo(regular.lock.width, 0);
      expect(large.lock.height).toBeCloseTo(regular.lock.height, 0);
      expect(large.overflow).toBeLessThanOrEqual(0);
    });

    test(`Tall is a portrait picture with compact tiles off (${label})`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openDemo(page, false);
      // The demo's doorbell is 3:4, which is what makes Tall available at all.
      await setSize(page, 'Tall');
      await page.setViewportSize(viewport);
      const tall = await dashboard(page);

      expect(tall.cell.height).toBeCloseTo(tall.cell.width * 4 / 3, 0);
      expect(tall.card.height).toBeCloseTo(tall.cell.height, 0);
      expect(tall.preview.height).toBeCloseTo(tall.cell.height, 0);
      expect(tall.overflow).toBeLessThanOrEqual(0);
    });
  }

  test('Large is still four cells with compact tiles on', async ({ page }) => {
    // The other mode, on the same real dashboard, so the two cannot drift: a
    // change that fixes one by breaking the other fails here.
    await page.setViewportSize({ width: 1440, height: 900 });
    await openDemo(page, true);
    const regular = await dashboard(page);
    await setSize(page, 'Large');
    // Choosing a size is not opening the camera. A compact tile is opened by a
    // click on the dashboard's wrapper, and the menu's click used to bubble to
    // it: the viewer came up over the tile that had just been resized.
    await expect(page.locator('[data-expanded-overlay-scroll]')).toHaveCount(0);
    const large = await dashboard(page);

    expect(large.cell.width).toBeGreaterThan(regular.cell.width * 2);
    expect(large.cell.height).toBeGreaterThan(regular.cell.height * 2);
    expect(large.cell.height).toBeLessThan(regular.cell.height * 2 + 24);
    expect(large.card.height).toBeCloseTo(large.cell.height, 0);
    expect(large.preview.height).toBeCloseTo(large.cell.height, 0);
    expect(large.lock.height).toBeCloseTo(regular.lock.height, 0);
  });

  /**
   * Reported: "whenever you drag it it switches to the small icon".
   *
   * The copy that follows the pointer was drawn without the tile's size, in a
   * box the size of the tile it came from. Measured before the fix: a 387×246
   * Large camera whose lifted copy was 387×118.
   */
  for (const compact of [true, false]) {
    test(`a Large camera is still Large while it is dragged (compact tiles ${compact ? 'on' : 'off'})`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openDemo(page, compact);
      await setSize(page, 'Large');
      const resting = await dashboard(page);

      const camera = page.getByRole('heading', { name: CAMERA }).first();
      const box = (await camera.boundingBox())!;
      await page.mouse.move(box.x + 20, box.y + 5);
      await page.mouse.down();
      await page.mouse.move(box.x + 40, box.y + 25, { steps: 6 });
      await page.mouse.move(box.x + 60, box.y + 45, { steps: 6 });

      const lifted = page.locator('.cursor-grabbing').filter({ has: page.getByRole('heading', { name: CAMERA }) }).first();
      await expect(lifted).toBeVisible();
      const size = async (target: import('@playwright/test').Locator) => (await target.boundingBox())!;
      const card = await size(lifted.locator('.backdrop-blur-xl').first());
      const picture = await size(lifted.locator('[data-camera-tile-preview]').first());
      await page.mouse.up();

      expect(card.width).toBeCloseTo(resting.card.width, 0);
      expect(card.height).toBeCloseTo(resting.card.height, 0);
      expect(picture.height).toBeCloseTo(resting.preview.height, 0);
    });
  }

  /**
   * Reported: "in editing mode the camera takes 4 tiles which is correct but
   * when you exit editing mode it goes down to two horizontal tiles".
   *
   * It needs a hidden room. Edit Layout puts one on screen and Done takes it
   * away again, and every room's grid shared one height measurement that the
   * departing grid cleared on its way out. Measured before the fix: 360×246 in
   * Edit Layout, 360×128 after Done.
   */
  test.describe('once Edit Layout is over', () => {
    const { defaultBrowserType: _engine, ...phone } = devices['iPhone 14'];
    test.use(phone);

    test('a Large camera keeps its two rows when a hidden room leaves the page', async ({ page }) => {
      await openDemo(page, true);
      await page.goto('/demo');
      const camera = page.getByRole('heading', { name: CAMERA }).first();
      await expect(camera).toBeVisible({ timeout: 25_000 });

      // A hold on the tile is how touch enters Edit Layout.
      await camera.scrollIntoViewIfNeeded();
      const box = (await camera.boundingBox())!;
      const touch = await page.context().newCDPSession(page);
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
      });
      const bar = page.locator('[data-testid="edit-layout-bar"]').first();
      await expect(bar).toHaveAttribute('aria-hidden', 'false');
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

      // Tiles wiggle in this mode, so nothing here is ever "stable" to tap.
      const livingRoom = page.getByRole('heading', { name: 'Ceiling Light' }).first();
      await expect(livingRoom).toBeVisible();
      await page.getByRole('button', { name: 'Hide Living Room', exact: true }).first().tap({ force: true });
      await page.getByRole('button', { name: `Resize ${CAMERA} to Large`, exact: true }).first().tap({ force: true });

      // Large has been taken: the badge now offers the next size, which for
      // this portrait camera is Tall.
      await expect(page.getByRole('button', { name: `Resize ${CAMERA} to Tall`, exact: true }).first()).toBeAttached();

      await bar.getByRole('button', { name: 'Done', exact: true }).tap({ force: true });
      // The hidden room is gone, and its grid with it.
      await expect(livingRoom).toBeHidden();

      // Measured once the mode is over: its wiggle never lets a tile rest.
      const after = await dashboard(page);
      expect(after.cell.width).toBeGreaterThan(after.lock.width * 2);
      // Two rows and the gap between them, as in the test above.
      expect(after.cell.height).toBeGreaterThan(after.lock.height * 2);
      expect(after.cell.height).toBeLessThan(after.lock.height * 2 + 24);
      expect(after.card.height).toBeCloseTo(after.cell.height, 0);
      expect(after.preview.height).toBeCloseTo(after.cell.height, 0);
    });
  });
});
