/**
 * The Flow view: the outline drawn as a flow, laid out for you.
 *
 * Nothing here is saved and nothing is placed by hand. Triggers along the
 * top, then Only if, then the steps down the middle; a block's paths side by
 * side under it, coming back together at a small join before the next step.
 * Every connector knows where a step put on it would go in the outline, so
 * adding from the Flow view is the same edit as adding from the outline.
 *
 * Pure: an outline in, React Flow nodes and edges out.
 */

import type { Edge, Node } from '@xyflow/react';
import type { FlowNodeData } from '../constants';
import type { Outline, OutlinePath, OutlineStep, Place } from './model';

export const CARD_WIDTH = 240;
export const CARD_HEIGHT = 60;
/** Top of one card to the top of the next, with room on the connector for its "+". */
const ROW = 116;
const GAP = 36;
const JOIN = 44;
const ADD = 36;

export type StepFlowNode = Node<{ step: OutlineStep; data: FlowNodeData; section: 'triggers' | 'conditions' | 'steps' }, 'step'>;
export type AddFlowNode = Node<{ place: Place; label: string }, 'add'>;
export type JoinFlowNode = Node<Record<string, never>, 'join'>;
export type FlowViewNode = StepFlowNode | AddFlowNode | JoinFlowNode;

export interface FlowEdgeData extends Record<string, unknown> {
  /** Where a step added on this connector goes. Absent: nothing can be added here. */
  place?: Place;
  /** The path this connector starts: "If yes", "Otherwise", "Path 2". */
  label?: string;
}

export type FlowViewEdge = Edge<FlowEdgeData>;

export interface FlowLayout {
  nodes: FlowViewNode[];
  edges: FlowViewEdge[];
}

/** What to call a path on its connector. */
export type PathLabeller = (path: OutlinePath, index: number, block: OutlineStep) => string;

// ── Measuring ────────────────────────────────────────────────────────────────

function listWidth(steps: OutlineStep[]): number {
  return Math.max(CARD_WIDTH, ...steps.map(stepWidth));
}

function pathWidth(path: OutlinePath): number {
  return path.steps.length ? listWidth(path.steps) : CARD_WIDTH;
}

function stepWidth(step: OutlineStep): number {
  const paths = step.paths ?? [];
  if (!paths.length) return CARD_WIDTH;
  // A Wait's own path goes beside it, with the way on carrying straight down.
  const lanes = isWait(step) ? [CARD_WIDTH, ...paths.map(pathWidth)] : paths.map(pathWidth);
  return Math.max(CARD_WIDTH, lanes.reduce((sum, w) => sum + w, 0) + GAP * (lanes.length - 1));
}

function isWait(step: OutlineStep): boolean {
  return step.data.nodeType === 'wait' || step.data.nodeType === 'wait_for_template';
}

// ── Placing ──────────────────────────────────────────────────────────────────

interface Ends {
  /** Nodes whose outgoing connector leads to whatever comes next. */
  tails: string[];
  y: number;
}

