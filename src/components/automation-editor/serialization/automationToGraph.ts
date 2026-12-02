// Automation Editor - Automation JSON to React Flow Graph
// Converts an Automation definition into nodes + edges for rendering
// Maps engine types → simplified editor types (device_changed, schedule, etc.)

import type { Node, Edge } from '@xyflow/react';
import type { FlowNodeData, NodeCategory } from '../constants';
import { resolveEntityName, characteristicLabel, characteristicValueLabel, type EntityNameSource } from '../entity-labels';
import type {
  Automation,
  Trigger,
  Condition,
  ConditionBlock,
  Action,
} from '@/automation/types/automation';
import { isConditionBlock } from '@/automation/types/automation';
import { flattenTriggerBranches } from '@/automation/trigger-branches';
import { conditionBlockToIfConfig, summarizeIfConfig } from './if-condition';
import { httpAuthToConfig, httpBodyToConfig } from './http-request';
import { TRIGGER_NODES, ACTION_NODES, LOGIC_NODES, ANNOTATION_NODES, ALL_NODE_DEFINITIONS, NODE_WIDTH, isNodeConfigured, nodeOutputHandles } from '../constants';

// Room for a two-line node and a connector with its arrowhead between each pair.
const VERTICAL_GAP = 120;
const HORIZONTAL_OFFSET = 300;
const BRANCH_OFFSET = NODE_WIDTH / 2 + 24;

// ============================================================
// Engine type → Simplified editor type mapping
// ============================================================

function simplifyTriggerType(engineType: string): { nodeType: string; extraConfig: Record<string, unknown> } {
  switch (engineType) {
    case 'state':
      return { nodeType: 'device_changed', extraConfig: {} };
    case 'numeric_state':
      return { nodeType: 'device_changed', extraConfig: {} };
    case 'time':
      return { nodeType: 'schedule', extraConfig: { scheduleMode: 'time' } };
    case 'time_pattern':
      return { nodeType: 'schedule', extraConfig: { scheduleMode: 'interval' } };
    case 'sun':
      return { nodeType: 'schedule', extraConfig: { scheduleMode: 'sun' } };
    case 'webhook':
      return { nodeType: 'webhook', extraConfig: {} };
    case 'device_availability':
      return { nodeType: 'device_offline', extraConfig: {} };
    default:
      // Unknown engine types pass through as-is
      return { nodeType: engineType, extraConfig: {} };
  }
}

function simplifyActionType(engineType: string): string {
  switch (engineType) {
    case 'set_characteristic': return 'set_device';
    case 'set_service_group': return 'set_device';
    case 'execute_scene': return 'run_scene';
    case 'fire_webhook': return 'http_request';
    case 'if_then_else': return 'if';
    case 'wait_for_trigger': return 'wait';
    case 'call_script': return 'sub_workflow';
    default: return engineType; // delay, notify, agent, code, merge pass through
  }
}

// ============================================================
// Main conversion
// ============================================================

