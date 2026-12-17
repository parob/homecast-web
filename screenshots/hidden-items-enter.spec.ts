/**
 * Entering Edit Layout should bring the hidden items in, not blink them on.
 *
 * The mirror of `hidden-items-exit.spec.ts`. Done fades the revealed tiles away
 * over HIDDEN_EXIT_MS; entering still mounts them in a single frame, at full
 * strength, while the bar above them slides in and every badge on them scales
 * up. Half the screen arrives with no motion at all in the middle of a
 * transition that is otherwise animated.
 *
 * Asserts the same shape as the exit test rather than a number: that there
 * exists a frame where the revealed tile is ALREADY THERE and PART WAY IN. A
 * cut has no such frame — absent, then whole — so this fails on the old code
 * for the right reason.
 *
 * Sampled per animation frame from inside the page, for the reasons the exit
 * test gives: the whole entrance is shorter than a locator round trip, and
 * React's commit puts a variable delay between the tap and the first paint.
 */
import { test, expect, type Page } from '@playwright/test';
import { setupMocks, overrideEntityLayouts } from './mocks';
import { HOME_ID } from './fixtures';

const LIVING_ROOM = 'room-living-room';
const CEILING_LIGHT = 'acc-lr-ceiling';

const tile = (page: Page, name: string) =>
  page.locator('main').getByText(name, { exact: true }).first();

const tileCount = (page: Page, name: string) =>
  page.locator('main').getByText(name, { exact: true });

/**
 * Choose Edit Layout and watch one element arrive, frame by frame.
 *
 * The menu is opened by Playwright — it is not part of what is being measured —
 * but the menu item is clicked from inside the page so that sampling starts in
 * the same task as the click. `find` returns the element once it exists, so the
 * frames before it mounts are simply not recorded.
 */
