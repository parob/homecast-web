// Automation Editor - Constants
// The kinds of step the editor knows, by the editor's own names. They map to
// the engine's types in serialization/step-convert.ts.

import { newWebhookId } from '../../lib/automation-webhook';
import { isIfConfigComplete, type IfConditionConfig } from './serialization/if-condition';

// ============================================================
// Node Categories
// ============================================================

export type NodeCategory = 'trigger' | 'condition' | 'action' | 'logic' | 'annotation';

export interface NodeDefinition {
  type: string;
  label: string;
  icon: string; // lucide icon name
  category: NodeCategory;
  description: string;
}

// Category visual config
export const CATEGORY_STYLES: Record<NodeCategory, {
  iconBg: string;      // Icon circle background
  iconColor: string;   // Icon color
  text: string;
  miniMapColor: string;
}> = {
  trigger: {
    iconBg: 'bg-emerald-500',
    iconColor: 'text-white',
    text: 'text-emerald-700',
    miniMapColor: '#10b981',
  },
  condition: {
    iconBg: 'bg-amber-500',
    iconColor: 'text-white',
    text: 'text-amber-700',
    miniMapColor: '#f59e0b',
  },
  action: {
    iconBg: 'bg-blue-500',
    iconColor: 'text-white',
    text: 'text-blue-700',
    miniMapColor: '#3b82f6',
  },
  logic: {
    iconBg: 'bg-purple-500',
    iconColor: 'text-white',
    text: 'text-purple-700',
    miniMapColor: '#a855f7',
  },
  annotation: {
    iconBg: 'bg-amber-400',
    iconColor: 'text-white',
    text: 'text-amber-700',
    miniMapColor: '#f59e0b',
  },
};

// ============================================================
// Triggers (3 simplified types)
// ============================================================

export const TRIGGER_NODES: NodeDefinition[] = [
  {
    type: 'device_changed',
    label: 'Accessory Changes',
    icon: 'Zap',
    category: 'trigger',
    description: 'Power, brightness, temperature',
  },
  {
    type: 'schedule',
    label: 'Schedule',
    icon: 'Clock',
    category: 'trigger',
    description: 'At a specific time, repeating interval, or sunrise/sunset',
  },
  {
    type: 'webhook',
    label: 'Webhook',
    icon: 'Globe',
    category: 'trigger',
    description: 'When an HTTP request is received',
  },
  {
    type: 'error',
    label: 'Error',
    icon: 'AlertCircle',
    category: 'trigger',
    description: 'When another automation fails',
  },
  {
    type: 'device_offline',
    label: 'Accessory Offline',
    icon: 'WifiOff',
    category: 'trigger',
    description: 'Unresponsive, or back online',
  },
];

// ============================================================
// Actions (5 simplified types)
// ============================================================

export const ACTION_NODES: NodeDefinition[] = [
  {
    type: 'set_device',
    label: 'Set Accessory',
    icon: 'Lightbulb',
    category: 'action',
    description: 'Control an accessory: turn it on, set its brightness and so on',
  },
  {
    type: 'run_scene',
    label: 'Run Scene',
    icon: 'Play',
    category: 'action',
    description: 'Run one of your Apple Home scenes',
  },
  {
    type: 'delay',
    label: 'Delay',
    icon: 'Timer',
    category: 'action',
    description: 'Wait for a specified duration',
  },
  {
    type: 'notify',
    label: 'Notify',
    icon: 'Bell',
    category: 'action',
    description: 'Send a push notification',
  },
  {
    type: 'agent',
    label: 'Agent',
    icon: 'Agent',
    category: 'action',
    description: 'Ask Homecast Agent to check or do something, and use its answer',
  },
  {
    type: 'http_request',
    label: 'HTTP Request',
    icon: 'Send',
    category: 'action',
    description: 'Make an HTTP request to any URL',
  },
  {
    type: 'code',
    label: 'Code',
    icon: 'Code',
    category: 'action',
    description: 'Run custom JavaScript to transform data',
  },
  {
    type: 'virtual',
    label: 'Set Virtual Accessory',
    icon: 'Blocks',
    category: 'action',
    description: 'Change a mode, switch, counter or timer',
  },
];

