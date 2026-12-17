/**
 * What a path is called, in the outline and on the Flow view's connectors:
 * "If yes", "Otherwise", "If Living Room TV is on", "Path 2", "Each time",
 * "If it times out".
 */

import { isConditionBlock, type ConditionBlock } from '@/automation/types/automation';
import type { EntityNameSource } from '../entity-labels';
import { summarizeIfConfig, type IfConditionConfig } from '../serialization/if-condition';
import type { OutlinePath, OutlineStep } from './model';

/** The ids of the triggers a "started by" condition names, if that is all it checks. */
function startedBy(condition: IfConditionConfig | undefined): string[] | null {
  if (condition?.conditionMode !== 'custom' || !condition.conditionJson) return null;
  try {
    const block = JSON.parse(condition.conditionJson) as ConditionBlock;
    const leaves = block.conditions.filter((c) => !isConditionBlock(c));
    const ids = leaves.filter((c) => !isConditionBlock(c) && c.type === 'trigger').map((c) => (c as { triggerId: string }).triggerId);
    return ids.length && ids.length === block.conditions.length ? ids : null;
  } catch {
    return null;
  }
}

export interface LabelContext {
  names?: EntityNameSource;
  /** A trigger's own sentence, for "If Front Door opens started it". */
  triggerTitle?: (triggerId: string) => string | undefined;
}

export function pathLabel(path: OutlinePath, index: number, block: OutlineStep, ctx: LabelContext = {}): string {
  switch (path.kind) {
    case 'then': return 'If yes';
    case 'else': return 'Otherwise';
    case 'default': return 'Otherwise';
    case 'body': return 'Each time';
    case 'timeout': return 'If it times out';
    case 'branch': return `Path ${index + 1}`;
    case 'choice': {
      const triggers = startedBy(path.condition);
      if (triggers) {
        const titles = triggers.map((id) => ctx.triggerTitle?.(id)).filter(Boolean);
        if (titles.length) return `If started by: ${titles.join(' or ')}`;
      }
      const summary = summarizeIfConfig(path.condition ?? {}, ctx.names);
      const number = (block.paths ?? []).filter((p) => p.kind === 'choice').indexOf(path) + 1;
      // Names keep their capitals: "If Living Room TV · Power is On".
      if (!summary) return `Path ${number}: choose when`;
      return `If ${summary.startsWith("It's") ? `it${summary.slice(2)}` : summary}`;
    }
    default: return '';
  }
}

/** Paths a person can add to a block, and what the button says. */
export function addablePath(block: OutlineStep): { kind: 'choice' | 'branch'; label: string } | null {
  if (block.data.nodeType === 'choose') return { kind: 'choice', label: 'Add a path' };
  if (block.data.nodeType === 'parallel') return { kind: 'branch', label: 'Add a path' };
  return null;
}
