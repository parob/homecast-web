/**
 * Playwright interceptors for WebSocket, GraphQL, and auth.
 *
 * Sets up all network mocks so the app renders with fixture data
 * without needing a running server or relay.
 */

import { Page } from '@playwright/test';
import {
  HOME_ID, SHARED_HOME_ID, USER_ID,
  HOMES, CACHED_HOMES,
  MY_HOME_ROOMS, SHARED_HOME_ROOMS,
  MY_HOME_ACCESSORIES, SHARED_HOME_ACCESSORIES,
  SCENES, SERVICE_GROUPS,
  HOME_MEMBERS, COLLECTIONS,
  MOCK_USER, MOCK_SETTINGS, MOCK_ACCOUNT,
  MOCK_ACCESS_TOKENS, MOCK_WEBHOOKS, MOCK_WEBHOOK_DELIVERIES,
  MOCK_AUTHORIZED_APPS, MOCK_ENTITY_ACCESS, MOCK_SHARING_INFO,
  MOCK_DEALS, MOCK_DEAL_PRICE_HISTORY,
  MOCK_HC_AUTOMATIONS, MOCK_HOMEKIT_AUTOMATIONS,

  MOCK_VIRTUAL_ACCESSORIES,
  MOCK_VIRTUAL_STATES,
  HELPER_ACCESSORIES,
} from './fixtures';

// ── Auth ─────────────────────────────────────────────────────────────────────

const FAKE_JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJhYWFhYWFhYS1hYWFhLWFhYWEtYWFhYS1hYWFhYWFhYWFhYWEiLCJleHAiOjk5OTk5OTk5OTl9.mock';

export async function injectAuth(page: Page) {
  await page.addInitScript((token) => {
    localStorage.setItem('homecast-token', token);
    localStorage.setItem('homecast-device-id', 'web_mock-device-id');
    // Pre-select My Home so the dashboard opens to it (matches ?home= param)
    localStorage.setItem('homecast-selected-home', '11111111-1111-1111-1111-111111111111');
    // Dismiss cookie consent banner for screenshots
    localStorage.setItem('cookie-consent', 'granted');
  }, FAKE_JWT);
}

// ── GraphQL ──────────────────────────────────────────────────────────────────

/** Extract the operation name from a GraphQL query string. */
function extractOperationName(query: string): string | null {
  const match = query.match(/(?:query|mutation|subscription)\s+(\w+)/);
  return match?.[1] ?? null;
}

export async function mockGraphQL(page: Page) {
  // Match both production (api.homecast.cloud) and local dev (localhost:8080) GraphQL endpoints
  await page.route(/^https?:\/\/(api\.homecast\.cloud|localhost:8080)\/?$/, async (route) => {
    const request = route.request();
    if (request.method() !== 'POST') {
      return route.fallback();
    }

    let body: { query?: string; operationName?: string; variables?: Record<string, unknown> };
    try {
      body = request.postDataJSON();
    } catch {
      return route.fallback();
    }

    const opName = body.operationName ?? extractOperationName(body.query ?? '');
    const data = resolveGraphQL(opName, body.variables);

    if (data !== undefined) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data }),
      });
    }

    // Unknown query — return empty data so the app doesn't crash
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: {} }),
    });
  });
}

