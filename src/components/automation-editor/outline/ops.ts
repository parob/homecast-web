/**
 * Changes to an outline. Pure: an outline in, a new outline out, so undo is a
 * list of outlines and every change can be tested on its own.
 */

import { randomUUID } from '@/lib/uuid';
import { createDefaultNodeData, type FlowNodeData, type NodeDefinition } from '../constants';
import { initialPaths, type Outline, type OutlinePath, type OutlineStep, type PathKind, type Place } from './model';

type Section = 'triggers' | 'conditions' | 'steps';

// ── Making steps ─────────────────────────────────────────────────────────────

export function newStep(def: NodeDefinition): OutlineStep {
  const id = randomUUID();
  const data = createDefaultNodeData(def);
  const paths = initialPaths(def.type, id, randomUUID);
  return { id, data, ...(paths ? { paths } : {}) };
}

// ── Finding ──────────────────────────────────────────────────────────────────

export interface Located {
  step: OutlineStep;
  section: Section;
  /** The path the step is on; absent at the top of a section. */
  path?: OutlinePath;
  /** The block that holds that path. */
  parent?: OutlineStep;
  index: number;
}

function findIn(steps: OutlineStep[], id: string, section: Section, path?: OutlinePath, parent?: OutlineStep): Located | null {
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (step.id === id) return { step, section, path, parent, index: i };
    for (const inner of step.paths ?? []) {
      const found = findIn(inner.steps, id, section, inner, step);
      if (found) return found;
    }
  }
  return null;
}

export function findStep(outline: Outline, id: string): Located | null {
  return findIn(outline.triggers, id, 'triggers')
    ?? findIn(outline.conditions, id, 'conditions')
    ?? findIn(outline.steps, id, 'steps');
}

export function findPath(outline: Outline, pathId: string): { path: OutlinePath; parent: OutlineStep } | null {
  const search = (steps: OutlineStep[]): { path: OutlinePath; parent: OutlineStep } | null => {
    for (const step of steps) {
      for (const path of step.paths ?? []) {
        if (path.id === pathId) return { path, parent: step };
        const inner = search(path.steps);
        if (inner) return inner;
      }
    }
    return null;
  };
  return search(outline.steps);
}

/** Every step, in the order a person reads them: top to bottom, paths in turn. */
export function allSteps(outline: Outline): OutlineStep[] {
  const out: OutlineStep[] = [];
  const walk = (steps: OutlineStep[]) => {
    for (const step of steps) {
      out.push(step);
      for (const path of step.paths ?? []) walk(path.steps);
    }
  };
  walk(outline.triggers);
  walk(outline.conditions);
  walk(outline.steps);
  return out;
}

/**
 * The steps that have run by the time `id` runs: earlier steps on its own
 * list, and on every list around it, and the blocks it sits inside. What a
 * step can use a value from.
 */
export function stepsBefore(outline: Outline, id: string): OutlineStep[] {
  const before: OutlineStep[] = [];
  const walk = (steps: OutlineStep[]): boolean => {
    for (const step of steps) {
      if (step.id === id) return true;
      // A block that holds the step has started by then.
      for (const path of step.paths ?? []) {
        const mark = before.length;
        if (walk(path.steps)) {
          before.splice(mark, 0, step);
          return true;
        }
        before.length = mark;
      }
      before.push(step);
      // Steps inside a finished block ran too (on whichever path was taken).
      for (const path of step.paths ?? []) collect(path.steps);
    }
    return false;
  };
  const collect = (steps: OutlineStep[]) => {
    for (const step of steps) {
      before.push(step);
      for (const path of step.paths ?? []) collect(path.steps);
    }
  };
  walk(outline.steps);
  return before;
}

// ── Rewriting lists ──────────────────────────────────────────────────────────

/** Rewrite every list of steps in the outline, and the outline's own. */
function mapLists(outline: Outline, fn: (pathId: string | null, section: Section, steps: OutlineStep[]) => OutlineStep[]): Outline {
  const deep = (section: Section) => (steps: OutlineStep[]): OutlineStep[] => steps.map((step) => (step.paths
    ? { ...step, paths: step.paths.map((p) => ({ ...p, steps: fn(p.id, section, deep(section)(p.steps)) })) }
    : step));
  return {
    ...outline,
    triggers: fn(null, 'triggers', outline.triggers),
    conditions: fn(null, 'conditions', outline.conditions),
    steps: fn(null, 'steps', deep('steps')(outline.steps)),
  };
}

function mapSteps(outline: Outline, fn: (step: OutlineStep) => OutlineStep): Outline {
  const deep = (steps: OutlineStep[]): OutlineStep[] => steps.map((step) => {
    const next = fn(step);
    return next.paths ? { ...next, paths: next.paths.map((p) => ({ ...p, steps: deep(p.steps) })) } : next;
  });
  return { ...outline, triggers: deep(outline.triggers), conditions: deep(outline.conditions), steps: deep(outline.steps) };
}

function insertAt<T>(list: T[], item: T, index?: number): T[] {
  const at = index === undefined || index < 0 || index > list.length ? list.length : index;
  return [...list.slice(0, at), item, ...list.slice(at)];
}

// ── Edits ────────────────────────────────────────────────────────────────────

