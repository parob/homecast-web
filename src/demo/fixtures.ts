/**
 * The fixture household: what the screenshots are taken of, and what the
 * app's demo mode runs on (see ./mode.ts).
 * Curated set of accessories covering the main widget types.
 */

// The app's own UUID: the demo is served to browsers that are not always a
// secure context, where `crypto.randomUUID` does not exist. A relative import
// so the screenshot specs, which load this file outside the app, resolve it too.
import { randomUUID } from '../lib/uuid';

// ── IDs ──────────────────────────────────────────────────────────────────────

export const HOME_ID = '11111111-1111-1111-1111-111111111111';
export const SHARED_HOME_ID = '22222222-2222-2222-2222-222222222222';
export const USER_ID = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

const ROOMS = {
  livingRoom: 'room-living-room',
  bedroom: 'room-bedroom',
  kitchen: 'room-kitchen',
  frontDoor: 'room-front-door',
  garden: 'room-garden',
  // Shared home
  sharedLiving: 'room-shared-living',
  sharedPatio: 'room-shared-patio',
  sharedBedroom: 'room-shared-bedroom',
  sharedKitchen: 'room-shared-kitchen',
} as const;

// ── Helpers ──────────────────────────────────────────────────────────────────

function char(
  type: string,
  value: string | number | boolean | null,
  opts: { readable?: boolean; writable?: boolean; min?: number; max?: number; step?: number; format?: string; unit?: string; validValues?: string[] } = {},
) {
  return {
    id: randomUUID(),
    characteristicType: type,
    value: value != null ? String(value) : null,
    isReadable: opts.readable ?? true,
    isWritable: opts.writable ?? true,
    minValue: opts.min,
    maxValue: opts.max,
    minStep: opts.step,
    format: opts.format,
    unit: opts.unit,
    validValues: opts.validValues,
    __typename: 'HomeKitCharacteristic',
  };
}

function service(name: string, type: string, chars: ReturnType<typeof char>[]) {
  return {
    id: randomUUID(),
    name,
    serviceType: type,
    characteristics: chars,
    __typename: 'HomeKitService',
  };
}

function accessory(
  id: string,
  name: string,
  category: string,
  roomId: string,
  roomName: string,
  services: ReturnType<typeof service>[],
  reachable = true,
) {
  return {
    id,
    name,
    category,
    isReachable: reachable,
    roomId,
    roomName,
    services,
    __typename: 'HomeKitAccessory',
  };
}

/** A camera with stills and a live view, as the relay reports one. */
function withCamera<T extends object>(accessory: T) {
  return { ...accessory, camera: { snapshot: true, stream: true } };
}

// ── My Home: Accessories ─────────────────────────────────────────────────────