export function automationToGraph(
  automation: Automation,
  names?: EntityNameSource,
): { nodes: Node<FlowNodeData>[]; edges: Edge[] } {
  const nodes: Node<FlowNodeData>[] = [];
  const autoEdges: Edge[] = [];
  let y = 50;

  // Add trigger nodes
  const triggerNodeIds: string[] = [];
  for (let i = 0; i < automation.triggers.length; i++) {
    const trigger = automation.triggers[i];
    const x = HORIZONTAL_OFFSET + i * 220;
    const node = triggerToNode(trigger, x, y, names);
    nodes.push(node);
    triggerNodeIds.push(node.id);
  }
  y += VERTICAL_GAP;

  // Add condition nodes
  let lastNodeIds = triggerNodeIds;
  if (automation.conditions.conditions.length > 0) {
    const conditionNodes = conditionBlockToNodes(automation.conditions, HORIZONTAL_OFFSET, y);
    nodes.push(...conditionNodes);

    for (const triggerId of lastNodeIds) {
      autoEdges.push(createEdge(triggerId, conditionNodes[0].id));
    }

    lastNodeIds = conditionNodes.map((n) => n.id);
    y += conditionNodes.length * VERTICAL_GAP;
  }

  // Add action nodes
  const { actions: topLevelActions, conditions: branchConditions } = flattenTriggerBranches(automation.actions);
  if (branchConditions.length > 0) {
    const extra = conditionBlockToNodes(
      { operator: 'and', conditions: branchConditions }, HORIZONTAL_OFFSET, y,
    );
    nodes.push(...extra);
    y += extra.length * VERTICAL_GAP;
  }
  let lastLinks: { id: string; handle?: string }[] = lastNodeIds.map((id) => ({ id }));
  for (const action of topLevelActions) {
    const node = actionToNode(action, HORIZONTAL_OFFSET, y, names);
    nodes.push(node);

    for (const prev of lastLinks) {
      autoEdges.push(createEdge(prev.id, node.id, prev.handle));
    }

    y += VERTICAL_GAP;

    if (action.type === 'if_then_else') {
      // IF branches nest their actions inside then/else — surface them as
      // nodes again, wired from the True/False handles. A root action after
      // the IF chains from both branch tails (it runs whichever branch was
      // taken; on re-save it lands in both branches, which runs identically).
      const branches = emitIfBranches(action, node.id, HORIZONTAL_OFFSET, y, nodes, autoEdges, names);
      y = branches.y;
      lastLinks = branches.tails;
    } else {
      lastLinks = [{ id: node.id }];
    }
  }

  // Restore sticky notes from saved UI state
  const stickyNotes = automation.uiState?.stickyNotes ?? [];
  for (const note of stickyNotes) {
    nodes.push(stickyNoteToNode(note));
  }

  // Override positions from saved UI state (if any)
  const savedPositions = automation.uiState?.nodePositions;
  if (savedPositions) {
    for (const n of nodes) {
      const pos = savedPositions[n.id];
      if (pos) n.position = { x: pos.x, y: pos.y };
    }
  }

  // Prefer saved edges over auto-generated ones
  const savedEdges = automation.uiState?.edges;
  const edges: Edge[] = savedEdges && savedEdges.length > 0
    ? savedEdges.map((e) => createEdge(e.source, e.target, e.sourceHandle ?? undefined, e.id))
    : autoEdges;

  return { nodes, edges: edges.map((edge) => attachToRealHandle(edge, nodes)) };
}

/**
 * Point an edge at a handle its source node actually draws.
 *
 * Saved edges go through here as well as generated ones: an automation that
 * was opened and saved while the generated edges named a handle no node has
 * carries that name in its stored layout, and would stay unconnected for good.
 */
function attachToRealHandle(edge: Edge, nodes: Node<FlowNodeData>[]): Edge {
  const source = nodes.find((n) => n.id === edge.source);
  if (!source) return edge;
  const handles = nodeOutputHandles(source.data.nodeType).map((h) => h.id);
  if (edge.sourceHandle && handles.includes(edge.sourceHandle)) return edge;
  return { ...edge, sourceHandle: handles[0] };
}

function stickyNoteToNode(note: {
  id: string;
  position: { x: number; y: number };
  text: string;
  width?: number;
  height?: number;
}): Node<FlowNodeData> {
  const def = ANNOTATION_NODES.find((d) => d.type === 'sticky_note');
  return {
    id: note.id,
    type: 'stickyNote',
    position: note.position,
    width: note.width,
    height: note.height,
    data: {
      category: 'annotation',
      nodeType: 'sticky_note',
      label: def?.label ?? 'Sticky Note',
      icon: def?.icon ?? 'StickyNote',
      config: { text: note.text },
      isConfigured: true,
      enabled: true,
    },
  };
}

// ============================================================
// Trigger → Node (engine → simplified)
// ============================================================

function triggerToNode(trigger: Trigger, x: number, y: number, names?: EntityNameSource): Node<FlowNodeData> {
  const { nodeType, extraConfig } = simplifyTriggerType(trigger.type);
  const def = TRIGGER_NODES.find((d) => d.type === nodeType) ?? ALL_NODE_DEFINITIONS.find((d) => d.type === nodeType);
  const config = { ...extractTriggerConfig(trigger), ...extraConfig };
  const summary = buildTriggerSummary(trigger, nodeType, names);

  return {
    id: trigger.id,
    type: 'automationNode',
    position: { x, y },
    data: {
      category: 'trigger',
      nodeType,
      label: def?.label ?? nodeType,
      icon: def?.icon ?? 'Zap',
      config: { ...config, summary },
      subtitle: summary || undefined,
      isConfigured: isNodeConfigured(nodeType, 'trigger', config),
      enabled: trigger.enabled !== false,
    },
  };
}

