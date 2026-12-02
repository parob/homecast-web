/**
 * An automation's flow, read as a list of steps.
 *
 * A canvas of nodes is a poor thing to edit on a phone. But a saved automation
 * is not a free-form graph: it is a list of steps, where an If holds the two
 * lists of steps for its paths. So the list is the automation's own shape, and
 * the canvas is one drawing of it. This module reads the canvas's nodes and
 * edges back into that shape, and makes the edits a list needs — add a step at
 * the end of a path, add a trigger, remove a step — by rewriting edges, so the
 * canvas stays the single thing that is saved.
 *
 * Pure: nodes and edges in, nodes and edges out.
 */

import type { Edge, Node } from '@xyflow/react';
import { NODE_WIDTH, STEP_SPACING, nodeOutputHandles, type FlowNodeData } from './constants';

type FlowNode = Node<FlowNodeData>;

/** A place a step can hang from: a node's output, by handle where it has two. */
export interface Endpoint {
  id: string;
  handle?: string;
}

export interface StepItem {
  node: FlowNode;
  /** An If's two paths. Absent on every other step. */
  yes?: StepItem[];
  no?: StepItem[];
}

export interface StepTree {
  triggers: FlowNode[];
  /** Conditions on the whole automation, from automations saved before If existed. */
  conditions: FlowNode[];
  steps: StepItem[];
  /** Steps nothing leads to. Shown, so that nothing on the canvas is hidden here. */
  loose: FlowNode[];
}

export interface Graph {
  nodes: FlowNode[];
  edges: Edge[];
}

const VERTICAL_STEP = STEP_SPACING;
const BRANCH_OFFSET = NODE_WIDTH / 2 + 24;

const isIf = (node: FlowNode) => node.data.nodeType === 'if';
const isStep = (node: FlowNode) => node.data.category === 'action' || node.data.category === 'logic';

/** Edges leaving an endpoint. A handle narrows it; none means any of the node's outputs. */
function leaving(edges: Edge[], from: Endpoint): Edge[] {
  return edges.filter((e) => e.source === from.id && (from.handle === undefined || (e.sourceHandle ?? undefined) === from.handle));
}

function reachable(edges: Edge[], from: Endpoint[]): Set<string> {
  const seen = new Set<string>();
  const stack = from.flatMap((f) => leaving(edges, f).map((e) => e.target));
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of edges) if (e.source === id) stack.push(e.target);
  }
  return seen;
}

function byPosition(a: FlowNode, b: FlowNode): number {
  return a.position.y - b.position.y || a.position.x - b.position.x;
}

/** The flow as nested steps. */
export function buildStepTree({ nodes, edges }: Graph): StepTree {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const triggers = nodes.filter((n) => n.data.category === 'trigger').sort(byPosition);
  const conditions: FlowNode[] = [];
  const visited = new Set<string>();

  const walk = (start: Endpoint[], exclude: Set<string>, first: string[] = []): StepItem[] => {
    const items: StepItem[] = [];
    const queue: string[] = [];
    const take = (id: string) => {
      if (visited.has(id) || exclude.has(id) || !byId.has(id)) return;
      visited.add(id);
      queue.push(id);
    };
    for (const id of first) take(id);
    for (const from of start) for (const e of leaving(edges, from)) take(e.target);

    while (queue.length) {
      const node = byId.get(queue.shift()!)!;
      if (node.data.category === 'condition') {
        conditions.push(node);
        for (const e of leaving(edges, { id: node.id })) take(e.target);
        continue;
      }
      if (!isStep(node)) continue;

      if (isIf(node)) {
        // What both paths reach is not in either: it comes after the If, and
        // runs whichever path was taken.
        const yesReach = reachable(edges, [{ id: node.id, handle: 'true' }]);
        const noReach = reachable(edges, [{ id: node.id, handle: 'false' }]);
        const after = new Set([...yesReach].filter((id) => noReach.has(id)));
        const inner = new Set([...exclude, ...after]);
        const yes = walk([{ id: node.id, handle: 'true' }], inner);
        const no = walk([{ id: node.id, handle: 'false' }], inner);
        items.push({ node, yes, no });
        // Carry on from where the two paths meet: the nodes of `after` that
        // something outside `after` leads into.
        const entries = [...after]
          .filter((id) => edges.some((e) => e.target === id && !after.has(e.source)))
          .map((id) => byId.get(id))
          .filter((n): n is FlowNode => !!n)
          .sort(byPosition);
        for (const entry of entries) take(entry.id);
        continue;
      }

      items.push({ node });
      for (const e of leaving(edges, { id: node.id })) take(e.target);
    }
    return items;
  };

  // With no trigger yet, the first chain that nothing leads into is read as
  // the automation's steps. Any other loose chain stays loose.
  const firstRoot = triggers.length
    ? undefined
    : nodes
      .filter((n) => (isStep(n) || n.data.category === 'condition') && !edges.some((e) => e.target === n.id))
      .sort(byPosition)[0];
  const steps = walk(triggers.map((t) => ({ id: t.id })), new Set(), firstRoot ? [firstRoot.id] : []);

  const loose = nodes.filter((n) => isStep(n) && !visited.has(n.id)).sort(byPosition);
  return { triggers, conditions, steps, loose };
}