// ============================================================
// Logic: deciding, waiting, and steps that hold their own steps
// ============================================================

export const LOGIC_NODES: NodeDefinition[] = [
  { type: 'if', label: 'If, otherwise', icon: 'GitBranch', category: 'logic', description: 'Two paths' },
  { type: 'choose', label: 'Choose one path', icon: 'ListTree', category: 'logic', description: 'The first of several that matches' },
  { type: 'parallel', label: 'At the same time', icon: 'Split', category: 'logic', description: 'Several paths at once' },
  { type: 'repeat', label: 'Repeat', icon: 'Repeat', category: 'logic', description: 'A number of times, while or until' },
  { type: 'wait', label: 'Wait until', icon: 'Hourglass', category: 'logic', description: 'Until something happens, with a limit on how long' },
  { type: 'stop', label: 'Stop here', icon: 'CircleStop', category: 'logic', description: 'End the automation' },
  { type: 'sub_workflow', label: 'Run another automation', icon: 'Workflow', category: 'logic', description: 'And carry on when it ends' },
  { type: 'variables', label: 'Remember a value', icon: 'Variable', category: 'logic', description: 'For later steps to use' },
  // Not offered when adding a step: what it did, the step after a block and
  // a value from an earlier step now do. Kept so automations that have one
  // still open, run and save.
  { type: 'merge', label: 'Merge', icon: 'GitMerge', category: 'logic', description: 'Combine data from several paths' },
  { type: 'wait_for_template', label: 'Wait until a formula is true', icon: 'Hourglass', category: 'logic', description: 'With a limit on how long' },
];

// ============================================================
// Conditions: what "Only if" and each path's condition can check
// ============================================================

export const CONDITION_NODES: NodeDefinition[] = [
  { type: 'state', label: 'An accessory is…', icon: 'Lightbulb', category: 'condition', description: 'On, open, locked, a number' },
  { type: 'time', label: 'A time of day', icon: 'Clock', category: 'condition', description: 'After, before, or between two times' },
  { type: 'sun', label: 'Daylight', icon: 'Sunset', category: 'condition', description: 'After sunset, before sunrise' },
  { type: 'template', label: 'A formula is true', icon: 'Code', category: 'condition', description: 'For anything else' },
  // Read back only: written by older editors, MCP or the Agent.
  { type: 'numeric_state', label: 'An accessory is…', icon: 'Lightbulb', category: 'condition', description: 'Above or below a number' },
  { type: 'trigger', label: 'Started by', icon: 'Zap', category: 'condition', description: 'Which trigger started it' },
  { type: 'condition_group', label: 'A group of conditions', icon: 'GitBranch', category: 'condition', description: 'Any of, all of, none of' },
];

// ============================================================
// Annotations (editor-only, not serialized)
// ============================================================

export const ANNOTATION_NODES: NodeDefinition[] = [
  {
    type: 'sticky_note',
    label: 'Sticky Note',
    icon: 'StickyNote',
    category: 'annotation',
    description: 'Note on the canvas',
  },
];

// ============================================================
// All nodes
// ============================================================

export const ALL_NODE_DEFINITIONS: NodeDefinition[] = [
  ...TRIGGER_NODES,
  ...ACTION_NODES,
  ...LOGIC_NODES,
  ...CONDITION_NODES,
  ...ANNOTATION_NODES,
];

export const NODE_DEFINITIONS_BY_CATEGORY: Partial<Record<NodeCategory, NodeDefinition[]>> = {
  trigger: TRIGGER_NODES,
  action: ACTION_NODES,
  logic: LOGIC_NODES,
  condition: CONDITION_NODES,
  annotation: ANNOTATION_NODES,
};

export const CATEGORY_LABELS: Record<NodeCategory, string> = {
  trigger: 'Triggers',
  condition: 'Conditions',
  action: 'Actions',
  logic: 'Logic',
  annotation: 'Annotations',
};