export const MY_HOME_ACCESSORIES = [
  // Living Room
  accessory('acc-lr-ceiling', 'Ceiling Light', 'Lightbulb', ROOMS.livingRoom, 'Living Room', [
    service('Ceiling Light', 'lightbulb', [
      char('power_state', true),
      char('brightness', 80, { min: 0, max: 100, step: 1 }),
      char('color_temperature', 320, { min: 140, max: 500, step: 1 }),
    ]),
    service('Accessory Information', 'accessory_information', [
      char('manufacturer', 'Philips', { writable: false }),
      char('model', 'Hue White Ambiance', { writable: false }),
      char('name', 'Ceiling Light', { writable: false }),
    ]),
  ]),
  accessory('acc-lr-lamp', 'Floor Lamp', 'Lightbulb', ROOMS.livingRoom, 'Living Room', [
    service('Floor Lamp', 'lightbulb', [
      char('power_state', true),
      char('brightness', 45, { min: 0, max: 100, step: 1 }),
      char('hue', 28, { min: 0, max: 360, step: 1 }),
      char('saturation', 75, { min: 0, max: 100, step: 1 }),
    ]),
    service('Accessory Information', 'accessory_information', [
      char('manufacturer', 'Nanoleaf', { writable: false }),
      char('model', 'Essentials Lightstrip', { writable: false }),
      char('name', 'Floor Lamp', { writable: false }),
    ]),
  ]),
  accessory('acc-lr-thermo', 'Living Room Thermostat', 'Thermostat', ROOMS.livingRoom, 'Living Room', [
    service('Living Room Thermostat', 'thermostat', [
      char('current_temperature', 20.5, { writable: false }),
      char('target_temperature', 21, { min: 10, max: 30, step: 0.5 }),
      char('heating_cooling_current', 1, { writable: false }),
      char('heating_cooling_target', 1, { min: 0, max: 3, validValues: ['0', '1', '2', '3'] }),
    ]),
    service('Accessory Information', 'accessory_information', [
      char('manufacturer', 'ecobee', { writable: false }),
      char('model', 'SmartThermostat', { writable: false }),
      char('name', 'Living Room Thermostat', { writable: false }),
    ]),
  ]),
  accessory('acc-lr-speaker', 'HomePod', 'Speaker', ROOMS.livingRoom, 'Living Room', [
    service('HomePod', 'speaker', [
      char('volume', 35, { min: 0, max: 100, step: 1 }),
      char('mute', false),
    ]),
  ]),
  // A 360° camera: the whole room in one long, unrolled picture.
  withCamera(accessory('acc-lr-360', 'Living Room 360 Camera', 'IP Camera', ROOMS.livingRoom, 'Living Room', [
    service('Living Room 360 Camera', 'camera_rtp_stream_management', []),
  ])),

  // Bedroom
  accessory('acc-br-light', 'Bedside Lamp', 'Lightbulb', ROOMS.bedroom, 'Bedroom', [
    service('Bedside Lamp', 'lightbulb', [
      char('power_state', false),
      char('brightness', 20, { min: 0, max: 100, step: 1 }),
      char('color_temperature', 400, { min: 140, max: 500, step: 1 }),
    ]),
  ]),
  accessory('acc-br-blinds', 'Bedroom Blinds', 'Window Covering', ROOMS.bedroom, 'Bedroom', [
    service('Bedroom Blinds', 'window_covering', [
      char('current_position', 60, { writable: false, min: 0, max: 100 }),
      char('target_position', 60, { min: 0, max: 100, step: 1 }),
      char('position_state', 2, { writable: false }),
    ]),
  ]),
  accessory('acc-br-fan', 'Ceiling Fan', 'Fan', ROOMS.bedroom, 'Bedroom', [
    service('Ceiling Fan', 'fan', [
      char('power_state', true),
      char('rotation_speed', 50, { min: 0, max: 100, step: 25 }),
    ]),
  ]),
  // A square camera, seeing in infrared at night.
  withCamera(accessory('acc-br-camera', 'Bedroom Camera', 'IP Camera', ROOMS.bedroom, 'Bedroom', [
    service('Bedroom Camera', 'camera_rtp_stream_management', []),
  ])),

  // Kitchen
  accessory('acc-ki-light', 'Kitchen Light', 'Lightbulb', ROOMS.kitchen, 'Kitchen', [
    service('Kitchen Light', 'lightbulb', [
      char('power_state', true),
      char('brightness', 100, { min: 0, max: 100, step: 1 }),
    ]),
  ]),
  accessory('acc-ki-outlet', 'Coffee Maker', 'Outlet', ROOMS.kitchen, 'Kitchen', [
    service('Coffee Maker', 'outlet', [
      char('power_state', false),
      char('outlet_in_use', false, { writable: false }),
    ]),
  ]),
  accessory('acc-ki-temp', 'Kitchen Sensor', 'Other', ROOMS.kitchen, 'Kitchen', [
    service('Kitchen Sensor', 'temperature_sensor', [
      char('current_temperature', 22.3, { writable: false }),
    ]),
  ]),

  // Front Door
  accessory('acc-fd-lock', 'Front Door Lock', 'Door Lock', ROOMS.frontDoor, 'Front Door', [
    service('Front Door Lock', 'lock_mechanism', [
      char('lock_current_state', 1, { writable: false }),
      char('lock_target_state', 1, { min: 0, max: 1 }),
    ]),
    service('Accessory Information', 'accessory_information', [
      char('manufacturer', 'Yale', { writable: false }),
      char('model', 'Assure Lock 2', { writable: false }),
      char('name', 'Front Door Lock', { writable: false }),
    ]),
  ]),
  // The demo's cameras each draw their own picture (demo/cameras.ts), one of
  // each shape: a doorbell's tall frame, 16:9, square and a 360° panorama.
  withCamera(accessory('acc-fd-camera', 'Doorbell Camera', 'IP Camera', ROOMS.frontDoor, 'Front Door', [
    service('Doorbell Camera', 'doorbell', [
      char('programmable_switch_event', null, { writable: false }),
    ]),
  ])),
  accessory('acc-fd-motion', 'Motion Sensor', 'Other', ROOMS.frontDoor, 'Front Door', [
    service('Motion Sensor', 'motion_sensor', [
      char('motion_detected', false, { writable: false }),
    ]),
  ]),

  // Garden
  accessory('acc-gd-valve', 'Garden Irrigation', 'Other', ROOMS.garden, 'Garden', [
    service('Garden Irrigation', 'valve', [
      char('active', false),
      char('in_use', false, { writable: false }),
      char('valve_type', 1, { writable: false }),
    ]),
  ]),
  accessory('acc-gd-light', 'Garden Lights', 'Lightbulb', ROOMS.garden, 'Garden', [
    service('Garden Lights', 'lightbulb', [
      char('power_state', true),
      char('brightness', 70, { min: 0, max: 100, step: 1 }),
    ]),
  ]),
  // An ordinary 16:9 camera, which has just seen something move.
  withCamera(accessory('acc-gd-camera', 'Garden Camera', 'IP Camera', ROOMS.garden, 'Garden', [
    service('Garden Camera', 'camera_rtp_stream_management', []),
    service('Garden Camera Motion', 'motion_sensor', [
      char('motion_detected', true, { writable: false }),
    ]),
  ])),
];

