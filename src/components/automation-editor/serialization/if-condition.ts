// Automation Editor - IF condition <-> editor config
//
// The IF node's friendly form is a list of device-state rows ("Reading Lamp ·
// Power is On"), stored in node config and converted to the engine's
// ConditionBlock on save. Conversion lives here, shared by both serializers
// and the config panel, so the same block that saves is the one that reopens.
//
// Three fidelity tiers, decided by what the block contains:
//   simple     — and/or of state / numeric-state leaves (rows)
//   expression — a single template condition (the advanced textarea)
//   custom     — anything else; carried as raw JSON so an automation written
//                by hand or via MCP survives an editor open/save untouched.

import type {
  Condition,
  ConditionBlock,
  NumericStateCondition,
  StateCondition,
  SunCondition,
  TimeCondition,
} from '@/automation/types/automation';
import { isConditionBlock, createEmptyConditionBlock } from '@/automation/types/automation';
import {
  resolveEntityName, characteristicLabel, characteristicValueLabel, type EntityNameSource,
} from '../entity-labels';

export type IfRowOperator = 'eq' | 'neq' | 'above' | 'below';

export interface IfConditionRow {
  /** What the row checks. Absent means an accessory, as rows always did. */
  kind?: 'accessory' | 'time' | 'sun';
  /** time: HH:MM. Either or both. */
  after?: string;
  before?: string;
  /** sun: after sunset, before sunrise. Either or both. */
  sunAfter?: 'sunrise' | 'sunset';
  sunBefore?: 'sunrise' | 'sunset';
  accessoryId: string;
  /** Captured at pick time; display falls back to it before HomeKit data loads. */
  accessoryName?: string;
  characteristicType: string;
  operator: IfRowOperator;
  /** eq / neq */
  value?: unknown;
  /** above / below */
  threshold?: number;
}

export interface IfConditionConfig {
  conditionMode?: 'simple' | 'expression' | 'custom';
  conditionLogic?: 'and' | 'or';
  conditions?: IfConditionRow[];
  expression?: string;
  conditionJson?: string;
}

/** A row the serializer can act on — matches the config panel's completeness check. */
export function isCompleteRow(row: IfConditionRow): boolean {
  if (row.kind === 'time') return !!(row.after || row.before);
  if (row.kind === 'sun') return !!(row.sunAfter || row.sunBefore);
  if (!row.accessoryId || !row.characteristicType) return false;
  if (row.operator === 'above' || row.operator === 'below') return typeof row.threshold === 'number';
  return row.value !== undefined && row.value !== null && row.value !== '';
}

/** A condition that says something, with nothing left half chosen in the form it is written in. */
export function isIfConfigComplete(config: IfConditionConfig | undefined): boolean {
  if (!config) return false;
  switch (modeOf(config)) {
    case 'custom': return !!config.conditionJson;
    case 'expression': return !!config.expression?.trim();
    default: return !!config.conditions?.length && config.conditions.every(isCompleteRow);
  }
}

/** Legacy configs predate conditionMode and only ever held an expression. */
function modeOf(config: IfConditionConfig): 'simple' | 'expression' | 'custom' {
  return config.conditionMode ?? (config.expression ? 'expression' : 'simple');
}

/**
 * Every row, finished or not. An unfinished one is saved as it stands and the
 * engine says it cannot decide it. Leaving it out changed what the automation
 * did without a word: "A and an unfinished B" ran on A alone, and an If with
 * only an unfinished row had no condition left and always ran.
 */
export function rowsToConditionBlock(rows: IfConditionRow[], logic: 'and' | 'or', idBase: string): ConditionBlock {
  const conditions: (Condition | ConditionBlock)[] = rows.map((row, i) => {
    const id = `${idBase}-c${i}`;
    if (row.kind === 'time') {
      return { type: 'time', id, ...(row.after ? { after: row.after } : {}), ...(row.before ? { before: row.before } : {}) } satisfies TimeCondition;
    }
    if (row.kind === 'sun') {
      return { type: 'sun', id, ...(row.sunAfter ? { after: row.sunAfter } : {}), ...(row.sunBefore ? { before: row.sunBefore } : {}) } satisfies SunCondition;
    }
    switch (row.operator) {
      case 'above':
        return { type: 'numeric_state', id, accessoryId: row.accessoryId, characteristicType: row.characteristicType, above: row.threshold } satisfies NumericStateCondition;
      case 'below':
        return { type: 'numeric_state', id, accessoryId: row.accessoryId, characteristicType: row.characteristicType, below: row.threshold } satisfies NumericStateCondition;
      case 'neq':
        // The engine has no "is not" leaf; NOT-wrap an equality. NOT blocks
        // pass when ALL children are false, so one child inverts cleanly.
        return {
          operator: 'not',
          conditions: [{ type: 'state', id, accessoryId: row.accessoryId, characteristicType: row.characteristicType, value: row.value } satisfies StateCondition],
        };
      default:
        return { type: 'state', id, accessoryId: row.accessoryId, characteristicType: row.characteristicType, value: row.value } satisfies StateCondition;
    }
  });
  return { operator: logic, conditions };
}

/**
 * Build the engine condition for an IF node from its editor config.
 * No rows at all yields an empty block, which the engine refuses to branch on.
 */
