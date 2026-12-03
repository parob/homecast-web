import { describe, it, expect } from 'vitest';
import type { Automation } from '@/automation/types/automation';
import { ACTION_NODES, LOGIC_NODES } from '../../constants';
import { automationToOutline, outlineToAutomation } from '../convert';
import {
  addPath, duplicateStep, findStep, insertStep, movePath, moveStep, newStep, removePath, removeStep, stepsBefore, stepsInside, updateStepData,
} from '../ops';

const def = (type: string) => [...ACTION_NODES, ...LOGIC_NODES].find((d) => d.type === type)!;

const base = {
  id: 'a', name: 'A', homeId: 'h', enabled: true, mode: 'single',
  triggers: [{ type: 'state', id: 't', accessoryId: 'door', characteristicType: 'contact_state', to: 1 }],
  conditions: { operator: 'and', conditions: [] },
  actions: [
    { type: 'execute_scene', id: 's1', sceneId: 'x' },
    {
      type: 'if_then_else', id: 'if1',
      condition: { operator: 'and', conditions: [{ type: 'state', id: 'c', accessoryId: 'tv', characteristicType: 'active', value: 1 }] },
      then: [{ type: 'execute_scene', id: 's2', sceneId: 'y' }],
      else: [],
    },
    { type: 'execute_scene', id: 's3', sceneId: 'z' },
  ],
  metadata: { createdAt: '', updatedAt: '', triggerCount: 0 },
} as unknown as Automation;

const save = (o: ReturnType<typeof automationToOutline>) => outlineToAutomation(o, { id: 'a', name: 'A', homeId: 'h', enabled: true }, base);