/** Add a step to the automation's steps or to a path. */
export function insertStep(outline: Outline, place: Place, step: OutlineStep): Outline {
  return mapLists(outline, (pathId, section, steps) => (
    section === 'steps' && pathId === place.pathId ? insertAt(steps, step, place.index) : steps
  ));
}

export function addTrigger(outline: Outline, step: OutlineStep): Outline {
  return { ...outline, triggers: [...outline.triggers, step] };
}

export function addCondition(outline: Outline, step: OutlineStep): Outline {
  return { ...outline, conditions: [...outline.conditions, step] };
}

export function setConditionLogic(outline: Outline, logic: 'and' | 'or'): Outline {
  return { ...outline, conditionLogic: logic };
}

/** How many steps a block holds, all the way down. */
export function stepsInside(step: OutlineStep): number {
  return (step.paths ?? []).reduce((n, p) => n + p.steps.reduce((m, s) => m + 1 + stepsInside(s), 0), 0);
}

/**
 * Remove one step. A block's own steps stay where it was, in the order of its
 * paths — removing an If keeps what it did, as deleting one does in Shortcuts.
 * The Flow view draws a block's steps under it, so throwing them away with it
 * reads as "removing one step deleted everything after it". `withContents`
 * removes them too, when that is what is asked for.
 */
export function removeStep(outline: Outline, id: string, { withContents = false }: { withContents?: boolean } = {}): Outline {
  return mapLists(outline, (_pathId, _section, steps) => steps.flatMap((s) => {
    if (s.id !== id) return [s];
    return withContents ? [] : (s.paths ?? []).flatMap((p) => p.steps);
  }));
}

export function updateStepData(outline: Outline, id: string, updates: Partial<FlowNodeData>): Outline {
  return mapSteps(outline, (step) => (step.id === id ? { ...step, data: { ...step.data, ...updates } } : step));
}

/** Move a step up or down within its own list. */
export function moveStep(outline: Outline, id: string, by: -1 | 1): Outline {
  return mapLists(outline, (_pathId, _section, steps) => {
    const i = steps.findIndex((s) => s.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= steps.length) return steps;
    const next = [...steps];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });
}

/** Copy a step, and anything inside it, to just after itself. Every copy gets new ids. */
export function duplicateStep(outline: Outline, id: string): Outline {
  const copy = (step: OutlineStep): OutlineStep => {
    const stepId = randomUUID();
    return {
      ...step,
      id: stepId,
      raw: step.raw ? { ...step.raw, id: stepId } as OutlineStep['raw'] : undefined,
      paths: step.paths?.map((p) => ({ ...p, id: randomUUID(), steps: p.steps.map(copy) })),
    };
  };
  return mapLists(outline, (_pathId, _section, steps) => {
    const i = steps.findIndex((s) => s.id === id);
    return i < 0 ? steps : insertAt(steps, copy(steps[i]), i + 1);
  });
}

function mapBlock(outline: Outline, blockId: string, fn: (paths: OutlinePath[]) => OutlinePath[]): Outline {
  return mapSteps(outline, (step) => (step.id === blockId ? { ...step, paths: fn(step.paths ?? []) } : step));
}

/** Add a path to a Choose (before its Otherwise) or to At the same time. */
export function addPath(outline: Outline, blockId: string, kind: PathKind): Outline {
  return mapBlock(outline, blockId, (paths) => {
    if (kind === 'default' || kind === 'timeout') {
      if (paths.some((p) => p.kind === kind)) return paths;
      return [...paths, { id: `${blockId}:${kind}`, kind, steps: [] }];
    }
    const path: OutlinePath = kind === 'choice'
      ? { id: randomUUID(), kind, steps: [], condition: { conditionMode: 'simple', conditionLogic: 'and', conditions: [] } }
      : { id: randomUUID(), kind, steps: [] };
    const fallback = paths.findIndex((p) => p.kind === 'default');
    return fallback < 0 ? [...paths, path] : insertAt(paths, path, fallback);
  });
}

export function removePath(outline: Outline, pathId: string): Outline {
  return mapSteps(outline, (step) => (step.paths?.some((p) => p.id === pathId)
    ? { ...step, paths: step.paths.filter((p) => p.id !== pathId) }
    : step));
}

export function updatePath(outline: Outline, pathId: string, updates: Partial<Pick<OutlinePath, 'condition' | 'alias'>>): Outline {
  return mapSteps(outline, (step) => (step.paths?.some((p) => p.id === pathId)
    ? { ...step, paths: step.paths.map((p) => (p.id === pathId ? { ...p, ...updates } : p)) }
    : step));
}

/** Move a Choose path up or down. Order matters: the first that matches runs. */
export function movePath(outline: Outline, pathId: string, by: -1 | 1): Outline {
  return mapSteps(outline, (step) => {
    const paths = step.paths ?? [];
    const i = paths.findIndex((p) => p.id === pathId);
    const j = i + by;
    if (i < 0 || j < 0 || j >= paths.length || paths[j].kind !== paths[i].kind) return step;
    const next = [...paths];
    [next[i], next[j]] = [next[j], next[i]];
    return { ...step, paths: next };
  });
}

export function emptyOutline(): Outline {
  return { triggers: [], conditions: [], conditionLogic: 'and', steps: [] };
}
