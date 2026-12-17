/**
 * An Apple Home automation's conditions: how they combine, what they say, and
 * whether Homecast can send them back unchanged.
 *
 * HomeKit keeps them as a predicate tree that combines with AND, OR and NOT —
 * Apple Home's own "between sunset and sunrise" is an OR. The relay reports the
 * top level as a list, all of which must hold, and anything else as a group:
 * `{type: "group", operator: "or" | "not" | "and", conditions: [...]}`. "or"
 * holds when any one part does, "not" when none does.
 *
 * Relays before 2026-12 flattened every compound into that list, so an "any of"
 * read exactly like an "all of", and wrote every list back as an AND. A relay
 * that reads the tree marks the trigger `conditionGroups: true`. Without the
 * mark, two or more conditions are of unknown combination, and nothing here
 * will send them back (`canRewriteConditions`).
 *
 * Over GraphQL a group's parts arrive as JSON in the relay's own shape — a
 * selection can only go so deep — and a top-level condition's value and times
 * arrive JSON-encoded from the cloud and as they are from Community.
 * `fromGraphQLConditions` turns all of that into the relay's shape, which is
 * also what the update mutation takes back.
 *
 * Pure, so every rule here is tested without rendering anything.
 */

import type { AutomationCondition } from '@/native/homekit-bridge';
import type { AutomationTriggerCondition } from '@/lib/graphql/types';
import { charLabel, formatValue } from './format';
import { conditionSentence, type Comparison } from './summary';

export type HomeKitCondition = AutomationCondition;

/** A trigger as either the relay or GraphQL presents it. */
interface TriggerLike {
  type?: string | null;
  conditionGroups?: boolean | null;
  conditions?: ReadonlyArray<AutomationTriggerCondition | HomeKitCondition> | null;
}

export function isConditionGroup(condition: HomeKitCondition): boolean {
  return condition.type === 'group' && Array.isArray(condition.conditions);
}

/** A JSON-encoded field from the cloud, or the value itself from Community. */
function decoded(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  try { return JSON.parse(raw); } catch { return raw; }
}

function compact(condition: Record<string, unknown>): HomeKitCondition {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(condition)) {
    if (value !== undefined && value !== null && key !== '__typename') out[key] = value;
  }
  return out as unknown as HomeKitCondition;
}

/** The relay's shape for a trigger's conditions, however they arrived. */
export function fromGraphQLConditions(
  conditions: ReadonlyArray<AutomationTriggerCondition | HomeKitCondition> | null | undefined,
): HomeKitCondition[] {
  return (conditions ?? []).map((raw) => {
    if (!raw || typeof raw !== 'object') return compact({ type: 'unknown' });
    const c = raw as AutomationTriggerCondition & { conditions?: unknown };
    if (c.type === 'group') {
      const parts = decoded(c.conditions);
      return compact({
        type: 'group',
        operator: c.operator,
        // Already the relay's shape: used as they are, not decoded again.
        conditions: Array.isArray(parts) ? (parts as HomeKitCondition[]) : [],
      });
    }
    return compact({
      type: c.type,
      accessoryId: c.accessoryId,
      accessoryName: c.accessoryName,
      characteristicType: c.characteristicType,
      operator: c.operator,
      value: decoded(c.value),
      beforeTime: decoded(c.beforeTime),
      afterTime: decoded(c.afterTime),
      beforeEvent: c.beforeEvent,
      afterEvent: c.afterEvent,
      offsetMinutes: c.offsetMinutes,
      predicateFormat: c.predicateFormat,
    });
  });
}

/** Every condition that is not a group, however deep. */
export function conditionLeaves(conditions: ReadonlyArray<HomeKitCondition>): HomeKitCondition[] {
  return conditions.flatMap((c) => (isConditionGroup(c) ? conditionLeaves(c.conditions ?? []) : [c]));
}

/** Whether the relay that read this trigger reports its conditions as the tree they are. */
export function readsConditionsExactly(trigger: TriggerLike | null | undefined): boolean {
  return trigger?.conditionGroups === true;
}

/** Two or more conditions from a relay that could not say whether all or any must hold. */
export function conditionsCombinationUnknown(trigger: TriggerLike | null | undefined): boolean {
  return trigger?.type === 'event'
    && !readsConditionsExactly(trigger)
    && (trigger.conditions?.length ?? 0) > 1;
}

const COMPARISONS = new Set(['equalTo', 'notEqualTo', 'lessThan', 'greaterThan', 'lessThanOrEqualTo', 'greaterThanOrEqualTo']);

function isEquality(op: unknown): boolean {
  return op == null || op === 'equalTo';
}