// ── Shared Home (Beach House): Accessories ───────────────────────────────────

export const SHARED_HOME_ACCESSORIES = [
  accessory('acc-sh-light', 'Living Room Light', 'Lightbulb', ROOMS.sharedLiving, 'Living Room', [
    service('Living Room Light', 'lightbulb', [
      char('power_state', true),
      char('brightness', 60, { min: 0, max: 100, step: 1 }),
    ]),
  ]),
  accessory('acc-sh-ac', 'Air Conditioner', 'Thermostat', ROOMS.sharedLiving, 'Living Room', [
    service('Air Conditioner', 'thermostat', [
      char('current_temperature', 26.1, { writable: false }),
      char('target_temperature', 24, { min: 16, max: 30, step: 0.5 }),
      char('heating_cooling_current', 2, { writable: false }),
      char('heating_cooling_target', 2, { min: 0, max: 3, validValues: ['0', '1', '2', '3'] }),
    ]),
  ]),
  accessory('acc-sh-patio', 'Patio Lights', 'Lightbulb', ROOMS.sharedPatio, 'Patio', [
    service('Patio Lights', 'lightbulb', [
      char('power_state', false),
      char('brightness', 0, { min: 0, max: 100, step: 1 }),
    ]),
  ]),
  // Bedroom
  accessory('acc-sh-bed-light', 'Bedside Lamp', 'Lightbulb', ROOMS.sharedBedroom, 'Bedroom', [
    service('Bedside Lamp', 'lightbulb', [
      char('power_state', false),
      char('brightness', 20, { min: 0, max: 100, step: 1 }),
    ]),
  ]),
  accessory('acc-sh-bed-fan', 'Ceiling Fan', 'Fan', ROOMS.sharedBedroom, 'Bedroom', [
    service('Ceiling Fan', 'fan', [
      char('power_state', true),
      char('rotation_speed', 75, { min: 0, max: 100, step: 25 }),
    ]),
  ]),
  accessory('acc-sh-bed-blinds', 'Blinds', 'Window Covering', ROOMS.sharedBedroom, 'Bedroom', [
    service('Blinds', 'window_covering', [
      char('current_position', 40, { writable: false, min: 0, max: 100 }),
      char('target_position', 40, { min: 0, max: 100, step: 1 }),
      char('position_state', 2, { writable: false }),
    ]),
  ]),
  // Kitchen
  accessory('acc-sh-kit-light', 'Kitchen Light', 'Lightbulb', ROOMS.sharedKitchen, 'Kitchen', [
    service('Kitchen Light', 'lightbulb', [
      char('power_state', true),
      char('brightness', 100, { min: 0, max: 100, step: 1 }),
    ]),
  ]),
  accessory('acc-sh-kit-lock', 'Back Door', 'Door Lock', ROOMS.sharedKitchen, 'Kitchen', [
    service('Back Door', 'lock_mechanism', [
      char('lock_current_state', 1, { writable: false }),
      char('lock_target_state', 1, { min: 0, max: 1 }),
    ]),
  ]),
];

// ── Homes ────────────────────────────────────────────────────────────────────

export const HOMES = [
  { id: HOME_ID, name: 'My Home' },
  { id: SHARED_HOME_ID, name: 'Beach House' },
];

// Shape must match GET_CACHED_HOMES in src/lib/graphql/queries.ts — the app reads
// `id` (Settings' share links group by it), not `homeId`.
export const CACHED_HOMES = [
  {
    id: HOME_ID,
    hcId: HOME_ID,
    name: 'My Home',
    updatedAt: '2025-08-01T09:00:00Z',
    role: 'owner',
    ownerEmail: 'alex@example.com',
    mqttEnabled: false,
    relayConnected: true,
    relayLastSeenAt: '2025-08-01T09:00:00Z',
  },
  {
    id: SHARED_HOME_ID,
    hcId: SHARED_HOME_ID,
    name: 'Beach House',
    updatedAt: '2025-07-20T18:30:00Z',
    role: 'control',
    ownerEmail: 'jordan@example.com',
    mqttEnabled: false,
    relayConnected: true,
    relayLastSeenAt: '2025-07-20T18:30:00Z',
  },
];

// ── Rooms ────────────────────────────────────────────────────────────────────