describe('outline edits', () => {
  it('adds a step to the end of a path, and the step after the If stays after it', () => {
    const outline = automationToOutline(base);
    const step = newStep(def('delay'));
    const next = insertStep(outline, { pathId: 'if1:else' }, step);
    const saved = save(next);
    const ifAction = saved.actions[1] as Extract<Automation['actions'][number], { type: 'if_then_else' }>;
    expect(ifAction.else?.map((a) => a.type)).toEqual(['delay']);
    expect(saved.actions.map((a) => a.id)).toEqual(['s1', 'if1', 's3']);
  });

  it('adds at a position in the automation’s own steps', () => {
    const next = insertStep(automationToOutline(base), { pathId: null, index: 1 }, newStep(def('notify')));
    expect(save(next).actions.map((a) => a.type)).toEqual(['execute_scene', 'notify', 'if_then_else', 'execute_scene']);
  });

  it('a new block arrives with its paths, and saves with them', () => {
    const choose = newStep(def('choose'));
    expect(choose.paths?.map((p) => p.kind)).toEqual(['choice', 'choice', 'default']);
    const withChoose = insertStep(automationToOutline(base), { pathId: null }, choose);
    const scene = newStep(def('run_scene'));
    const filled = insertStep(withChoose, { pathId: choose.paths![0].id }, { ...scene, data: { ...scene.data, config: { sceneId: 'q' } } });
    const action = save(filled).actions[3];
    expect(action.type).toBe('choose');
    if (action.type !== 'choose') return;
    expect(action.choices).toHaveLength(2);
    expect(action.choices[0].actions.map((a) => a.type)).toEqual(['execute_scene']);
    expect(action.default).toEqual([]);
  });

  it('removes a block but keeps what it held, where it was', () => {
    const next = removeStep(automationToOutline(base), 'if1');
    expect(save(next).actions.map((a) => a.id)).toEqual(['s1', 's2', 's3']);
    expect(findStep(next, 'if1')).toBeNull();
  });

  it('removing the Choose an older automation split its triggers with keeps every step', () => {
    // The old canvas saved "each trigger its own chain" as one Choose holding
    // every step. The Flow view draws it as a card above them all.
    const byTrigger = {
      ...base,
      actions: [{
        type: 'choose', id: 'choose-by-trigger',
        choices: [
          { conditions: { operator: 'and', conditions: [] }, actions: [{ type: 'execute_scene', id: 'a1', sceneId: 'x' }, { type: 'execute_scene', id: 'a2', sceneId: 'y' }] },
          { conditions: { operator: 'and', conditions: [] }, actions: [{ type: 'execute_scene', id: 'b1', sceneId: 'z' }] },
        ],
      }],
    } as unknown as Automation;
    const outline = automationToOutline(byTrigger);
    expect(stepsInside(findStep(outline, 'choose-by-trigger')!.step)).toBe(3);
    const next = removeStep(outline, 'choose-by-trigger');
    expect(outlineToAutomation(next, { id: 'a', name: 'A', homeId: 'h', enabled: true }, byTrigger).actions.map((a) => a.id)).toEqual(['a1', 'a2', 'b1']);
  });

  it('removes a block with everything in it only when asked to', () => {
    const outline = automationToOutline(base);
    expect(stepsInside(findStep(outline, 'if1')!.step)).toBe(1);
    const next = removeStep(outline, 'if1', { withContents: true });
    expect(save(next).actions.map((a) => a.id)).toEqual(['s1', 's3']);
    expect(findStep(next, 's2')).toBeNull();
  });

  it('removes a step from inside a path', () => {
    const next = removeStep(automationToOutline(base), 's2');
    const ifAction = save(next).actions[1] as Extract<Automation['actions'][number], { type: 'if_then_else' }>;
    expect(ifAction.then).toEqual([]);
  });

  it('moves a step within its list, never out of it', () => {
    const outline = automationToOutline(base);
    expect(save(moveStep(outline, 's3', -1)).actions.map((a) => a.id)).toEqual(['s1', 's3', 'if1']);
    expect(save(moveStep(outline, 's1', -1)).actions.map((a) => a.id)).toEqual(['s1', 'if1', 's3']);
  });

  it('duplicates a block with fresh ids all the way down', () => {
    const next = duplicateStep(automationToOutline(base), 'if1');
    const saved = save(next);
    expect(saved.actions).toHaveLength(4);
    const copy = saved.actions[2] as Extract<Automation['actions'][number], { type: 'if_then_else' }>;
    expect(copy.type).toBe('if_then_else');
    expect(copy.id).not.toBe('if1');
    expect(copy.then[0].id).not.toBe('s2');
  });

  it('adds a Choose path before its Otherwise, and reorders paths', () => {
    const choose = newStep(def('choose'));
    let outline = insertStep(automationToOutline(base), { pathId: null }, choose);
    outline = addPath(outline, choose.id, 'choice');
    const paths = () => findStep(outline, choose.id)!.step.paths!;
    expect(paths().map((p) => p.kind)).toEqual(['choice', 'choice', 'choice', 'default']);
    const third = paths()[2].id;
    outline = movePath(outline, third, -1);
    expect(paths()[1].id).toBe(third);
    // Never past the Otherwise.
    outline = movePath(outline, paths()[2].id, 1);
    expect(paths()[3].kind).toBe('default');
    outline = removePath(outline, third);
    expect(paths()).toHaveLength(3);
  });

  it('a Wait gains its "if it times out" path only when asked', () => {
    const wait = newStep(def('wait'));
    expect(wait.paths).toEqual([]);
    const outline = addPath(insertStep(automationToOutline(base), { pathId: null }, wait), wait.id, 'timeout');
    const saved = save(outline).actions[3];
    expect(saved.type).toBe('wait_for_trigger');
    if (saved.type === 'wait_for_trigger') expect(saved.onTimeout).toEqual([]);
  });

  it('knows which steps have run before a step: earlier ones, and the blocks around it', () => {
    const outline = automationToOutline(base);
    expect(stepsBefore(outline, 's3').map((s) => s.id)).toEqual(['s1', 'if1', 's2']);
    expect(stepsBefore(outline, 's2').map((s) => s.id)).toEqual(['s1', 'if1']);
  });

  it('updates a step’s settings wherever it is', () => {
    const next = updateStepData(automationToOutline(base), 's2', { note: 'Movie night' });
    const ifAction = save(next).actions[1] as Extract<Automation['actions'][number], { type: 'if_then_else' }>;
    expect(ifAction.then[0].note).toBe('Movie night');
  });
});
