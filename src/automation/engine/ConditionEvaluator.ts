// Homecast Automation Engine - Condition Evaluator
// Recursively evaluates AND/OR/NOT condition trees

import type { StateStore } from '../state/StateStore';
import { HomeLocations } from '../state/HomeLocations';
import { valuesMatch } from '../state/valueMatch';
import type {
  Condition,
  ConditionBlock,
  StateCondition,
  NumericStateCondition,
  TimeCondition,
  SunCondition,
  TemplateCondition,
  TriggerCondition,
  TriggerData,
} from '../types/automation';
import { isConditionBlock, durationToMs } from '../types/automation';
import type { ConditionEvalDetail } from '../types/execution';
import { isBetweenSunEvents, sunTimesOnDay } from '../state/SunCalculator';
import { ExpressionEngine, type ExpressionContext } from '../expression/ExpressionEngine';
import { fmtWeekdays } from './trace-summaries';

/**
 * Earlier nodes' outputs, for a condition evaluated mid-run (IF, Choose, Repeat).
 * Absent for the automation's own conditions, which run before any node has.
 */
type NodeOutputs = ExpressionContext['nodes'];

const BLOCK_DESCRIPTIONS: Record<ConditionBlock['operator'], (n: number) => string> = {
  and: (n) => `All of ${n} condition${n === 1 ? '' : 's'}`,
  or: (n) => `Any of ${n} condition${n === 1 ? '' : 's'}`,
  not: (n) => `None of ${n} condition${n === 1 ? '' : 's'}`,
};

export const LOCATION_UNKNOWN = "The home's location is not known, so sunrise and sunset cannot be worked out";
const NO_SUN_EVENT = 'The sun does not rise or set here today';
const UNFINISHED = 'This condition is not finished';

const isUnset = (value: unknown): boolean => value === undefined || value === null;

/** Why a condition could not be decided: the first undecided leaf's own words. */
export function undecidedReason(detail: ConditionEvalDetail): string {
  const child = detail.children?.find((c) => c.undecided);
  return child ? undecidedReason(child) : detail.error ?? UNFINISHED;
}

/**
 * Evaluates condition trees against current device/helper state.
 * Supports recursive AND/OR/NOT grouping.
 */
export class ConditionEvaluator {
  private expressionEngine = new ExpressionEngine();

  constructor(private stateStore: StateStore, private locations: HomeLocations = new HomeLocations()) {}

  /** Where this relay is, which stands in for a home nobody has placed. */
  setLocation(latitude: number, longitude: number): void {
    this.locations.setHere(latitude, longitude);
  }

  /**
   * Evaluate a condition block. Returns true if the automation should proceed.
   */
  evaluate(block: ConditionBlock, triggerData: TriggerData, variables?: Record<string, unknown>, nodes?: NodeOutputs): boolean {
    return this.evaluateDetailed(block, triggerData, variables, nodes).passed;
  }

  /**
   * Evaluate a condition block, recording each node's actual value against
   * what it wanted. This is what the trace stores, so "conditions failed"
   * finally says which one and why.
   *
   * Semantics are identical to the boolean path this replaced — including
   * the pre-existing quirk that a disabled child counts as passing, which
   * inside a NOT block makes the block fail. The one deliberate difference:
   * children are all evaluated (no short-circuit), so every leaf's actual
   * value gets recorded. All leaves are in-memory reads, so this is cheap.
   */
  evaluateDetailed(
    block: ConditionBlock,
    triggerData: TriggerData,
    variables?: Record<string, unknown>,
    nodes?: NodeOutputs,
    homeId?: string,
  ): ConditionEvalDetail {
    const count = block.conditions.length;
    if (count === 0) {
      return { passed: true, kind: 'block', operator: block.operator, description: 'No conditions' };
    }

    const children = block.conditions.map((c) => this.evaluateNodeDetailed(c, triggerData, variables, nodes, homeId));

    let passed: boolean;
    switch (block.operator) {
      case 'and':
        passed = children.every((c) => c.passed);
        break;
      case 'or':
        passed = children.some((c) => c.passed);
        break;
      case 'not':
        // NOT inverts: true if ALL sub-conditions are false
        passed = !children.some((c) => c.passed);
        break;
      default:
        console.warn(`[ConditionEvaluator] Unknown operator: ${block.operator}`);
        return {
          passed: true, kind: 'block', operator: block.operator, children,
          description: `Unknown operator: ${block.operator}`, error: `Unknown operator: ${block.operator}`,
        };
    }

    // An undecided child only matters where the others have not settled it: one
    // that fails settles "all of", one that passes settles "any of" and "none of".
    const settled = block.operator === 'and'
      ? children.some((c) => !c.passed && !c.undecided)
      : children.some((c) => c.passed);
    const undecided = !settled && children.some((c) => c.undecided);

    return {
      passed: passed && !undecided,
      kind: 'block',
      operator: block.operator,
      description: BLOCK_DESCRIPTIONS[block.operator](count),
      children,
      ...(undecided ? { undecided } : {}),
    };
  }