export const MY_HOME_ROOMS = [
  { id: ROOMS.livingRoom, name: 'Living Room', homeId: HOME_ID },
  { id: ROOMS.bedroom, name: 'Bedroom', homeId: HOME_ID },
  { id: ROOMS.kitchen, name: 'Kitchen', homeId: HOME_ID },
  { id: ROOMS.frontDoor, name: 'Front Door', homeId: HOME_ID },
  { id: ROOMS.garden, name: 'Garden', homeId: HOME_ID },
];

export const SHARED_HOME_ROOMS = [
  { id: ROOMS.sharedLiving, name: 'Living Room', homeId: SHARED_HOME_ID },
  { id: ROOMS.sharedBedroom, name: 'Bedroom', homeId: SHARED_HOME_ID },
  { id: ROOMS.sharedKitchen, name: 'Kitchen', homeId: SHARED_HOME_ID },
  { id: ROOMS.sharedPatio, name: 'Patio', homeId: SHARED_HOME_ID },
];

// ── Scenes ───────────────────────────────────────────────────────────────────

/**
 * One write a demo scene makes. Named like the accessories above so the scene
 * tiles have something real to describe: a scene with no actions can say only
 * how many it has, and cannot tell whether the home matches it.
 */
const sets = (accessoryId: string, accessoryName: string, characteristicType: string, value: unknown) =>
  ({ accessoryId, accessoryName, characteristicType, targetValue: JSON.stringify(value) });

export const SCENES = [
  {
    // The three Apple Home gives every home: its own types, so they are drawn
    // and explained as built in — which is what they are in a real home.
    id: 'scene-morning', name: 'Good Morning', homeId: HOME_ID, actionSetType: 'HMActionSetTypeWakeUp',
    actions: [
      sets('acc-br-light', 'Bedside Lamp', 'power_state', true),
      // These blinds count how far down they are, so open is 0.
      sets('acc-br-blinds', 'Bedroom Blinds', 'target_position', 0),
      sets('acc-ki-outlet', 'Coffee Maker', 'power_state', true),
    ],
  },
  {
    id: 'scene-night', name: 'Good Night', homeId: HOME_ID, actionSetType: 'HMActionSetTypeSleep',
    actions: [
      sets('acc-lr-ceiling', 'Ceiling Light', 'power_state', false),
      sets('acc-lr-lamp', 'Floor Lamp', 'power_state', false),
      sets('acc-ki-light', 'Kitchen Light', 'power_state', false),
      sets('acc-br-light', 'Bedside Lamp', 'power_state', false),
      sets('acc-fd-lock', 'Front Door Lock', 'lock_target_state', 1),
    ],
  },
  {
    id: 'scene-away', name: 'Away', homeId: HOME_ID, actionSetType: 'HMActionSetTypeHomeDeparture',
    actions: [
      sets('acc-lr-ceiling', 'Ceiling Light', 'power_state', false),
      sets('acc-lr-lamp', 'Floor Lamp', 'power_state', false),
      sets('acc-ki-light', 'Kitchen Light', 'power_state', false),
      sets('acc-gd-light', 'Garden Lights', 'power_state', false),
      sets('acc-fd-lock', 'Front Door Lock', 'lock_target_state', 1),
    ],
  },
  {
    // One a person made, in one room — so it sits in that room, can be opened
    // and edited, and is one press away from being on.
    id: 'scene-movie', name: 'Movie Night', homeId: HOME_ID,
    actions: [
      sets('acc-lr-ceiling', 'Ceiling Light', 'power_state', false),
      sets('acc-lr-lamp', 'Floor Lamp', 'power_state', true),
      sets('acc-lr-lamp', 'Floor Lamp', 'brightness', 45),
    ],
  },
].map(scene => ({ ...scene, actionCount: scene.actions.length }));

// ── Service Groups ───────────────────────────────────────────────────────────

export const SERVICE_GROUPS = [
  {
    id: 'sg-all-lights',
    name: 'All Lights',
    homeId: HOME_ID,
    serviceIds: [],
    accessoryIds: ['acc-lr-lamp', 'acc-br-light', 'acc-ki-light', 'acc-gd-light'],
  },
];

// ── Home Members ─────────────────────────────────────────────────────────────

// Shape must match GET_HOME_MEMBERS. The owner is not a member row on the real
// server — a home has one owner, held on the home — so it is not one here.
export const HOME_MEMBERS = [
  { id: 'member-2', homeId: HOME_ID, email: 'jordan@example.com', name: 'Jordan', role: 'control', isPending: false, status: 'active', createdAt: '2025-07-15T00:00:00Z' },
  { id: 'member-3', homeId: HOME_ID, email: 'sam@example.com', name: null, role: 'view', isPending: true, status: 'awaiting_signup', createdAt: '2025-08-01T00:00:00Z' },
  { id: 'member-4', homeId: HOME_ID, email: 'riley@example.com', name: 'Riley', role: 'admin', isPending: false, status: 'awaiting_acceptance', createdAt: '2025-08-03T00:00:00Z' },
];