/**
 * Can this flow be shown as a list without lying about it?
 *
 * A list says "these happen in order". That is false of a flow where one step
 * leads to two at once, where triggers lead to different places, or that uses
 * a step the list has no way to draw. Those open as a flow instead.
 */
export function isListable({ nodes, edges }: Graph): boolean {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const targetsOf = (from: Endpoint) => [...new Set(leaving(edges, from).map((e) => e.target))].sort().join(',');

  const triggers = nodes.filter((n) => n.data.category === 'trigger');
  if (new Set(triggers.map((t) => targetsOf({ id: t.id }))).size > 1) return false;

  for (const node of nodes) {
    const type = node.data.nodeType;
    if (type === 'merge' || type === 'parallel' || type === 'choose') return false;
    if (!isStep(node) && node.data.category !== 'trigger' && node.data.category !== 'condition') continue;
    if (isIf(node)) {
      for (const handle of ['true', 'false']) {
        if (new Set(leaving(edges, { id: node.id, handle }).map((e) => e.target)).size > 1) return false;
      }
      continue;
    }
    // Every output of a step with more than one (a Wait) has to lead to the
    // same place, or the list would be hiding a fork.
    const perHandle = nodeOutputHandles(type)
      .map((h) => targetsOf({ id: node.id, handle: h.id }))
      .filter(Boolean);
    if (new Set(perHandle).size > 1) return false;
    if (node.data.category !== 'trigger' && new Set(leaving(edges, { id: node.id }).map((e) => e.target)).size > 1) return false;
  }

  // A loop cannot be read top to bottom.
  const state = new Map<string, 1 | 2>();
  const cyclic = (id: string): boolean => {
    if (state.get(id) === 1) return true;
    if (state.get(id) === 2) return false;
    state.set(id, 1);
    for (const e of edges) if (e.source === id && byId.has(e.target) && cyclic(e.target)) return true;
    state.set(id, 2);
    return false;
  };
  return !nodes.some((n) => cyclic(n.id));
}

/** Every node inside a step: itself, and for an If everything on its paths. */
export function nodesOf(item: StepItem): string[] {
  return [item.node.id, ...(item.yes ?? []).flatMap(nodesOf), ...(item.no ?? []).flatMap(nodesOf)];
}

/**
 * Where the next step after `items` hangs from.
 *
 * An empty list hangs from whatever owns it. A list ending in an If hangs from
 * the end of both of the If's paths, because the next step runs either way.
 */
export function tailsOf(items: StepItem[], owners: Endpoint[]): Endpoint[] {
  const last = items[items.length - 1];
  if (!last) return owners;
  if (isIf(last.node)) {
    return [
      ...tailsOf(last.yes ?? [], [{ id: last.node.id, handle: 'true' }]),
      ...tailsOf(last.no ?? [], [{ id: last.node.id, handle: 'false' }]),
    ];
  }
  return [{ id: last.node.id }];
}

function edge(from: Endpoint, target: string, byId: Map<string, FlowNode>): Edge {
  const source = byId.get(from.id);
  const handles = source ? nodeOutputHandles(source.data.nodeType).map((h) => h.id) : [];
  const sourceHandle = from.handle && handles.includes(from.handle) ? from.handle : handles[0];
  return {
    id: `${from.id}-${target}${from.handle ? `-${from.handle}` : ''}`,
    source: from.id,
    target,
    sourceHandle,
    type: 'controlFlow',
  };
}

