import { describe, it, expect } from 'vitest';
import type { Edge, Node } from '@xyflow/react';
import type { FlowNodeData, NodeCategory } from '../constants';
import {
  addTrigger, appendStep, buildStepTree, findItem, insertOnEdge, isListable, nodesOf, removeStep, removeTrigger, tailsOf,
  type StepItem,
} from '../step-list';

let y = 0;
const node = (id: string, category: NodeCategory, nodeType: string): Node<FlowNodeData> => ({
  id, type: 'automationNode', position: { x: 300, y: (y += 100) },
  data: { category, nodeType, label: nodeType, icon: 'Zap', config: {}, isConfigured: true, enabled: true },
});
const trigger = (id: string) => node(id, 'trigger', 'device_changed');
const action = (id: string, type = 'set_device') => node(id, 'action', type);
const iff = (id: string) => node(id, 'logic', 'if');
const edge = (source: string, target: string, sourceHandle = 'output'): Edge =>
  ({ id: `${source}-${target}-${sourceHandle}`, source, target, sourceHandle, type: 'controlFlow' });

/** A step tree as nested ids: `a`, or `[if, [yes…], [no…]]`. */
type Shape = string | [string, Shape[], Shape[]];
const shape = (items: StepItem[]): Shape[] =>
  items.map((i) => (i.yes || i.no ? [i.node.id, shape(i.yes ?? []), shape(i.no ?? [])] : i.node.id));

// When the door opens: if dark → lamp on, wait, lamp off; either way → notify.
function forked() {
  const nodes = [trigger('t'), iff('if'), action('on'), action('wait', 'delay'), action('off'), action('notify', 'notify')];
  const edges = [
    edge('t', 'if'),
    edge('if', 'on', 'true'), edge('on', 'wait'), edge('wait', 'off'),
    edge('off', 'notify'),
    edge('if', 'notify', 'false'),
  ];
  return { nodes, edges };
}

describe('reading a flow as a list of steps', () => {
  it('reads a straight flow in order', () => {
    const graph = { nodes: [trigger('t'), action('a'), action('b'), action('c')], edges: [edge('t', 'a'), edge('a', 'b'), edge('b', 'c')] };
    const tree = buildStepTree(graph);
    expect(tree.triggers.map((n) => n.id)).toEqual(['t']);
    expect(shape(tree.steps)).toEqual(['a', 'b', 'c']);
    expect(tree.loose).toEqual([]);
  });

  it('puts what follows both paths of an If after the If, once', () => {
    const tree = buildStepTree(forked());
    // `notify` is reached down both paths. It is neither path's: it runs
    // whichever was taken, so it comes after the block, and only once.
    expect(shape(tree.steps)).toEqual([['if', ['on', 'wait', 'off'], []], 'notify']);
  });

  it('nests an If inside a path', () => {
    const nodes = [trigger('t'), iff('outer'), action('a'), iff('inner'), action('b'), action('c'), action('end')];
    const edges = [
      edge('t', 'outer'),
      edge('outer', 'a', 'true'),
      edge('outer', 'inner', 'false'),
      edge('inner', 'b', 'true'), edge('inner', 'c', 'false'),
      edge('a', 'end'), edge('b', 'end'), edge('c', 'end'),
    ];
    expect(shape(buildStepTree({ nodes, edges }).steps))
      .toEqual([['outer', ['a'], [['inner', ['b'], ['c']]]], 'end']);
  });

  it('keeps a step nothing leads to in view, as loose', () => {
    const graph = { nodes: [trigger('t'), action('a'), action('stray')], edges: [edge('t', 'a')] };
    const tree = buildStepTree(graph);
    expect(shape(tree.steps)).toEqual(['a']);
    expect(tree.loose.map((n) => n.id)).toEqual(['stray']);
  });

  it('reads steps added before any trigger', () => {
    const graph = { nodes: [action('a'), action('b')], edges: [edge('a', 'b')] };
    expect(shape(buildStepTree(graph).steps)).toEqual(['a', 'b']);
  });

  it('counts every node inside an If as part of it', () => {
    const tree = buildStepTree(forked());
    expect(nodesOf(tree.steps[0]).sort()).toEqual(['if', 'off', 'on', 'wait']);
    expect(findItem(tree.steps, 'wait')!.node.id).toBe('wait');
  });
});