// ── Collections ──────────────────────────────────────────────────────────────

// Stored the way the server stores one: its name beside the items it holds. An
// item is one accessory, or a whole room, which follows what is in it.
const accessoryItem = (accessoryId: string) => ({ home_id: HOME_ID, home_name: 'My Home', accessory_id: accessoryId });
const roomItem = (roomId: string, roomName: string) => ({ home_id: HOME_ID, home_name: 'My Home', room_id: roomId, room_name: roomName });

export const COLLECTIONS = [
  {
    id: 'collection-3',
    entityType: 'collection',
    entityId: 'col-downstairs',
    parentId: null,
    dataJson: JSON.stringify({
      name: 'Downstairs',
      items: [roomItem(ROOMS.kitchen, 'Kitchen'), roomItem(ROOMS.livingRoom, 'Living Room'), roomItem(ROOMS.frontDoor, 'Front Door')],
    }),
    layoutJson: null,
    updatedAt: '2025-09-12T00:00:00Z',
  },
  {
    id: 'collection-1',
    entityType: 'collection',
    entityId: 'col-all-lights',
    parentId: null,
    dataJson: JSON.stringify({
      name: 'All Lights',
      items: ['acc-lr-ceiling', 'acc-lr-lamp', 'acc-br-light', 'acc-ki-light', 'acc-gd-light'].map(accessoryItem),
    }),
    layoutJson: null,
    updatedAt: '2025-09-01T00:00:00Z',
  },
  {
    id: 'collection-2',
    entityType: 'collection',
    entityId: 'col-bedtime',
    parentId: null,
    dataJson: JSON.stringify({
      name: 'Bedtime',
      items: ['acc-br-light', 'acc-br-blinds', 'acc-fd-lock', 'acc-lr-thermo'].map(accessoryItem),
    }),
    layoutJson: null,
    updatedAt: '2025-09-10T00:00:00Z',
  },
];

// ── User ─────────────────────────────────────────────────────────────────────

export const MOCK_USER = {
  id: USER_ID,
  email: 'alex@example.com',
  name: 'Alex',
  createdAt: '2025-06-01T00:00:00Z',
  lastLoginAt: '2026-02-16T08:00:00Z',
  isAdmin: false,
  accountType: 'standard',
};

export const MOCK_SETTINGS = {
  data: JSON.stringify({
    // These fixtures are an established home, not a first-run account.
    onboardingCompleted: true,
    tutorialCompleted: true,
    theme: 'dark',
    sidebarCollapsed: false,
    developerMode: true,
    homeOrder: [HOME_ID, SHARED_HOME_ID],
    lastView: { type: 'home', homeId: HOME_ID },
  }),
};

export const MOCK_ACCOUNT = {
  accountType: 'standard',
  accessoryLimit: null,
  smartDealsEnabled: true,
};

// ── Access Tokens ─────────────────────────────────────────────────────────────

export const MOCK_ACCESS_TOKENS = [
  {
    id: 'token-1',
    name: 'Home Assistant',
    tokenPrefix: 'hc_abc1',
    homePermissions: JSON.stringify({ [HOME_ID]: 'control' }),
    expiresAt: null,
    lastUsedAt: '2026-02-15T14:30:00Z',
    createdAt: '2025-11-01T00:00:00Z',
  },
  {
    id: 'token-2',
    name: 'Automation Script',
    tokenPrefix: 'hc_def2',
    homePermissions: JSON.stringify({ [HOME_ID]: 'view', [SHARED_HOME_ID]: 'view' }),
    expiresAt: '2026-05-01T00:00:00Z',
    lastUsedAt: '2026-02-10T09:00:00Z',
    createdAt: '2025-12-15T00:00:00Z',
  },
];

// ── Webhooks ──────────────────────────────────────────────────────────────────

export const MOCK_WEBHOOKS = [
  {
    id: 'webhook-1',
    name: 'Home Assistant Sync',
    url: 'https://ha.example.com/api/webhook/hc-state',
    status: 'active',
    eventTypes: ['state.changed'],
    homeIds: [HOME_ID],
    roomIds: [],
    accessoryIds: [],
    collectionIds: [],
    maxRetries: 3,
    consecutiveFailures: 0,
    secret: 'whsec_mock_secret_1',
    // Relative to the capture, so a store screenshot never reads "225d ago".
    lastTriggeredAt: new Date(Date.now() - 4 * 60_000).toISOString(),
    createdAt: '2025-10-01T00:00:00Z',
  },
  {
    id: 'webhook-2',
    name: 'Slack Notifications',
    url: 'https://hooks.slack.com/triggers/T0/B0/xyz',
    status: 'active',
    eventTypes: ['state.changed'],
    homeIds: [],
    roomIds: [],
    accessoryIds: [],
    collectionIds: [],
    maxRetries: 5,
    consecutiveFailures: 2,
    secret: 'whsec_mock_secret_2',
    lastTriggeredAt: new Date(Date.now() - 38 * 60_000).toISOString(),
    createdAt: '2025-12-01T00:00:00Z',
  },
];