/** Spread a trigger's "for" duration back into flat config fields for the form. */
function forConfig(duration?: { hours?: number; minutes?: number; seconds?: number }) {
  if (!duration) return {};
  return {
    forHours: duration.hours,
    forMinutes: duration.minutes,
    forSeconds: duration.seconds,
  };
}

function extractTriggerConfig(trigger: Trigger): Record<string, unknown> {
  switch (trigger.type) {
    case 'state': return {
      accessoryId: trigger.accessoryId,
      serviceGroupId: trigger.serviceGroupId,
      sourceMode: trigger.serviceGroupId ? 'group' : 'device',
      characteristicType: trigger.characteristicType,
      to: trigger.to,
      from: trigger.from,
      // Derive filterMode from saved trigger data
      filterMode: trigger.to != null ? 'value' : 'any',
      ...forConfig(trigger.for),
    };
    case 'numeric_state': return {
      accessoryId: trigger.accessoryId,
      serviceGroupId: trigger.serviceGroupId,
      sourceMode: trigger.serviceGroupId ? 'group' : 'device',
      characteristicType: trigger.characteristicType,
      above: trigger.above,
      below: trigger.below,
      // Derive filterMode from saved trigger data
      filterMode: (trigger.above != null && trigger.below != null) ? 'range' : trigger.above != null ? 'above' : trigger.below != null ? 'below' : 'any',
      ...forConfig(trigger.for),
    };
    case 'device_availability': return {
      accessoryId: trigger.accessoryId,
      availability: trigger.to,
      ...forConfig(trigger.for),
    };
    case 'time': return { at: trigger.at, weekdays: trigger.weekdays };
    case 'time_pattern': return { hours: trigger.hours, minutes: trigger.minutes, seconds: trigger.seconds };
    case 'sun': return { event: trigger.event, offsetMinutes: trigger.offset?.minutes };
    case 'webhook': return { webhookId: trigger.webhookId };
    case 'event': return { eventType: trigger.eventType };
    case 'system': return { event: trigger.event };
    case 'template': return { expression: trigger.expression };
    default: return {};
  }
}

function buildTriggerSummary(trigger: Trigger, _nodeType: string, names?: EntityNameSource): string {
  switch (trigger.type) {
    case 'state': {
      const entity = resolveEntityName(names, {
        accessoryId: trigger.accessoryId,
        serviceGroupId: trigger.serviceGroupId,
      });
      const char = characteristicLabel(trigger.characteristicType);
      // Include the target value, and read it the way a person would ("On",
      // not 1). The edit-time summary already showed a value; omitting it here
      // meant the same node relabelled itself the moment you opened it.
      const to = characteristicValueLabel(trigger.characteristicType, trigger.to);
      const head = char ? `${entity} / ${char}` : entity;
      return to ? `${head} → ${to}` : head;
    }
    case 'numeric_state': {
      const parts: string[] = [resolveEntityName(names, {
        accessoryId: trigger.accessoryId,
        serviceGroupId: trigger.serviceGroupId,
      })];
      const char = characteristicLabel(trigger.characteristicType);
      if (char) parts.push(`/ ${char}`);
      if (trigger.above !== undefined) parts.push(`>${trigger.above}`);
      if (trigger.below !== undefined) parts.push(`<${trigger.below}`);
      return parts.join(' ');
    }
    case 'time': return `At ${trigger.at}`;
    case 'time_pattern': {
      const parts: string[] = [];
      if (trigger.hours) parts.push(`${trigger.hours}h`);
      if (trigger.minutes) parts.push(`${trigger.minutes}m`);
      return `Every ${parts.join(' ')}`;
    }
    case 'sun': return `At ${trigger.event}`;
    case 'template': return trigger.expression.slice(0, 30);
    default: return trigger.type;
  }
}

// ============================================================
// ConditionBlock → Nodes (conditions use engine types directly)
// ============================================================

function conditionBlockToNodes(block: ConditionBlock, x: number, startY: number): Node<FlowNodeData>[] {
  const nodes: Node<FlowNodeData>[] = [];
  let y = startY;

  for (const item of block.conditions) {
    if (isConditionBlock(item)) {
      nodes.push(...conditionBlockToNodes(item, x + 20, y));
      y += VERTICAL_GAP;
    } else {
      const def = ALL_NODE_DEFINITIONS.find((d) => d.type === item.type);
      const config = extractConditionConfig(item);
      nodes.push({
        id: item.id,
        type: 'automationNode',
        position: { x, y },
        data: {
          category: 'condition' as NodeCategory,
          nodeType: item.type,
          label: def?.label ?? item.type,
          icon: def?.icon ?? 'GitBranch',
          config: { ...config, summary: buildConditionSummary(item) },
          subtitle: buildConditionSummary(item) || undefined,
          isConfigured: true,
          enabled: item.enabled !== false,
        },
      });
      y += VERTICAL_GAP;
    }
  }

  return nodes;
}