// Palette categories
export const PALETTE_CATEGORIES: NodeCategory[] = ['trigger', 'action', 'logic', 'annotation'];

// ============================================================
// Node dimensions — Node-RED rectangular style
// ============================================================

/**
 * The connection points a node draws, by id.
 *
 * One list, read by the node that renders the handles and by the code that
 * writes edges to them. They were two lists once: the node drew a handle called
 * `output` while the automatic layout wired its edges to one called `pass`,
 * which no node has. React Flow drops an edge whose handle it cannot find, so
 * every automation without a saved layout — anything made by an assistant or
 * over MCP — opened as a column of unconnected nodes.
 */
export interface NodeHandle { id: string; label?: string }

export function nodeInputHandles(nodeType: string): NodeHandle[] {
  if (nodeType === 'merge') return [{ id: 'input-a', label: 'A' }, { id: 'input-b', label: 'B' }];
  return [{ id: 'input' }];
}

export function nodeOutputHandles(nodeType: string): NodeHandle[] {
  if (nodeType === 'if') return [{ id: 'true', label: 'If yes' }, { id: 'false', label: 'Otherwise' }];
  if (nodeType === 'wait') return [{ id: 'triggered', label: 'It happened' }, { id: 'timeout', label: 'Time ran out' }];
  return [{ id: 'output' }];
}

export const NODE_WIDTH = 240;
/**
 * How far apart, top to top, the automatic layout puts one step and the next.
 *
 * A step is about 65px tall and about 85 when its title wraps, and the
 * connector between two of them carries a "+" for adding a step there. At 120
 * the gap left was barely taller than that button, which sat on the connector
 * and covered it, arrowhead and all. This leaves line showing above and below.
 */
export const STEP_SPACING = 160;
export const NODE_HEIGHT = 52; // Minimum height — expands with a second line

// ============================================================
// Flow node data shape (stored in React Flow node.data)
// ============================================================

// A `type`, not an `interface`: @xyflow/react's Node<T> requires
// T extends Record<string, unknown>, which interfaces never satisfy
// (no implicit index signature) while object type aliases do.
export type FlowNodeData = {
  category: NodeCategory;
  nodeType: string;
  label: string;
  icon: string;
  config: Record<string, unknown>;
  isConfigured: boolean;
  enabled: boolean;
  /** The person's own note on this step. */
  note?: string;
  // Display
  subtitle?: string;
  // Execution state
  executionState?: 'idle' | 'running' | 'completed' | 'failed' | 'skipped';
  executionTime?: number;
  executionError?: string;
};

export function createDefaultNodeData(def: NodeDefinition): FlowNodeData {
  // Default config for specific node types
  const defaultConfigs: Record<string, Record<string, unknown>> = {
    // The address's only credential: minted, unguessable.
    webhook: { webhookId: newWebhookId() },
  };

  const config = defaultConfigs[def.type] ?? {};
  return {
    category: def.category,
    nodeType: def.type,
    label: def.label,
    icon: def.icon,
    config,
    isConfigured: isNodeConfigured(def.type, def.category, config),
    enabled: true,
  };
}

// ============================================================
// Node output schemas (for data flow — what each node produces)
// Used by IF node data picker to show available upstream fields
// ============================================================

export interface NodeOutputField {
  field: string;
  type: 'string' | 'number' | 'boolean' | 'object' | 'unknown';
  label: string;
}

