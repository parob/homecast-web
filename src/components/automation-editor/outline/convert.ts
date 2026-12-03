/**
 * A saved automation to the outline, and back.
 *
 * The round trip is exact: an automation opened and saved without a change
 * comes back as it was, whoever wrote it. Every path keeps its steps, every
 * step keeps the fields its settings do not show (step-convert.ts), and the
 * automation keeps its own fields — description, mode, anything else.
 */

import type { Action, Automation, Condition, ConditionBlock, Trigger } from '@/automation/types/automation';
import { createEmptyConditionBlock, isConditionBlock } from '@/automation/types/automation';
import { randomUUID } from '@/lib/uuid';
import {
  actionToData, conditionFromForm, conditionToData, dataToAction, dataToCondition, dataToTrigger, triggerToData,
} from '../serialization/step-convert';
import { conditionBlockToIfConfig } from '../serialization/if-condition';
import type { Outline, OutlinePath, OutlineStep } from './model';

// ── Load ─────────────────────────────────────────────────────────────────────

function triggerStep(trigger: Trigger): OutlineStep {
  return { id: trigger.id, data: triggerToData(trigger), raw: trigger };
}

function conditionStep(condition: Condition | ConditionBlock): OutlineStep {
  const id = isConditionBlock(condition) ? `group-${randomUUID()}` : condition.id;
  return { id, data: conditionToData(condition), raw: condition };
}

function pathsOf(action: Action): OutlinePath[] | undefined {
  const steps = (list: Action[] | undefined) => (list ?? []).map(actionStep);
  switch (action.type) {
    case 'if_then_else': return [
      { id: `${action.id}:then`, kind: 'then', steps: steps(action.then) },
      { id: `${action.id}:else`, kind: 'else', steps: steps(action.else) },
    ];
    case 'choose': return [
      ...action.choices.map((choice): OutlinePath => ({
        id: randomUUID(),
        kind: 'choice',
        condition: conditionBlockToIfConfig(choice.conditions),
        savedCondition: choice.conditions,
        ...(choice.alias !== undefined ? { alias: choice.alias } : {}),
        steps: steps(choice.actions),
      })),
      ...(action.default !== undefined ? [{ id: `${action.id}:default`, kind: 'default' as const, steps: steps(action.default) }] : []),
    ];
    case 'parallel': return action.branches.map((branch): OutlinePath => ({ id: randomUUID(), kind: 'branch', steps: steps(branch) }));
    case 'repeat': return [{ id: `${action.id}:body`, kind: 'body', steps: steps(action.sequence) }];
    case 'wait_for_trigger':
    case 'wait_for_template':
      return action.onTimeout !== undefined ? [{ id: `${action.id}:timeout`, kind: 'timeout', steps: steps(action.onTimeout) }] : [];
    default: return undefined;
  }
}

function actionStep(action: Action): OutlineStep {
  const paths = pathsOf(action);
  return { id: action.id, data: actionToData(action), raw: action, ...(paths ? { paths } : {}) };
}

export function automationToOutline(automation: Pick<Automation, 'triggers' | 'conditions' | 'actions'>): Outline {
  const block = automation.conditions ?? createEmptyConditionBlock();
  // "None of these" at the top is one group; and/or is a list of conditions.
  const conditions = block.operator === 'not'
    ? (block.conditions.length ? [conditionStep(block)] : [])
    : block.conditions.map(conditionStep);
  return {
    triggers: (automation.triggers ?? []).map(triggerStep),
    conditions,
    conditionLogic: block.operator === 'or' ? 'or' : 'and',
    steps: (automation.actions ?? []).map(actionStep),
  };
}

// ── Save ─────────────────────────────────────────────────────────────────────

function pathSteps(step: OutlineStep, kind: OutlinePath['kind']): OutlinePath[] {
  return (step.paths ?? []).filter((p) => p.kind === kind);
}

export function stepToAction(step: OutlineStep): Action {
  const action = dataToAction(step.id, step.data, step.raw as Action | undefined);
  const list = (path: OutlinePath | undefined) => (path?.steps ?? []).map(stepToAction);
  switch (action.type) {
    case 'if_then_else':
      return { ...action, then: list(pathSteps(step, 'then')[0]), else: list(pathSteps(step, 'else')[0]) };
    case 'choose': {
      const fallback = pathSteps(step, 'default')[0];
      const { default: _gone, ...rest } = action;
      return {
        ...rest,
        choices: pathSteps(step, 'choice').map((path) => ({
          ...(path.alias !== undefined ? { alias: path.alias } : {}),
          conditions: conditionFromForm(path.savedCondition, path.condition ?? {}, path.id),
          actions: list(path),
        })),
        ...(fallback ? { default: list(fallback) } : {}),
      };
    }
    case 'parallel':
      return { ...action, branches: pathSteps(step, 'branch').map(list) };
    case 'repeat':
      return { ...action, sequence: list(pathSteps(step, 'body')[0]) };
    case 'wait_for_trigger':
    case 'wait_for_template': {
      const timeout = pathSteps(step, 'timeout')[0];
      const { onTimeout: _gone, ...rest } = action;
      return timeout ? { ...rest, onTimeout: list(timeout) } : rest;
    }
    default:
      return action;
  }
}

export interface SaveMeta {
  id: string;
  name: string;
  homeId: string;
  enabled: boolean;
}

/**
 * The automation to save. Starts from the one that was opened, so its own
 * fields — description, mode, anything a newer version added — are kept.
 */
export function outlineToAutomation(outline: Outline, meta: SaveMeta, base?: Automation): Automation {
  const now = new Date().toISOString();
  // The canvas's hand-made layout is gone: the Flow view lays itself out.
  // Notes from that canvas are kept, so nothing written is lost.
  const stickyNotes = base?.uiState?.stickyNotes;
  return {
    ...(base ?? {}),
    id: meta.id,
    name: meta.name,
    homeId: meta.homeId,
    enabled: meta.enabled,
    mode: base?.mode || 'single',
    triggers: outline.triggers.map((s) => dataToTrigger(s.id, s.data, s.raw as Trigger | undefined)),
    conditions: {
      operator: outline.conditionLogic,
      conditions: outline.conditions.map((s) => dataToCondition(s.id, s.data, s.raw as Condition | ConditionBlock | undefined)),
    },
    actions: outline.steps.map(stepToAction),
    metadata: {
      ...(base?.metadata ?? {}),
      createdAt: base?.metadata?.createdAt ?? now,
      updatedAt: now,
      triggerCount: base?.metadata?.triggerCount ?? 0,
    },
    uiState: stickyNotes?.length ? { stickyNotes } : undefined,
  } as Automation;
}