function resolveGraphQL(
  opName: string | null,
  variables?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  switch (opName) {
    // The dashboard uses WebSocket reads; the editor's pickers use GraphQL.
    // Both must see the same fixtures or a picker can pass while always empty.
    case 'GetHomes':
      return { homes: effectiveHomes() };

    case 'GetAccessories':
      return handleWsRequest('accessories.list', variables ?? {});

    case 'GetScenes':
      return handleWsRequest('scenes.list', variables ?? {});

    case 'GetServiceGroups':
      return handleWsRequest('serviceGroups.list', variables ?? {});

    case 'GetMe':
      return { me: accountTypeOverride ? { ...MOCK_USER, accountType: accountTypeOverride } : MOCK_USER };

    case 'GetSettings':
      return { settings: getEffectiveSettings() };

    case 'GetAccount':
      return { account: accountTypeOverride ? { ...MOCK_ACCOUNT, accountType: accountTypeOverride } : MOCK_ACCOUNT };

    case 'GetTrialOffer':
      return { account: { __typename: 'AccountInfo', trialDays: accountTypeOverride === 'free' ? 14 : 0 } };
    case 'RecordSetupEvent':
      return { recordSetupEvent: true };
    case 'SendMacSetupLink':
      return { sendMacSetupLink: { __typename: 'AuthResult', success: true, error: null } };

    case 'GetSessions':
      // An account given no homes has no relay either; with one signed in the
      // dashboard believes something is serving it and shows an empty home.
      if (homesOverride && homesOverride.length === 0 && !keepRelaySession) return { sessions: [] };
      return {
        sessions: [
          {
            id: 'session-relay',
            deviceId: 'mac_relay-1',
            name: 'Mac (Relay)',
            sessionType: 'device',
            lastSeenAt: new Date().toISOString(),
            homeIds: [HOME_ID],
          },
        ],
      };

    case 'GetAccessTokens':
      return { accessTokens: MOCK_ACCESS_TOKENS };

    case 'GetCollections':
      if (noCollections) return { collections: [] };
      return {
        collections: COLLECTIONS.map((c) => {
          const data = JSON.parse(c.dataJson);
          return { id: c.entityId, name: data.name, payload: c.dataJson, createdAt: c.updatedAt };
        }),
      };

    case 'GetStoredEntities':
      // The home view never asks for a room's layout by id — it bulk-fetches
      // every room row here and writes them into the cache itself. So a layout
      // seeded with overrideEntityLayouts has to come back from this query too,
      // or it only ever reaches the room's own view.
      return {
        storedEntities: [...COLLECTIONS, ...overriddenStoredEntities(variables?.entityType as string)],
      };

    case 'GetStoredEntityLayout':
      return { storedEntityLayout: getEntityLayout(variables?.entityType as string, variables?.entityId as string) };

    case 'GetPendingInvitations':
      return { pendingInvitations: [] };

    case 'GetHomeMembers':
      return { homeMembers: HOME_MEMBERS };

    case 'GetCachedHomes':
      return { cachedHomes: homesOverride ? [] : CACHED_HOMES };

    case 'GetUserBackgrounds':
      return { userBackgrounds: [] };

    case 'GetBackgroundPresets':
      return { backgroundPresets: [] };

    case 'GetAuthorizedApps':
      return { authorizedApps: MOCK_AUTHORIZED_APPS };

    case 'GetWebhooks':
      return { webhooks: MOCK_WEBHOOKS };

    case 'GetWebhook':
      return { webhook: MOCK_WEBHOOKS[0] };

    case 'GetWebhookDeliveryHistory':
      return { webhookDeliveryHistory: { deliveries: MOCK_WEBHOOK_DELIVERIES, totalCount: MOCK_WEBHOOK_DELIVERIES.length } };

    case 'GetWebhookEventTypes':
      return { webhookEventTypes: [
        { id: 'evt-1', eventType: 'state.changed', displayName: 'State Changed', description: 'A device state changed', category: 'device', isActive: true },
        { id: 'evt-2', eventType: 'webhook.test', displayName: 'Test Event', description: 'Manual test event', category: 'system', isActive: true },
      ] };

    case 'GetMySharedHomes':
      return { mySharedHomes: [] };

    case 'GetEntityAccess':
      return { entityAccess: MOCK_ENTITY_ACCESS };

    case 'GetSharingInfo':
      return { sharingInfo: MOCK_SHARING_INFO };

    case 'GetMySharedEntities':
      return { mySharedEntities: MOCK_ENTITY_ACCESS };

    case 'GetSharedEntities':
      return { sharedEntities: MOCK_ENTITY_ACCESS };

    case 'GetActiveDeals':
      return { activeDeals: MOCK_DEALS };

    case 'GetDealPriceHistory':
      return { dealPriceHistory: MOCK_DEAL_PRICE_HISTORY[(variables?.dealId as string)] ?? [] };

    case 'TrackDealClick':
      return { trackDealClick: true };

    // HomeKit native automations
    case 'GetAutomations':
      return { automations: MOCK_HOMEKIT_AUTOMATIONS };

    // Homecast automations
    case 'HcAutomations':
      return { hcAutomations: MOCK_HC_AUTOMATIONS };

    case 'VirtualAccessories':
      // Virtual accessories belong to a home; an account with none has none.
      if (homesOverride && homesOverride.length === 0) return { virtualAccessories: [] };
      return { virtualAccessories: MOCK_VIRTUAL_ACCESSORIES };

    case 'SaveHcAutomation':
      return { saveHcAutomation: MOCK_HC_AUTOMATIONS[0] };

    case 'DeleteHcAutomation':
      return { deleteHcAutomation: true };

    // Mutations that may fire on load
    case 'SyncEntities':
      return { syncEntities: { success: true, syncedCount: 0 } };

    case 'UpdateSettings':
      // Echo the saved settings back, as the server does. The dashboard writes
      // them into its cache from this answer; without them a save changed
      // nothing it could read, and the welcome screen reopened after "Skip".
      return {
        updateSettings: {
          success: true,
          settings: typeof variables?.data === 'string' ? { data: variables.data } : null,
        },
      };

    default:
      return undefined;
  }
}