export const MOCK_WEBHOOK_DELIVERIES = [
  {
    id: 'delivery-1',
    webhookId: 'webhook-1',
    eventType: 'state.changed',
    eventId: 'evt-001',
    status: 'success',
    attemptNumber: 1,
    maxAttempts: 3,
    responseStatusCode: 200,
    latencyMs: 145,
    createdAt: '2026-02-16T07:45:00Z',
  },
  {
    id: 'delivery-2',
    webhookId: 'webhook-1',
    eventType: 'state.changed',
    eventId: 'evt-002',
    status: 'success',
    attemptNumber: 1,
    maxAttempts: 3,
    responseStatusCode: 200,
    latencyMs: 203,
    createdAt: '2026-02-16T07:30:00Z',
  },
  {
    id: 'delivery-3',
    webhookId: 'webhook-1',
    eventType: 'state.changed',
    eventId: 'evt-003',
    status: 'failed',
    attemptNumber: 3,
    maxAttempts: 3,
    responseStatusCode: 502,
    latencyMs: 30012,
    createdAt: '2026-02-16T06:15:00Z',
  },
];

// ── Authorized Apps ───────────────────────────────────────────────────────────

export const MOCK_AUTHORIZED_APPS = [
  {
    clientId: 'claude-client-id',
    clientName: 'Claude',
    redirectDomain: 'claude.ai',
    logoUri: null,
    scope: 'homekit',
    homePermissions: JSON.stringify({ [HOME_ID]: 'control' }),
    createdAt: '2025-12-20T00:00:00Z',
    lastUsedAt: null,
    // As the server answers: the homes it reaches, by the ids the list of homes uses.
    homes: [{ id: HOME_ID, name: 'My Home', role: 'control' }],
  },
  {
    clientId: 'chatgpt-client-id',
    clientName: 'ChatGPT',
    redirectDomain: 'chatgpt.com',
    logoUri: null,
    scope: 'homekit',
    homePermissions: JSON.stringify({ [HOME_ID]: 'control', [SHARED_HOME_ID]: 'view' }),
    createdAt: '2026-01-15T00:00:00Z',
    lastUsedAt: null,
    homes: [{ id: HOME_ID, name: 'My Home', role: 'control' }, { id: SHARED_HOME_ID, name: 'Beach House', role: 'view' }],
  },
];

// ── Entity Access (for ShareDialog) ───────────────────────────────────────────

export const MOCK_ENTITY_ACCESS = [
  {
    id: 'ea-public',
    entityType: 'home',
    entityId: HOME_ID,
    homeId: HOME_ID,
    ownerId: USER_ID,
    accessType: 'public',
    role: 'view',
    userId: null,
    passcodeHash: null,
    name: null,
    accessSchedule: null,
    createdAt: '2025-11-01T00:00:00Z',
  },
  {
    id: 'ea-passcode-1',
    entityType: 'home',
    entityId: HOME_ID,
    homeId: HOME_ID,
    ownerId: USER_ID,
    accessType: 'passcode',
    role: 'control',
    userId: null,
    passcodeHash: 'mock-hash',
    name: 'Guest Access',
    accessSchedule: null,
    createdAt: '2025-11-15T00:00:00Z',
  },
];

export const MOCK_SHARING_INFO = {
  shareUrl: 'https://homecast.cloud/s/abc123def',
  entityType: 'home',
  entityId: HOME_ID,
  entityName: 'My Home',
  accessCount: 2,
  memberCount: 3,
};

// ── Smart Deals ─────────────────────────────────────────────────────────────

export const MOCK_DEALS = [
  {
    id: 'deal-1',
    deviceId: 'device-1',
    deviceName: 'Philips Hue White Ambiance A19',
    deviceManufacturer: 'Philips',
    productName: 'Philips Hue White Ambiance A19 LED Smart Bulb (4-Pack)',
    dealPrice: '34.99',
    regularPrice: '49.99',
    discountPercentage: 30,
    dealTitle: null,
    dealTier: 'hot',
    currency: 'USD',
    dealUrl: 'https://amazon.com/dp/B0EXAMPLE1',
    imageUrl: null,
    expiresAt: null,
    quantity: 4,
    listingType: 'multi_pack',
    unitPrice: '8.75',
    allTimeLow: '32.99',
    isNearAtl: true,
  },
  {
    id: 'deal-2',
    deviceId: 'device-2',
    deviceName: 'Yale Assure Lock 2',
    deviceManufacturer: 'Yale',
    productName: 'Yale Assure Lock 2 with Apple Home Key',
    dealPrice: '199.99',
    regularPrice: '279.99',
    discountPercentage: 29,
    dealTitle: null,
    dealTier: 'great',
    currency: 'USD',
    dealUrl: 'https://amazon.com/dp/B0EXAMPLE2',
    imageUrl: null,
    expiresAt: null,
    quantity: 1,
    listingType: 'single',
    unitPrice: null,
    allTimeLow: '189.99',
    isNearAtl: true,
  },
];