function extractConditionConfig(condition: Condition): Record<string, unknown> {
  switch (condition.type) {
    case 'state': return { accessoryId: condition.accessoryId, characteristicType: condition.characteristicType, value: condition.value };
    case 'numeric_state': return { accessoryId: condition.accessoryId, characteristicType: condition.characteristicType, above: condition.above, below: condition.below };
    case 'time': return { after: condition.after, before: condition.before, weekdays: condition.weekdays };
    case 'template': return { expression: condition.expression };
    default: return {};
  }
}

function buildConditionSummary(condition: Condition): string {
  switch (condition.type) {
    case 'state': return `${condition.accessoryId.slice(0, 12)}… == ${condition.value}`;
    case 'time': return `${condition.after ?? ''} - ${condition.before ?? ''}`;
    case 'template': return condition.expression.slice(0, 30);
    default: return condition.type;
  }
}

// ============================================================
// Action → Node (engine → simplified)
// ============================================================

/**
 * Emit the nested then/else actions of an IF as canvas nodes, wired from the
 * IF's True/False handles. Saved layouts override the generated positions;
 * the generated edges matter for automations written outside the editor
 * (MCP, hand-edited JSON), which have no uiState.
 *
 * Returns the tails a subsequent sibling action should chain from: the last
 * node of each branch, or the IF's own handle where a branch is empty.
 */
function emitIfBranches(
  action: Extract<Action, { type: 'if_then_else' }>,
  ifNodeId: string,
  x: number,
  y: number,
  nodes: Node<FlowNodeData>[],
  autoEdges: Edge[],
  names?: EntityNameSource,
): { y: number; tails: { id: string; handle?: string }[] } {
  let maxY = y;
  const tails: { id: string; handle?: string }[] = [];

  const emitBranch = (branchActions: Action[], handle: 'true' | 'false', branchX: number) => {
    let branchY = y;
    // A child chains from every tail of what preceded it (a nested IF has
    // one tail per branch), so "after the IF" wiring survives nesting.
    let prevs: { id: string; handle?: string }[] = [{ id: ifNodeId, handle }];
    for (const child of branchActions) {
      const childNode = actionToNode(child, branchX, branchY, names);
      nodes.push(childNode);
      for (const prev of prevs) {
        autoEdges.push(createEdge(prev.id, childNode.id, prev.handle));
      }
      branchY += VERTICAL_GAP;

      if (child.type === 'if_then_else') {
        const nested = emitIfBranches(child, childNode.id, branchX, branchY, nodes, autoEdges, names);
        branchY = nested.y;
        prevs = nested.tails;
      } else {
        prevs = [{ id: childNode.id }];
      }
    }
    tails.push(...prevs);
    if (branchY > maxY) maxY = branchY;
  };

  // Half a node each way, plus a gap: the two paths sit side by side.
  emitBranch(action.then ?? [], 'true', x - BRANCH_OFFSET);
  emitBranch(action.else ?? [], 'false', x + BRANCH_OFFSET);

  return { y: maxY, tails };
}

function actionToNode(action: Action, x: number, y: number, names?: EntityNameSource): Node<FlowNodeData> {
  const nodeType = simplifyActionType(action.type);
  const isLogic = ['if', 'wait', 'if_then_else', 'choose', 'repeat', 'parallel', 'stop', 'wait_for_trigger'].includes(action.type);
  const category: NodeCategory = isLogic ? 'logic' : 'action';
  const defs = isLogic ? LOGIC_NODES : ACTION_NODES;
  const def = defs.find((d) => d.type === nodeType) ?? ALL_NODE_DEFINITIONS.find((d) => d.type === nodeType);
  const config = extractActionConfig(action);

  return {
    id: action.id,
    type: 'automationNode',
    position: { x, y },
    data: {
      category,
      nodeType,
      label: def?.label ?? nodeType,
      icon: def?.icon ?? 'Lightbulb',
      config: { ...config, summary: buildActionSummary(action) },
      subtitle: buildActionSummary(action, names) || undefined,
      // Recomputed, not assumed. Marking everything configured on the way back
      // in hid incomplete actions — a Set Device saved with no value reopened
      // looking fine and kept failing.
      isConfigured: isNodeConfigured(nodeType, category, config),
      enabled: action.enabled !== false,
    },
  };
}