// ── WebSocket ────────────────────────────────────────────────────────────────

export async function mockWebSocket(page: Page) {
  // Match both production (api.homecast.cloud) and local dev (localhost:8080) WebSocket endpoints
  await page.routeWebSocket(/^wss?:\/\/(api\.homecast\.cloud|localhost:8080)\/ws/, (ws) => {
    // Send connected message
    ws.send(JSON.stringify({
      type: 'connected',
      serverInstanceId: 'mock-1',
    }));

    // Send config (tells the app there are web clients listening)
    ws.send(JSON.stringify({
      type: 'config',
      payload: { webClientsListening: true },
    }));

    ws.onMessage((raw) => {
      let msg: { id?: string; type?: string; action?: string; payload?: Record<string, unknown> };
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      // Respond to pings
      if (msg.type === 'ping' || msg.action === 'ping') {
        ws.send(JSON.stringify({ type: 'pong' }));
        return;
      }

      // Respond to requests
      if (msg.type === 'request' && msg.id) {
        const response = handleWsRequest(msg.action!, msg.payload ?? {});
        ws.send(JSON.stringify({
          id: msg.id,
          type: 'response',
          action: msg.action,
          payload: response,
        }));
      }
    });
  });
}

function handleWsRequest(
  action: string,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const homeId = payload.homeId as string | undefined;

  // A relay with no homes has nothing in them either. Without this the
  // fixtures' rooms and accessories are served for whatever id is asked for,
  // including none, and the dashboard draws a home that does not exist.
  if (homesOverride && homesOverride.length === 0) {
    switch (action) {
      case 'rooms.list': return { rooms: [] };
      case 'accessories.list': return { accessories: [] };
      case 'scenes.list': return { scenes: [] };
      case 'serviceGroups.list': return { serviceGroups: [] };
      case 'automations.list': return { automations: [] };
      default: break;
    }
  }

  switch (action) {
    // Helper accessories read their live values from the engine, and operating
    // one round-trips through the relay — both have to answer or every tile
    // renders disabled.
    case 'automation.virtual_states':
      return { states: MOCK_VIRTUAL_STATES };

    case 'automation.virtual_operate':
      return {
        accessoryId: payload.accessoryId,
        operation: payload.operation,
        state: MOCK_VIRTUAL_STATES[payload.accessoryId as string],
      };

    case 'homes.list':
      return {
        homes: effectiveHomes().map((h) => ({
          ...h,
          role: h.id === SHARED_HOME_ID ? 'control' : 'owner',
          ...homeFields?.[h.id],
        })),
      };

    case 'rooms.list':
      if (homeId === SHARED_HOME_ID) return { rooms: withOverriddenNames(SHARED_HOME_ROOMS) };
      return { rooms: withOverriddenNames(MY_HOME_ROOMS) };

    case 'accessories.list':
      if (homeId === SHARED_HOME_ID) return { accessories: SHARED_HOME_ACCESSORIES };
      // Helper accessories ride this list, exactly as the relay publishes them.
      return { accessories: [...MY_HOME_ACCESSORIES, ...HELPER_ACCESSORIES] };

    case 'scenes.list':
      if (homeId === SHARED_HOME_ID) return { scenes: [] };
      return { scenes: SCENES };

    case 'serviceGroups.list':
      if (homeId === SHARED_HOME_ID) return { serviceGroups: [] };
      return { serviceGroups: SERVICE_GROUPS };

    case 'zones.list':
      return { zones: [] };

    case 'subscribe':
      return {
        subscriptions: ((payload.scopes as Array<{ type: string; id: string }>) ?? []).map((s) => ({
          type: s.type,
          id: s.id,
          expiresAt: Date.now() + 300_000,
        })),
      };

    case 'subscriptions.list':
      return { subscriptions: [] };

    default:
      return { success: true };
  }
}

// ── Screenshot styles ────────────────────────────────────────────────────────

/** Hide app content behind dialogs so element screenshots have transparent corners.
 *  Call before taking dialog screenshots. Safe for non-dialog shots too (no visual effect). */