/** One condition the relay that reads groups can build again exactly. */
function writable(c: HomeKitCondition): boolean {
  switch (c.type) {
    case 'characteristic':
      return !!c.accessoryId && !!c.characteristicType && c.value != null
        && (c.operator == null || COMPARISONS.has(c.operator));
    case 'time':
      return !!(c.beforeTime || c.afterTime);
    case 'significantEvent':
      return !!(c.beforeEvent || c.afterEvent);
    default:
      // Presence and unrecognised conditions are read as a description only.
      return false;
  }
}

/**
 * Whether Homecast can send this trigger's conditions back without changing
 * them — and so whether its trigger can be edited at all, since a trigger is
 * always sent whole, conditions included.
 *
 * From a relay that reads groups: every condition must be one it can build.
 * From an older one, which writes characteristic equalities as a plain AND and
 * skips anything else: at most one condition, and that an equality.
 */
export function canRewriteConditions(trigger: TriggerLike | null | undefined): boolean {
  if (trigger?.conditions != null && !Array.isArray(trigger.conditions)) return false;
  const conditions = fromGraphQLConditions(trigger?.conditions);
  if (readsConditionsExactly(trigger)) {
    const supported = (item: HomeKitCondition): boolean => {
      if (!item || typeof item !== 'object') return false;
      if (item.type !== 'group') return writable(item);
      return ['and', 'or', 'not'].includes(item.operator ?? '')
        && Array.isArray(item.conditions) && item.conditions.length > 0
        && item.conditions.every(supported);
    };
    return conditions.every(supported);
  }
  return conditions.length <= 1
    && conditions.every((c) => c.type === 'characteristic' && writable(c) && isEquality(c.operator));
}

/** The comparisons the editor's rows offer, by the relay's names. */
export const ROW_OPERATORS: Record<Comparison, string> = { equal: 'equalTo', greater: 'greaterThan', less: 'lessThan' };

export function rowComparison(op: string | undefined | null): Comparison | null {
  if (op == null || op === 'equalTo' || op === 'equal') return 'equal';
  if (op === 'greaterThan' || op === 'greater') return 'greater';
  if (op === 'lessThan' || op === 'less') return 'less';
  return null;
}

/** Whether the editor's flat list of rows can show — and so edit — these conditions. */
export function editableAsRows(conditions: ReadonlyArray<HomeKitCondition>): boolean {
  return conditions.every((c) => c.type === 'characteristic'
    && !!c.accessoryId && !!c.characteristicType && rowComparison(c.operator) !== null);
}

// ── What they say ───────────────────────────────────────────────────────────

/** A group's heading. The list it sits in is all-of. */
export function groupLabel(operator: string | undefined): string {
  if (operator === 'or') return 'Any of';
  if (operator === 'not') return 'None of';
  return 'All of';
}

const SYMBOLS: Record<string, string> = {
  notEqualTo: 'is not', lessThanOrEqualTo: 'is at most', greaterThanOrEqualTo: 'is at least',
};

function clock(time: unknown): string {
  const t = (time ?? {}) as { hour?: number; minute?: number };
  return `${String(t.hour ?? 0).padStart(2, '0')}:${String(t.minute ?? 0).padStart(2, '0')}`;
}

/** One condition that is not a group, as a sentence. */
export function describeCondition(c: HomeKitCondition): string {
  switch (c.type) {
    case 'characteristic': {
      const name = c.accessoryName || 'An accessory';
      const type = c.characteristicType ?? '';
      const comparison = rowComparison(c.operator);
      if (comparison) return conditionSentence(name, type, c.value, comparison).text;
      const shown = c.value == null ? '' : formatValue(c.value, type || undefined);
      return `${name} ${charLabel(type)} ${SYMBOLS[c.operator ?? ''] ?? c.operator} ${shown}`.replace(/\s+/g, ' ').trim();
    }
    case 'time': {
      if (c.afterTime && c.beforeTime) return `Between ${clock(c.afterTime)} and ${clock(c.beforeTime)}`;
      return c.afterTime ? `After ${clock(c.afterTime)}` : `Before ${clock(c.beforeTime)}`;
    }
    case 'significantEvent': {
      const event = c.afterEvent || c.beforeEvent || 'sunset';
      const side = c.afterEvent ? 'After' : 'Before';
      const offset = c.offsetMinutes ?? 0;
      if (!offset) return `${side} ${event}`;
      return `${side} ${event} (${offset < 0 ? '−' : '+'}${Math.abs(offset)} min)`;
    }
    case 'presence':
      return 'Who is home';
    default:
      return c.predicateFormat || 'Set in Apple Home';
  }
}
