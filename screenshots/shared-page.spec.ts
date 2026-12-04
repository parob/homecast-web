// A share link's page: the real dashboard, on a share.
//
// Nothing here mocks an account. The only things the server is asked are the
// public share operations and the share's own socket — and the first thing
// each test checks is that nothing else was.
import { test, expect, Page } from '@playwright/test';
import path from 'node:path';
import { HOME_ID, MY_HOME_ACCESSORIES, SERVICE_GROUPS, MOCK_HOMEKIT_AUTOMATIONS, MOCK_HC_AUTOMATIONS } from './fixtures';

const OUT = process.env.SHOT_DIR || path.resolve('evidence/shared');
const shot = (name: string) => path.join(OUT, name);
const PUBLIC = new Set([
  'GetPublicEntity', 'GetPublicEntityAccessories', 'PublicEntitySetCharacteristic', 'PublicEntitySetServiceGroup',
  'GetPublicEntityHistorySeries', 'GetPublicEntityHistory',
  'GetPublicEntityAutomations', 'GetPublicEntityHcAutomations',
]);

/** An Apple Home automation as the server answers it: every field present, the home's coordinates null. */
function asServed(a: (typeof MOCK_HOMEKIT_AUTOMATIONS)[number]) {
  const t = a.trigger as Record<string, unknown>;
  return {
    __typename: 'HomeKitAutomation', id: a.id, name: a.name, isEnabled: a.isEnabled, lastFireDate: null, homeId: HOME_ID,
    trigger: {
      __typename: 'AutomationTrigger', type: t.type, fireDate: t.fireDate ?? null, recurrence: t.recurrence ?? null,
      timeZone: t.timeZone ?? null, events: [], endEvents: [], conditions: [], recurrences: null, executeOnce: null, activationState: null,
    },
    actions: a.actions.map((x) => ({ __typename: 'AutomationAction', ...x })),
  };
}

/** A Homecast automation as the server answers a link: the card, and nothing else. */
const HC_SERVED = MOCK_HC_AUTOMATIONS.map((row) => {
  const data = JSON.parse(row.dataJson) as { id: string; name: string; enabled: boolean; triggers: { id: string; type: string }[]; actions: { id: string; type: string }[] };
  return {
    __typename: 'StoredEntityInfo', id: row.entityId, entityType: row.entityType, entityId: row.entityId, parentId: null, updatedAt: '2026-12-01T00:00:00Z',
    dataJson: JSON.stringify({
      id: data.id, name: data.name, enabled: data.enabled,
      triggers: data.triggers.map((x) => ({ id: x.id, type: x.type })),
      conditions: { operator: 'and', conditions: [] },
      actions: data.actions.map((x) => ({ id: x.id, type: x.type })),
    }),
  };
});

interface Share {
  entity: Record<string, unknown>;
  payload: Record<string, unknown>;
  /** The passcode that upgrades a view-only link, when it has one. */
  controlPasscode?: string;
}

interface Seen { strays: string[]; writes: Array<Record<string, unknown>>; history: string[]; automations: string[]; problems: string[]; asked: string[] }

