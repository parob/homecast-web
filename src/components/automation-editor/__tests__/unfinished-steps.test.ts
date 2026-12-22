// @vitest-environment jsdom
// A step is finished when it has the part that says what it checks or does.
// One that is not must be named on save, and must not turn into something else.

import { describe, expect, it } from 'vitest';
import { isNodeConfigured, LOGIC_NODES, TRIGGER_NODES } from '../constants';
import { conditionBlockToIfConfig, ifConfigToConditionBlock, type IfConditionRow } from '../serialization/if-condition';
import { triggerConfig, triggerFromConfig } from '../serialization/step-convert';
import { emptyOutline, newStep } from '../outline/ops';
import type { Outline, OutlineStep } from '../outline/model';
import { validateOutline } from '../AutomationEditorDialog';

const target = { accessoryId: 'lamp', characteristicType: 'power_state' };
const row = (more: Partial<IfConditionRow>): IfConditionRow => ({ ...target, operator: 'eq', ...more });

describe('isNodeConfigured asks for the value', () => {
  it.each([[undefined, false], [null, false], ['', false], [0, true], [false, true], ['x', true]])('equals %j: %s', (value, expected) => {
    expect(isNodeConfigured('state', 'condition', { ...target, value })).toBe(expected);
    expect(isNodeConfigured('if', 'logic', { conditionMode: 'simple', conditions: [row({ value })] })).toBe(expected);
    expect(isNodeConfigured('device_changed', 'trigger', { ...target, filterMode: 'value', to: value })).toBe(expected);
  });

  it('wants both ends of a range, and a number to be above', () => {
    const changed = (config: object) => isNodeConfigured('device_changed', 'trigger', { ...target, ...config });
    expect(changed({ filterMode: 'any' })).toBe(true);
    expect(changed({ filterMode: 'above' })).toBe(false);
    expect(changed({ filterMode: 'above', above: 0 })).toBe(true);
    expect(changed({ filterMode: 'range', above: 1 })).toBe(false);
    expect(changed({ filterMode: 'range', above: 1, below: 5 })).toBe(true);
  });

  it('an If is unfinished while any of its rows is', () => {
    expect(isNodeConfigured('if', 'logic', { conditions: [row({ value: 1 }), row({})] })).toBe(false);
    // Left over from another mode, not what this one says.
    expect(isNodeConfigured('if', 'logic', { conditionMode: 'simple', conditions: [], expression: 'true' })).toBe(false);
  });

  it('Repeat while needs its condition', () => {
    expect(isNodeConfigured('repeat', 'logic', { mode: 'while' })).toBe(false);
    expect(isNodeConfigured('repeat', 'logic', { mode: 'while', repeatCondition: { conditions: [row({ value: 0 })] } })).toBe(true);
  });
});

describe('an unfinished step is saved as unfinished', () => {
  it.each<Partial<IfConditionRow>>([{}, { operator: 'neq' }, { operator: 'above' }, { accessoryId: '', characteristicType: '' }])('the row %j comes back as it was left', (more) => {
    const rows = [row({ value: 1 }), row(more)];
    const block = JSON.parse(JSON.stringify(ifConfigToConditionBlock({ conditionMode: 'simple', conditions: rows }, 'i')));
    expect(block.conditions).toHaveLength(2);
    const back = conditionBlockToIfConfig(block);
    expect(back.conditionMode).toBe('simple');
    expect(back.conditions?.[1]).toMatchObject({ ...target, ...more });
    expect(isNodeConfigured('if', 'logic', { ...back })).toBe(false);
  });

  it.each(['value', 'above'])('"%s" with nothing chosen does not become "any change"', (filterMode) => {
    const saved = JSON.parse(JSON.stringify(triggerFromConfig('t', 'device_changed', { ...target, filterMode })));
    expect(triggerConfig(saved).config.filterMode).toBe(filterMode);
    if (filterMode === 'value') expect(saved.to).toBeNull();
  });
});

describe('the save warning', () => {
  const step = (type: string, config: Record<string, unknown> = {}): OutlineStep => {
    const made = newStep([...TRIGGER_NODES, ...LOGIC_NODES].find((d) => d.type === type)!);
    return { ...made, data: { ...made.data, config } };
  };
  const warn = (steps: OutlineStep[]) => validateOutline(
    { ...emptyOutline(), triggers: [step('device_changed', target)], steps } as Outline,
    { accessories: [{ id: 'lamp', name: 'Reading Lamp' }], ready: true },
  );

  it('names the step', () => {
    expect(warn([step('if')])).toEqual(['“If, otherwise” is not finished']);
    expect(warn([step('if', { conditions: [row({ value: 1 }), row({})] })])[0]).toMatch(/^“Reading Lamp .* is not finished$/);
    expect(warn([step('if'), step('sub_workflow')])).toEqual(['Not finished: “If, otherwise”, “Run another automation”']);
  });

  it('names a Choose with a path that has no condition', () => {
    const choose = step('choose');
    expect(choose.paths?.some((p) => p.kind === 'choice')).toBe(true);
    expect(warn([choose])).toEqual(['“Choose one path” is not finished']);
  });

  it('says nothing about finished steps', () => {
    expect(warn([step('if', { conditions: [row({ value: 0 })] }), step('stop')])).toEqual([]);
  });
});