  private evaluateNodeDetailed(
    node: Condition | ConditionBlock,
    triggerData: TriggerData,
    variables?: Record<string, unknown>,
    nodes?: NodeOutputs,
    homeId?: string,
  ): ConditionEvalDetail {
    // If the node has enabled === false, treat as always passing
    if ('enabled' in node && node.enabled === false) {
      return {
        passed: true,
        kind: isConditionBlock(node) ? 'block' : 'leaf',
        type: isConditionBlock(node) ? undefined : node.type,
        description: 'Disabled — skipped',
        disabled: true,
      };
    }

    if (isConditionBlock(node)) {
      return this.evaluateDetailed(node, triggerData, variables, nodes, homeId);
    }

    const detail = this.evaluateLeafDetailed(node, triggerData, variables, nodes, homeId);
    return this.isUnfinished(node) ? { ...detail, passed: false, undecided: true, error: UNFINISHED } : detail;
  }

  /**
   * A condition saved without the part that says what it checks. The editor
   * lets an automation be saved half done, and evaluated as it stands such a
   * condition could pass: an accessory nobody chose "equals" the value nobody
   * chose, and a range with no bounds holds for any number.
   */
  private isUnfinished(condition: Condition): boolean {
    switch (condition.type) {
      case 'state':
        if (!condition.accessoryId || !condition.characteristicType || isUnset(condition.value)) return true;
        // Empty text is a value for something that holds text, and nothing else.
        return condition.value === ''
          && typeof this.stateStore.getState(condition.accessoryId, condition.characteristicType) !== 'string';
      case 'numeric_state':
        return !condition.accessoryId || !condition.characteristicType
          || (isUnset(condition.above) && isUnset(condition.below));
      case 'time':
        return !condition.after && !condition.before && !condition.weekdays?.length;
      case 'sun':
        return !condition.after && !condition.before;
      case 'template':
        return !condition.expression?.trim();
      default:
        return false;
    }
  }

  private evaluateLeafDetailed(
    condition: Condition,
    triggerData: TriggerData,
    variables?: Record<string, unknown>,
    nodes?: NodeOutputs,
    homeId?: string,
  ): ConditionEvalDetail {
    switch (condition.type) {
      case 'state':
        return this.evaluateState(condition);
      case 'numeric_state':
        return this.evaluateNumericState(condition);
      case 'time':
        return this.evaluateTime(condition);
      case 'sun':
        return this.evaluateSun(condition, homeId);
      case 'template':
        return this.evaluateTemplate(condition, triggerData, variables, nodes);
      case 'trigger':
        return this.evaluateTrigger(condition, triggerData);
      default:
        console.warn(`[ConditionEvaluator] Unsupported condition type: ${(condition as Condition).type}`);
        return {
          passed: true, kind: 'leaf', type: (condition as Condition).type,
          description: `Unsupported condition type: ${(condition as Condition).type}`,
        };
    }
  }

  // ============================================================
  // State Condition
  // ============================================================

  private evaluateState(condition: StateCondition): ConditionEvalDetail {
    const currentValue = this.stateStore.getState(
      condition.accessoryId,
      condition.characteristicType,
    );
    return {
      passed: this.valueMatches(currentValue, condition.value),
      kind: 'leaf',
      type: 'state',
      description: `${condition.characteristicType} is ${String(condition.value)}`,
      accessoryId: condition.accessoryId,
      characteristicType: condition.characteristicType,
      actual: currentValue,
      expected: condition.value,
    };
  }

  // ============================================================
  // Numeric State Condition
  // ============================================================

  private evaluateNumericState(condition: NumericStateCondition): ConditionEvalDetail {
    const currentValue = this.stateStore.getState(
      condition.accessoryId,
      condition.characteristicType,
    );
    const numVal = typeof currentValue === 'number' ? currentValue : parseFloat(String(currentValue));

    const bounds: string[] = [];
    if (condition.above !== undefined) bounds.push(`> ${condition.above}`);
    if (condition.below !== undefined) bounds.push(`< ${condition.below}`);

    let passed = true;
    if (isNaN(numVal)) passed = false;
    else if (condition.above !== undefined && numVal <= condition.above) passed = false;
    else if (condition.below !== undefined && numVal >= condition.below) passed = false;

    return {
      passed,
      kind: 'leaf',
      type: 'numeric_state',
      description: `${condition.characteristicType} ${bounds.join(' and ') || 'is numeric'}`,
      accessoryId: condition.accessoryId,
      characteristicType: condition.characteristicType,
      actual: isNaN(numVal) ? currentValue : numVal,
      expected: { above: condition.above, below: condition.below },
    };
  }

  // ============================================================
  // Time Condition
  // ============================================================