describe('what a list can honestly show', () => {
  it('accepts a straight flow and a flow with forks', () => {
    expect(isListable({ nodes: [trigger('t'), action('a')], edges: [edge('t', 'a')] })).toBe(true);
    expect(isListable(forked())).toBe(true);
  });

  it('refuses a step that leads to two at once', () => {
    const graph = { nodes: [trigger('t'), action('a'), action('b'), action('c')], edges: [edge('t', 'a'), edge('a', 'b'), edge('a', 'c')] };
    expect(isListable(graph)).toBe(false);
  });

  it('refuses triggers that lead to different steps', () => {
    const graph = { nodes: [trigger('t1'), trigger('t2'), action('a'), action('b')], edges: [edge('t1', 'a'), edge('t2', 'b')] };
    expect(isListable(graph)).toBe(false);
    // The same steps from both is one list.
    expect(isListable({ nodes: graph.nodes.slice(0, 3), edges: [edge('t1', 'a'), edge('t2', 'a')] })).toBe(true);
  });

  it('refuses steps it has no way to draw, and loops', () => {
    expect(isListable({ nodes: [trigger('t'), node('m', 'logic', 'merge')], edges: [edge('t', 'm')] })).toBe(false);
    expect(isListable({ nodes: [trigger('t'), action('a'), action('b')], edges: [edge('t', 'a'), edge('a', 'b'), edge('b', 'a')] })).toBe(false);
  });

  it('accepts a Wait whose two outputs lead to the same step, and refuses one that forks', () => {
    const nodes = [trigger('t'), node('w', 'logic', 'wait'), action('a'), action('b')];
    expect(isListable({ nodes, edges: [edge('t', 'w'), edge('w', 'a', 'triggered'), edge('w', 'a', 'timeout')] })).toBe(true);
    expect(isListable({ nodes, edges: [edge('t', 'w'), edge('w', 'a', 'triggered'), edge('w', 'b', 'timeout')] })).toBe(false);
  });
});

describe('adding a step to the end of a list', () => {
  it('hangs the first step from every trigger', () => {
    const graph = { nodes: [trigger('t1'), trigger('t2')], edges: [] };
    const tree = buildStepTree(graph);
    const next = appendStep(graph, tree.steps, tree.triggers.map((t) => ({ id: t.id })), action('new'));
    expect(shape(buildStepTree(next).steps)).toEqual(['new']);
    expect(next.edges.map((e) => `${e.source}>${e.target}`).sort()).toEqual(['t1>new', 't2>new']);
    expect(isListable(next)).toBe(true);
  });

  it('adds after the last step', () => {
    const graph = { nodes: [trigger('t'), action('a')], edges: [edge('t', 'a')] };
    const tree = buildStepTree(graph);
    const next = appendStep(graph, tree.steps, [{ id: 't' }], action('new'));
    expect(shape(buildStepTree(next).steps)).toEqual(['a', 'new']);
  });

  it('adds to an empty path of an If without detaching what follows the If', () => {
    const graph = forked();
    const tree = buildStepTree(graph);
    const branch = tree.steps[0];
    const next = appendStep(graph, branch.no!, [{ id: 'if', handle: 'false' }], action('new'));
    // `notify` used to hang straight off the empty path. It now follows the
    // new step, and still follows the other path too.
    expect(shape(buildStepTree(next).steps)).toEqual([['if', ['on', 'wait', 'off'], ['new']], 'notify']);
    expect(next.edges.find((e) => e.source === 'if' && e.target === 'new')!.sourceHandle).toBe('false');
    expect(next.edges.some((e) => e.source === 'if' && e.target === 'notify')).toBe(false);
  });

  it('adds to the end of a path that already has steps', () => {
    const graph = forked();
    const branch = buildStepTree(graph).steps[0];
    const next = appendStep(graph, branch.yes!, [{ id: 'if', handle: 'true' }], action('new'));
    expect(shape(buildStepTree(next).steps)).toEqual([['if', ['on', 'wait', 'off', 'new'], []], 'notify']);
  });

  it('adds after an If from the end of both its paths', () => {
    const nodes = [trigger('t'), iff('if'), action('a'), action('b')];
    const edges = [edge('t', 'if'), edge('if', 'a', 'true'), edge('if', 'b', 'false')];
    const tree = buildStepTree({ nodes, edges });
    expect(tailsOf(tree.steps, [{ id: 't' }])).toEqual([{ id: 'a' }, { id: 'b' }]);
    const next = appendStep({ nodes, edges }, tree.steps, [{ id: 't' }], action('new'));
    expect(shape(buildStepTree(next).steps)).toEqual([['if', ['a'], ['b']], 'new']);
  });

  it('places the new step below what it follows and moves what comes after down', () => {
    const graph = forked();
    const before = graph.nodes.find((n) => n.id === 'notify')!.position.y;
    const next = appendStep(graph, buildStepTree(graph).steps[0].no!, [{ id: 'if', handle: 'false' }], action('new'));
    const added = next.nodes.find((n) => n.id === 'new')!;
    const ifNode = next.nodes.find((n) => n.id === 'if')!;
    expect(added.position.y).toBeGreaterThan(ifNode.position.y);
    expect(added.position.x).toBeGreaterThan(ifNode.position.x);
    expect(next.nodes.find((n) => n.id === 'notify')!.position.y).toBeGreaterThan(before);
  });
});

