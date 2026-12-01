// An Agent step asks Homecast Agent something part-way through a run and
// hands the answer to the nodes after it. Three things have to hold: later
// nodes can read the answer, an Agent that declined to act does not fail the
// automation, and an Agent that never answers is a failed step whose own
// on-error setting decides what happens next.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AutomationEngine } from '../engine/AutomationEngine';
import type { HomeKitBridge } from '../engine/ActionExecutor';
import { buildAgentInput, AGENT_INPUT_MAX_BYTES } from '../engine/agent-input';
import { normaliseAgentStepResult } from '../types/agent';
import type { AgentStepRequest, AgentStepResult } from '../types/agent';
import type { Action, Automation, TriggerData } from '../types/automation';
import type { ExecutionTrace } from '../types/execution';

function makeBridge(): HomeKitBridge {
  return {
    setCharacteristic: vi.fn().mockResolvedValue(undefined),
    setServiceGroup: vi.fn().mockResolvedValue(undefined),
    executeScene: vi.fn().mockResolvedValue(undefined),
  };
}

function automation(actions: Action[]): Automation {
  return {
    id: 'auto-1',
    name: 'Night check',
    homeId: 'home-1',
    enabled: true,
    mode: 'single',
    triggers: [{ type: 'state', id: 'trig-1', accessoryId: 'door-1', characteristicType: 'contact_state', to: 1 }],
    conditions: { operator: 'and', conditions: [] },
    actions,
    metadata: { createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', triggerCount: 0 },
  };
}

const AGENT: Action = { type: 'agent', id: 'agent-1', prompt: 'Door changed to {{ trigger.to_value }}. Anything left on?', access: 'read' };
const NOTIFY: Action = { type: 'notify', id: 'notify-1', message: '{{ nodes["agent-1"].data.text }}' };

async function run(
  actions: Action[],
  onAgent: ((request: AgentStepRequest) => Promise<AgentStepResult>) | undefined,
) {
  const traces: ExecutionTrace[] = [];
  const notified: string[] = [];
  const engine = new AutomationEngine({
    bridge: makeBridge(),
    onNotify: async (message) => { notified.push(message); return { delivered: true, channels: ['push'] }; },
    ...(onAgent ? { onAgent } : {}),
    onTraceComplete: (t) => { traces.push(t); },
  });

  let emit: ((e: unknown) => void) | undefined;
  engine.initialize((handler) => { emit = handler as (e: unknown) => void; return () => {}; });
  engine.loadAutomations([automation(actions)]);
  emit!({ type: 'characteristic.updated', accessoryId: 'door-1', characteristicType: 'contact_state', value: 1 });

  for (let i = 0; i < 50 && traces.length === 0; i++) await new Promise((r) => setTimeout(r, 0));
  engine.teardown();
  expect(traces).toHaveLength(1);
  const step = (type: string) => traces[0].steps.find((s) => s.nodeType === type);
  return { trace: traces[0], agent: step('agent'), notify: step('notify'), notified };
}

describe('the Agent step', () => {
  beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('sends the resolved prompt and gives the answer to the next node', async () => {
    const onAgent = vi.fn(async (_request: AgentStepRequest): Promise<AgentStepResult> => ({
      ok: true, text: 'Counter Lights are on in the Kitchen.', skipped: null, changed: 0,
    }));
    const { agent, notified, trace } = await run([AGENT, NOTIFY], onAgent);

    const request = onAgent.mock.calls[0][0];
    expect(request).toMatchObject({
      automationId: 'auto-1', homeId: 'home-1', stepId: 'agent-1', access: 'read',
      prompt: 'Door changed to 1. Anything left on?',
    });
    expect(request.input).toMatchObject({ trigger: { triggerType: 'state', accessoryId: 'door-1', toValue: 1 } });

    expect(agent?.result).toBe('executed');
    expect(agent?.output).toEqual({ text: 'Counter Lights are on in the Kitchen.', ok: true, skipped: null, changed: 0 });
    // The raw template stays in the step's input, for diagnosing a bad one.
    expect(agent?.input).toMatchObject({ prompt: AGENT.type === 'agent' ? AGENT.prompt : '', access: 'read' });
    expect(notified).toEqual(['Counter Lights are on in the Kitchen.']);
    expect(trace.status).toBe('success');
  });

  it.each(['allowance', 'rate_limit', 'disabled', 'unavailable', 'error'] as const)(
    'an Agent that did nothing (%s) is a skipped step, not a failed run',
    async (skipped) => {
      const { agent, notify, trace } = await run([AGENT, NOTIFY], async () => ({ ok: false, text: '', skipped, changed: 0 }));
      expect(agent?.result).toBe('skipped');
      expect(agent?.output).toEqual({ text: '', ok: false, skipped, changed: 0 });
      expect(agent?.error).toBeUndefined();
      // The run carried on to the next node.
      expect(notify).toBeDefined();
      expect(trace.status).toBe('success');
    },
  );

  it('with no Agent to ask, the step says so and the run carries on', async () => {
    const { agent, notify, trace } = await run([AGENT, NOTIFY], undefined);
    expect(agent?.result).toBe('skipped');
    expect(agent?.output).toMatchObject({ ok: false, skipped: 'unavailable' });
    expect(notify).toBeDefined();
    expect(trace.status).toBe('success');
  });

  it('an Agent that never answers fails the step and, by default, stops the run', async () => {
    const { agent, notify, trace } = await run(
      [AGENT, NOTIFY], async () => { throw new Error('Agent did not answer within 90 seconds'); });
    expect(agent?.result).toBe('error');
    expect(agent?.error).toContain('did not answer');
    expect(notify).toBeUndefined();
    expect(trace.status).toBe('error');
  });

  it('the same failure with on-error "continue" lets the run go on', async () => {
    const forgiving: Action = { ...AGENT, onError: 'continue' } as Action;
    const { agent, notify, trace } = await run(
      [forgiving, NOTIFY], async () => { throw new Error('Agent did not answer within 90 seconds'); });
    expect(agent?.result).toBe('error');
    expect(agent?.output).toMatchObject({ continued: true });
    expect(notify).toBeDefined();
    expect(trace.status).toBe('success');
  });

  it('a step that may control says so, and anything else is read-only', async () => {
    const onAgent = vi.fn(async (_request: AgentStepRequest): Promise<AgentStepResult> => ({ ok: true, text: 'Done.', skipped: null, changed: 2 }));
    await run([{ ...AGENT, access: 'control' } as Action], onAgent);
    expect((onAgent.mock.calls[0][0]).access).toBe('control');

    onAgent.mockClear();
    await run([{ ...AGENT, access: 'everything' } as unknown as Action], onAgent);
    expect((onAgent.mock.calls[0][0]).access).toBe('read');
  });
});

describe('reading a result off the wire', () => {
  it('keeps a well-formed result as it is', () => {
    expect(normaliseAgentStepResult({ requestId: 'r1', ok: true, text: 'Hi', skipped: null, changed: 3 }))
      .toEqual({ ok: true, text: 'Hi', skipped: null, changed: 3 });
  });

  it('never invents success from a malformed one', () => {
    expect(normaliseAgentStepResult(undefined)).toEqual({ ok: false, text: '', skipped: null, changed: 0 });
    expect(normaliseAgentStepResult({ ok: 'yes', skipped: 'holiday', changed: 'lots' }))
      .toEqual({ ok: false, text: '', skipped: null, changed: 0 });
  });
});

describe('the context sent with the prompt', () => {
  const trigger: TriggerData = {
    triggerId: 't1', triggerType: 'webhook', timestamp: 1, webhookPayload: { room: 'Kitchen', nested: { big: 'x'.repeat(9000) } },
  };

  it('carries the trigger and the simple values earlier nodes produced', () => {
    const input = buildAgentInput(trigger, [['http-1', { status: 200, body: { huge: true }, ok: true }]]);
    expect(input).toEqual({
      trigger: { triggerId: 't1', triggerType: 'webhook', timestamp: 1, room: 'Kitchen' },
      nodes: { 'http-1': { status: 200, ok: true } },
    });
  });

  it('stays inside its cap by dropping the oldest nodes first', () => {
    const outputs: [string, Record<string, unknown>][] = Array.from({ length: 30 }, (_, i) => [`n${i}`, { text: 'y'.repeat(400) }]);
    const input = buildAgentInput(trigger, outputs) as { nodes: Record<string, unknown> };
    expect(new TextEncoder().encode(JSON.stringify(input)).length).toBeLessThanOrEqual(AGENT_INPUT_MAX_BYTES);
    expect(Object.keys(input.nodes)).toContain('n29');
    expect(Object.keys(input.nodes)).not.toContain('n0');
  });

  it('never fails on a trigger too large to send', () => {
    const long = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, 'z'.repeat(400)]));
    const input = buildAgentInput({ ...trigger, eventData: long }, []);
    expect(input).toEqual({ trigger: { triggerType: 'webhook' }, nodes: {} });
  });
});
