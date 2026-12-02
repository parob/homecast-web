// A share link's page: the real dashboard, on a share.
//
// Nothing here mocks an account. The only things the server is asked are the
// public share operations and the share's own socket — and the first thing
// each test checks is that nothing else was.
import { test, expect, Page } from '@playwright/test';
import path from 'node:path';
import { HOME_ID, MY_HOME_ACCESSORIES, SERVICE_GROUPS } from './fixtures';

const OUT = process.env.SHOT_DIR || path.resolve('evidence/shared');
const shot = (name: string) => path.join(OUT, name);
const PUBLIC = new Set([
  'GetPublicEntity', 'GetPublicEntityAccessories', 'PublicEntitySetCharacteristic', 'PublicEntitySetServiceGroup',
  'GetPublicEntityHistorySeries', 'GetPublicEntityHistory',
]);

interface Share {
  entity: Record<string, unknown>;
  payload: Record<string, unknown>;
  /** The passcode that upgrades a view-only link, when it has one. */
  controlPasscode?: string;
}

interface Seen { strays: string[]; writes: Array<Record<string, unknown>>; history: string[]; problems: string[] }

async function openShare(page: Page, share: Share): Promise<Seen> {
  const seen: Seen = { strays: [], writes: [], history: [], problems: [] };
  const base = test.info().project.use.baseURL ?? 'http://localhost:8080';
  page.on('console', (message) => {
    const text = message.text();
    if (text.includes('[share]')) seen.problems.push(text.slice(0, 300));
  });
  page.on('pageerror', (error) => seen.problems.push(`pageerror: ${error.message.slice(0, 400)}`));

  await page.route(/^https:\/\/(pagead2\.googlesyndication\.com|www\.googletagmanager\.com)\//, (route) =>
    route.fulfill({ contentType: 'application/javascript', body: '' }));
  await page.addInitScript(() => {
    Object.defineProperty(window, '__HOMECAST_FORCE_CLOUD__', { value: true });
    // A browser that is also signed in: none of this may be read or replaced.
    // The consent choice is the browser's, not an account's: it passes through.
    try {
      window.localStorage.setItem('homecast-token', 'someone-elses-session');
      window.localStorage.setItem('cookie-consent', 'denied');
    } catch { /* sandboxed already */ }
  });

  await page.route(/^https?:\/\/(api\.homecast\.cloud|localhost:8080)\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    // Where the dev server and the API share an origin, a GET is the page
    // fetching itself; anywhere else nothing but GraphQL is the share's to
    // ask: no REST, no uploads, no logs.
    if (req.method() === 'GET' && url.origin === new URL(page.url() === 'about:blank' ? base : page.url()).origin) return route.fallback();
    if (req.method() !== 'POST' || path !== '/') {
      seen.strays.push(`${req.method()} ${path}`);
      return route.fulfill({ status: 404, body: '' });
    }
    const body = req.postDataJSON() as { query?: string; operationName?: string; variables?: Record<string, unknown> };
    const op = body.operationName ?? body.query?.match(/(?:query|mutation)\s+(\w+)/)?.[1] ?? '?';
    const answer = (data: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data }) });
    if (!PUBLIC.has(op)) {
      seen.strays.push(op);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ errors: [{ message: 'Authentication required' }] }) });
    }
    if (req.headers()['authorization']) seen.strays.push(`${op} carried an Authorization header`);
    const unlocked = !!share.controlPasscode && body.variables?.passcode === share.controlPasscode;
    switch (op) {
      case 'GetPublicEntity':
        return answer({ publicEntity: unlocked ? { ...share.entity, role: 'control' } : share.entity });
      case 'GetPublicEntityAccessories':
        return answer({ publicEntityAccessories: JSON.stringify(share.payload) });
      case 'PublicEntitySetCharacteristic':
        seen.writes.push({ op, ...body.variables });
        return answer({ publicEntitySetCharacteristic: { __typename: 'SetCharacteristicResult', success: true, accessoryId: body.variables?.accessoryId, characteristicType: body.variables?.characteristicType, value: body.variables?.value } });
      case 'PublicEntitySetServiceGroup':
        seen.writes.push({ op, ...body.variables });
        return answer({ publicEntitySetServiceGroup: { __typename: 'SetCharacteristicResult', success: true, accessoryId: body.variables?.groupId, characteristicType: body.variables?.characteristicType, value: body.variables?.value } });
      case 'GetPublicEntityHistorySeries':
        seen.history.push(op);
        return answer({ publicEntityHistorySeries: [] });
      case 'GetPublicEntityHistory':
        seen.history.push(op);
        return answer({ publicEntityHistory: [] });
      default:
        return answer({});
    }
  });

  await page.routeWebSocket(/^wss?:\/\/(api\.homecast\.cloud|localhost:8080)\/ws/, (ws) => {
    if (!new URL(ws.url()).pathname.endsWith('/ws/shared')) {
      seen.strays.push(`socket ${new URL(ws.url()).pathname}`);
      ws.close();
      return;
    }
    ws.onMessage((raw) => {
      const message = JSON.parse(raw.toString()) as { type?: string; shareHash?: string };
      if (message.type === 'subscribe') ws.send(JSON.stringify({ type: 'subscribed', shareHash: message.shareHash }));
      if (message.type === 'ping') ws.send(JSON.stringify({ type: 'pong' }));
    });
  });

  await page.goto('/s/demo-share');
  await page.locator('[data-share-label]').filter({ visible: true }).first().waitFor({ state: 'visible', timeout: 20000 });
  await page.waitForTimeout(1500);
  return seen;
}