function dedupe(edges: Edge[]): Edge[] {
  const seen = new Set<string>();
  return edges.filter((e) => {
    const key = `${e.source}|${e.sourceHandle ?? ''}|${e.target}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Add `step` to the end of a list of steps.
 *
 * Whatever came after that list — a step both paths of an If lead to, say —
 * now comes after the new step instead, so adding to one path of an If does
 * not detach what follows the If.
 */
export function appendStep(graph: Graph, items: StepItem[], owners: Endpoint[], step: FlowNode): Graph {
  const byId = new Map([...graph.nodes, step].map((n) => [n.id, n]));
  const tails = tailsOf(items, owners);

  const moved = new Set<string>();
  let edges = graph.edges.map((e) => {
    const fromTail = tails.some((t) => e.source === t.id && (t.handle === undefined || (e.sourceHandle ?? undefined) === t.handle));
    if (!fromTail) return e;
    moved.add(e.target);
    return edge({ id: step.id }, e.target, byId);
  });
  edges = dedupe([...edges, ...tails.map((t) => edge(t, step.id, byId))]);

  // Put it where a person would: under what it follows, or to the side of an
  // If whose path it starts. Then make room by moving what follows down.
  const anchors = tails.map((t) => ({ node: byId.get(t.id), handle: t.handle })).filter((a) => a.node);
  const position = anchors.length
    ? {
      x: anchors.reduce((sum, a) => sum + a.node!.position.x
        + (a.handle === 'true' ? -BRANCH_OFFSET : a.handle === 'false' ? BRANCH_OFFSET : 0), 0) / anchors.length,
      y: Math.max(...anchors.map((a) => a.node!.position.y)) + VERTICAL_STEP,
    }
    : { x: 300, y: 50 + VERTICAL_STEP };
  const below = reachable(edges, [{ id: step.id }]);
  const nodes = [
    ...graph.nodes.map((n) => (below.has(n.id) && n.position.y >= position.y - 1
      ? { ...n, position: { x: n.position.x, y: n.position.y + VERTICAL_STEP } }
      : n)),
    { ...step, position },
  ];
  return { nodes, edges };
}

/** Put `step` in the middle of a connection, and make room for it below. */
export function insertOnEdge(graph: Graph, edgeId: string, step: FlowNode): Graph {
  const target = graph.edges.find((e) => e.id === edgeId);
  if (!target) return { nodes: [...graph.nodes, step], edges: graph.edges };
  const byId = new Map([...graph.nodes, step].map((n) => [n.id, n]));
  const after = byId.get(target.target);
  const position = after ? { ...after.position } : { x: 300, y: 50 + VERTICAL_STEP };
  const moved = new Set([target.target, ...reachable(graph.edges, [{ id: target.target }])]);
  return {
    nodes: [
      ...graph.nodes.map((n) => (moved.has(n.id) && n.position.y >= position.y - 1
        ? { ...n, position: { x: n.position.x, y: n.position.y + VERTICAL_STEP } }
        : n)),
      { ...step, position },
    ],
    edges: dedupe([
      ...graph.edges.filter((e) => e.id !== edgeId),
      edge({ id: target.source, handle: target.sourceHandle ?? undefined }, step.id, byId),
      edge({ id: step.id }, target.target, byId),
    ]),
  };
}

/**
 * Add a trigger. It leads where the triggers already there lead, since any
 * trigger firing runs the same steps; the first one leads to the loose steps.
 */
export function addTrigger(graph: Graph, trigger: FlowNode): Graph {
  const tree = buildStepTree(graph);
  const byId = new Map([...graph.nodes, trigger].map((n) => [n.id, n]));
  const first = tree.steps[0]?.node ?? tree.conditions[0];
  const targets = tree.triggers.length
    ? [...new Set(tree.triggers.flatMap((t) => leaving(graph.edges, { id: t.id }).map((e) => e.target)))]
    : (first ? [first.id] : []);
  const last = tree.triggers[tree.triggers.length - 1];
  const position = last
    ? { x: last.position.x + NODE_WIDTH + 24, y: last.position.y }
    : { x: first?.position.x ?? 300, y: (first?.position.y ?? 50 + VERTICAL_STEP) - VERTICAL_STEP };
  return {
    nodes: [...graph.nodes, { ...trigger, position }],
    edges: dedupe([...graph.edges, ...targets.map((t) => edge({ id: trigger.id }, t, byId))]),
  };
}

/**
 * Remove a step, and for an If everything on its paths, joining what led to it
 * to what came after it. Deleting a node on the canvas leaves a gap for the
 * person to rewire; in a list there is nothing to rewire with, so the list
 * closes up.
 */
export function removeStep(graph: Graph, item: StepItem): Graph {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const gone = new Set(nodesOf(item));
  const into = graph.edges.filter((e) => e.target === item.node.id && !gone.has(e.source));
  const after = [...new Set(graph.edges.filter((e) => gone.has(e.source) && !gone.has(e.target)).map((e) => e.target))];
  const joined = into.flatMap((e) => after.map((target) => edge({ id: e.source, handle: e.sourceHandle ?? undefined }, target, byId)));
  return {
    nodes: graph.nodes.filter((n) => !gone.has(n.id)),
    edges: dedupe([...graph.edges.filter((e) => !gone.has(e.source) && !gone.has(e.target)), ...joined]),
  };
}

/** Remove a trigger. The steps stay; the other triggers still lead to them. */
export function removeTrigger(graph: Graph, triggerId: string): Graph {
  return {
    nodes: graph.nodes.filter((n) => n.id !== triggerId),
    edges: graph.edges.filter((e) => e.source !== triggerId && e.target !== triggerId),
  };
}

/** Find a step anywhere in the tree by its node id. */
export function findItem(items: StepItem[], id: string): StepItem | null {
  for (const item of items) {
    if (item.node.id === id) return item;
    const inner = findItem(item.yes ?? [], id) ?? findItem(item.no ?? [], id);
    if (inner) return inner;
  }
  return null;
}
