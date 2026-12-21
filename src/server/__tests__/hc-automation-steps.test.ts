/**
 * Every step the Homecast engine runs, over MCP: written, read back, edited
 * and sent again without losing anything.
 *
 * The contract under test is the one agents rely on: get_hc_automations
 * returns each automation in exactly the form update_hc_automation accepts,
 * so "copy it, change one thing, send it back" changes that one thing and
 * nothing else — no disabled step re-enabled, no error policy dropped, no note
 * lost, no step renumbered. FULL below holds every trigger, condition and
 * action type with every optional field set, and goes round the loop whole.
 *
 * Mirror: homecast-cloud server/tests/test_hc_automation_steps.py, with the
 * same fixture. Keep the two in step.
 */

import { vi, describe, it, expect, beforeEach } from 'vitest';

const HOME_ID = '11111111-1111-1111-1111-111111111111';
const HOME = 'george_street_1111';
const AIRCON_ID = '22222222-2222-2222-2222-222222222222';
const SENSOR_ID = '33333333-3333-3333-3333-333333333333';
const VIRTUAL_ID = '44444444-4444-4444-4444-444444444444';
const GROUP_ID = '55555555-5555-5555-5555-555555555555';
const GROUP2_ID = '66666666-6666-6666-6666-666666666666';
const HOOK_ID = '0123456789abcdef0123456789abcdef';

const calls: Array<{ action: string; payload: any }> = [];
let testRun: (payload: any) => Promise<unknown> = async () => ({ trace: null });

const executeHomeKitAction = vi.fn(async (action: string, payload?: any) => {
  calls.push({ action, payload });
  if (action === 'homes.list') return { homes: [{ id: HOME_ID, name: 'George Street' }] };
  if (action === 'accessories.list') {
    return {
      accessories: [
        { id: AIRCON_ID, name: 'Bedroom 1 Air Conditioner', roomId: 'r1', roomName: 'Bedroom 1' },
        { id: SENSOR_ID, name: 'Bedroom 1 Underfloor Heating', roomId: 'r1', roomName: 'Bedroom 1' },
      ],
    };
  }
  if (action === 'serviceGroups.list') {
    return {
      serviceGroups: [
        { id: GROUP_ID, name: 'Hall Lights', accessoryIds: [] },
        { id: GROUP2_ID, name: 'Hall Lamps', accessoryIds: [] },
      ],
    };
  }
  if (action === 'scenes.list') return { scenes: [{ id: 'scene-1', name: 'Good Night' }] };
  if (action === 'automation.test') return testRun(payload);
  return {};
});

const automationRows: { id: string; homeId: string; data: string }[] = [];
const virtualRows: { id: string; homeId: string; data: string }[] = [];
const versionRows: { id: string; automationId: string; version: number; dataJson: string; savedAt: string }[] = [];

vi.mock('@/relay/local-handler', () => ({
  executeHomeKitAction: (action: string, payload?: unknown) => executeHomeKitAction(action, payload),
}));
vi.mock('@/server/connection', () => ({
  communityRequest: vi.fn().mockResolvedValue(null),
  serverConnection: { emitBroadcast: vi.fn() },
}));
vi.mock('@/server/local-auth', () => ({
  verifyToken: vi.fn().mockResolvedValue(null),
  verifyTokenFull: vi.fn().mockResolvedValue(null),
  generateCustomToken: vi.fn().mockResolvedValue('mock-token'),
}));
vi.mock('@/lib/automation-webhook', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/automation-webhook')>()),
  // config.ts reaches for `window`; the address itself is what is under test.
  webhookOrigin: async () => 'http://192.168.1.5:5656',
}));
vi.mock('@/server/local-db', () => ({
  getHcAutomations: vi.fn(async (homeId?: string) => automationRows.filter((r) => !homeId || r.homeId === homeId)),
  // Snapshots the row it replaces, as the real one does.
  saveHcAutomation: vi.fn(async (homeId: string, id: string, data: string) => {
    const existing = automationRows.findIndex((r) => r.id === id);
    if (existing >= 0) {
      const version = Math.max(0, ...versionRows.filter((v) => v.automationId === id).map((v) => v.version)) + 1;
      versionRows.push({ id: `v-${id}-${version}`, automationId: id, version, dataJson: automationRows[existing].data, savedAt: `2026-12-0${version}T00:00:00Z` });
      automationRows[existing] = { id, homeId, data };
    } else {
      automationRows.push({ id, homeId, data });
    }
    return { id, homeId, data };
  }),
  deleteHcAutomation: vi.fn(async (id: string) => {
    const i = automationRows.findIndex((r) => r.id === id);
    if (i >= 0) automationRows.splice(i, 1);
    return true;
  }),
  getVirtualAccessories: vi.fn(async (homeId?: string) => virtualRows.filter((r) => !homeId || r.homeId === homeId)),
  getAutomationVersions: vi.fn(async (id: string) =>
    versionRows.filter((v) => v.automationId === id).sort((a, b) => b.version - a.version)),
  getExecutionTraces: vi.fn(async () => []),
  getSetting: vi.fn().mockResolvedValue(null),
}));
vi.mock('@/server/community-automation', () => ({
  reloadCommunityAutomations: vi.fn().mockResolvedValue(undefined),
  reloadCommunityVirtualAccessories: vi.fn().mockResolvedValue(undefined),
}));