export const MOCK_DEAL_PRICE_HISTORY: Record<string, { date: string; price: number }[]> = {
  'deal-1': [
    { date: 'Jan 1', price: 49.99 }, { date: 'Jan 8', price: 49.99 },
    { date: 'Jan 15', price: 44.99 }, { date: 'Jan 22', price: 44.99 },
    { date: 'Jan 29', price: 42.99 }, { date: 'Feb 5', price: 39.99 },
    { date: 'Feb 12', price: 34.99 },
  ],
  'deal-2': [
    { date: 'Jan 1', price: 279.99 }, { date: 'Jan 8', price: 269.99 },
    { date: 'Jan 15', price: 259.99 }, { date: 'Jan 22', price: 249.99 },
    { date: 'Jan 29', price: 219.99 }, { date: 'Feb 5', price: 199.99 },
    { date: 'Feb 12', price: 199.99 },
  ],
};

// ── HomeKit Native Automations ────────────────────────────────────────────────

/**
 * A daily automation's clock time and the last time it ran, both in the
 * viewer's own time zone. Pinning either to one zone made the demo read
 * "Every day at 7:00" beside "Ran yesterday at 23:00" for everyone outside it.
 */
function dailyAt(hour: number): string {
  return new Date(2026, 0, 1, hour, 0, 0, 0).toISOString();
}

/** Today's run if that hour has passed, otherwise yesterday's. */
function lastDailyRun(hour: number): string {
  const at = new Date();
  if (at.getHours() < hour) at.setDate(at.getDate() - 1);
  at.setHours(hour, 0, 0, 0);
  return at.toISOString();
}

export const MOCK_HOMEKIT_AUTOMATIONS = [
  {
    id: 'hk-auto-1',
    name: 'Good Morning',
    isEnabled: true,
    lastFireDate: lastDailyRun(7),
    trigger: { type: 'timer', fireDate: dailyAt(7), recurrence: '{"day":1}', events: [] },
    actions: [
      { accessoryId: 'acc-lr-ceiling', accessoryName: 'Ceiling Light', characteristicType: 'power_state', targetValue: '1' },
      { accessoryId: 'acc-br-blinds', accessoryName: 'Bedroom Blinds', characteristicType: 'target_position', targetValue: '100' },
    ],
  },
  {
    id: 'hk-auto-2',
    name: 'Good Night',
    isEnabled: true,
    lastFireDate: lastDailyRun(23),
    trigger: { type: 'timer', fireDate: dailyAt(23), recurrence: '{"day":1}', events: [] },
    actions: [
      { accessoryId: 'acc-fd-lock', accessoryName: 'Front Door Lock', characteristicType: 'lock_target_state', targetValue: '1' },
    ],
  },
];

// ── Homecast Automations ──────────────────────────────────────────────────────

export const HC_AUTOMATION_ID = 'hc-auto-1111-1111-1111-111111111111';

/**
 * Helper accessories. Two in the home-level folder (a Mode and a Timer) and one
 * in a room, so a screenshot shows both placements at once.
 */
export const HELPER_MODE_ID = 'helper-home-mode';
export const HELPER_TIMER_ID = 'helper-porch-cooldown';
export const HELPER_COUNTER_ID = 'helper-door-opens';

export const MOCK_VIRTUAL_ACCESSORIES = [
  {
    id: 'se-helper-1',
    entityType: 'hc_helper',
    entityId: HELPER_MODE_ID,
    parentId: HOME_ID,
    dataJson: JSON.stringify({
      id: HELPER_MODE_ID,
      homeId: HOME_ID,
      name: 'Home Mode',
      type: 'input_select',
      options: ['Home', 'Away', 'Night', 'Vacation'],
      initialValue: 'Home',
    }),
    updatedAt: '2026-08-03T10:00:00.000Z',
  },
  {
    id: 'se-helper-2',
    entityType: 'hc_helper',
    entityId: HELPER_TIMER_ID,
    parentId: HOME_ID,
    dataJson: JSON.stringify({
      id: HELPER_TIMER_ID,
      homeId: HOME_ID,
      name: 'Porch Cooldown',
      type: 'timer',
      duration: { minutes: 5 },
    }),
    updatedAt: '2026-08-03T10:00:00.000Z',
  },
  {
    id: 'se-helper-3',
    entityType: 'hc_helper',
    entityId: HELPER_COUNTER_ID,
    parentId: HOME_ID,
    dataJson: JSON.stringify({
      id: HELPER_COUNTER_ID,
      homeId: HOME_ID,
      name: 'Door Opens Today',
      type: 'counter',
      initial: 0,
      step: 1,
      min: 0,
      // Bedroom specifically: it renders near the top, so a screenshot shows a
      // helper accessory beside real ones without scrolling.
      roomId: ROOMS.bedroom,
    }),
    updatedAt: '2026-08-03T10:00:00.000Z',
  },
];