export const NODE_OUTPUT_SCHEMAS: Record<string, NodeOutputField[]> = {
  // Triggers
  device_changed: [
    { field: 'from_value', type: 'unknown', label: 'Previous Value' },
    { field: 'to_value', type: 'unknown', label: 'New Value' },
    { field: 'accessoryId', type: 'string', label: 'Accessory ID' },
    { field: 'serviceGroupId', type: 'string', label: 'Service Group ID' },
    { field: 'characteristicType', type: 'string', label: 'Characteristic' },
    { field: 'timestamp', type: 'number', label: 'Timestamp' },
  ],
  schedule: [
    { field: 'type', type: 'string', label: 'Trigger Type' },
    { field: 'timestamp', type: 'number', label: 'Timestamp' },
  ],
  webhook: [
    { field: 'webhookPayload', type: 'object', label: 'Request Body' },
    { field: 'timestamp', type: 'number', label: 'Timestamp' },
  ],
  error: [
    { field: 'eventData', type: 'object', label: 'Error Details' },
    { field: 'timestamp', type: 'number', label: 'Timestamp' },
  ],
  // Actions
  set_device: [
    { field: 'accessoryId', type: 'string', label: 'Accessory ID' },
    { field: 'characteristicType', type: 'string', label: 'Characteristic' },
    { field: 'value', type: 'unknown', label: 'Value Set' },
    { field: 'success', type: 'boolean', label: 'Success' },
  ],
  run_scene: [
    { field: 'sceneId', type: 'string', label: 'Scene ID' },
    { field: 'success', type: 'boolean', label: 'Success' },
  ],
  delay: [
    { field: 'durationMs', type: 'number', label: 'Duration (ms)' },
  ],
  notify: [
    { field: 'message', type: 'string', label: 'Message' },
    { field: 'title', type: 'string', label: 'Title' },
    { field: 'icon', type: 'string', label: 'Icon' },
    { field: 'iconRejected', type: 'string', label: 'Icon Rejected' },
    // `success` says the action ran; `delivered` says something reached a device.
    // They differ — a rate-limited notification is a successful action that was
    // delivered nowhere — and the engine has emitted both for a while without
    // declaring them here, so the data picker couldn't offer them.
    { field: 'success', type: 'boolean', label: 'Success' },
    { field: 'delivered', type: 'boolean', label: 'Delivered' },
    { field: 'channels', type: 'object', label: 'Channels' },
    { field: 'rateLimited', type: 'boolean', label: 'Rate Limited' },
    { field: 'reason', type: 'string', label: 'Reason' },
  ],
  // Exactly what the server sends back for an Agent step. `skipped` is why it
  // did nothing (out of allowance, rate limited, switched off, unavailable),
  // so an IF after it can tell "nothing to report" from "did not look".
  agent: [
    { field: 'text', type: 'string', label: 'Answer' },
    { field: 'ok', type: 'boolean', label: 'Answered' },
    { field: 'skipped', type: 'string', label: 'Skipped Because' },
    { field: 'changed', type: 'number', label: 'Accessories Changed' },
  ],
  http_request: [
    { field: 'status', type: 'number', label: 'HTTP Status' },
    { field: 'statusText', type: 'string', label: 'Status Text' },
    { field: 'body', type: 'object', label: 'Response Body' },
    { field: 'headers', type: 'object', label: 'Response Headers' },
    { field: 'ok', type: 'boolean', label: 'Success (2xx)' },
  ],
  code: [
    { field: 'result', type: 'unknown', label: 'Return Value' },
  ],
  virtual: [
    { field: 'accessoryId', type: 'string', label: 'Helper ID' },
    { field: 'operation', type: 'string', label: 'Operation' },
    // The value AFTER the operation, so a later node can branch on the result
    // rather than re-reading it and racing whatever changed it next.
    { field: 'state', type: 'unknown', label: 'New Value' },
    { field: 'success', type: 'boolean', label: 'Succeeded' },
  ],
  // Logic
  if: [
    { field: 'branch', type: 'string', label: 'Branch Taken' },
    { field: 'result', type: 'boolean', label: 'Condition Result' },
  ],
  wait: [
    { field: 'triggered', type: 'boolean', label: 'Was Triggered' },
    { field: 'triggerData', type: 'object', label: 'Trigger Data' },
  ],
  merge: [
    { field: 'merged', type: 'object', label: 'Merged Data' },
    { field: 'inputCount', type: 'number', label: 'Input Count' },
  ],
  sub_workflow: [
    { field: 'response', type: 'object', label: 'Sub-workflow Result' },
  ],
};

/** A value somebody chose. `0` and `false` are real ones, so presence is the test, not truthiness. */
function isSet(value: unknown): boolean {
  return value !== undefined && value !== null && value !== '';
}