/** Open the link. `gone` waits for the no-longer-available page instead of the dashboard. */
async function openShare(page: Page, share: Share, { gone = false }: { gone?: boolean } = {}): Promise<Seen> {
  const seen: Seen = { strays: [], writes: [], history: [], automations: [], problems: [], asked: [] };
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
    seen.asked.push(op);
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
      case 'GetPublicEntityAutomations':
        seen.automations.push(op);
        return answer({ publicEntityAutomations: MOCK_HOMEKIT_AUTOMATIONS.map(asServed) });
      case 'GetPublicEntityHcAutomations':
        seen.automations.push(op);
        return answer({ publicEntityHcAutomations: HC_SERVED });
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
  if (gone) {
    await page.getByText('No Longer Available').waitFor({ state: 'visible', timeout: 20000 });
    return seen;
  }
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

/** The Off | On on the tile with this name. */
const powerOf = (page: Page, name: string) =>
  page.locator(`:has-text("${name}"):has([aria-pressed])`).filter({ visible: true }).last();
const word = (page: Page, name: string, which: 'Off' | 'On') =>
  powerOf(page, name).getByRole('button', { name: which, exact: true });

test('a tile on a link that can control writes through the share', async ({ page }) => {
  const seen = await openShare(page, HOME);
  await expect(word(page, 'Ceiling Fan', 'On')).toHaveAttribute('aria-pressed', 'true');
  await word(page, 'Ceiling Fan', 'Off').click();
  await expect.poll(() => seen.writes.length).toBe(1);
  expect(seen.writes[0]).toMatchObject({
    op: 'PublicEntitySetCharacteristic', shareHash: 'demo-share', accessoryId: 'acc-br-fan', passcode: null,
  });
  await expect(word(page, 'Ceiling Fan', 'Off')).toHaveAttribute('aria-pressed', 'true');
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
  await word(page, 'Ceiling Fan', 'Off').click({ force: true });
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

  await word(page, 'Ceiling Fan', 'Off').click();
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

test('a collection of whole rooms and a single accessory', async ({ page }, info) => {
  const kitchen = inRoom('Kitchen');
  const living = inRoom('Living Room');
  const collection = {
    items: [
      { home_id: HOME_ID, accessory_id: 'acc-fd-lock' },
      { home_id: HOME_ID, room_id: kitchen[0].roomId, room_name: 'Kitchen' },
      { home_id: HOME_ID, room_id: living[0].roomId, room_name: 'Living Room' },
    ],
  };
  const seen = await openShare(page, {
    entity: entity({
      entityType: 'collection', entityId: 'col-downstairs', entityName: 'Downstairs',
      data: JSON.stringify({ payload: JSON.stringify(collection), settings_json: null }),
    }),
    // What the server sends: the single accessory, and whatever is in each room.
    payload: {
      accessories: [...MY_HOME_ACCESSORIES.filter((accessory) => accessory.id === 'acc-fd-lock'), ...kitchen, ...living],
      serviceGroups: [], entityName: 'Downstairs', layout: {},
    },
  });
  // Each room is a section under its own name.
  for (const name of ['Kitchen', 'Living Room']) {
    await expect(page.locator('main').getByText(name, { exact: true }).first()).toBeVisible();
  }
  await page.screenshot({ path: shot(`share-collection-${info.project.name}.png`) });
  expectOnlyTheShare(seen);
});

test('an old link to a room group is no longer available, and asks for nothing more', async ({ page }, info) => {
  const seen = await openShare(page, {
    entity: entity({ entityType: 'room_group', entityId: 'rg-1', entityName: 'Downstairs' }),
    // An older server still answered these with the rooms' accessories.
    payload: { accessories: [...inRoom('Kitchen'), ...inRoom('Living Room')], serviceGroups: [], entityName: 'Downstairs', layout: {} },
  }, { gone: true });
  await page.screenshot({ path: shot(`share-room-group-gone-${info.project.name}.png`) });
  expect(seen.asked).toEqual(['GetPublicEntity']);
  expectOnlyTheShare(seen);
});

test('the page name is the way around on a phone', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone-screenshots', 'the left menu does this on a desktop');
  const seen = await openShare(page, HOME);
  await page.locator('[data-tour="home-selector"]').filter({ visible: true }).first().click();
  await expect(page.getByRole('menuitem', { name: 'Kitchen' })).toBeVisible();
  // A whole home's automations are a page of it, on a link as in the app.
  await expect(page.getByRole('menuitem', { name: 'Automations' })).toBeVisible();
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
  // In the panel's ⋯, where the open panel keeps Analytics since it became one
  // tall control (2026-12-04).
  await page.getByRole('button', { name: 'More for Ceiling Fan' }).filter({ visible: true }).last().click();
  const analytics = page.getByRole('menuitem', { name: 'Analytics' });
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
  // Nor in the panel's ⋯, where it would otherwise be.
  const more = page.getByRole('button', { name: 'More for Ceiling Fan' }).filter({ visible: true });
  if (await more.count()) {
    await more.last().click();
    await expect(page.getByRole('menuitem', { name: 'Analytics' })).toHaveCount(0);
  }
  expect(seen.history).toEqual([]);
  expectOnlyTheShare(seen);
});

/** The Automations page: the row in the left menu, or the page's name on a phone. */
async function openAutomations(page: Page) {
  const row = page.getByTestId('sidebar-automations').filter({ visible: true }).first();
  if (await row.count()) {
    await row.click();
  } else {
    await page.locator('[data-tour="home-selector"]').filter({ visible: true }).first().click();
    await page.getByRole('menuitem', { name: 'Automations', exact: true }).click();
  }
  await page.getByTestId('automations-page').waitFor({ state: 'visible' });
}

test("a home link shows the home's automations, to look at", async ({ page }, info) => {
  const seen = await openShare(page, HOME);
  await openAutomations(page);

  // Both kinds, as the owner's page lays them out.
  await expect(page.getByTestId('automation-hk-auto-1')).toBeVisible();
  await expect(page.getByTestId('automation-hk-auto-2')).toBeVisible();
  await expect(page.locator('[data-testid^="hc-automation-"]')).toHaveCount(1);
  await expect(page.getByText('Motion Light - Living Room')).toBeVisible();
  // Nothing here makes, changes or switches one.
  await expect(page.getByTestId('new-automation-button')).toHaveCount(0);
  for (const toggle of await page.getByTestId('automations-page').getByRole('switch').all()) {
    await expect(toggle).toBeDisabled();
  }
  await page.waitForTimeout(400);
  await page.screenshot({ path: shot(`share-automations-${info.project.name}.png`) });

  // An Apple Home automation opens its details, without Edit or Delete.
  await page.getByTestId('automation-hk-auto-1').click();
  const details = page.getByRole('dialog');
  await expect(details.getByText('Good Morning')).toBeVisible();
  await expect(details.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await expect(details.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  await expect(details.getByRole('switch')).toBeDisabled();
  await expect(details.getByText(/may appear in your Apple Home app/)).toHaveCount(0);
  await page.waitForTimeout(300);
  await page.screenshot({ path: shot(`share-automation-details-${info.project.name}.png`) });
  await page.keyboard.press('Escape');

  // A Homecast one does not open: the link was only sent its card.
  await page.locator('[data-testid^="hc-automation-"]').click();
  await page.waitForTimeout(600);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  expect(seen.automations.sort()).toEqual(['GetPublicEntityAutomations', 'GetPublicEntityHcAutomations']);
  expect(seen.writes).toEqual([]);
  expectOnlyTheShare(seen);
});

test('a link to less than a whole home has no automations, and never asks', async ({ page }) => {
  const seen = await openShare(page, {
    entity: entity({ entityType: 'room', entityId: 'room-kitchen', entityName: 'Kitchen' }),
    payload: { accessories: inRoom('Kitchen'), serviceGroups: [], entityName: 'Kitchen', layout: {} },
  });
  await expect(page.getByTestId('sidebar-automations')).toHaveCount(0);
  await page.waitForTimeout(800);
  expect(seen.automations).toEqual([]);
  expectOnlyTheShare(seen);
});