export function ifConfigToConditionBlock(config: IfConditionConfig, idBase: string): ConditionBlock {
  const mode = modeOf(config);

  if (mode === 'custom' && config.conditionJson) {
    try {
      const parsed = JSON.parse(config.conditionJson) as ConditionBlock;
      if (parsed && Array.isArray(parsed.conditions)) return parsed;
    } catch { /* fall through to the other modes */ }
  }

  if (mode === 'expression') {
    const expression = (config.expression ?? '').trim();
    if (!expression) return createEmptyConditionBlock();
    return { operator: 'and', conditions: [{ type: 'template', id: `${idBase}-expr`, expression }] };
  }

  const rows = config.conditions ?? [];
  if (rows.length === 0) return createEmptyConditionBlock();
  return rowsToConditionBlock(rows, config.conditionLogic === 'or' ? 'or' : 'and', idBase);
}

function leafToRow(node: Condition | ConditionBlock): IfConditionRow | null {
  // NOT-wrapped single state condition = "is not".
  if (isConditionBlock(node)) {
    if (node.operator === 'not' && node.conditions.length === 1) {
      const inner = node.conditions[0];
      if (!isConditionBlock(inner) && inner.type === 'state') {
        return { accessoryId: inner.accessoryId, characteristicType: inner.characteristicType, operator: 'neq', value: inner.value };
      }
    }
    return null;
  }
  if (node.type === 'state') {
    return { accessoryId: node.accessoryId, characteristicType: node.characteristicType, operator: 'eq', value: node.value };
  }
  // Times and the sun, as long as the row can show all of it (no days, no offsets).
  if (node.type === 'time' && !node.weekdays?.length) {
    return { kind: 'time', accessoryId: '', characteristicType: '', operator: 'eq', ...(node.after ? { after: node.after } : {}), ...(node.before ? { before: node.before } : {}) };
  }
  if (node.type === 'sun' && !node.afterOffset && !node.beforeOffset) {
    return { kind: 'sun', accessoryId: '', characteristicType: '', operator: 'eq', ...(node.after ? { sunAfter: node.after } : {}), ...(node.before ? { sunBefore: node.before } : {}) };
  }
  if (node.type === 'numeric_state') {
    const hasAbove = node.above !== undefined;
    const hasBelow = node.below !== undefined;
    if (hasAbove && !hasBelow) return { accessoryId: node.accessoryId, characteristicType: node.characteristicType, operator: 'above', threshold: node.above };
    if (hasBelow && !hasAbove) return { accessoryId: node.accessoryId, characteristicType: node.characteristicType, operator: 'below', threshold: node.below };
    // Neither: the row was saved before its number was filled in.
    if (!hasAbove) return { accessoryId: node.accessoryId, characteristicType: node.characteristicType, operator: 'above' };
    return null; // both bounds — representable as two rows only under AND; keep custom
  }
  return null;
}

/**
 * Recover editor config from an engine condition block. Never lossy: what the
 * rows/expression forms can't express comes back as `custom` with raw JSON,
 * which serializes straight through on the next save.
 */
export function conditionBlockToIfConfig(block: ConditionBlock | undefined): IfConditionConfig {
  if (!block || block.conditions.length === 0) {
    return { conditionMode: 'simple', conditionLogic: 'and', conditions: [], expression: '' };
  }

  // A single template condition is the expression form.
  const only = block.conditions.length === 1 ? block.conditions[0] : undefined;
  if (only && !isConditionBlock(only) && only.type === 'template' && block.operator !== 'not') {
    return { conditionMode: 'expression', expression: only.expression };
  }

  if (block.operator === 'and' || block.operator === 'or') {
    const rows = block.conditions.map(leafToRow);
    if (rows.every((r): r is IfConditionRow => r !== null)) {
      return { conditionMode: 'simple', conditionLogic: block.operator, conditions: rows, expression: '' };
    }
  }

  return { conditionMode: 'custom', conditionJson: JSON.stringify(block), expression: '' };
}

const OPERATOR_WORDS: Record<IfRowOperator, string> = {
  eq: 'is', neq: 'is not', above: '>', below: '<',
};

/** Human line for one row: "Reading Lamp · Power is On". */
export function describeIfRow(row: IfConditionRow, names?: EntityNameSource): string {
  if (row.kind === 'time') {
    if (row.after && row.before) return `It's between ${row.after} and ${row.before}`;
    return row.after ? `It's after ${row.after}` : `It's before ${row.before}`;
  }
  if (row.kind === 'sun') {
    return `It's ${[row.sunAfter && `after ${row.sunAfter}`, row.sunBefore && `before ${row.sunBefore}`].filter(Boolean).join(' and ')}`;
  }
  const device = resolveEntityName(names, { accessoryId: row.accessoryId, fallbackName: row.accessoryName });
  const char = characteristicLabel(row.characteristicType);
  const value = row.operator === 'above' || row.operator === 'below'
    ? String(row.threshold ?? '')
    : characteristicValueLabel(row.characteristicType, row.value);
  return `${device} · ${char} ${OPERATOR_WORDS[row.operator]} ${value}`;
}

/** Node-subtitle summary for an IF's condition config. */
export function summarizeIfConfig(config: IfConditionConfig, names?: EntityNameSource): string {
  const mode = modeOf(config);
  if (mode === 'custom') return 'a condition set up elsewhere';
  if (mode === 'expression') return (config.expression ?? '').slice(0, 30);
  const rows = (config.conditions ?? []).filter(isCompleteRow);
  if (rows.length === 0) return '';
  const first = describeIfRow(rows[0], names);
  return rows.length > 1 ? `${first} +${rows.length - 1} more` : first;
}
