import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutomationEngine } from '../engine/AutomationEngine';
import { unconfirmedNotice, type Unconfirmed } from '../arrival-types';
import { automationCanNotify } from '../utils/actionWalker';
import type { Action, Automation } from '../types/automation';
import type { ExecutionTrace } from '../types/execution';
import type { HomeKitEvent } from '../../native/homekit-bridge';

const NIGHT = 2;
const DISARMED = 3;
const arm: Action = {
  id: 'arm', type: 'set_characteristic', accessoryId: 'ALARM', characteristicType: 'security_system_target_state', value: NIGHT,
} as Action;

function automation(actions: Action[], id = 'a1'): Automation {
  return {
    id, name: 'Arm at night', homeId: 'HOME', enabled: true, mode: 'single',
    triggers: [], conditions: { operator: 'and', conditions: [] }, actions, variables: {},
    metadata: { triggerCount: 0 },
  } as unknown as Automation;
}

describe('what became of a command', () => {
  let traces: ExecutionTrace[];
  let told: Unconfirmed[];
  let errors: string[];
  let report: (event: Partial<HomeKitEvent>) => void;
  let engine: AutomationEngine;
  let asked: unknown;
  const read = vi.fn(async () => asked);
  const sceneWrites = vi.fn(async () => [{ accessoryId: 'LOCK', characteristicType: 'lock_target_state', value: 1 }]);

  const says = (accessoryId: string, characteristicType: string, value: unknown) =>
    report({ type: 'characteristic.updated', accessoryId, characteristicType, value } as HomeKitEvent);
  const last = () => traces[traces.length - 1];

  beforeEach(() => {
    vi.useFakeTimers();
    traces = []; told = []; errors = []; asked = DISARMED;
    read.mockClear();
    engine = new AutomationEngine({
      bridge: {
        setCharacteristic: async () => {}, setServiceGroup: async () => {}, executeScene: async () => {},
        readCharacteristic: read, sceneWrites,
      },
      serviceGroupResolver: { getGroupsForAccessory: () => [], getMembers: () => ['LOCK', 'LOCK2'] },
      onTraceComplete: (trace) => traces.push(structuredClone(trace)),
      onNotify: async () => {},
      onUnconfirmed: (what) => told.push(what),
    });
    const fire = engine.fireEvent.bind(engine);
    engine.fireEvent = (type, data) => { if (type === 'automation.error') errors.push(String(data?.error)); fire(type, data); };
    engine.initialize((handler) => { report = handler as typeof report; return () => {}; });
    says('ALARM', 'security_system_current_state', DISARMED);
  });
  afterEach(() => { engine.teardown(); vi.useRealTimers(); });

  async function run(actions: Action[]) {
    engine.loadAutomations([automation(actions)]);
    await engine.manualTrigger('a1');
  }

  it('says a run failed when the alarm took the command and stayed disarmed', async () => {
    await run([arm]);
    expect(last()).toMatchObject({ status: 'success' });
    expect(last().steps[1].output).toMatchObject({ arrival: 'waiting' });

    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(traces).toHaveLength(2);
    expect(traces[1].id).toBe(traces[0].id);
    expect(last().status).toBe('error');
    expect(last().error).toBe("Didn't arm. It accepted the command but still says Disarmed");
    expect(last().steps[1]).toMatchObject({ result: 'error', output: { arrival: 'not_arrived', success: false, stillReads: DISARMED } });
    expect(told).toEqual([{
      automationId: 'a1', automationName: 'Arm at night', homeId: 'HOME', accessoryId: 'ALARM',
      targetType: 'security_system_target_state', value: NIGHT, still: DISARMED,
    }]);
    expect(errors).toHaveLength(1);
  });

  it('says nothing when it arms after its exit delay', async () => {
    await run([arm]);
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    says('ALARM', 'security_system_current_state', NIGHT);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(last()).toMatchObject({ status: 'success' });
    expect(last().steps[1].output).toMatchObject({ arrival: 'arrived' });
    expect(told).toEqual([]);
  });

  it('asks the accessory before saying it failed, in case a report was missed', async () => {
    await run([arm]);
    asked = NIGHT;
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(read).toHaveBeenCalledWith('ALARM', 'security_system_current_state');
    expect(last().steps[1].output).toMatchObject({ arrival: 'arrived' });
    expect(told).toEqual([]);
  });

  it('falls back on what it last said when it cannot be asked', async () => {
    read.mockImplementationOnce(() => new Promise(() => {}));
    await run([arm]);
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(told).toHaveLength(1);
  });

  it('tells someone once, not for every run, until the alarm moves again', async () => {
    for (let i = 0; i < 5; i++) {
      await run([arm]);
      await vi.advanceTimersByTimeAsync(6 * 60_000);
    }
    expect(traces.filter((trace) => trace.status === 'error')).toHaveLength(5);
    expect(told).toHaveLength(1);

    says('ALARM', 'security_system_current_state', NIGHT);
    says('ALARM', 'security_system_current_state', DISARMED);
    await run([arm]);
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(told).toHaveLength(2);
  });

  it('lets a person change their mind', async () => {
    await run([arm]);
    engine.noteOrder('alarm', 'security_system_target_state', DISARMED);
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(last().steps[1].output).toMatchObject({ arrival: 'superseded' });
    expect(told).toEqual([]);
  });

  it('tells a person disarming during the exit delay from an alarm refusing to arm', async () => {
    says('ALARM', 'security_system_target_state', NIGHT);
    await run([arm]);
    await vi.advanceTimersByTimeAsync(30_000);
    says('ALARM', 'security_system_target_state', DISARMED);
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(last().steps[1].output).toMatchObject({ arrival: 'superseded' });
    expect(told).toEqual([]);

    says('ALARM', 'security_system_target_state', NIGHT);
    await run([arm]);
    await vi.advanceTimersByTimeAsync(1_000);
    says('ALARM', 'security_system_target_state', DISARMED);
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(told).toHaveLength(1);
  });

  it('makes no claim about an accessory that never says where it is', async () => {
    asked = undefined;
    await run([{ ...arm, accessoryId: 'SILENT' } as Action]);
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(last().status).toBe('success');
    expect(last().steps[1].output).toMatchObject({ arrival: 'unknown' });
    expect(told).toEqual([]);
  });

  it('counts an alarm going off as armed', async () => {
    await run([arm]);
    says('ALARM', 'security_system_current_state', 4);
    await vi.advanceTimersByTimeAsync(0);
    expect(last().steps[1].output).toMatchObject({ arrival: 'arrived' });
  });

  it('does not hold up the actions after it, or the next run', async () => {
    const light = { id: 'light', type: 'set_characteristic', accessoryId: 'L', characteristicType: 'power_state', value: 1 } as Action;
    await run([arm, light]);
    expect(traces[0].steps.map((step) => step.nodeId)).toContain('light');
    expect(traces[0].steps[2].output).not.toHaveProperty('arrival');
    expect(engine.isRunning('a1')).toBe(false);
  });

  it('records a run once when there is nothing to check, or it was already so', async () => {
    says('ALARM', 'security_system_current_state', NIGHT);
    await run([arm]);
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(traces).toHaveLength(1);
    expect(traces[0].steps[1].output).toMatchObject({ arrival: 'arrived' });
  });

  it('checks the locks a scene and a group command', async () => {
    asked = 0;
    says('LOCK', 'lock_current_state', 0);
    says('LOCK2', 'lock_current_state', 0);
    await run([{ id: 'scene', type: 'execute_scene', sceneId: 'S' } as Action]);
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(last().error).toBe("Didn't lock. It accepted the command but still says Unlocked");

    await run([{ id: 'group', type: 'set_service_group', groupId: 'G', characteristicType: 'lock_target_state', value: 1 } as Action]);
    says('LOCK', 'lock_current_state', 1);
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(last().steps[1].output).toMatchObject({ arrival: 'not_arrived', notArrived: 'LOCK2' });
  });

  it('leaves a scene with nothing to check alone', async () => {
    sceneWrites.mockResolvedValueOnce([{ accessoryId: 'L', characteristicType: 'power_state', value: 1 }]);
    await run([{ id: 'scene', type: 'execute_scene', sceneId: 'S' } as Action]);
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(traces).toHaveLength(1);
  });

  it('leaves a run as it stands when the engine stops first', async () => {
    await run([arm]);
    engine.teardown();
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(traces).toHaveLength(1);
    expect(told).toEqual([]);
  });

  it('writes the notification in full, and gives its automation a switch', () => {
    expect(unconfirmedNotice(
      { automationName: 'Arm at night', targetType: 'security_system_target_state', value: NIGHT, still: DISARMED }, 'Alarm', 'Clitheroe Road',
    )).toEqual({
      title: "Alarm didn't arm",
      message: '"Arm at night" ran at Clitheroe Road, but Alarm still says Disarmed. Check it in its own app.',
    });
    expect(automationCanNotify(automation([arm]))).toBe(true);
    expect(automationCanNotify(automation([{ ...arm, characteristicType: 'power_state' } as Action]))).toBe(false);
  });
});