const entity = (over: Record<string, unknown> = {}) => ({
  __typename: 'PublicEntity', entityType: 'home', entityId: HOME_ID, entityName: 'My Home', role: 'control',
  requiresPasscode: false, canUpgradeWithPasscode: false, data: null, analyticsEnabled: false, ...over,
});

const HOME: Share = {
  entity: entity(),
  payload: { accessories: MY_HOME_ACCESSORIES, serviceGroups: SERVICE_GROUPS, entityName: 'My Home', layout: {} },
};

const inRoom = (name: string) => MY_HOME_ACCESSORIES.filter((accessory) => accessory.roomName === name);
const label = (page: Page) => page.locator('[data-share-label]').filter({ visible: true }).first();

function expectOnlyTheShare(seen: Seen) {
  expect(seen.strays, 'asked the server for something a link holder has no right to').toEqual([]);
  expect(seen.problems, 'the dashboard asked the share for something it has no answer to').toEqual([]);
}

test('home, can control', async ({ page }, info) => {
  const seen = await openShare(page, HOME);
  await expect(label(page)).toContainText('Shared');
  await expect(label(page)).toContainText('Can control');
  // What an account has and a link does not.
  await expect(page.locator('[data-tour="header-menu"]')).toHaveCount(0);
  await expect(page.locator('[data-native-header="search"]')).toHaveCount(0);
  await expect(page.getByTestId('sidebar-automations')).toHaveCount(0);
  await expect(page.getByText('Close all blinds')).toHaveCount(0);
  // Still the share's address, and the other session's token is where it was.
  expect(new URL(page.url()).pathname).toBe('/s/demo-share');
  const tokens = await page.evaluate(() => {
    // The page's own `localStorage` is the share's; a same-origin frame still has the browser's.
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    const real = frame.contentWindow!.localStorage;
    return { real: real.getItem('homecast-token'), realKeys: Object.keys(real), page: window.localStorage.getItem('homecast-token') };
  });
  expect(tokens.real).toBe('someone-elses-session');
  expect(tokens.page).toBe('share');
  // Nothing of the shared home was left behind in this browser.
  expect(tokens.realKeys.filter((key) => key !== 'homecast-token' && key !== 'cookie-consent')).toEqual([]);
  await page.screenshot({ path: shot(`share-home-${info.project.name}.png`) });

  await label(page).getByRole('button').first().click();
  await expect(page.getByText('Shared with you by link')).toBeVisible();
  await expect(page.getByText('Live', { exact: true })).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: shot(`share-home-open-${info.project.name}.png`) });
  expectOnlyTheShare(seen);
});

/** The switch on the tile with this name. */
const switchOn = (page: Page, name: string) =>
  page.locator(`:has-text("${name}"):has([role="switch"])`).filter({ visible: true }).last().getByRole('switch');

test('a tile on a link that can control writes through the share', async ({ page }) => {
  const seen = await openShare(page, HOME);
  const fan = switchOn(page, 'Ceiling Fan');
  await expect(fan).toHaveAttribute('aria-checked', 'true');
  await fan.click();
  await expect.poll(() => seen.writes.length).toBe(1);
  expect(seen.writes[0]).toMatchObject({
    op: 'PublicEntitySetCharacteristic', shareHash: 'demo-share', accessoryId: 'acc-br-fan', passcode: null,
  });
  await expect(fan).toHaveAttribute('aria-checked', 'false');
  expectOnlyTheShare(seen);
});

test('view only, then unlocked with the passcode', async ({ page }, info) => {
  const seen = await openShare(page, {
    ...HOME,
    entity: entity({ role: 'view', canUpgradeWithPasscode: true }),
    controlPasscode: 'letmein',
  });
  await expect(label(page)).toContainText('View only');
  const unlock = label(page).getByRole('button', { name: 'Unlock' });
  await expect(unlock).toBeVisible();
  await page.screenshot({ path: shot(`share-view-${info.project.name}.png`) });

  // Nothing is sent for a tile a view-only link cannot control.
  await switchOn(page, 'Ceiling Fan').click({ force: true });
  await page.waitForTimeout(600);
  expect(seen.writes).toEqual([]);

  await unlock.click();
  await page.getByPlaceholder('Passcode').fill('wrong');
  await page.getByRole('dialog').getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByText("That passcode doesn't unlock control.")).toBeVisible();
  await page.screenshot({ path: shot(`share-unlock-${info.project.name}.png`) });

  await page.getByPlaceholder('Passcode').fill('letmein');
  await page.getByRole('dialog').getByRole('button', { name: 'Unlock' }).click();
  await expect(label(page)).toContainText('Can control', { timeout: 15000 });
  await expect(label(page).getByRole('button', { name: 'Unlock' })).toHaveCount(0);

  await switchOn(page, 'Ceiling Fan').click();
  await expect.poll(() => seen.writes.length).toBe(1);
  expect(seen.writes[0]).toMatchObject({ accessoryId: 'acc-br-fan', passcode: 'letmein' });
  expectOnlyTheShare(seen);
});

