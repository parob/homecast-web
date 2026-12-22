/**
 * A garage door tile says what the door says. It read a blind's position, which
 * a garage door does not have, and showed "Closed" whatever the door was doing.
 */
import { test, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'output', 'garage-door');

test('shows and controls a garage door by its door state', async ({ page }, info) => {
  await page.goto('/screenshots/fixtures/garage-door.html');
  const reading = (name: string) => page.locator(`[data-tile="${name}"] [data-tile-reading]`);
  for (const [name, text] of [
    ['Open', 'Open'], ['Closed', 'Closed'], ['Opening', 'Opening…'], ['Closing', 'Closing…'],
    ['Stopped', 'Stopped'], ['No state', 'Unknown'], ['With a position', '40% open'],
  ]) await expect(reading(name)).toHaveText(text);

  const panel = (name: string) => page.locator(`[data-panel="${name}"]`);
  await expect(panel('Read only').getByTestId('garage-read-only')).toBeVisible();
  // Both buttons whole: beside the round control they have little room.
  const box = async (l: ReturnType<typeof panel>) => (await l.boundingBox())!;
  const outer = await box(panel('Main door'));
  const open = await box(panel('Main door').getByRole('button', { name: 'Open', exact: true }).last());
  expect(open.x + open.width).toBeLessThanOrEqual(outer.x + outer.width - 8);
  await page.screenshot({ path: path.join(OUT, `${info.project.name}.png`), fullPage: true });

  await panel('Main door').getByRole('button', { name: 'Close', exact: true }).click();
  expect(await page.evaluate(() => (window as unknown as { writes: unknown[] }).writes)).toEqual([['Main door', 'target_door_state', 1]]);
});