async function opacitiesWhileArriving(page: Page, find: string) {
  return page.evaluate(async (findSrc: string) => {
    const locate = new Function(`return (${findSrc})`)() as () => HTMLElement | null;
    const item = Array.from(document.querySelectorAll('[role="menuitem"]'))
      .find(n => n.textContent?.trim() === 'Edit') as HTMLElement | undefined;
    if (!item) throw new Error('no Edit Layout menu item — is the ⋮ menu open?');

    // A busy device can spend longer than the old 260ms cleanup timer before
    // the first paint. Delay that paint, then sample normal browser frames.
    const delayFirstPaint = new MutationObserver(() => {
      if (!document.documentElement.hasAttribute('data-hidden-entering')) return;
      delayFirstPaint.disconnect();
      const until = performance.now() + 350;
      while (performance.now() < until) { /* simulate a busy main thread */ }
    });
    delayFirstPaint.observe(document.documentElement, {
      attributes: true, attributeFilter: ['data-hidden-entering'],
    });
    const seen: number[] = [];
    const t0 = performance.now();
    item.click();
    await new Promise<void>(resolve => {
      const step = () => {
        const el = locate();
        if (el && document.body.contains(el)) seen.push(parseFloat(getComputedStyle(el).opacity));
        if (performance.now() - t0 < 1500) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
    delayFirstPaint.disconnect();
    return { seen, stillThere: !!locate() };
  }, find);
}

/** The layer that actually paints the tile, not the Card — see the exit test. */
const GLASS_OF_CEILING_LIGHT = `() => {
  const label = Array.from(document.querySelectorAll('main h3'))
    .find(n => n.textContent?.trim() === 'Ceiling Light');
  const content = label?.closest('[data-hidden-item="true"]');
  const glass = content?.parentElement?.firstElementChild;
  return glass?.matches('[data-hidden-item="true"]') ? glass : null;
}`;

test.describe('hidden items on the way into Edit Layout', () => {
  test('Edit Layout fades the revealed tile in instead of cutting it', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone-screenshots', 'Touch only — Edit Layout is a touch mode');

    overrideEntityLayouts({
      [`room:${LIVING_ROOM}`]: { visibility: { hiddenAccessoriesHome: [CEILING_LIGHT], hiddenAccessoriesRoom: [] } },
    });
    await setupMocks(page);

    await page.goto(`/portal?home=${HOME_ID}`);
    await page.waitForTimeout(3500);
    await expect(tile(page, 'Coffee Maker')).toBeVisible();
    await expect(tileCount(page, 'Ceiling Light')).toHaveCount(0);

    await page.locator('[data-tour="header-menu"]').click();
    await expect(page.getByRole('menuitem', { name: 'Edit', exact: true })).toBeVisible();

    const { seen, stillThere } = await opacitiesWhileArriving(page, GLASS_OF_CEILING_LIGHT);

    expect(seen.length, 'the hidden tile never appeared after Edit Layout').toBeGreaterThan(0);
    expect(
      seen.some(o => o > 0.02 && o < 0.98),
      `the tile should be caught part way in; saw ${JSON.stringify(seen)}`,
    ).toBe(true);
    expect(stillThere, 'and it has to actually stay').toBe(true);
    await expect(page.locator('[data-testid="edit-layout-bar"]')).toBeVisible();
  });

  /**
   * A revealed hidden ROOM arrives as one thing, heading and tiles together —
   * the mirror of the exit test's second case, and not covered by the first:
   * hiding a room takes the whole section, so its own tiles need not be hidden
   * and are marked nowhere.
   */
  test('Edit Layout fades a revealed room in with everything in it', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone-screenshots', 'Touch only — Edit Layout is a touch mode');

    overrideEntityLayouts({ [`home:${HOME_ID}`]: { visibility: { hiddenRoomsHome: ['room-kitchen'], hiddenRoomsMenu: [] } } });
    await setupMocks(page);

    await page.goto(`/portal?home=${HOME_ID}`);
    await page.waitForTimeout(3500);
    await expect(tile(page, 'Thermostat')).toBeVisible();
    await expect(tileCount(page, 'Coffee Maker')).toHaveCount(0);

    await page.locator('[data-tour="header-menu"]').click();
    await expect(page.getByRole('menuitem', { name: 'Edit', exact: true })).toBeVisible();

    const { seen, stillThere } = await opacitiesWhileArriving(
      page,
      `() => document.querySelector('main [data-room-name="Kitchen"][data-hidden-item="true"]')`,
    );

    expect(seen.length, 'the hidden room never appeared after Edit Layout').toBeGreaterThan(0);
    expect(
      seen.some(o => o > 0.02 && o < 0.98),
      `the room should be caught part way in; saw ${JSON.stringify(seen)}`,
    ).toBe(true);
    expect(stillThere, 'and it has to actually stay').toBe(true);
    await expect(tile(page, 'Coffee Maker')).toBeVisible();
  });

  /**
   * …and the space they take, which is the other half and a separate mechanism.
   *
   * Two hidden tiles in the FIRST room, so revealing them adds a row to that
   * room's grid and every room below it has to move. Measured on this fixture,
   * that move was 128px in a single frame — the tile faded in politely while
   * four rooms jumped underneath it.
   *
   * The assertion is the same shape as the others: a frame where the room below
   * is neither where it started nor where it ends up. A jump has no such frame.
   */
  for (const delayFirstPaint of [0, 400]) {
    test(`the rooms below a revealed row move over time${delayFirstPaint ? ' after a delayed first paint' : ', not in one frame'}`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'iphone-screenshots', 'Touch only — Edit Layout is a touch mode');

      overrideEntityLayouts({
        ['room:room-bedroom']: { visibility: { hiddenAccessoriesHome: ['acc-br-blinds', 'acc-br-fan'], hiddenAccessoriesRoom: [] } },
      });
      await setupMocks(page);

      await page.goto(`/portal?home=${HOME_ID}`);
      await page.waitForTimeout(3500);
      // Fail loudly if the home never rendered, rather than reading an empty
      // screen as "the accessories were hidden".
      await expect(page.locator('main [data-room-name="Front Door"]')).toBeVisible();
      await expect(tileCount(page, 'Ceiling Fan')).toHaveCount(0);

      await page.locator('[data-tour="header-menu"]').click();
      await expect(page.getByRole('menuitem', { name: 'Edit', exact: true })).toBeVisible();

      // The room directly below the one that grows. Its top is the whole
      // measurement: it starts at one value and ends at another ~128px lower.
      const frames = await page.evaluate(async (delayMs: number) => {
        const top = () => {
          const el = document.querySelector('main [data-room-name="Front Door"]');
          return el ? Math.round((el as HTMLElement).getBoundingClientRect().top * 10) / 10 : null;
        };
        const item = Array.from(document.querySelectorAll('[role="menuitem"]'))
          .find(n => n.textContent?.trim() === 'Edit') as HTMLElement | undefined;
        if (!item) throw new Error('no Edit Layout menu item — is the ⋮ menu open?');

        const seen: Array<{ at: number; top: number }> = [];
        const t0 = performance.now();
        // Watch it at a fifth of its speed. The curve moves furthest first, so
        // about 95% of the 128px happens in the first ~50ms of 260ms — and a
        // loaded CI runner spaces frames 64–117ms apart, so a sample landing
        // part way down was luck (it failed main's run for #357, and #359).
        // Slowing the transition itself keeps the question the same — does the
        // room move over time, or jump? — and a jump has no transition to slow.
        // Safe because the app ends the move on the transition's own `finished`
        // (`playHeightChanges`), not on a timer that a slower run would outlast.
        // The read of `height` creates the transition now rather than at the
        // next style recalc, which is when the browser would create it anyway.
        const slowDown = new MutationObserver(() => {
          for (const el of Array.from(document.querySelectorAll('[data-room-container]')) as HTMLElement[]) {
            if (!el.style.transition.startsWith('height')) continue;
            void getComputedStyle(el).height;
            for (const animation of el.getAnimations()) {
              if ('transitionProperty' in animation && animation.transitionProperty === 'height') animation.playbackRate = 0.2;
            }
          }
        });
        slowDown.observe(document.querySelector('main')!, {
          attributes: true, attributeFilter: ['style'], subtree: true,
        });
        // This transition starts during the React commit. A cleanup timer can
        // expire before its first paint on a busy device; make that deterministic.
        const delayPaint = new MutationObserver(() => {
          if (!delayMs || !Array.from(document.querySelectorAll('[data-room-container]'))
            .some(el => (el as HTMLElement).style.transition.startsWith('height'))) return;
          delayPaint.disconnect();
          const until = performance.now() + delayMs;
          while (performance.now() < until) { /* simulate work before paint */ }
        });
        if (delayMs) delayPaint.observe(document.querySelector('main')!, {
          attributes: true, attributeFilter: ['style'], subtree: true,
        });
        item.click();
        await new Promise<void>(resolve => {
          const step = () => {
            const t = top();
            if (t !== null) seen.push({ at: Math.round(performance.now() - t0), top: t });
            // Long enough for the slowed move (1.3s) to land after the click
            // and a delayed first paint, so the last sample is where it ends.
            if (performance.now() - t0 < 2500) requestAnimationFrame(step);
            else resolve();
          };
          requestAnimationFrame(step);
        });
        delayPaint.disconnect();
        slowDown.disconnect();
        return seen;
      }, delayFirstPaint);
      const tops = frames.map(frame => frame.top);

      expect(tops.length, 'Front Door was never on the page').toBeGreaterThan(0);
      const start = tops[0];
      const end = tops[tops.length - 1];
      expect(end - start, 'the revealed row should have pushed the room below it down').toBeGreaterThan(40);
      expect(
        tops.some(t => t > start + 4 && t < end - 4),
        `the room below should be caught part way down; saw ${JSON.stringify(frames)}`,
      ).toBe(true);
      await expect.poll(() => page.locator('[data-room-container], [data-drop-container]').evaluateAll(
        elements => elements.every(el => !(el as HTMLElement).style.height),
      )).toBe(true);
    });
  }
});
