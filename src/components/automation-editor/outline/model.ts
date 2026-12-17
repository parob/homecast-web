/**
 * An automation as the editor holds it: the outline.
 *
 * A saved automation is not a free-form graph. It is a list of steps, and a
 * few kinds of step hold their own lists: an If holds two, a Choose one per
 * path, At the same time one per path, a Repeat the steps it repeats, a Wait
 * the steps for when its time runs out. The outline is that shape exactly, so
 * the editor can show and change anything the engine can run, and saving
 * cannot lose a step or change what follows what.
 *
 * The canvas the editor used to have was a drawing that you wired by hand,
 * and it could hold shapes no automation can (a step nothing led to, two
 * steps after one) while being unable to hold ones every automation could (a
 * Choose, a Repeat — those saved empty). The Flow view is now drawn from the
 * outline (layout.ts), so there is one thing to edit and save.
 */

import type { Action, Condition, ConditionBlock, Trigger } from '@/automation/types/automation';
import type { FlowNodeData } from '../constants';
import type { IfConditionConfig } from '../serialization/if-condition';

/** Which of a step's lists this is. */
export type PathKind =
  | 'then'      // If: If yes
  | 'else'      // If: Otherwise
  | 'choice'    // Choose: one conditioned path
  | 'default'   // Choose: Otherwise
  | 'branch'    // At the same time: one path
  | 'body'      // Repeat: what is repeated
  | 'timeout';  // Wait: if the time runs out

export interface OutlinePath {
  /** Stable for the editing session; not saved. */
  id: string;
  kind: PathKind;
  steps: OutlineStep[];
  /** A Choose path's condition, in the If form's shape. */
  condition?: IfConditionConfig;
  /** The condition as loaded, saved back as it was while the form still shows it. */
  savedCondition?: ConditionBlock;
  /** Carried through from the saved path. */
  alias?: string;
}

export interface OutlineStep {
  /** The saved trigger, condition or action id. */
  id: string;
  /** What the step's settings edit. */
  data: FlowNodeData;
  /** The step as loaded, so fields the settings do not show survive a save. */
  raw?: Trigger | Condition | ConditionBlock | Action;
  /** The lists a block holds. Absent on a plain step. */
  paths?: OutlinePath[];
}

export interface Outline {
  /** When: any of these starts it. */
  triggers: OutlineStep[];
  /** Only if. */
  conditions: OutlineStep[];
  /** Only if all of them, or any. */
  conditionLogic: 'and' | 'or';
  /** Do, in order. */
  steps: OutlineStep[];
}

/** A place in a list: a path, or the automation's own steps (`pathId: null`). */
export interface Place {
  pathId: string | null;
  /** Insert before this index; absent means at the end. */
  index?: number;
}

/** The kinds of step that hold their own steps, and which paths a new one starts with. */
export function initialPaths(nodeType: string, stepId: string, newId: () => string): OutlinePath[] | undefined {
  switch (nodeType) {
    case 'if': return [
      { id: `${stepId}:then`, kind: 'then', steps: [] },
      { id: `${stepId}:else`, kind: 'else', steps: [] },
    ];
    case 'choose': return [
      { id: newId(), kind: 'choice', steps: [], condition: { conditionMode: 'simple', conditionLogic: 'and', conditions: [] } },
      { id: newId(), kind: 'choice', steps: [], condition: { conditionMode: 'simple', conditionLogic: 'and', conditions: [] } },
      { id: `${stepId}:default`, kind: 'default', steps: [] },
    ];
    case 'parallel': return [
      { id: newId(), kind: 'branch', steps: [] },
      { id: newId(), kind: 'branch', steps: [] },
    ];
    case 'repeat': return [{ id: `${stepId}:body`, kind: 'body', steps: [] }];
    case 'wait':
    case 'wait_for_template':
      return [];
    default: return undefined;
  }
}

/** Does this kind of step hold steps of its own? */
export function isBlock(nodeType: string): boolean {
  return initialPaths(nodeType, 'x', () => 'y') !== undefined;
}