/** "Changes to", "goes above" and the rest: has the part after the words been filled in? */
function isFilterComplete(config: Record<string, unknown>): boolean {
  switch (config.filterMode) {
    case 'value': return isSet(config.to);
    case 'above': return isSet(config.above);
    case 'below': return isSet(config.below);
    case 'range': return isSet(config.above) && isSet(config.below);
    default: return true;
  }
}

/**
 * Has this node been given everything it needs to run?
 *
 * Drives the dashed outline on the canvas and the save-time warning, and is
 * shared with deserialization so an automation saved incomplete still shows as
 * incomplete when it is reopened — rather than being marked configured on the
 * way back in and hiding the very problem that broke it.
 */
export function isNodeConfigured(nodeType: string, category: string, config: Record<string, unknown>): boolean {
  if (category === 'trigger') {
    switch (nodeType) {
      case 'device_changed': return !!((config.accessoryId || config.serviceGroupId) && config.characteristicType)
        && isFilterComplete(config);
      case 'schedule': {
        const mode = (config.scheduleMode as string) ?? 'time';
        if (mode === 'time') return !!config.at;
        if (mode === 'interval') return !!(config.hours || config.minutes);
        if (mode === 'sun') return true; // the form shows, and saves, sunset until told otherwise
        return false;
      }
      case 'webhook': return !!config.webhookId;
      case 'device_offline': return !!config.accessoryId;
      case 'event': return !!config.eventType;
      case 'template': return !!(config.expression as string | undefined)?.trim();
      case 'error':
      case 'system': return true;
    }
  }
  if (category === 'action') {
    switch (nodeType) {
      // The value counts. Without it this node saved as "configured", drew
      // solid on the canvas and raised no save warning, yet stored no value at
      // all and failed the moment it ran.
      case 'set_device': return !!((config.accessoryId || config.serviceGroupId) && config.characteristicType)
        && isSet(config.value);
      case 'virtual': return !!(config.accessoryId && config.operation)
        && (config.operation !== 'set' || isSet(config.value));
      case 'fire_event': return !!config.eventType;
      case 'run_scene': return !!config.sceneId;
      case 'delay': return !!((config.hours as number) || (config.minutes as number) || (config.seconds as number));
      case 'notify': return !!config.message;
      case 'agent': return !!(config.prompt as string | undefined)?.trim();
      case 'http_request': return !!config.url;
      case 'code': return !!config.code;
    }
  }
  if (category === 'condition') {
    switch (nodeType) {
      case 'state': return !!(config.accessoryId && config.characteristicType) && isSet(config.value);
      case 'numeric_state': return !!(config.accessoryId && config.characteristicType)
        && (isSet(config.above) || isSet(config.below));
      case 'time': return !!(config.after || config.before || (config.weekdays as number[] | undefined)?.length);
      case 'sun': return !!(config.after || config.before);
      case 'template': return !!config.expression;
      case 'trigger': return !!config.triggerId;
      case 'condition_group': return isIfConfigComplete(config as IfConditionConfig);
    }
  }
  if (category === 'logic') {
    if (nodeType === 'if') return isIfConfigComplete(config as IfConditionConfig);
    if (nodeType === 'sub_workflow') return !!config.automationId;
    // A wait that waits for nothing never ends before its time limit.
    if (nodeType === 'wait') {
      return !!config.waitTriggersCustom
        || (!!((config.accessoryId || config.serviceGroupId) && config.characteristicType) && isFilterComplete(config));
    }
    if (nodeType === 'wait_for_template') return !!(config.expression as string)?.trim();
    if (nodeType === 'repeat') {
      const mode = (config.mode as string) ?? 'count';
      if (mode === 'count') return !!(config.count as number);
      if (mode === 'for_each') return true;
      return isIfConfigComplete(config.repeatCondition as IfConditionConfig | undefined);
    }
    if (nodeType === 'variables') {
      const vars = config.variables;
      return !!vars && typeof vars === 'object' && Object.keys(vars as Record<string, unknown>).length > 0;
    }
    return true;
  }
  return false;
}
