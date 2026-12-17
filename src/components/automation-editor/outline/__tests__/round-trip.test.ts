// Opening an automation in the editor and saving it without a change must
// give back exactly what was opened — every path, every step, every field —
// whoever wrote it. The canvas this replaced could not: Choose, At the same
// time and Repeat saved empty, a Wait waited for nothing, a second condition
// was dropped, and an edit over MCP left a layout pointing at steps that no
// longer existed.

import { describe, it, expect } from 'vitest';
import type { Automation } from '@/automation/types/automation';
import { automationToOutline, outlineToAutomation } from '../convert';

const meta = (a: Automation) => ({ id: a.id, name: a.name, homeId: a.homeId, enabled: a.enabled });

function roundTrip(a: Automation): Automation {
  return outlineToAutomation(automationToOutline(a), meta(a), a);
}

function comparable(a: Automation) {
  const { metadata, uiState, ...rest } = a;
  return { ...rest, metadata: { ...metadata, updatedAt: 'x' } };
}

const everything: Automation = {
  id: 'auto-1',
  name: 'Evening arrival',
  description: 'Written by the Agent',
  homeId: 'home-1',
  enabled: true,
  mode: 'restart',
  triggers: [
    { type: 'state', id: 't1', accessoryId: 'door', characteristicType: 'contact_state', to: 1, from: 0, note: 'The front one' },
    { type: 'numeric_state', id: 't2', serviceGroupId: 'g1', characteristicType: 'current_temperature', above: 25, for: { minutes: 5 } },
    { type: 'sun', id: 't3', event: 'sunset', offset: { minutes: -30 } },
    { type: 'time', id: 't4', at: '07:00', weekdays: [1, 2, 3] },
    { type: 'time_pattern', id: 't5', minutes: '/15' },
    { type: 'webhook', id: 't6', webhookId: 'a1b2c3', allowedMethods: ['POST'] },
    { type: 'device_availability', id: 't7', accessoryId: 'cam', to: 'unavailable', for: { minutes: 10 } },
    { type: 'event', id: 't8', eventType: 'automation.error' },
    { type: 'template', id: 't9', expression: '{{ true }}', for: { seconds: 5 } },
    { type: 'state', id: 't10', accessoryId: 'lamp', characteristicType: 'power_state', enabled: false },
  ],
  conditions: {
    operator: 'and',
    conditions: [
      { type: 'sun', id: 'c1', after: 'sunset', afterOffset: { minutes: -15 }, before: 'sunrise' },
      { type: 'time', id: 'c2', after: '18:00', before: '23:00', weekdays: [0, 6] },
      { operator: 'or', conditions: [
        { type: 'state', id: 'c3', accessoryId: 'tv', characteristicType: 'active', value: 1 },
        { type: 'numeric_state', id: 'c4', accessoryId: 'thermo', characteristicType: 'current_temperature', below: 18 },
      ] },
      { type: 'template', id: 'c5', expression: "{{ is_state('x','on') }}", note: 'Belt and braces' },
    ],
  },
  actions: [
    {
      type: 'choose', id: 'a1', alias: 'Pick a scene',
      choices: [
        { alias: 'TV', conditions: { operator: 'and', conditions: [{ type: 'state', id: 'k1', accessoryId: 'tv', characteristicType: 'active', value: 1 }] },
          actions: [{ type: 'execute_scene', id: 'a2', sceneId: 's-movie', homeId: 'home-1' }] },
        { conditions: { operator: 'and', conditions: [{ type: 'time', id: 'k2', after: '23:00' }] },
          actions: [{ type: 'set_characteristic', id: 'a3', accessoryId: 'hall', characteristicType: 'brightness', value: 20 }] },
      ],
      default: [{ type: 'execute_scene', id: 'a4', sceneId: 's-welcome' }],
    },
    {
      type: 'parallel', id: 'a5',
      branches: [
        [{ type: 'set_service_group', id: 'a6', groupId: 'kitchen', characteristicType: 'power_state', value: true }],
        [{ type: 'set_characteristic', id: 'a7', accessoryId: 'thermo', characteristicType: 'target_temperature', value: 21, onError: 'retry', maxRetries: 3, retryDelayMs: 2000 }],
      ],
    },
    {
      type: 'wait_for_trigger', id: 'a8',
      triggers: [{ type: 'state', id: 'w1', accessoryId: 'door', characteristicType: 'contact_state', to: 0 }],
      timeout: { minutes: 10 }, continueOnTimeout: true,
      onTimeout: [
        { type: 'notify', id: 'a9', message: 'Front door is still open', title: 'Door', icon: 'door', data: { sound: 'alert' } },
        { type: 'stop', id: 'a10', reason: 'Door left open', error: false },
      ],
    },
    {
      type: 'repeat', id: 'a11', mode: 'while',
      whileCondition: { operator: 'and', conditions: [{ type: 'state', id: 'r1', accessoryId: 'porch', characteristicType: 'power_state', value: 1 }] },
      sequence: [
        { type: 'set_characteristic', id: 'a12', accessoryId: 'porch', characteristicType: 'power_state', value: 0 },
        { type: 'delay', id: 'a13', duration: { seconds: 1 } },
      ],
    },
    {
      type: 'if_then_else', id: 'a14',
      condition: { operator: 'not', conditions: [{ type: 'state', id: 'i1', accessoryId: 'alarm', characteristicType: 'security_system_current_state', value: 3 }] },
      then: [{ type: 'agent', id: 'a15', prompt: 'Is anything left on in the garage?', access: 'read' }],
      else: [],
    },
    { type: 'notify', id: 'a16', message: 'Garage check: {{ nodes.a15.data.text }}', enabled: false, note: 'Muted for now' },
    { type: 'fire_webhook', id: 'a17', url: 'https://example.com/hook', method: 'POST', body: { door: '{{ trigger.to_value }}' }, auth: { type: 'bearer', token: 'tok' } },
    { type: 'call_script', id: 'a18', scriptId: 'auto-2', variables: { level: 3 }, responseVariable: 'answer' },
    { type: 'toggle_automation', id: 'a19', automationId: 'auto-3', action: 'disable' },
    { type: 'code', id: 'a20', code: 'return 1', timeout: 1000 },
    { type: 'variables', id: 'a21', variables: { count: 2 } },
    { type: 'virtual', id: 'a22', accessoryId: 'v-mode', operation: 'select', value: 'Evening' },
    { type: 'merge', id: 'a23', mode: 'append', inputIds: ['a15', 'a17'] },
    { type: 'wait_for_template', id: 'a24', expression: '{{ false }}', timeout: { seconds: 90 }, continueOnTimeout: false },
  ],
  metadata: { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', triggerCount: 4 },
} as unknown as Automation;

describe('outline round trip', () => {
  it('gives back exactly what was opened', () => {
    expect(comparable(roundTrip(everything))).toEqual(comparable(everything));
  });

  it('is stable: a second save changes nothing more', () => {
    const once = roundTrip(everything);
    expect(comparable(roundTrip(once))).toEqual(comparable(once));
  });

  it('drops the canvas layout, which pointed at step ids, and keeps written notes', () => {
    const withLayout = {
      ...everything,
      uiState: {
        nodePositions: { stale: { x: 1, y: 2 } },
        edges: [{ id: 'e', source: 'stale', target: 'gone' }],
        stickyNotes: [{ id: 'n1', position: { x: 0, y: 0 }, text: 'Remember the porch' }],
      },
    } as Automation;
    const saved = roundTrip(withLayout);
    expect(saved.uiState).toEqual({ stickyNotes: withLayout.uiState!.stickyNotes });
  });

  it('keeps a new automation to the fields it has', () => {
    const fresh = outlineToAutomation({ triggers: [], conditions: [], conditionLogic: 'and', steps: [] }, { id: 'n', name: 'New', homeId: 'h', enabled: true });
    expect(fresh.mode).toBe('single');
    expect(fresh.uiState).toBeUndefined();
    expect(fresh.conditions).toEqual({ operator: 'and', conditions: [] });
  });

  it('reads every path of every block', () => {
    const outline = automationToOutline(everything);
    const kinds = (id: string) => outline.steps.find((s) => s.id === id)?.paths?.map((p) => `${p.kind}:${p.steps.length}`);
    expect(kinds('a1')).toEqual(['choice:1', 'choice:1', 'default:1']);
    expect(kinds('a5')).toEqual(['branch:1', 'branch:1']);
    expect(kinds('a8')).toEqual(['timeout:2']);
    expect(kinds('a11')).toEqual(['body:2']);
    expect(kinds('a14')).toEqual(['then:1', 'else:0']);
    expect(outline.conditions).toHaveLength(4);
    expect(outline.conditions[2].data.nodeType).toBe('condition_group');
  });

  it('shows a wait as what it waits for, and a sun offset signed in minutes', () => {
    const outline = automationToOutline(everything);
    const wait = outline.steps.find((s) => s.id === 'a8')!.data;
    expect(wait.config).toMatchObject({ accessoryId: 'door', characteristicType: 'contact_state', to: 0, timeoutSeconds: 600 });
    expect(wait.isConfigured).toBe(true);
    expect(outline.triggers.find((t) => t.id === 't3')!.data.config.offsetMinutes).toBe(-30);
    expect(outline.steps.find((s) => s.id === 'a16')!.data).toMatchObject({ enabled: false, note: 'Muted for now' });
  });

  it('keeps a top-level "none of these" as one group', () => {
    const none = { ...everything, conditions: { operator: 'not', conditions: [{ type: 'state', id: 'x', accessoryId: 'a', characteristicType: 'on', value: 1 }] } } as Automation;
    const outline = automationToOutline(none);
    expect(outline.conditions).toHaveLength(1);
    expect(roundTrip(none).conditions).toEqual({ operator: 'and', conditions: [none.conditions] });
  });
});