describe('triggers', () => {
  it('a second trigger leads where the first does', () => {
    const graph = { nodes: [trigger('t'), action('a')], edges: [edge('t', 'a')] };
    const next = addTrigger(graph, trigger('t2'));
    expect(next.edges.some((e) => e.source === 't2' && e.target === 'a')).toBe(true);
    expect(isListable(next)).toBe(true);
  });

  it('the first trigger picks up steps added before it', () => {
    const graph = { nodes: [action('a'), action('b')], edges: [edge('a', 'b')] };
    const next = addTrigger(graph, trigger('t'));
    expect(shape(buildStepTree(next).steps)).toEqual(['a', 'b']);
    expect(next.edges.some((e) => e.source === 't' && e.target === 'a')).toBe(true);
  });

  it('removing one leaves the steps and the other triggers', () => {
    const graph = { nodes: [trigger('t1'), trigger('t2'), action('a')], edges: [edge('t1', 'a'), edge('t2', 'a')] };
    const next = removeTrigger(graph, 't1');
    expect(buildStepTree(next).triggers.map((n) => n.id)).toEqual(['t2']);
    expect(shape(buildStepTree(next).steps)).toEqual(['a']);
  });
});

describe('removing a step', () => {
  it('closes the list up around it', () => {
    const graph = { nodes: [trigger('t'), action('a'), action('b'), action('c')], edges: [edge('t', 'a'), edge('a', 'b'), edge('b', 'c')] };
    const tree = buildStepTree(graph);
    const next = removeStep(graph, findItem(tree.steps, 'b')!);
    expect(shape(buildStepTree(next).steps)).toEqual(['a', 'c']);
    expect(buildStepTree(next).loose).toEqual([]);
  });

  it('takes an If and everything on its paths, keeping what followed', () => {
    const graph = forked();
    const next = removeStep(graph, buildStepTree(graph).steps[0]);
    expect(next.nodes.map((n) => n.id).sort()).toEqual(['notify', 't']);
    expect(shape(buildStepTree(next).steps)).toEqual(['notify']);
  });

  it('removes a step from inside a path, keeping the path joined to what follows', () => {
    const graph = forked();
    const tree = buildStepTree(graph);
    const next = removeStep(graph, findItem(tree.steps, 'off')!);
    expect(shape(buildStepTree(next).steps)).toEqual([['if', ['on', 'wait'], []], 'notify']);
  });

  it('emptying a path leaves the If leading to what follows', () => {
    const nodes = [trigger('t'), iff('if'), action('a'), action('end')];
    const edges = [edge('t', 'if'), edge('if', 'a', 'true'), edge('a', 'end'), edge('if', 'end', 'false')];
    const tree = buildStepTree({ nodes, edges });
    const next = removeStep({ nodes, edges }, findItem(tree.steps, 'a')!);
    expect(shape(buildStepTree(next).steps)).toEqual([['if', [], []], 'end']);
    expect(next.edges.find((e) => e.source === 'if' && e.sourceHandle === 'true')!.target).toBe('end');
  });
});

describe('adding a step on a connector', () => {
  it('goes between the two steps the connector joined', () => {
    const graph = { nodes: [trigger('t'), action('a'), action('b')], edges: [edge('t', 'a'), edge('a', 'b')] };
    const next = insertOnEdge(graph, 'a-b-output', action('new'));
    expect(shape(buildStepTree(next).steps)).toEqual(['a', 'new', 'b']);
    expect(next.edges.some((e) => e.source === 'a' && e.target === 'b')).toBe(false);
  });

  it('keeps the path of an If it was on', () => {
    const graph = forked();
    const next = insertOnEdge(graph, 'if-on-true', action('new'));
    expect(shape(buildStepTree(next).steps)).toEqual([['if', ['new', 'on', 'wait', 'off'], []], 'notify']);
    expect(next.edges.find((e) => e.source === 'if' && e.target === 'new')!.sourceHandle).toBe('true');
  });

  it('takes the place of the step below and moves the rest down', () => {
    const graph = { nodes: [trigger('t'), action('a'), action('b')], edges: [edge('t', 'a'), edge('a', 'b')] };
    const wasAt = graph.nodes.find((n) => n.id === 'b')!.position.y;
    const next = insertOnEdge(graph, 'a-b-output', action('new'));
    expect(next.nodes.find((n) => n.id === 'new')!.position.y).toBe(wasAt);
    expect(next.nodes.find((n) => n.id === 'b')!.position.y).toBeGreaterThan(wasAt);
  });
});