/**
 * The same helpers as the relay publishes them: ordinary accessories with an
 * `isVirtual` flag. Appended to accessories.list so the dashboard, sharing,
 * collections and search all see them without knowing what they are.
 */
export const HELPER_SWITCH_ID = 'helper-guest-staying';

export const VIRTUAL_SWITCH_ACCESSORY = {
  id: HELPER_SWITCH_ID,
  name: 'Guest Staying',
  homeId: HOME_ID,
  roomId: ROOMS.bedroom,
  roomName: 'Bedroom',
  category: 'Switch',
  isReachable: true,
  isVirtual: true,
  helperType: 'input_boolean',
  isUserEditable: true,
  services: [{
    id: `${HELPER_SWITCH_ID}:service`,
    name: 'Guest Staying',
    // A virtual switch really does carry power_state and render through
    // SwitchWidget — the badge is the only thing that says it isn't a device.
    serviceType: 'switch',
    characteristics: [{
      id: `${HELPER_SWITCH_ID}:power_state`,
      characteristicType: 'power_state',
      value: true,
      isReadable: true,
      isWritable: true,
    }],
  }],
};

export const HELPER_ACCESSORIES = [
  VIRTUAL_SWITCH_ACCESSORY,
  {
    id: HELPER_MODE_ID,
    name: 'Home Mode',
    homeId: HOME_ID,
    roomId: undefined,
    category: 'Other',
    isReachable: true,
    isVirtual: true,
    helperType: 'input_select',
    isUserEditable: true,
    helperOptions: ['Home', 'Away', 'Night', 'Vacation'],
    services: [{
      id: `${HELPER_MODE_ID}:service`,
      name: 'Home Mode',
      serviceType: 'virtual_mode',
      characteristics: [{
        id: `${HELPER_MODE_ID}:virtual_mode`,
        characteristicType: 'virtual_mode',
        value: 'Away',
        isReadable: true,
        isWritable: true,
      }],
    }],
  },
  {
    id: HELPER_COUNTER_ID,
    name: 'Door Opens Today',
    homeId: HOME_ID,
    roomId: ROOMS.bedroom,
    roomName: 'Bedroom',
    category: 'Sensor',
    isReachable: true,
    isVirtual: true,
    helperType: 'counter',
    isUserEditable: true,
    services: [{
      id: `${HELPER_COUNTER_ID}:service`,
      name: 'Door Opens Today',
      serviceType: 'virtual_count',
      characteristics: [{
        id: `${HELPER_COUNTER_ID}:virtual_count`,
        characteristicType: 'virtual_count',
        value: 4,
        isReadable: true,
        isWritable: true,
        minValue: 0,
        stepValue: 1,
      }],
    }],
  },
];

/** What the relay reports for the helpers above. */
export const MOCK_VIRTUAL_STATES: Record<string, unknown> = {
  [HELPER_MODE_ID]: 'Away',
  [HELPER_TIMER_ID]: 'idle',
  [HELPER_COUNTER_ID]: 4,
};

export const MOCK_HC_AUTOMATIONS = [
  {
    id: 'se-hc-auto-1',
    entityType: 'hc_automation',
    entityId: HC_AUTOMATION_ID,
    parentId: HOME_ID,
    dataJson: JSON.stringify({
      id: HC_AUTOMATION_ID,
      name: 'Motion Light - Living Room',
      homeId: HOME_ID,
      enabled: true,
      mode: 'single',
      triggers: [
        {
          type: 'state',
          id: 'trigger-1',
          accessoryId: 'acc-fd-motion',
          characteristicType: 'motion_detected',
          to: true,
        },
      ],
      conditions: { operator: 'and', conditions: [] },
      actions: [
        {
          type: 'set_characteristic',
          id: 'action-1',
          accessoryId: 'acc-lr-ceiling',
          characteristicType: 'on',
          value: true,
        },
        {
          type: 'delay',
          id: 'action-2',
          duration: { minutes: 5 },
        },
        {
          type: 'set_characteristic',
          id: 'action-3',
          accessoryId: 'acc-lr-ceiling',
          characteristicType: 'on',
          value: false,
        },
      ],
      metadata: {
        createdAt: '2026-03-25T10:00:00Z',
        updatedAt: '2026-03-25T10:00:00Z',
        triggerCount: 42,
      },
    }),
    updatedAt: '2026-03-25T10:00:00Z',
  },
];