export function layoutOutline(outline: Outline, labelPath: PathLabeller): FlowLayout {
  const nodes: FlowViewNode[] = [];
  const edges: FlowViewEdge[] = [];
  let edgeCount = 0;

  const connect = (source: string, target: string, data: FlowEdgeData = {}) => {
    edges.push({ id: `e${edgeCount++}-${source}-${target}`, source, target, type: 'flow', data });
  };

  const card = (step: OutlineStep, section: 'triggers' | 'conditions' | 'steps', cx: number, y: number) => {
    nodes.push({
      id: step.id, type: 'step', position: { x: cx - CARD_WIDTH / 2, y },
      data: { step, data: step.data, section },
      draggable: false, connectable: false,
    });
  };

  const addButton = (id: string, place: Place, label: string, cx: number, y: number) => {
    nodes.push({ id, type: 'add', position: { x: cx - ADD / 2, y }, data: { place, label }, draggable: false, connectable: false, selectable: false });
  };

  const join = (id: string, cx: number, y: number) => {
    nodes.push({ id, type: 'join', position: { x: cx - 6, y }, data: {}, draggable: false, connectable: false, selectable: false });
  };

  /**
   * Lay out a list of steps centred on `cx`, starting at `y`, coming from
   * `from`. `pathId` is the list's place in the outline (null: the top).
   */
  const placeList = (steps: OutlineStep[], pathId: string | null, cx: number, y: number, from: string[], firstLabel?: string): Ends => {
    let tails = from;
    let top = y;
    let label = firstLabel;
    steps.forEach((step, index) => {
      card(step, 'steps', cx, top);
      for (const t of tails) connect(t, step.id, { place: { pathId, index }, label });
      label = undefined;
      const ends = placeStep(step, cx, top);
      tails = ends.tails;
      top = ends.y;
    });
    return { tails, y: top };
  };

  /** A step already drawn at `y`; draws what it holds, returns where its way on starts. */
  const placeStep = (step: OutlineStep, cx: number, y: number): Ends => {
    const paths = step.paths ?? [];
    if (!step.paths) return { tails: [step.id], y: y + ROW };

    const wait = isWait(step);
    const lanes = wait ? [null, ...paths] : paths;
    if (!lanes.length || (wait && !paths.length)) return { tails: [step.id], y: y + ROW };

    const widths = lanes.map((p) => (p ? pathWidth(p) : CARD_WIDTH));
    const total = widths.reduce((s, w) => s + w, 0) + GAP * (lanes.length - 1);
    let left = cx - total / 2;
    const top = y + ROW;
    const tails: string[] = [];
    let bottom = top;

    lanes.forEach((path, i) => {
      const laneCx = left + widths[i] / 2;
      left += widths[i] + GAP;
      if (!path) {
        // A Wait's way on, when what it waited for happens: straight down.
        tails.push(step.id);
        return;
      }
      const label = labelPath(path, paths.indexOf(path), step);
      if (!path.steps.length) {
        const id = `add:${path.id}`;
        addButton(id, { pathId: path.id, index: 0 }, label, laneCx, top + (CARD_HEIGHT - ADD) / 2);
        connect(step.id, id, { label });
        tails.push(id);
        bottom = Math.max(bottom, top + ROW);
        return;
      }
      const ends = placeList(path.steps, path.id, laneCx, top, [step.id], label);
      tails.push(...ends.tails);
      bottom = Math.max(bottom, ends.y);
    });

    // Back together before the next step, so a step added there runs whichever way was taken.
    const joinId = `join:${step.id}`;
    join(joinId, cx, bottom - (ROW - JOIN) / 2);
    for (const t of tails) {
      const path = paths.find((p) => p.steps.length && p.steps[p.steps.length - 1].id === t);
      connect(t, joinId, path ? { place: { pathId: path.id } } : {});
    }
    return { tails: [joinId], y: bottom - (ROW - JOIN) / 2 + JOIN };
  };

  // When: side by side along the top.
  const width = listWidth(outline.steps);
  const cx = width / 2;
  const triggerWidths = outline.triggers.map(() => CARD_WIDTH);
  const rowWidth = triggerWidths.reduce((s, w) => s + w, 0) + GAP * Math.max(0, triggerWidths.length - 1);
  let tx = cx - rowWidth / 2 + CARD_WIDTH / 2;
  for (const trigger of outline.triggers) {
    card(trigger, 'triggers', tx, 0);
    tx += CARD_WIDTH + GAP;
  }
  let tails = outline.triggers.map((t) => t.id);
  let y = outline.triggers.length ? ROW : 0;

  // Only if: one under another.
  for (const condition of outline.conditions) {
    card(condition, 'conditions', cx, y);
    for (const t of tails) connect(t, condition.id);
    tails = [condition.id];
    y += ROW;
  }

  // Do, in order.
  const ends = placeList(outline.steps, null, cx, y, tails);
  addButton('add:end', { pathId: null }, 'Add step', cx, ends.y);
  // The button at the end is the way to add there; its connector needs no second one.
  for (const t of ends.tails) connect(t, 'add:end');

  return { nodes, edges };
}
