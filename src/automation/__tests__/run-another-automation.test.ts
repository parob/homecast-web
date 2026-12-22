// "Run another automation": the step that always failed with "Script not found".

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutomationEngine } from '../engine/AutomationEngine';
import type { Action, Automation, ConditionBlock } from '../types/automation';
import type { ExecutionTrace } from '../types/execution';

let engine: AutomationEngine;
let writes: string[];
let traces: ExecutionTrace[];

const automation = (id: string, actions: Action[], more: Partial<Automation> = {}): Automation => ({
  id, name: `Name of ${id}`, homeId: 'home-1', enabled: true, mode: 'single', triggers: [],
  conditions: { operator: 'and', conditions: [] }, actions,
  metadata: { createdAt: '', updatedAt: '', triggerCount: 0 }, ...more,
});
const set = (id: string): Action => ({ id, type: 'set_characteristic', accessoryId: id, characteristicType: 'power_state', value: 1 });
const call = (scriptId: string, more: Record<string, unknown> = {}) => ({ id: 'call', type: 'call_script', scriptId, ...more }) as Action;
const wait = (seconds: number): Action => ({ id: 'wait', type: 'delay', duration: { seconds } });

beforeEach(() => {
  writes = [];
  traces = [];
  engine = new AutomationEngine({
    bridge: {
      setCharacteristic: async (id: string) => { writes.push(id); },
      setServiceGroup: async () => {},
      executeScene: async () => {},
    } as never,
    onTraceComplete: (t) => traces.push(t),
    onNotify: async () => {},
  } as never);
  engine.initialize(() => () => {});
});
afterEach(() => {
  engine.teardown();
  vi.useRealTimers();
});

describe('run another automation', () => {
  it('runs it, waits for it, then carries on', async () => {
    engine.loadAutomations([
      automation('caller', [call('target'), set('after')]),
      automation('target', [wait(0.03), set('inside')]),
    ]);
    const trace = await engine.manualTrigger('caller');
    expect(trace?.status).toBe('success');
    expect(writes).toEqual(['inside', 'after']);
    await vi.waitFor(() => expect(traces.map((t) => t.automationId)).toContain('target'));
  });

  it('hands over variables and takes back what a Stop returns', async () => {
    engine.loadAutomations([
      automation('caller', [call('target', { variables: { level: 7 }, responseVariable: 'answer' })]),
      automation('target', [{ id: 's', type: 'stop', responseVariable: 'level' } as Action]),
    ]);
    const trace = await engine.manualTrigger('caller');
    expect(trace?.status).toBe('success');
    expect(trace?.variables.answer).toMatchObject({ level: 7 });
  });

  it.each([
    ['missing', 'nowhere', {}, /no longer exists/],
    ['switched off', 'target', { enabled: false }, /switched off/],
    ['in another home', 'target', { homeId: 'home-2' }, /not in this home/],
  ])('fails clearly when the target is %s', async (_what, target, more, message) => {
    engine.loadAutomations([
      automation('caller', [call(target as string), set('after')]),
      automation('target', [set('inside')], more as Partial<Automation>),
    ]);
    const trace = await engine.manualTrigger('caller');
    expect(trace?.status).toBe('error');
    expect(trace?.error).toMatch(message as RegExp);
    expect(writes).toEqual([]);
  });

  it('fails when the target fails', async () => {
    engine.loadAutomations([
      automation('caller', [call('target'), set('after')]),
      automation('target', [{ id: 's', type: 'stop', error: true, reason: 'No good' } as Action]),
    ]);
    const trace = await engine.manualTrigger('caller');
    expect(trace?.error).toMatch(/failed: No good/);
    expect(writes).toEqual([]);
  });

  it('stops a loop, however long the way round', async () => {
    engine.loadAutomations([
      automation('a', [set('a'), call('b')]),
      automation('b', [set('b'), call('a')]),
    ]);
    const trace = await engine.manualTrigger('a');
    expect(trace?.status).toBe('error');
    expect(trace?.error).toMatch(/Cycle detected/);
    expect(writes).toEqual(['a', 'b']);
  });

  it('does not start a second run of one that is already running', async () => {
    engine.loadAutomations([
      automation('one', [call('target')]),
      automation('two', [call('target')]),
      automation('target', [wait(0.05), set('inside')]),
    ]);
    const first = engine.manualTrigger('one');
    const second = await engine.manualTrigger('two');
    expect(second?.error).toMatch(/already running/);
    expect((await first)?.status).toBe('success');
    expect(writes).toEqual(['inside']);
  });
});

describe('a condition that decides nothing', () => {
  const empty: ConditionBlock = { operator: 'and', conditions: [] };
  const unfinished: ConditionBlock = { operator: 'and', conditions: [{ type: 'state', id: 'c', accessoryId: 'lamp', characteristicType: 'power_state', value: undefined }] };
  const run = async (action: unknown) => {
    engine.loadAutomations([automation('a', [action as Action, set('after')])]);
    return engine.manualTrigger('a');
  };

  it.each([['empty', empty], ['unfinished', unfinished]])('an If with an %s condition runs neither path', async (_n, condition) => {
    const trace = await run({ id: 'i', type: 'if_then_else', condition, then: [set('then')], else: [set('else')] });
    expect(trace?.status).toBe('error');
    expect(writes).toEqual([]);
  });

  it.each([['while', empty], ['until', empty], ['while', unfinished], ['until', unfinished]])('Repeat %s does not loop on it', async (mode, condition) => {
    const trace = await run({ id: 'r', type: 'repeat', mode, [`${mode}Condition`]: condition, sequence: [] });
    expect(trace?.status).toBe('error');
    expect(writes).toEqual([]);
  });

  it('Choose does not skip past a path it cannot decide', async () => {
    const trace = await run({ id: 'c', type: 'choose', choices: [{ conditions: unfinished, actions: [set('one')] }], default: [set('default')] });
    expect(trace?.status).toBe('error');
    expect(writes).toEqual([]);
  });

  it('an automation with no conditions of its own still runs', async () => {
    const trace = await run(set('lamp'));
    expect(trace?.status).toBe('success');
  });
});