export async function prepareDialogScreenshot(page: Page) {
  await page.addStyleTag({
    content: `
      body > #root {
        visibility: hidden !important;
      }
      html, body,
      [class*="bg-black"] {
        background: transparent !important;
      }
      [role="dialog"] {
        box-shadow: none !important;
      }
    `,
  });
}

// ── Settings override ─────────────────────────────────────────────────────────

let settingsOverride: Record<string, unknown> | null = null;

/** Override the settings returned by GetSettings for the next setupMocks call. */
export function overrideSettings(settings: Record<string, unknown>) {
  settingsOverride = settings;
}

// ── Homes override ─────────────────────────────────────────────────────

/**
 * Serve a different list of homes — in practice an empty one.
 *
 * Every other capture is of an account with a working home, so the fixtures
 * have always had one. The welcome screen is what an account with none sees,
 * and it is the screen most new people never get past. Pass `null` to go back
 * to the fixtures; a spec that sets this must reset it, because the override
 * outlives the test that made it.
 */
let homesOverride: typeof HOMES | null = null;

export function overrideHomes(homes: typeof HOMES | null) {
  homesOverride = homes;
}

function effectiveHomes() {
  return homesOverride ?? HOMES;
}

/**
 * Extra fields on a home in the relay's `homes.list` answer, by home id: the
 * `serving` fact, `isAdmin`, counts — what the fixtures leave out, so the
 * status reads "Checking…" and the home's facts are empty. Reset it after.
 */
let homeFields: Record<string, Record<string, unknown>> | null = null;

export function overrideHomeFields(fields: Record<string, Record<string, unknown>> | null) {
  homeFields = fields;
}

/**
 * Keep the relay's session while serving no homes: a relay that is connected
 * and that Apple Home has given nothing. Without this an account with no homes
 * has no relay either, which is the welcome screen, a different state.
 */
let keepRelaySession = false;

export function overrideRelaySession(keep: boolean) {
  keepRelaySession = keep;
}

/**
 * Serve an account that has never made a collection. The fixtures have two,
 * which is the minority case: most accounts have none.
 */
let noCollections = false;

export function overrideNoCollections(none: boolean) {
  noCollections = none;
}

/**
 * Sign the fixture account in on a different plan. The fixtures are a paying
 * Standard account; someone meeting the welcome screen is on the free one.
 * Pass `null` to reset, for the same reason as `overrideHomes`.
 */
let accountTypeOverride: string | null = null;

export function overrideAccountType(accountType: string | null) {
  accountTypeOverride = accountType;
}

// ── Room name overrides ────────────────────────────────────────────────

/**
 * Rename fixture rooms, keyed by room id.
 *
 * The fixture names are all short, which is the wrong shape for anything about
 * how a name is laid out — truncation, wrapping, a panel's width. Rather than
 * lengthening the shared fixtures and moving every other capture, a spec that
 * cares says so.
 */
let roomNameOverrides: Record<string, string> = {};

export function overrideRoomNames(names: Record<string, string>) {
  roomNameOverrides = names;
}

function withOverriddenNames<T extends { id: string; name: string }>(rooms: T[]): T[] {
  return rooms.map(r => (roomNameOverrides[r.id] ? { ...r, name: roomNameOverrides[r.id] } : r));
}

export function getEffectiveSettings() {
  if (settingsOverride) {
    const override = { data: JSON.stringify({ ...JSON.parse(MOCK_SETTINGS.data), ...settingsOverride }) };
    settingsOverride = null;
    return override;
  }
  return MOCK_SETTINGS;
}

// ── Entity layout overrides (backgrounds per home/room/collection) ───────────

type LayoutMap = Record<string, Record<string, unknown>>;
let entityLayoutOverrides: LayoutMap = {};

/**
 * Set layout data (including backgrounds) for specific entities.
 * Key format: "entityType:entityId" e.g. "home:11111111-..." or "room:room-bedroom"
 */
export function overrideEntityLayouts(layouts: LayoutMap) {
  entityLayoutOverrides = layouts;
}

/**
 * The overridden layouts as StoredEntity rows, for the bulk GetStoredEntities
 * query. Filtered by entityType the way the real resolver filters.
 */