function extractActionConfig(action: Action): Record<string, unknown> {
  switch (action.type) {
    case 'set_characteristic': return { accessoryId: action.accessoryId, characteristicType: action.characteristicType, value: action.value };
    case 'set_service_group': return { serviceGroupId: action.groupId, characteristicType: action.characteristicType, value: action.value };
    case 'execute_scene': return { sceneId: action.sceneId };
    case 'delay': return { hours: action.duration.hours, minutes: action.duration.minutes, seconds: action.duration.seconds };
    case 'notify': return { message: action.message, title: action.title, icon: action.icon, iconColor: action.iconColor };
    case 'agent': return { prompt: action.prompt, access: action.access === 'control' ? 'control' : 'read' };
    case 'fire_event': return { eventType: action.eventType };
    case 'fire_webhook': return {
      url: action.url,
      method: action.method,
      headers: action.headers,
      body: httpBodyToConfig(action.body),
      ...httpAuthToConfig(action.auth),
    };
    case 'stop': return { reason: action.reason };
    case 'repeat': return { mode: action.mode, count: action.count };
    case 'wait_for_trigger': return { timeoutSeconds: action.timeout?.seconds, continueOnTimeout: action.continueOnTimeout };
    case 'if_then_else': return { ...conditionBlockToIfConfig(action.condition) };
    case 'code': return { code: action.code, timeout: action.timeout };
    case 'merge': return { mergeMode: action.mode, combineKey: action.combineKey };
    case 'call_script': return { automationId: action.scriptId };
    case 'virtual': return {
      accessoryId: action.accessoryId,
      operation: action.operation,
      value: action.value,
      duration: action.duration,
      step: action.step,
    };
    case 'variables': return { variables: action.variables };
    default: return {};
  }
}

function buildActionSummary(action: Action, names?: EntityNameSource): string {
  switch (action.type) {
    case 'set_characteristic':
      return `Set ${resolveEntityName(names, { accessoryId: action.accessoryId })} to ${characteristicValueLabel(action.characteristicType, action.value)}`;
    case 'set_service_group':
      return `Set ${resolveEntityName(names, { serviceGroupId: action.groupId })} to ${characteristicValueLabel(action.characteristicType, action.value)}`;
    case 'execute_scene': return `Run scene`;
    case 'delay': {
      const parts: string[] = [];
      if (action.duration.hours) parts.push(`${action.duration.hours}h`);
      if (action.duration.minutes) parts.push(`${action.duration.minutes}m`);
      if (action.duration.seconds) parts.push(`${action.duration.seconds}s`);
      return `Wait ${parts.join(' ')}`;
    }
    case 'notify': return action.message.slice(0, 30);
    case 'agent': return (action.prompt ?? '').slice(0, 30);
    case 'stop': return action.reason ?? 'Stop';
    case 'repeat': return action.mode === 'count' ? `Repeat ${action.count}x` : `Repeat ${action.mode}`;
    case 'fire_webhook': return `${action.method ?? 'POST'} ${action.url.slice(0, 25)}`;
    case 'wait_for_trigger': return `Timeout: ${action.timeout?.seconds ?? 30}s`;
    case 'code': return `${action.code.split('\n').length} lines`;
    case 'merge': return `${action.mode} (${action.inputIds.length} inputs)`;
    case 'call_script': return `Script ${action.scriptId.slice(0, 8)}`;
    case 'virtual': return `${action.operation.replace(/_/g, ' ')} ${action.accessoryId}`;
    case 'variables': return Object.keys(action.variables).join(', ');
    case 'choose': return `${action.choices.length} branches`;
    case 'parallel': return `${action.branches.length} branches`;
    case 'if_then_else': return summarizeIfConfig(conditionBlockToIfConfig(action.condition), names);
    default: return action.type;
  }
}

// ============================================================
// Edge factory
// ============================================================

function createEdge(source: string, target: string, sourceHandle?: string, id?: string): Edge {
  return {
    id: id ?? `${source}-${target}${sourceHandle ? `-${sourceHandle}` : ''}`,
    source,
    target,
    sourceHandle: sourceHandle ?? undefined,
    type: 'controlFlow',
  };
}