import {
  handleCreateHcAutomation,
  handleUpdateHcAutomation,
  handleDeleteHcAutomation,
  handleGetHcAutomations,
  handleRunHcAutomation,
  handleGetHcAutomationVersions,
  handleRestoreHcAutomationVersion,
  handleWebhookRequest,
} from '@/server/local-hc-automations';
import { OPEN_CALLER } from '@/server/local-access';
import { handleMCP } from '@/server/local-mcp';

/** Every trigger, condition and action type, with every optional field set. */
function fullAutomation(): any {
  return {
    id: 'auto-full',
    name: 'Everything',
    description: 'Every step the engine runs',
    homeId: HOME_ID,
    enabled: true,
    mode: 'restart',
    triggers: [
      { id: 't_state', type: 'state', accessoryId: AIRCON_ID, characteristicType: 'active', to: 1, from: 0, for: { minutes: 5 }, note: 'when it starts' },
      { id: 't_num', type: 'numeric_state', accessoryId: SENSOR_ID, characteristicType: 'relative_humidity', above: 65, below: 90 },
      { id: 't_group', type: 'state', serviceGroupId: GROUP_ID, characteristicType: 'power_state', to: true, enabled: false },
      { id: 't_virtual', type: 'state', accessoryId: VIRTUAL_ID, characteristicType: 'virtual_mode', to: 'Away' },
      { id: 't_time', type: 'time', at: '07:30', weekdays: [1, 2, 3, 4, 5] },
      { id: 't_interval', type: 'time_pattern', hours: '/2', minutes: '0' },
      { id: 't_sun', type: 'sun', event: 'sunset', offset: { minutes: -30 } },
      { id: 't_hook', type: 'webhook', webhookId: HOOK_ID, allowedMethods: ['POST'] },
      { id: 't_offline', type: 'device_availability', accessoryId: AIRCON_ID, to: 'unavailable', for: { minutes: 5 } },
      { id: 't_error', type: 'event', eventType: 'automation.error', eventData: { automationId: 'auto-other' } },
      { id: 't_system', type: 'system', event: 'relay_connected' },
      { id: 't_template', type: 'template', expression: "states('x') > 3", for: { seconds: 30 } },
    ],
    conditions: {
      operator: 'and',
      conditions: [
        { id: 'c_time', type: 'time', after: '09:00', before: '21:00', weekdays: [0, 6], note: 'weekends' },
        {
          operator: 'or',
          conditions: [
            { id: 'c_state', type: 'state', accessoryId: AIRCON_ID, characteristicType: 'active', value: 1 },
            { id: 'c_num', type: 'numeric_state', accessoryId: SENSOR_ID, characteristicType: 'relative_humidity', above: 70, enabled: false },
            {
              operator: 'not',
              conditions: [{
                id: 'c_sun', type: 'sun', after: 'sunset', afterOffset: { minutes: -15 }, before: 'sunrise', beforeOffset: { minutes: 20 },
              }],
            },
          ],
        },
        { id: 'c_template', type: 'template', expression: `virtual('${VIRTUAL_ID}') == "Home"` },
        { id: 'c_trigger', type: 'trigger', triggerId: 't_time' },
      ],
    },
    actions: [
      {
        id: 'a_set', type: 'set_characteristic', accessoryId: AIRCON_ID, characteristicType: 'active', value: 1,
        alias: 'Start the dryer', onError: 'retry', maxRetries: 3, retryDelayMs: 2000, note: 'it is flaky',
      },
      { id: 'a_group', type: 'set_service_group', groupId: GROUP_ID, characteristicType: 'brightness', value: 40, homeId: HOME_ID },
      { id: 'a_scene', type: 'execute_scene', sceneId: 'scene-1', homeId: HOME_ID, enabled: false },
      { id: 'a_virtual', type: 'virtual', accessoryId: VIRTUAL_ID, operation: 'set', value: 'Away' },
      { id: 'a_delay', type: 'delay', duration: { minutes: 2 } },
      { id: 'a_notify', type: 'notify', message: 'Done', title: 'Dryer', icon: 'fan', iconColor: 'blue', data: { sound: 'default' } },
      { id: 'check', type: 'agent', prompt: 'Is anything left on?', access: 'read', onError: 'continue' },
      {
        id: 'a_http', type: 'fire_webhook', url: 'https://example.com/hook', method: 'POST', headers: { 'X-Key': 'k' },
        body: '{"text":"{{ nodes.check.data.text }}"}', auth: { type: 'bearer', token: 'secret' },
      },
      { id: 'a_code', type: 'code', code: 'return input.value * 2', timeout: 3000 },
      {
        id: 'a_if', type: 'if_then_else',
        condition: { operator: 'or', conditions: [{ id: 'c_if', type: 'state', accessoryId: AIRCON_ID, characteristicType: 'active', value: 0 }] },
        then: [{ id: 'a_then', type: 'notify', message: 'then' }],
        else: [{ id: 'a_else', type: 'stop', reason: 'nothing to do', error: false }],
      },
      {
        id: 'a_choose', type: 'choose',
        choices: [{
          alias: 'morning',
          conditions: { operator: 'and', conditions: [{ id: 'c_choice', type: 'trigger', triggerId: 't_time' }] },
          actions: [{ id: 'a_choice', type: 'variables', variables: { greeting: 'morning' } }],
        }],
        default: [{ id: 'a_default', type: 'fire_event', eventType: 'custom.thing', eventData: { a: 1 } }],
      },
      {
        id: 'a_parallel', type: 'parallel',
        branches: [[{ id: 'a_p1', type: 'delay', duration: { seconds: 1 } }], [{ id: 'a_p2', type: 'code', code: 'return 2' }]],
      },
      { id: 'a_count', type: 'repeat', mode: 'count', count: 3, sequence: [{ id: 'a_r1', type: 'delay', duration: { seconds: 5 } }] },
      {
        id: 'a_while', type: 'repeat', mode: 'while',
        whileCondition: { operator: 'and', conditions: [{ id: 'c_while', type: 'template', expression: 'repeat.index < 3' }] },
        sequence: [],
      },
      {
        id: 'a_until', type: 'repeat', mode: 'until',
        untilCondition: { operator: 'and', conditions: [{ id: 'c_until', type: 'template', expression: 'repeat.index > 3' }] },
        sequence: [],
      },
      { id: 'a_each', type: 'repeat', mode: 'for_each', forEachItems: ['a', 'b'], sequence: [{ id: 'a_each_step', type: 'notify', message: '{{ repeat.item }}' }] },
      {
        id: 'a_wait', type: 'wait_for_trigger',
        triggers: [{ id: 't_wait', type: 'state', accessoryId: AIRCON_ID, characteristicType: 'active', to: 0 }],
        timeout: { minutes: 10 }, continueOnTimeout: false,
        onTimeout: [{ id: 'a_wait_timeout', type: 'notify', message: 'still running' }],
      },
      { id: 'a_wait_t', type: 'wait_for_template', expression: 'states("x") == 1', timeout: { seconds: 30 }, continueOnTimeout: true },
      { id: 'a_call', type: 'call_script', scriptId: 'auto-other', variables: { x: 1 }, responseVariable: 'answer' },
      { id: 'a_toggle', type: 'toggle_automation', automationId: 'auto-other', action: 'disable' },
      { id: 'a_merge', type: 'merge', mode: 'combine', combineKey: 'id', inputIds: ['a_p1', 'a_p2'] },
      { id: 'a_stop', type: 'stop', reason: 'finished', error: false, responseVariable: 'out' },
    ],
    metadata: { createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', triggerCount: 4 },
  };
}

function seed(automation: any): void {
  automationRows.push({ id: automation.id, homeId: HOME_ID, data: JSON.stringify(automation) });
}

function stored(id: string): any {
  return JSON.parse(automationRows.find((r) => r.id === id)!.data);
}

/** The definition, without what an update legitimately touches. */
function definition(automation: any): any {
  const { metadata: _m, uiState: _u, ...rest } = automation;
  return JSON.parse(JSON.stringify(rest));
}

async function readBack(id: string): Promise<any> {
  const listed = await handleGetHcAutomations();
  return listed[HOME].find((a: any) => a.id === id);
}

/** Send everything get_hc_automations returned straight back. */
async function resend(read: any, change: Record<string, unknown> = {}): Promise<any> {
  return handleUpdateHcAutomation({
    home: HOME, id: read.id, name: read.name, description: read.description, enabled: read.enabled,
    mode: read.mode, triggers: read.triggers, conditions: read.conditions, actions: read.actions, ...change,
  });
}

beforeEach(() => {
  automationRows.length = 0;
  virtualRows.length = 0;
  versionRows.length = 0;
  calls.length = 0;
  testRun = async () => ({ trace: null });
  virtualRows.push({
    id: VIRTUAL_ID, homeId: HOME_ID,
    data: JSON.stringify({ id: VIRTUAL_ID, name: 'House Mode', homeId: HOME_ID, type: 'input_select', options: ['Home', 'Away'] }),
  });
  seed({
    id: 'auto-other', name: 'Other', homeId: HOME_ID, enabled: true, mode: 'single',
    triggers: [{ id: 'o1', type: 'time', at: '06:00' }],
    conditions: { operator: 'and', conditions: [] },
    actions: [{ id: 'o2', type: 'delay', duration: { seconds: 1 } }],
    metadata: { createdAt: '', updatedAt: '', triggerCount: 0 },
  });
});

describe('copy, edit, resend', () => {
  it('changes nothing when sent back unchanged — every step type, every optional field', async () => {
    seed(fullAutomation());
    const read = await readBack('auto-full');
    expect(JSON.stringify(read)).not.toContain('_unsupported');

    await resend(read);

    expect(definition(stored('auto-full'))).toEqual(definition(fullAutomation()));
  });

  it('reads back in keys and names, never raw ids', async () => {
    seed(fullAutomation());
    const read = await readBack('auto-full');
    expect(read.triggers[0]).toEqual({
      id: 't_state', type: 'device', accessory: 'bedroom_1_air_conditioner_2222', characteristic: 'active',
      to: 1, from: 0, for: { minutes: 5 }, note: 'when it starts',
    });
    expect(read.triggers[2]).toMatchObject({ service_group: 'hall_lights_5555', characteristic: 'on', enabled: false });
    expect(read.triggers[3]).toMatchObject({ type: 'device', virtual: 'house_mode_4444' });
    expect(read.actions[1]).toEqual({ id: 'a_group', type: 'device', service_group: 'hall_lights_5555', brightness: 40 });
    expect(read.actions[2]).toEqual({ id: 'a_scene', type: 'scene', scene: 'Good Night', enabled: false });
    expect(read.actions[0]).toEqual({
      id: 'a_set', type: 'device', accessory: 'bedroom_1_air_conditioner_2222', active: 1,
      alias: 'Start the dryer', on_error: 'retry', max_retries: 3, retry_delay_ms: 2000, note: 'it is flaky',
    });
    expect(read.description).toBe('Every step the engine runs');
    expect(read.mode).toBe('restart');
  });

  it('changes only what was edited', async () => {
    seed(fullAutomation());
    const read = await readBack('auto-full');
    read.actions[0].active = 0;

    await resend(read);

    const expected = fullAutomation();
    expected.actions[0].value = 0;
    expect(definition(stored('auto-full'))).toEqual(definition(expected));
  });

  it('keeps step ids, so {{ nodes.<id> }} references survive an edit', async () => {
    seed(fullAutomation());
    const read = await readBack('auto-full');
    await resend(read, { name: 'Renamed' });
    const after = stored('auto-full');
    expect(after.actions.find((a: any) => a.type === 'agent').id).toBe('check');
    expect(after.actions.find((a: any) => a.type === 'fire_webhook').body).toContain('nodes.check.data.text');
  });
});

describe('an update over a saved layout', () => {
  const layout = {
    nodePositions: { t_time: { x: 1, y: 2 }, a_delay: { x: 3, y: 4 } },
    edges: [{ id: 'e1', source: 't_time', target: 'a_delay' }],
    stickyNotes: [{ id: 'n1', position: { x: 0, y: 0 }, text: 'Remember the dryer' }],
  };

  function seedDrawn() {
    seed({
      id: 'drawn', name: 'Drawn in the editor', homeId: HOME_ID, enabled: true, mode: 'single',
      triggers: [{ id: 't_time', type: 'time', at: '07:00' }],
      conditions: { operator: 'and', conditions: [] },
      actions: [{ id: 'a_delay', type: 'delay', duration: { seconds: 5 } }],
      metadata: { createdAt: '', updatedAt: '', triggerCount: 0 },
      uiState: layout,
    });
  }

  it('drops positions and wires once the steps are recompiled, keeping the notes', async () => {
    seedDrawn();
    await handleUpdateHcAutomation({ home: HOME, id: 'drawn', actions: [{ type: 'delay', seconds: 10 }] });
    expect(stored('drawn').uiState).toEqual({ stickyNotes: layout.stickyNotes });
  });

  it('leaves the layout alone when no step was resent', async () => {
    seedDrawn();
    await handleUpdateHcAutomation({ home: HOME, id: 'drawn', name: 'Renamed', enabled: false });
    expect(stored('drawn').uiState).toEqual(layout);
  });
});

describe('service groups', () => {
  const trigger = { type: 'time', at: '07:00' };

  it('takes a group by key or by name, for triggers and actions alike', async () => {
    const { automation } = await handleCreateHcAutomation({
      home: HOME, name: 'Hall',
      triggers: [{ type: 'device', service_group: 'Hall Lights', characteristic: 'on', to: true }],
      actions: [{ type: 'device', service_group: 'hall_lights_5555', on: false }],
    });
    const saved = stored(automation.id);
    expect(saved.triggers[0]).toMatchObject({ type: 'state', serviceGroupId: GROUP_ID, characteristicType: 'power_state' });
    expect(saved.actions[0]).toMatchObject({ type: 'set_service_group', groupId: GROUP_ID, characteristicType: 'power_state', value: false });
    expect(automation.triggers[0].service_group).toBe('hall_lights_5555');
    expect(automation.actions[0].service_group).toBe('hall_lights_5555');
  });

  it('refuses a group that does not exist, listing the ones that do', async () => {
    await expect(handleCreateHcAutomation({
      home: HOME, name: 'Hall', triggers: [trigger], actions: [{ type: 'device', service_group: 'Kitchen Lights', on: true }],
    })).rejects.toThrow('Service group not found: Kitchen Lights. Available: [hall_lights_5555, hall_lamps_6666]');
  });

  it('refuses a name that could be either of two groups', async () => {
    await expect(handleCreateHcAutomation({
      home: HOME, name: 'Hall', triggers: [trigger], actions: [{ type: 'device', service_group: 'hall', on: true }],
    })).rejects.toThrow('Ambiguous service group: hall. Matches: [hall_lights_5555, hall_lamps_6666]');
  });

  it('takes an accessory by its name as well as its key', async () => {
    const { automation } = await handleCreateHcAutomation({
      home: HOME, name: 'By name', triggers: [trigger],
      actions: [{ type: 'device', accessory: 'Bedroom 1 Air Conditioner', active: true }],
    });
    expect(automation.actions[0].accessory).toBe('bedroom_1_air_conditioner_2222');
  });
});

describe('scenes', () => {
  it('reads a scene back by name and takes either its name or its id', async () => {
    const { automation } = await handleCreateHcAutomation({
      home: HOME, name: 'Night', triggers: [{ type: 'time', at: '23:00' }],
      actions: [{ type: 'scene', scene: 'good night' }, { type: 'scene', scene: 'scene-1' }],
    });
    expect(automation.actions.map((a: any) => a.scene)).toEqual(['Good Night', 'Good Night']);
    expect(stored(automation.id).actions.map((a: any) => a.sceneId)).toEqual(['scene-1', 'scene-1']);
  });

  it('refuses a scene that does not exist', async () => {
    await expect(handleCreateHcAutomation({
      home: HOME, name: 'Night', triggers: [{ type: 'time', at: '23:00' }], actions: [{ type: 'scene', scene: 'Movie Time' }],
    })).rejects.toThrow('Scene not found: Movie Time. Available: [Good Night]');
  });
});

describe('advanced steps, written in the grammar', () => {
  it('compiles every block an agent can write, nested', async () => {
    const { automation } = await handleCreateHcAutomation({
      home: HOME, name: 'Blocks',
      triggers: [{ id: 'evening', type: 'sun', event: 'sunset', offset: { minutes: -30 } }],
      actions: [
        { id: 'ask', type: 'agent', prompt: 'Is anything left on downstairs?' },
        {
          type: 'if', conditions: [{ type: 'template', expression: "nodes.ask.data.ok == true" }],
          then: [
            {
              type: 'choose',
              choices: [{ conditions: [{ type: 'trigger', trigger: 'evening' }], actions: [{ type: 'notify', message: '{{ nodes.ask.data.text }}' }] }],
              default: [{ type: 'stop', reason: 'not this time' }],
            },
          ],
          else: [{ type: 'parallel', branches: [[{ type: 'delay', seconds: 1 }], [{ type: 'variables', variables: { tried: true } }]] }],
        },
        { type: 'repeat', mode: 'count', count: 2, actions: [{ type: 'code', code: 'return input' }] },
        { type: 'repeat', mode: 'while', while: [{ type: 'template', expression: 'repeat.index < 2' }], actions: [] },
        { type: 'repeat', mode: 'until', until: { operator: 'or', conditions: [{ type: 'template', expression: 'true' }] }, actions: [] },
        { type: 'repeat', mode: 'for_each', items: ['x', 'y'], actions: [{ type: 'notify', message: '{{ repeat.item }}' }] },
        {
          type: 'wait', trigger: { type: 'device', accessory: 'bedroom_1_air_conditioner_2222', characteristic: 'active', to: false },
          timeout: { minutes: 10 }, continue_on_timeout: false, on_timeout: [{ type: 'notify', message: 'gave up' }],
        },
        { type: 'wait_template', expression: 'true', timeout: 30 },
        { id: 'fetch', type: 'http', url: 'https://example.com', method: 'post', auth: { type: 'basic', username: 'u', password: 'p' } },
        { type: 'call', automation: 'Other', variables: { from: 'blocks' } },
        { type: 'toggle_automation', automation: 'auto-other', action: 'enable' },
        { type: 'event', event_type: 'custom.done' },
        { type: 'merge', inputs: ['ask', 'fetch'] },
      ],
    });
    const saved = stored(automation.id);
    const [ask, branch, count, loopWhile, loopUntil, each, wait, waitTemplate, http, call, toggle, event, merge] = saved.actions;
    expect(ask).toMatchObject({ id: 'ask', type: 'agent', access: 'read' });
    expect(branch.type).toBe('if_then_else');
    expect(branch.then[0].type).toBe('choose');
    expect(branch.then[0].choices[0].conditions.conditions[0]).toMatchObject({ type: 'trigger', triggerId: 'evening' });
    expect(branch.then[0].default[0]).toMatchObject({ type: 'stop', reason: 'not this time' });
    expect(branch.else[0].type).toBe('parallel');
    expect(branch.else[0].branches).toHaveLength(2);
    expect(count).toMatchObject({ type: 'repeat', mode: 'count', count: 2 });
    expect(count.sequence[0].type).toBe('code');
    expect(loopWhile.whileCondition.operator).toBe('and');
    expect(loopUntil.untilCondition.operator).toBe('or');
    expect(each.forEachItems).toEqual(['x', 'y']);
    expect(wait).toMatchObject({ type: 'wait_for_trigger', timeout: { minutes: 10 }, continueOnTimeout: false });
    expect(wait.triggers[0]).toMatchObject({ type: 'state', accessoryId: AIRCON_ID, characteristicType: 'active', to: false });
    expect(wait.onTimeout[0]).toMatchObject({ type: 'notify', message: 'gave up' });
    expect(waitTemplate).toMatchObject({ type: 'wait_for_template', timeout: { seconds: 30 } });
    expect(http).toMatchObject({ type: 'fire_webhook', method: 'POST', auth: { type: 'basic', username: 'u', password: 'p' } });
    expect(call).toMatchObject({ type: 'call_script', scriptId: 'auto-other', variables: { from: 'blocks' } });
    expect(toggle).toMatchObject({ type: 'toggle_automation', automationId: 'auto-other', action: 'enable' });
    expect(event).toMatchObject({ type: 'fire_event', eventType: 'custom.done' });
    expect(merge).toMatchObject({ type: 'merge', mode: 'append', inputIds: ['ask', 'fetch'] });

    // Every step comes back with an id, and the result is the same read-back.
    const ids = JSON.stringify(automation).match(/"id":/g) ?? [];
    expect(ids.length).toBeGreaterThan(20);
    expect(automation.actions[0].id).toBe('ask');
  });

  it('accepts negative sun offsets, on triggers and conditions', async () => {
    const { automation } = await handleCreateHcAutomation({
      home: HOME, name: 'Before sunset',
      triggers: [{ type: 'sun', event: 'sunset', offset: { minutes: -30 } }, { type: 'sun', event: 'sunrise', offset: -900 }],
      conditions: [{ type: 'sun', after: 'sunset', after_offset: { minutes: -15 }, before: 'sunrise', before_offset: { hours: -1 } }],
      actions: [{ type: 'delay', seconds: 1 }],
    });
    const saved = stored(automation.id);
    expect(saved.triggers[0].offset).toEqual({ minutes: -30 });
    expect(saved.triggers[1].offset).toEqual({ seconds: -900 });
    expect(saved.conditions.conditions[0]).toMatchObject({ afterOffset: { minutes: -15 }, beforeOffset: { hours: -1 } });
  });

  it('still refuses a negative wait', async () => {
    await expect(handleCreateHcAutomation({
      home: HOME, name: 'Bad', triggers: [{ type: 'time', at: '07:00' }], actions: [{ type: 'delay', seconds: -1 }],
    })).rejects.toThrow('action.duration must be a non-negative number of seconds');
  });

  it('refuses one id for two different steps', async () => {
    await expect(handleCreateHcAutomation({
      home: HOME, name: 'Twice', triggers: [{ type: 'time', at: '07:00' }],
      actions: [{ id: 'same', type: 'delay', seconds: 1 }, { id: 'same', type: 'delay', seconds: 2 }],
    })).rejects.toThrow('Step id "same" is used for two different steps; ids must be unique');
  });

  it('refuses a condition naming a trigger the automation does not have', async () => {
    await expect(handleCreateHcAutomation({
      home: HOME, name: 'Which', triggers: [{ id: 'morning', type: 'time', at: '07:00' }],
      conditions: [{ type: 'trigger', trigger: 'evening' }], actions: [{ type: 'delay', seconds: 1 }],
    })).rejects.toThrow('trigger condition names trigger "evening", which this automation does not have');
  });

  it('refuses a device step with an id that would split into two', async () => {
    await expect(handleCreateHcAutomation({
      home: HOME, name: 'Split', triggers: [{ type: 'time', at: '07:00' }],
      actions: [{ id: 'both', type: 'device', accessory: 'bedroom_1_air_conditioner_2222', active: true, cool_target: 20 }],
    })).rejects.toThrow('A device action with an "id" sets one property: give each property its own step');
  });

  it('names an unknown step type and lists the ones there are', async () => {
    await expect(handleCreateHcAutomation({
      home: HOME, name: 'Unknown', triggers: [{ type: 'time', at: '07:00' }], actions: [{ type: 'teleport' }],
    })).rejects.toThrow(/Unsupported action type: teleport\. Supported: \[device, virtual, scene, .*merge\]/);
  });
});

describe('webhook triggers', () => {
  it('mints an unguessable id and returns the full URL', async () => {
    const { automation } = await handleCreateHcAutomation({
      home: HOME, name: 'Doorbell', triggers: [{ type: 'webhook' }], actions: [{ type: 'notify', message: 'Ding' }],
    });
    const hook = automation.triggers[0];
    expect(hook.webhook_id).toMatch(/^[0-9a-f]{32}$/);
    expect(hook.url).toBe(`http://192.168.1.5:5656/rest/hooks/${hook.webhook_id}`);
  });

  it('keeps its own id across an edit, and never takes one it was handed', async () => {
    seed(fullAutomation());
    const read = await readBack('auto-full');
    await resend(read);
    expect(stored('auto-full').triggers[7].webhookId).toBe(HOOK_ID);

    // A copy of another automation's trigger, or a weak id typed by hand, is
    // not this automation's to keep: it gets a fresh one.
    const copy = await handleCreateHcAutomation({
      home: HOME, name: 'Copy', triggers: [read.triggers[7]], actions: [{ type: 'delay', seconds: 1 }],
    });
    expect(copy.automation.triggers[0].webhook_id).not.toBe(HOOK_ID);
    const weak = await handleCreateHcAutomation({
      home: HOME, name: 'Weak', triggers: [{ type: 'webhook', webhook_id: 'webhook-1' }], actions: [{ type: 'delay', seconds: 1 }],
    });
    expect(weak.automation.triggers[0].webhook_id).not.toBe('webhook-1');
  });

  it('fires the engine through the relay when its address is called', async () => {
    seed(fullAutomation());
    const result = await handleWebhookRequest({ method: 'POST', path: `/rest/hooks/${HOOK_ID}?room=hall`, body: '{"pressed":true}' });
    expect(result).toEqual({ accepted: true });
    expect(calls.find((c) => c.action === 'automation.webhook_trigger')?.payload).toEqual({
      webhookId: HOOK_ID, method: 'POST', query: { room: 'hall' }, body: { pressed: true },
    });
  });

  it('answers only "not found" for an id nobody has, and holds to the trigger\'s methods', async () => {
    seed(fullAutomation());
    expect(await handleWebhookRequest({ method: 'POST', path: '/rest/hooks/ffffffffffffffffffffffffffffffff' }))
      .toEqual({ error: 'Not found' });
    expect(await handleWebhookRequest({ method: 'POST', path: '/rest/hooks/short' })).toEqual({ error: 'Not found' });
    expect(await handleWebhookRequest({ method: 'GET', path: `/rest/hooks/${HOOK_ID}` })).toEqual({ error: 'Method not allowed' });
    expect(calls.some((c) => c.action === 'automation.webhook_trigger')).toBe(false);
  });
});

describe('versions', () => {
  it('lists what each change replaced, shows one in full and restores it', async () => {
    seed(fullAutomation());
    await handleUpdateHcAutomation({ home: HOME, id: 'auto-full', name: 'Second' });
    await handleUpdateHcAutomation({ home: HOME, id: 'auto-full', actions: [{ type: 'delay', seconds: 1 }] });

    const listed = await handleGetHcAutomationVersions({ home: HOME, id: 'auto-full' });
    expect(listed.versions.map((v: any) => [v.version, v.name])).toEqual([[2, 'Second'], [1, 'Everything']]);
    expect(listed.versions[1]).toMatchObject({ triggers: 13, actions: 31 });

    const one = await handleGetHcAutomationVersions({ home: HOME, id: 'Second', version: 1 });
    expect(one.version.automation.actions).toHaveLength(22);

    const restored = await handleRestoreHcAutomationVersion({ home: HOME, id: 'auto-full', version: 1 });
    expect(restored.restored_version).toBe(1);
    expect(definition(stored('auto-full'))).toEqual(definition(fullAutomation()));
    // The restore kept what it replaced, so it can itself be undone.
    expect((await handleGetHcAutomationVersions({ home: HOME, id: 'auto-full' })).versions).toHaveLength(3);
  });

  it('refuses a version that does not exist', async () => {
    seed(fullAutomation());
    await expect(handleRestoreHcAutomationVersion({ home: HOME, id: 'auto-full', version: 7 }))
      .rejects.toThrow('Version 7 not found. Versions: []');
  });
});

describe('run now', () => {
  it('runs it as the editor\'s Test does, and reports each step', async () => {
    seed(fullAutomation());
    testRun = async (payload) => ({
      trace: {
        status: 'success', startedAt: 'a', finishedAt: 'b', triggerData: payload.triggerData,
        steps: [{ type: 'action', nodeId: 'check', nodeType: 'agent', nodeSummary: 'Ask', result: 'executed', output: { text: 'All off' } }],
      },
    });
    const result = await handleRunHcAutomation({ home: HOME, id: 'auto-full', trigger: 't_time' });
    const sent = calls.find((c) => c.action === 'automation.test')!.payload;
    expect(sent).toMatchObject({ automationId: 'auto-full', homeId: HOME_ID, triggerData: { triggerId: 't_time', triggerType: 'time' } });
    expect(result.run.status).toBe('success');
    expect(result.run.steps[0]).toMatchObject({ id: 'check', result: 'executed', output: { text: 'All off' } });
  });

  it('runs as the first trigger by default and refuses one it does not have', async () => {
    seed(fullAutomation());
    testRun = async () => ({ trace: { status: 'success', steps: [] } });
    await handleRunHcAutomation({ home: HOME, id: 'Everything' });
    expect(calls.find((c) => c.action === 'automation.test')!.payload.triggerData.triggerId).toBe('t_state');
    await expect(handleRunHcAutomation({ home: HOME, id: 'auto-full', trigger: 'nope' }))
      .rejects.toThrow(/Trigger not found: nope/);
  });
});

describe('parity details', () => {
  it('finds an automation by id in any case, to update and to delete', async () => {
    seed(fullAutomation());
    await handleUpdateHcAutomation({ home: HOME, id: 'AUTO-FULL', name: 'Shouted' });
    expect(stored('auto-full').name).toBe('Shouted');
    const deleted = await handleDeleteHcAutomation({ home: HOME, id: 'Auto-Full' });
    expect(deleted).toEqual({ home: HOME, deleted: { id: 'auto-full', name: 'Shouted' }, message: 'Deleted Homecast automation "Shouted".' });
  });

  it('never stores an empty mode', async () => {
    seed(fullAutomation());
    await handleUpdateHcAutomation({ home: HOME, id: 'auto-full', mode: '' });
    expect(stored('auto-full').mode).toBe('restart');
    const { automation } = await handleCreateHcAutomation({
      home: HOME, name: 'Default', triggers: [{ type: 'time', at: '07:00' }], actions: [{ type: 'delay', seconds: 1 }], mode: '',
    });
    expect(stored(automation.id).mode).toBe('single');
  });

  it('narrows the list by automation name', async () => {
    seed(fullAutomation());
    const listed = await handleGetHcAutomations(undefined, 'every');
    expect(listed[HOME].map((a: any) => a.name)).toEqual(['Everything']);
  });
});

describe('what agents are told', () => {
  /** tools/list, exactly as an MCP client receives it. */
  async function describedTools(): Promise<Record<string, string>> {
    const response = JSON.parse(await handleMCP(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }), OPEN_CALLER));
    return Object.fromEntries(response.result.tools.map((t: any) => [t.name, t.description]));
  }

  it('names every key exactly as the compiler reads it', async () => {
    const create = (await describedTools()).create_hc_automation;
    for (const key of ['"service_group"', 'turn_on', '"on_error"', '"max_retries"', '"retry_delay_ms"',
      '"continue_on_timeout"', '"on_timeout"', '"event_type"', '"after_offset"', '"icon_color"', 'color_temp',
      'heat_target', '{{ nodes.<id>.data.text }}']) {
      expect(create).toContain(key);
    }
    for (const camel of ['serviceGroup', 'turnOn', 'onError', 'continueOnTimeout', 'colorTemp', 'createHcAutomation']) {
      expect(create).not.toContain(camel);
    }
  });

  it('offers run, versions and restore', async () => {
    const tools = await describedTools();
    expect(tools.run_hc_automation).toContain('as if its trigger had fired');
    expect(tools.get_hc_automation_versions).toContain('restore_hc_automation_version');
    expect(tools.restore_hc_automation_version).toContain('can itself be undone');
  });
});