test('a room', async ({ page }, info) => {
  const seen = await openShare(page, {
    entity: entity({ entityType: 'room', entityId: 'room-bedroom', entityName: 'Bedroom' }),
    payload: { accessories: inRoom('Bedroom'), serviceGroups: [], entityName: 'Bedroom', layout: {} },
  });
  await page.screenshot({ path: shot(`share-room-${info.project.name}.png`) });
  expectOnlyTheShare(seen);
});

test('one accessory', async ({ page }, info) => {
  const seen = await openShare(page, {
    entity: entity({ entityType: 'accessory', entityId: 'acc-br-fan', entityName: 'Ceiling Fan' }),
    payload: { accessories: MY_HOME_ACCESSORIES.filter((accessory) => accessory.id === 'acc-br-fan'), entityName: 'Ceiling Fan', layout: {} },
  });
  await page.screenshot({ path: shot(`share-accessory-${info.project.name}.png`) });
  expectOnlyTheShare(seen);
});

test('a collection with groups', async ({ page }, info) => {
  const collection = {
    groups: [{ id: 'g-evening', name: 'Evening' }, { id: 'g-morning', name: 'Morning' }],
    items: [
      { accessory_id: 'acc-fd-lock' },
      { accessory_id: 'acc-lr-lamp', group_id: 'g-evening' },
      { accessory_id: 'acc-br-blinds', group_id: 'g-evening' },
      { accessory_id: 'acc-ki-coffee', group_id: 'g-morning' },
      { accessory_id: 'acc-br-fan', group_id: 'g-morning' },
    ],
  };
  const ids = new Set(collection.items.map((item) => item.accessory_id));
  const seen = await openShare(page, {
    entity: entity({
      entityType: 'collection', entityId: 'col-routine', entityName: 'Routine',
      data: JSON.stringify({ payload: JSON.stringify(collection), settings_json: null }),
    }),
    payload: { accessories: MY_HOME_ACCESSORIES.filter((accessory) => ids.has(accessory.id)), serviceGroups: [], entityName: 'Routine', layout: {} },
  });
  await page.screenshot({ path: shot(`share-collection-${info.project.name}.png`) });
  expectOnlyTheShare(seen);
});

test('the page name is the way around on a phone', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone-screenshots', 'the left menu does this on a desktop');
  const seen = await openShare(page, HOME);
  await page.locator('[data-tour="home-selector"]').filter({ visible: true }).first().click();
  await expect(page.getByRole('menuitem', { name: 'Kitchen' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Automations' })).toHaveCount(0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: shot(`share-menu-${info.project.name}.png`) });
  await page.getByRole('menuitem', { name: 'Kitchen' }).click();
  await page.waitForTimeout(1200);
  expect(new URL(page.url()).pathname).toBe('/s/demo-share');
  await page.screenshot({ path: shot(`share-room-view-${info.project.name}.png`) });
  expectOnlyTheShare(seen);
});

test('a tile opens the same panel', async ({ page }, info) => {
  const seen = await openShare(page, HOME);
  await page.getByText('Ceiling Fan', { exact: true }).filter({ visible: true }).first().click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: shot(`share-expanded-${info.project.name}.png`) });
  expectOnlyTheShare(seen);
});

test('analytics, when the owner has opened it to links', async ({ page }, info) => {
  const seen = await openShare(page, { ...HOME, entity: entity({ analyticsEnabled: true }) });
  await page.getByText('Ceiling Fan', { exact: true }).filter({ visible: true }).first().click();
  // The panel's own button: the status row under it has one too, behind the scrim.
  const analytics = page.locator('button[aria-label="Analytics"].rounded-full').filter({ visible: true }).last();
  await expect(analytics).toBeVisible();
  await analytics.click();
  // Read with the share, never with an account.
  await expect.poll(() => seen.history.length).toBeGreaterThan(0);
  await page.waitForTimeout(800);
  await page.screenshot({ path: shot(`share-analytics-${info.project.name}.png`) });
  expectOnlyTheShare(seen);
});

test('no analytics unless the owner has opened it', async ({ page }) => {
  const seen = await openShare(page, HOME);
  await page.getByText('Ceiling Fan', { exact: true }).filter({ visible: true }).first().click();
  await page.waitForTimeout(800);
  await expect(page.getByRole('button', { name: 'Analytics' })).toHaveCount(0);
  expect(seen.history).toEqual([]);
  expectOnlyTheShare(seen);
});
