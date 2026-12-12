import { describe, it, expect } from 'vitest';
import {
  canRewriteConditions,
  conditionsCombinationUnknown,
  describeCondition,
  editableAsRows,
  fromGraphQLConditions,
  groupLabel,
  type HomeKitCondition,
} from '../conditions';
import type { AutomationTriggerCondition } from '@/lib/graphql/types';

// The alarm in "Alert: Check Alarm Armed": home is 0, off is 3.
const HOME: HomeKitCondition = {
  type: 'characteristic', accessoryId: 'ALARM', accessoryName: 'Alarm',
  characteristicType: 'security_system_current_state', operator: 'equalTo', value: 0,
};
const OFF: HomeKitCondition = { ...HOME, value: 3 };

/** What the cloud's GraphQL sends: top-level values JSON-encoded, a group's parts as JSON. */
function overGraphQL(c: HomeKitCondition): AutomationTriggerCondition {
  if (c.type === 'group') return { type: 'group', operator: c.operator, conditions: JSON.stringify(c.conditions) };
  return {
    type: c.type, accessoryId: c.accessoryId, accessoryName: c.accessoryName,
    characteristicType: c.characteristicType, operator: c.operator,
    value: c.value == null ? null : JSON.stringify(c.value),
    beforeTime: c.beforeTime ? JSON.stringify(c.beforeTime) : null,
    afterTime: c.afterTime ? JSON.stringify(c.afterTime) : null,
    beforeEvent: c.beforeEvent, afterEvent: c.afterEvent, offsetMinutes: c.offsetMinutes ?? null,
  };
}

const ANY_OF: HomeKitCondition = { type: 'group', operator: 'or', conditions: [HOME, OFF] };
const NIGHT: HomeKitCondition = {
  type: 'group', operator: 'or', conditions: [
    { type: 'significantEvent', afterEvent: 'sunset' },
    { type: 'significantEvent', beforeEvent: 'sunrise', offsetMinutes: 30 },
  ],
};

describe('fromGraphQLConditions', () => {
  it("gives back the relay's shape from the cloud's encoding, nesting included", () => {
    const nested: HomeKitCondition = { type: 'group', operator: 'not', conditions: [ANY_OF] };
    const sent = [nested, { type: 'time', afterTime: { hour: 21, minute: 0 } }, HOME];
    expect(fromGraphQLConditions(sent.map(overGraphQL))).toEqual(sent);
  });

  it("reads Community's unencoded values the same", () => {
    expect(fromGraphQLConditions([{ ...HOME, value: 0 } as never])).toEqual([HOME]);
    // Community sends a group's parts as JSON too, but an array reads the same.
    expect(fromGraphQLConditions([ANY_OF as never])).toEqual([ANY_OF]);
  });
});

describe('how conditions combine', () => {
  it('names a group by what it means', () => {
    expect(groupLabel('or')).toBe('Any of');
    expect(groupLabel('not')).toBe('None of');
    expect(groupLabel('and')).toBe('All of');
  });

  it('cannot tell all-of from any-of in an older relay\'s list of several', () => {
    expect(conditionsCombinationUnknown({ type: 'event', conditions: [HOME, OFF] })).toBe(true);
    expect(conditionsCombinationUnknown({ type: 'event', conditions: [HOME, OFF], conditionGroups: true })).toBe(false);
    expect(conditionsCombinationUnknown({ type: 'event', conditions: [HOME] })).toBe(false);
  });
});

describe('canRewriteConditions', () => {
  it('lets a relay that reads groups have any of them back', () => {
    expect(canRewriteConditions({ type: 'event', conditionGroups: true, conditions: [ANY_OF, NIGHT].map(overGraphQL) })).toBe(true);
  });

  it('never sends back what it could only describe', () => {
    const presence = { type: 'presence', predicateFormat: 'presence == x' };
    expect(canRewriteConditions({ type: 'event', conditionGroups: true, conditions: [{ type: 'group', operator: 'or', conditions: JSON.stringify([HOME, presence]) }] })).toBe(false);
    expect(canRewriteConditions({ type: 'event', conditionGroups: true, conditions: [{ type: 'unknown', predicateFormat: 'TRUEPREDICATE' }] })).toBe(false);
  });

  it("refuses an older relay's several conditions, and anything but an equality", () => {
    // The production case: "home OR off" flattened into a list.
    expect(canRewriteConditions({ type: 'event', conditions: [HOME, OFF].map(overGraphQL) })).toBe(false);
    expect(canRewriteConditions({ type: 'event', conditions: [overGraphQL({ type: 'significantEvent', afterEvent: 'sunset' })] })).toBe(false);
    expect(canRewriteConditions({ type: 'event', conditions: [overGraphQL({ ...HOME, operator: 'greaterThan' })] })).toBe(false);
    expect(canRewriteConditions({ type: 'event', conditions: [overGraphQL(HOME)] })).toBe(true);
    expect(canRewriteConditions({ type: 'event', conditions: [] })).toBe(true);
    expect(canRewriteConditions({ type: 'timer' })).toBe(true);
  });
});

describe('editableAsRows', () => {
  it('is the plain list of accessory conditions the rows can show', () => {
    expect(editableAsRows([HOME, { ...OFF, operator: 'greaterThan' }])).toBe(true);
    expect(editableAsRows([ANY_OF])).toBe(false);
    expect(editableAsRows([{ type: 'time', beforeTime: { hour: 9 } }])).toBe(false);
    expect(editableAsRows([{ ...HOME, operator: 'greaterThanOrEqualTo' }])).toBe(false);
    expect(editableAsRows([])).toBe(true);
  });
});

describe('describeCondition', () => {
  it('says each kind plainly', () => {
    expect(describeCondition({ type: 'time', afterTime: { hour: 21, minute: 0 } })).toBe('After 21:00');
    expect(describeCondition({ type: 'time', beforeTime: { hour: 9, minute: 15 } })).toBe('Before 09:15');
    expect(describeCondition({ type: 'significantEvent', afterEvent: 'sunset' })).toBe('After sunset');
    expect(describeCondition({ type: 'significantEvent', beforeEvent: 'sunrise', offsetMinutes: 30 })).toBe('Before sunrise (+30 min)');
    expect(describeCondition({ type: 'unknown', predicateFormat: 'TRUEPREDICATE' })).toBe('TRUEPREDICATE');
    expect(describeCondition({ ...HOME, characteristicType: 'current_temperature', operator: 'greaterThanOrEqualTo', value: 20 }))
      .toMatch(/^Alarm .* is at least 20/);
  });
});

describe('group rewrite flags match the native shape rules', () => {
  for (const [kind, operator, conditions, expected] of [
    ['valid', 'or', JSON.stringify([HOME, OFF]), true],
    ['empty', 'or', '[]', false],
    ['null child', 'or', '[null]', false],
    ['scalar child', 'or', '[12]', false],
    ['invalid JSON', 'or', 'missing', false],
    ['unknown operator', 'neither', JSON.stringify([HOME]), false],
    ['nested empty', 'and', JSON.stringify([HOME, { type: 'group', operator: 'not', conditions: [] }]), false],
  ] as const) {
    it(kind, () => {
      const can = canRewriteConditions({
        type: 'event',
        conditionGroups: true,
        conditions: [{ type: 'group', operator, conditions } as AutomationTriggerCondition],
      });
      expect(can).toBe(expected);
    });
  }
});
