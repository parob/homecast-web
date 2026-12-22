// A wait's own steps for when its time limit passes first: "Wait until the
// front door closes, for up to 10 minutes. If it's still open: tell me."
// They run on a timeout and only on a timeout, then the automation carries on
// or stops as the wait says.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ActionExecutor, type HomeKitBridge, type EngineCallbacks } from './ActionExecutor';
import { ExecutionContext } from './ExecutionContext';
import { ConditionEvaluator } from './ConditionEvaluator';
import { StateStore } from '../state/StateStore';
import type { Action, TriggerData } from '../types/automation';

const trigger: TriggerData = { triggerId: 't1', triggerType: 'state', timestamp: Date.now() };

function setLight(id: string, value: number): Action {
  return { type: 'set_characteristic', id, accessoryId: 'light', characteristicType: 'power_state', value };
}

describe('wait onTimeout', () => {
  let bridge: HomeKitBridge;
  let callbacks: EngineCallbacks;
  let executor: ActionExecutor;
  let fireWait: (() => void) | null;

  beforeEach(() => {
    const stateStore = new StateStore();
    bridge = {
      setCharacteristic: vi.fn().mockResolvedValue(undefined),
      setServiceGroup: vi.fn().mockResolvedValue(undefined),
      executeScene: vi.fn().mockResolvedValue(undefined),
    };
    fireWait = null;
    callbacks = {
      fireEvent: vi.fn(),
      sendNotification: vi.fn().mockResolvedValue(undefined),
      setAutomationEnabled: vi.fn(),
      triggerAutomation: vi.fn().mockResolvedValue(undefined),
      callAutomation: vi.fn().mockResolvedValue({}),
      registerTemporaryTrigger: vi.fn().mockImplementation((_triggers, cb) => {
        fireWait = () => cb({ triggerId: 'w', triggerType: 'state', timestamp: Date.now() });
        return () => {};
      }),
    };
    executor = new ActionExecutor(stateStore, new ConditionEvaluator(stateStore), bridge, callbacks);
  });

  const wait = (extra: Partial<Extract<Action, { type: 'wait_for_trigger' }>> = {}): Action => ({
    type: 'wait_for_trigger',
    id: 'wait',
    triggers: [{ type: 'state', id: 'w', accessoryId: 'door', characteristicType: 'contact_state', to: 0 }],
    timeout: { seconds: 0.01 },
    onTimeout: [setLight('on-timeout', 1)],
    ...extra,
  });

  it('runs its steps when the time runs out, then carries on', async () => {
    const ctx = new ExecutionContext('a', 'A', trigger);
    await executor.executeSequence([wait(), setLight('after', 0)], ctx);

    const calls = (bridge.setCharacteristic as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[2]);
    expect(calls).toEqual([1, 0]);
    const timeoutStep = ctx.buildTrace('success').steps.find((s) => s.nodeId === 'on-timeout');
    expect(timeoutStep?.parentNodeId).toBe('wait');
    expect(timeoutStep?.branch).toBe('timeout');
  });

  it('skips them when what it waited for happens', async () => {
    const ctx = new ExecutionContext('a', 'A', trigger);
    const run = executor.executeSequence([wait({ timeout: { seconds: 5 } }), setLight('after', 0)], ctx);
    await Promise.resolve();
    fireWait?.();
    await run;

    const calls = (bridge.setCharacteristic as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[2]);
    expect(calls).toEqual([0]);
  });

  it('runs them and then stops when the wait says not to carry on', async () => {
    const ctx = new ExecutionContext('a', 'A', trigger);
    await executor.executeSequence([wait({ continueOnTimeout: false }), setLight('after', 0)], ctx).catch(() => {});

    const calls = (bridge.setCharacteristic as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[2]);
    expect(calls).toEqual([1]);
  });

  it('works the same for a wait on a template', async () => {
    const ctx = new ExecutionContext('a', 'A', trigger);
    const action: Action = {
      type: 'wait_for_template', id: 'wt', expression: 'false', timeout: { seconds: 0.01 },
      onTimeout: [setLight('on-timeout', 1)],
    };
    await executor.executeSequence([action], ctx);
    expect((bridge.setCharacteristic as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[2])).toEqual([1]);
  });
});
