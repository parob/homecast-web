/**
 * A tile dropped on the home's own shelf lands where it was let go.
 *
 * It used to fly back. Released on the shelf at the top of the home — the
 * scenes and the roomless accessories — the floating copy travelled all the way
 * back to the slot the drag began in, while the tile in the grid jumped and
 * slid into its new place underneath it. Rooms never did this.
 *
 * The difference was where each grid read its order. A room reads it straight
 * from the Apollo cache and re-renders in the drop's own turn. The home's
 * shelf read it from the home layout query, which hears about a cache write a
 * frame or two later — and in that gap dnd-kit measures the dropped tile to aim
 * its landing animation, found it still in its old slot, and aimed there.
 *
 * Measured frame by frame, because the failure is a motion: every frame from
 * the release on must keep the dragged name within a few pixels of where it
 * settles. The save is held back like a real round trip, which is the case the
 * report came from.
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, overrideSettings } from './mocks';
import { HOME_ID } from './fixtures';

async function open(page: Page) {
  await setupMocks(page);
  // After the mocks, so it runs first: hold layout saves like the network does.
  await page.route(/^https?:\/\/(api\.homecast\.cloud|localhost:8080)\/?$/, async (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      try {
        if (request.postDataJSON()?.operationName === 'UpdateStoredEntityLayout') {
          await new Promise(resolve => setTimeout(resolve, 600));
        }
      } catch { /* not JSON */ }
    }
    await route.fallback();
  });
  await page.goto(`/portal?home=${HOME_ID}`);
  await page.waitForSelector('text=Good Night', { timeout: 30000 });
  await page.waitForTimeout(1000);
}

// A scene's name was a `p[title]` before scene tiles moved onto SceneTile;
// accepting both lets this be run against an older build to see it fail.
const NAME = ':is(h3, p[title])';
const nameIn = (page: Page, name: string) =>
  page.locator(`[data-draggable-item] ${NAME}`, { hasText: new RegExp(`^${name}$`) }).first();
const tileOf = (page: Page, name: string) =>
  nameIn(page, name).locator('xpath=ancestor::*[@data-draggable-item][1]');

/** Drag one tile onto another and trace the name's x on every frame after release. */
async function dropAndTrace(page: Page, moving: string, onto: string) {
  await nameIn(page, moving).scrollIntoViewIfNeeded();
  const from = (await nameIn(page, moving).boundingBox())!;
  const to = (await nameIn(page, onto).boundingBox())!;
  const slot = (await tileOf(page, onto).boundingBox())!;
  await page.mouse.move(from.x + 10, from.y + 5);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y + 5, { steps: 5 });
  await page.mouse.move(to.x + 10, to.y + 5, { steps: 25 });
  await page.waitForTimeout(400);
  await page.evaluate(([name, selector]) => {
    const w = window as unknown as { __trace: number[][] };
    w.__trace = [];
    const start = performance.now();
    const tick = () => {
      // Every copy of the name: the tile in the grid and, while it lasts, the
      // floating one.
      w.__trace.push([...document.querySelectorAll(selector)]
        .filter(el => el.textContent === name)
        .map(el => el.getBoundingClientRect().x));
      if (performance.now() - start < 700) requestAnimationFrame(tick);
    };
    tick();
  }, [moving, NAME] as const);
  await page.mouse.up();
  await page.waitForTimeout(900);
  const trace = await page.evaluate(() => (window as unknown as { __trace: number[][] }).__trace);
  const settled = (await nameIn(page, moving).boundingBox())!.x;
  const landed = (await tileOf(page, moving).boundingBox())!.x;
  return { trace, settled, landed, slot: slot.x };
}

/**
 * The landing is allowed to travel — from wherever the floating copy was let
 * go to the slot it settles in, which is a real distance when the two tiles
 * draw their names at different places. What it may not do is go anywhere
 * outside that span: back towards the slot it came from, or past its own.
 */
function strays({ trace, settled }: { trace: number[][]; settled: number }) {
  const released = trace[0] ?? [];
  const lo = Math.min(settled, ...released) - 8;
  const hi = Math.max(settled, ...released) + 8;
  return trace.flat().filter(x => x < lo || x > hi);
}

// Grouped only: "Group by room" is no longer a setting (it is held on where
// stored settings are read), so there is no ungrouped home to drop into.
for (const grouped of [true]) {
  test(`a scene dropped on the ${grouped ? 'home shelf' : 'ungrouped home'} lands where it was let go`, async ({ page }, info) => {
    test.skip(info.project.name !== 'screenshots', 'Mouse drag');
    overrideSettings({ groupByRoom: grouped, compactMode: false });
    await open(page);

    const run = await dropAndTrace(page, 'Good Night', 'Good Morning');

    expect(Math.abs(run.landed - run.slot), 'it ends up in the slot it was dropped on').toBeLessThan(8);
    expect(strays(run), 'no frame after the release goes back the way it came').toEqual([]);
  });
}

// All lights sat on the home shelf beside Home Mode; it is a scene in the
// Scenes row now, under its short name, and Home Mode is alone on the shelf.
// The drag this guards is the on/off scene's card, which is not SceneCard.
test('an on/off scene dropped in the Scenes row lands where it was let go', async ({ page }, info) => {
  test.skip(info.project.name !== 'screenshots', 'Mouse drag');
  overrideSettings({ groupByRoom: true, compactMode: false });
  await open(page);

  const run = await dropAndTrace(page, 'Lights', 'Good Morning');

  expect(Math.abs(run.landed - run.slot)).toBeLessThan(8);
  expect(strays(run)).toEqual([]);
});