export function overriddenStoredEntities(entityType?: string) {
  return Object.entries(entityLayoutOverrides)
    .map(([key, layout]) => {
      const sep = key.indexOf(':');
      return { type: key.slice(0, sep), id: key.slice(sep + 1), layout };
    })
    .filter(e => !entityType || e.type === entityType)
    .map(e => ({
      __typename: 'StoredEntity',
      id: `layout-${e.type}-${e.id}`,
      entityType: e.type,
      entityId: e.id,
      parentId: null,
      dataJson: null,
      layoutJson: JSON.stringify(e.layout),
      updatedAt: new Date().toISOString(),
    }));
}

export function getEntityLayout(entityType?: string, entityId?: string) {
  if (!entityType || !entityId) return null;
  const key = `${entityType}:${entityId}`;
  const layout = entityLayoutOverrides[key];
  if (layout) {
    return {
      __typename: 'StoredEntityLayout',
      id: `layout-${entityType}-${entityId}`,
      entityType,
      entityId,
      parentId: null,
      dataJson: null,
      layoutJson: JSON.stringify(layout),
      updatedAt: new Date().toISOString(),
    };
  }
  return null;
}

// ── Setup all mocks ──────────────────────────────────────────────────────────

/**
 * Back to the fixtures. The overrides live in this module, which one worker
 * shares between every spec it runs, so one left set would change the next
 * test, and which test that is depends on how CI happens to split them.
 */
function clearOverrides() {
  settingsOverride = null;
  homesOverride = null;
  homeFields = null;
  keepRelaySession = false;
  noCollections = false;
  accountTypeOverride = null;
  roomNameOverrides = {};
  entityLayoutOverrides = {};
}

/** Contexts that will clear the overrides when they close. */
const clearing = new WeakSet<object>();

export async function setupMocks(page: Page) {
  const context = page.context();
  if (!clearing.has(context)) {
    clearing.add(context);
    context.once('close', clearOverrides);
  }
  // These third-party bootstraps inject iframes and background requests that
  // can delay page load independently of the UI being tested. Keep captures
  // and geometry checks independent of live advertising/analytics services.
  await page.route(/^https:\/\/(pagead2\.googlesyndication\.com|www\.googletagmanager\.com)\//, route =>
    route.fulfill({ contentType: 'application/javascript', body: '' }));
  await injectAuth(page);
  // Force cloud mode so the app connects WS to localhost:8080 (not 8081).
  // Community mode uses httpPort+1 for WS, but Playwright can't intercept cross-port WS.
  await page.addInitScript(() => {
    // Override hostname to prevent community mode detection (config.ts checks window.location.hostname)
    Object.defineProperty(window, '__HOMECAST_FORCE_CLOUD__', { value: true });
  });
  await mockGraphQL(page);
  await mockWebSocket(page);
  // NOTE: call injectScreenshotStyles(page) AFTER page.goto() for transparent
  // dialog corners — addStyleTag must run after navigation.
}

/**
 * Wait until the mocked dashboard has data and has painted.
 *
 * Gate on the ⋮ rather than on the ☰. Six specs used to open on
 * `[data-tour="sidebar-menu"]`, and at `bc633c8` that element stopped rendering
 * in **any** browser: on mobile web the home name in the heading carries the
 * menu now (`showWebHomeMenu` in `Dashboard.tsx`), and on desktop the button is
 * `isMobile`-gated and never existed. The burger survives only behind the iOS
 * native-header preview, which no Playwright project turns on — so every one of
 * those specs timed out at its first line, and because the `test` workflow does
 * not run this directory, nothing went red. See parob/homecast-web#133.
 *
 * ⋮ is the right replacement rather than merely a working one: it sits in the
 * same header cluster, it is rendered in all three projects, and it is behind
 * the same `hasContentAccess` gate the ☰ was — so "visible" still means the
 * home's data arrived, which is what these specs are really waiting for.
 *
 * It lives here, in one place, because the last header refactor had to be found
 * by hand in six files. The next one changes this line.
 */
export async function waitForDashboard(page: Page, timeout = 20000) {
  await page.locator('[data-tour="header-menu"]').first().waitFor({ state: 'visible', timeout });
}

/**
 * Go to the home's Automations page.
 *
 * It is a page of the home, opened from the ⋯ menu at every width. (A share
 * link has no ⋯ menu and keeps a row among the rooms; shared-page.spec.ts has
 * its own opener for that.)
 */
export async function openAutomationsPage(page: Page) {
  await page.locator('[data-tour="header-menu"]').filter({ visible: true }).first().click({ force: true });
  await page.getByRole('menuitem', { name: 'Automations', exact: true }).click();
  await page.getByTestId('automations-page').waitFor({ state: 'visible' });
}