  private evaluateTime(condition: TimeCondition): ConditionEvalDetail {
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const actualTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    let passed = true;

    // Check weekday filter
    if (condition.weekdays && condition.weekdays.length > 0) {
      if (!condition.weekdays.includes(now.getDay())) passed = false;
    }

    // Check time window
    if (passed && (condition.after || condition.before)) {
      const afterMinutes = condition.after ? this.parseTimeToMinutes(condition.after) : null;
      const beforeMinutes = condition.before ? this.parseTimeToMinutes(condition.before) : null;

      if (afterMinutes !== null && beforeMinutes !== null) {
        if (afterMinutes <= beforeMinutes) {
          // Normal range: e.g., 09:00 to 17:00
          if (currentMinutes < afterMinutes || currentMinutes >= beforeMinutes) passed = false;
        } else {
          // Overnight range: e.g., 22:00 to 06:00
          if (currentMinutes < afterMinutes && currentMinutes >= beforeMinutes) passed = false;
        }
      } else if (afterMinutes !== null) {
        if (currentMinutes < afterMinutes) passed = false;
      } else if (beforeMinutes !== null) {
        if (currentMinutes >= beforeMinutes) passed = false;
      }
    }

    const window = [
      condition.after ? `after ${condition.after}` : null,
      condition.before ? `before ${condition.before}` : null,
    ].filter(Boolean).join(', ');

    return {
      passed,
      kind: 'leaf',
      type: 'time',
      description: `Time ${window || 'any'}${fmtWeekdays(condition.weekdays)}`,
      actual: `${actualTime} (${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][now.getDay()]})`,
      expected: { after: condition.after, before: condition.before, weekdays: condition.weekdays },
    };
  }

  private parseTimeToMinutes(timeStr: string): number {
    const parts = timeStr.split(':');
    const h = parseInt(parts[0], 10);
    const m = parts.length > 1 ? parseInt(parts[1], 10) : 0;
    return h * 60 + m;
  }

  // ============================================================
  // Sun Condition
  // ============================================================

  private evaluateSun(condition: SunCondition, homeId?: string): ConditionEvalDetail {
    const now = new Date();
    const after = condition.after
      ? { event: condition.after, offsetMs: condition.afterOffset ? durationToMs(condition.afterOffset) : 0 }
      : undefined;
    const before = condition.before
      ? { event: condition.before, offsetMs: condition.beforeOffset ? durationToMs(condition.beforeOffset) : 0 }
      : undefined;

    const parts = [
      after ? `after ${after.event}` : null,
      before ? `before ${before.event}` : null,
    ].filter(Boolean).join(', ');
    const base = {
      kind: 'leaf' as const,
      type: 'sun',
      description: `Sun ${parts || 'any'}`,
      expected: {
        after: condition.after, afterOffset: condition.afterOffset,
        before: condition.before, beforeOffset: condition.beforeOffset,
      },
    };

    const location = this.locations.get(homeId);
    if (!location) return { ...base, passed: false, undecided: true, error: LOCATION_UNKNOWN };
    const { latitude, longitude } = location;
    const today = sunTimesOnDay(now, 0, latitude, longitude);
    if (Number.isNaN(today.sunrise.getTime()) || Number.isNaN(today.sunset.getTime())) {
      return { ...base, passed: false, undecided: true, error: NO_SUN_EVENT };
    }

    // With both edges it is a stretch, which may run past midnight. With one it
    // is the rest of today: after sunset ends at midnight, before sunrise
    // starts there.
    const passed = after && before
      ? isBetweenSunEvents(now, after, before, latitude, longitude)
      : (!after || now.getTime() >= today[after.event].getTime() + after.offsetMs)
        && (!before || now.getTime() < today[before.event].getTime() + before.offsetMs);

    return {
      ...base,
      passed,
      actual: { now: now.toISOString(), sunrise: today.sunrise.toISOString(), sunset: today.sunset.toISOString() },
    };
  }

  // ============================================================
  // Template Condition
  // ============================================================

  private evaluateTemplate(
    condition: TemplateCondition,
    triggerData: TriggerData,
    variables?: Record<string, unknown>,
    nodes?: NodeOutputs,
  ): ConditionEvalDetail {
    const ctx = ExpressionEngine.buildContext(
      this.stateStore,
      triggerData,
      variables ?? {},
      undefined,
      undefined,
      nodes ?? {},
    );
    const base = {
      kind: 'leaf' as const,
      type: 'template',
      description: condition.expression.slice(0, 120),
      expected: true,
    };
    try {
      const result = this.expressionEngine.evaluateBoolean(condition.expression, ctx);
      return { ...base, passed: result, actual: result };
    } catch (e) {
      // Recorded, not swallowed: a broken expression used to be
      // indistinguishable from one that legitimately evaluated false.
      console.warn(`[ConditionEvaluator] Template evaluation error:`, e);
      return { ...base, passed: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  // ============================================================
  // Trigger Condition
  // ============================================================

  private evaluateTrigger(condition: TriggerCondition, triggerData: TriggerData): ConditionEvalDetail {
    return {
      passed: triggerData.triggerId === condition.triggerId,
      kind: 'leaf',
      type: 'trigger',
      description: `Fired by trigger ${condition.triggerId.slice(0, 8)}`,
      actual: triggerData.triggerId,
      expected: condition.triggerId,
    };
  }

  // ============================================================
  // Utilities
  // ============================================================

  private valueMatches(actual: unknown, expected: unknown): boolean {
    return valuesMatch(actual, expected);
  }
}
