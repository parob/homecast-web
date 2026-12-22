/**
 * One step of an automation, both ways: the engine's trigger, condition or
 * action, and the editor's form for it (`FlowNodeData`).
 *
 * The outline (outline/convert.ts) owns the shape — what follows what, which
 * path a step is on. This owns a single step's own settings.
 *
 * Nothing a step carries is lost on the way through. The form only edits some
 * of a step's fields, and an automation can hold more than the form shows:
 * one written over MCP, by the Agent, or by an older editor. So a step is
 * rebuilt from the one it was loaded from — `raw` — with only the fields the
 * form owns replaced (`MODELED`). A field the form clears is cleared; a field
 * it never knew about stays exactly as it was.
 */

import type {
  Action,
  Condition,
  ConditionBlock,
  Duration,
  Trigger,
} from '@/automation/types/automation';
import { isConditionBlock } from '@/automation/types/automation';
import type { FlowNodeData, NodeCategory } from '../constants';
import { ALL_NODE_DEFINITIONS, ACTION_NODES, LOGIC_NODES, TRIGGER_NODES, isNodeConfigured } from '../constants';
import { isNotificationIconColor, isValidNotificationIcon } from '../notificationIcons';
import { httpAuthToConfig, httpBodyToConfig, httpConfigToAuth, methodTakesBody } from './http-request';
import { conditionBlockToIfConfig, ifConfigToConditionBlock, type IfConditionConfig } from './if-condition';

// ── Field ownership ──────────────────────────────────────────────────────────

/** Per engine type: the fields the editor's form writes. Everything else on a step is carried through. */
const MODELED: Record<string, readonly string[]> = {
  // Triggers
  'trigger:state': ['accessoryId', 'serviceGroupId', 'characteristicType', 'to', 'from', 'for'],
  'trigger:numeric_state': ['accessoryId', 'serviceGroupId', 'characteristicType', 'above', 'below', 'for'],
  'trigger:device_availability': ['accessoryId', 'to', 'for'],
  'trigger:time': ['at', 'weekdays'],
  'trigger:time_pattern': ['hours', 'minutes', 'seconds'],
  'trigger:sun': ['event', 'offset'],
  'trigger:webhook': ['webhookId'],
  'trigger:event': ['eventType'],
  'trigger:system': ['event'],
  'trigger:template': ['expression'],
  // Conditions
  'condition:state': ['accessoryId', 'characteristicType', 'value'],
  'condition:numeric_state': ['accessoryId', 'characteristicType', 'above', 'below'],
  'condition:time': ['after', 'before', 'weekdays'],
  'condition:sun': ['after', 'before', 'afterOffset', 'beforeOffset'],
  'condition:template': ['expression'],
  'condition:trigger': ['triggerId'],
  // Actions
  'action:set_characteristic': ['accessoryId', 'characteristicType', 'value'],
  'action:set_service_group': ['groupId', 'characteristicType', 'value'],
  'action:execute_scene': ['sceneId'],
  'action:delay': ['duration'],
  'action:notify': ['message', 'title', 'icon', 'iconColor'],
  'action:agent': ['prompt', 'access'],
  'action:fire_webhook': ['url', 'method', 'headers', 'body', 'auth'],
  'action:if_then_else': ['condition', 'then', 'else'],
  'action:wait_for_trigger': ['triggers', 'timeout', 'continueOnTimeout', 'onTimeout'],
  'action:wait_for_template': ['expression', 'timeout', 'continueOnTimeout', 'onTimeout'],
  'action:fire_event': ['eventType'],
  'action:variables': ['variables'],
  'action:stop': ['reason'],
  'action:repeat': ['mode', 'count', 'whileCondition', 'untilCondition', 'forEachItems', 'sequence'],
  'action:parallel': ['branches'],
  'action:code': ['code', 'timeout'],
  'action:virtual': ['accessoryId', 'operation', 'value', 'duration', 'step'],
  'action:choose': ['choices', 'default'],
  'action:call_script': ['scriptId'],
  'action:merge': ['mode', 'combineKey', 'inputIds'],
};

/** Fields every step has, which the outline sets itself. */
const COMMON = ['id', 'type', 'enabled', 'note', 'onError', 'maxRetries', 'retryDelayMs'];

/**
 * `fresh` over `raw`: the form's fields replaced (cleared ones removed), every
 * other field kept. A step whose type changed in the form keeps only what any
 * step of any type has.
 */
function overRaw<T extends { type: string }>(kind: 'trigger' | 'condition' | 'action', raw: T | undefined, fresh: T): T {
  if (!raw) return dropUndefined(fresh);
  const owned = new Set([...COMMON, ...(MODELED[`${kind}:${fresh.type}`] ?? [])]);
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (owned.has(key)) continue;
    // A field of another type has no meaning once the type changed.
    if (raw.type !== fresh.type && !['alias'].includes(key)) continue;
    kept[key] = value;
  }
  return dropUndefined({ ...kept, ...fresh } as T);
}

/**
 * The saved value, if the form still shows what it would have shown for it.
 * A condition rebuilt from the form gets new ids, an offset in seconds comes
 * back in minutes, an object body comes back as text: all the same to the
 * engine, but an automation opened and saved untouched should not change.
 */
function unchanged<T>(saved: T | undefined, formOf: (value: T | undefined) => unknown, form: unknown, rebuilt: T): T {
  if (saved === undefined) return rebuilt;
  return JSON.stringify(formOf(saved) ?? null) === JSON.stringify(form ?? null) ? saved : rebuilt;
}

/** The If form's own fields, for comparing a condition with what was loaded. */
export function ifFormOf(config: Record<string, unknown>): IfConditionConfig {
  const { conditionMode, conditionLogic, conditions, expression, conditionJson } = config as IfConditionConfig;
  return dropUndefined({ conditionMode, conditionLogic, conditions, expression, conditionJson });
}

/** A condition block from the If form, or the saved one when the form still says the same. */
export function conditionFromForm(saved: ConditionBlock | undefined, form: IfConditionConfig, idBase: string): ConditionBlock {
  return unchanged(saved, (b) => ifFormOf(conditionBlockToIfConfig(b) as Record<string, unknown>), ifFormOf(form as Record<string, unknown>), ifConfigToConditionBlock(form, idBase));
}

function dropUndefined<T>(value: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) if (v !== undefined) out[key] = v;
  return out as T;
}

// ── Small helpers ────────────────────────────────────────────────────────────

function num(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

/** A Duration as whole seconds, for forms that ask for one number. */
export function durationSeconds(d: Duration | undefined): number | undefined {
  if (!d) return undefined;
  const total = (d.hours ?? 0) * 3600 + (d.minutes ?? 0) * 60 + (d.seconds ?? 0);
  return Number.isFinite(total) ? total : undefined;
}

/** A Duration as minutes, signed: "30 minutes before sunset" is -30. */
function durationMinutes(d: Duration | undefined): number | undefined {
  const s = durationSeconds(d);
  return s === undefined ? undefined : s / 60;
}

function forFields(duration?: Duration) {
  if (!duration) return {};
  return { forHours: duration.hours, forMinutes: duration.minutes, forSeconds: duration.seconds };
}

function forDuration(config: Record<string, unknown>): Duration | undefined {
  const hours = num(config.forHours) ?? 0;
  const minutes = num(config.forMinutes) ?? 0;
  const seconds = num(config.forSeconds) ?? 0;
  if (!hours && !minutes && !seconds) return undefined;
  return { ...(hours ? { hours } : {}), ...(minutes ? { minutes } : {}), ...(seconds ? { seconds } : {}) };
}

function minutesOffset(value: unknown): Duration | undefined {
  const minutes = num(value);
  return minutes ? { minutes } : undefined;
}

/** What every step's form carries besides its own settings. */
function commonConfig(step: { onError?: string; maxRetries?: number; retryDelayMs?: number; alias?: string }) {
  return dropUndefined({
    onError: step.onError,
    maxRetries: step.maxRetries,
    retryDelayMs: step.retryDelayMs,
  });
}

function commonFields(data: FlowNodeData) {
  const config = data.config ?? {};
  return {
    enabled: data.enabled === false ? false : undefined,
    note: data.note?.trim() ? data.note : undefined,
    onError: config.onError && config.onError !== 'stop' ? config.onError as 'continue' | 'retry' : undefined,
    maxRetries: config.onError === 'retry' ? num(config.maxRetries) : undefined,
    retryDelayMs: config.onError === 'retry' ? num(config.retryDelayMs) : undefined,
  };
}

function definition(nodeType: string, category: NodeCategory) {
  const pool = category === 'trigger' ? TRIGGER_NODES : category === 'action' ? ACTION_NODES : category === 'logic' ? LOGIC_NODES : [];
  return pool.find((d) => d.type === nodeType) ?? ALL_NODE_DEFINITIONS.find((d) => d.type === nodeType);
}

function makeData(category: NodeCategory, nodeType: string, config: Record<string, unknown>, step: { enabled?: boolean; note?: string }): FlowNodeData {
  const def = definition(nodeType, category);
  return {
    category,
    nodeType,
    label: def?.label ?? nodeType,
    icon: def?.icon ?? 'Zap',
    config,
    isConfigured: isNodeConfigured(nodeType, category, config),
    enabled: step.enabled !== false,
    ...(step.note ? { note: step.note } : {}),
  };
}

// ── Triggers ─────────────────────────────────────────────────────────────────

/** The form fields for a trigger. Also what a Wait step uses for what it waits for. */
export function triggerConfig(trigger: Trigger): { nodeType: string; config: Record<string, unknown> } {
  switch (trigger.type) {
    case 'state': return {
      nodeType: 'device_changed',
      config: {
        accessoryId: trigger.accessoryId,
        serviceGroupId: trigger.serviceGroupId,
        sourceMode: trigger.serviceGroupId ? 'group' : 'device',
        characteristicType: trigger.characteristicType,
        to: trigger.to,
        from: trigger.from,
        // `null` is "changes to" saved before a value was chosen; see triggerFromConfig.
        filterMode: trigger.to !== undefined ? 'value' : 'any',
        ...forFields(trigger.for),
      },
    };
    case 'numeric_state': return {
      nodeType: 'device_changed',
      config: {
        accessoryId: trigger.accessoryId,
        serviceGroupId: trigger.serviceGroupId,
        sourceMode: trigger.serviceGroupId ? 'group' : 'device',
        characteristicType: trigger.characteristicType,
        above: trigger.above,
        below: trigger.below,
        filterMode: trigger.above != null && trigger.below != null ? 'range' : trigger.above != null ? 'above' : trigger.below != null ? 'below'
          // No number yet. "Any change" would save it back as a trigger that fires on everything.
          : 'above',
        ...forFields(trigger.for),
      },
    };
    case 'device_availability': return {
      nodeType: 'device_offline',
      config: { accessoryId: trigger.accessoryId, availability: trigger.to, ...forFields(trigger.for) },
    };
    case 'time': return { nodeType: 'schedule', config: { scheduleMode: 'time', at: trigger.at, weekdays: trigger.weekdays } };
    case 'time_pattern': return { nodeType: 'schedule', config: { scheduleMode: 'interval', hours: trigger.hours, minutes: trigger.minutes, seconds: trigger.seconds } };
    // Signed and in minutes, whatever unit it was written in: "30 minutes
    // before sunset" came in as { minutes: -30 } or { seconds: -1800 }.
    case 'sun': return { nodeType: 'schedule', config: { scheduleMode: 'sun', event: trigger.event, offsetMinutes: durationMinutes(trigger.offset) } };
    case 'webhook': return { nodeType: 'webhook', config: { webhookId: trigger.webhookId } };
    case 'event':
      return trigger.eventType === 'automation.error'
        ? { nodeType: 'error', config: {} }
        : { nodeType: 'event', config: { eventType: trigger.eventType } };
    case 'system': return { nodeType: 'system', config: { event: trigger.event } };
    case 'template': return { nodeType: 'template', config: { expression: trigger.expression } };
    default: return { nodeType: (trigger as Trigger).type, config: {} };
  }
}

export function triggerToData(trigger: Trigger): FlowNodeData {
  const { nodeType, config } = triggerConfig(trigger);
  return makeData('trigger', nodeType, config, trigger);
}

/** Build a trigger from form fields. `nodeType` is the editor's kind (device_changed, schedule…). */
export function triggerFromConfig(id: string, nodeType: string, config: Record<string, unknown>): Trigger {
  switch (nodeType) {
    case 'device_changed': {
      const isGroup = !!config.serviceGroupId;
      const target = isGroup
        ? { serviceGroupId: config.serviceGroupId as string }
        : { accessoryId: (config.accessoryId as string) ?? '' };
      const hold = forDuration(config);
      const mode = config.filterMode as string | undefined;
      const numeric = mode === 'above' || mode === 'below' || mode === 'range'
        || (mode === undefined && (num(config.above) !== undefined || num(config.below) !== undefined));
      if (numeric) {
        return {
          type: 'numeric_state', id, ...target,
          characteristicType: (config.characteristicType as string) ?? '',
          above: mode === 'below' ? undefined : num(config.above),
          below: mode === 'above' ? undefined : num(config.below),
          for: hold,
        };
      }
      return {
        type: 'state', id, ...target,
        characteristicType: (config.characteristicType as string) ?? '',
        // "Changes to", with nothing chosen, is kept as null, which no reading
        // matches. Left out, it would mean any change at all.
        to: mode === 'value' ? (config.to ?? null) : mode === 'any' ? undefined : (config.to ?? undefined),
        from: config.from ?? undefined,
        for: hold,
      };
    }
    case 'device_offline':
      return {
        type: 'device_availability', id,
        accessoryId: (config.accessoryId as string) ?? '',
        to: (config.availability as 'unavailable' | 'available') ?? 'unavailable',
        for: forDuration(config),
      };
    case 'schedule': {
      const mode = (config.scheduleMode as string) ?? 'time';
      if (mode === 'interval') {
        return { type: 'time_pattern', id, hours: config.hours as string | undefined, minutes: config.minutes as string | undefined, seconds: config.seconds as string | undefined };
      }
      if (mode === 'sun') {
        return { type: 'sun', id, event: (config.event as 'sunrise' | 'sunset') ?? 'sunset', offset: minutesOffset(config.offsetMinutes) };
      }
      return { type: 'time', id, at: (config.at as string) ?? '00:00', weekdays: config.weekdays as number[] | undefined };
    }
    case 'webhook': return { type: 'webhook', id, webhookId: (config.webhookId as string) ?? '' };
    case 'error': return { type: 'event', id, eventType: 'automation.error' };
    case 'event': return { type: 'event', id, eventType: (config.eventType as string) ?? '' };
    case 'system': return { type: 'system', id, event: (config.event as 'relay_connected' | 'relay_disconnected') ?? 'relay_connected' };
    case 'template': return { type: 'template', id, expression: (config.expression as string) ?? '' };
    default: return { type: 'event', id, eventType: '__unknown__' };
  }
}

export function dataToTrigger(id: string, data: FlowNodeData, raw?: Trigger): Trigger {
  // Triggers have no error handling: only the fields every trigger has.
  const { enabled, note } = commonFields(data);
  const fresh = { ...triggerFromConfig(id, data.nodeType, data.config ?? {}), enabled, note } as Trigger;
  // A kind this editor cannot build (an unknown trigger from elsewhere) is kept whole.
  if (raw && fresh.type === 'event' && (fresh as { eventType?: string }).eventType === '__unknown__') {
    return dropUndefined({ ...raw, enabled: fresh.enabled, note: fresh.note });
  }
  if (fresh.type === 'sun' && raw?.type === 'sun') {
    fresh.offset = unchanged(raw.offset, durationMinutes, num(data.config?.offsetMinutes), fresh.offset);
  }
  return overRaw('trigger', raw, fresh);
}

// ── Conditions ───────────────────────────────────────────────────────────────

export function conditionToData(condition: Condition | ConditionBlock): FlowNodeData {
  if (isConditionBlock(condition)) {
    // A group of conditions (any of, none of). Kept as written; edited as a whole.
    return makeData('condition', 'condition_group', { ...conditionBlockToIfConfig(condition), block: condition }, {});
  }
  const config: Record<string, unknown> = (() => {
    switch (condition.type) {
      case 'state': return { accessoryId: condition.accessoryId, characteristicType: condition.characteristicType, value: condition.value };
      case 'numeric_state': return { accessoryId: condition.accessoryId, characteristicType: condition.characteristicType, above: condition.above, below: condition.below };
      case 'time': return { after: condition.after, before: condition.before, weekdays: condition.weekdays };
      case 'sun': return {
        after: condition.after, before: condition.before,
        afterOffsetMinutes: durationMinutes(condition.afterOffset),
        beforeOffsetMinutes: durationMinutes(condition.beforeOffset),
      };
      case 'template': return { expression: condition.expression };
      case 'trigger': return { triggerId: condition.triggerId };
      default: return {};
    }
  })();
  return makeData('condition', condition.type, config, condition);
}

export function dataToCondition(id: string, data: FlowNodeData, raw?: Condition | ConditionBlock): Condition | ConditionBlock {
  const config = data.config ?? {};
  if (data.nodeType === 'condition_group') {
    const saved = raw && isConditionBlock(raw) ? raw : undefined;
    const block = conditionFromForm(saved, config as IfConditionConfig, id);
    return block.conditions.length ? block : (saved ?? block);
  }
  const common = { enabled: data.enabled === false ? false : undefined, note: data.note?.trim() ? data.note : undefined };
  const fresh: Condition | null = (() => {
    switch (data.nodeType) {
      case 'state': return { type: 'state', id, accessoryId: (config.accessoryId as string) ?? '', characteristicType: (config.characteristicType as string) ?? '', value: config.value };
      case 'numeric_state': return { type: 'numeric_state', id, accessoryId: (config.accessoryId as string) ?? '', characteristicType: (config.characteristicType as string) ?? '', above: num(config.above), below: num(config.below) };
      case 'time': return { type: 'time', id, after: (config.after as string) || undefined, before: (config.before as string) || undefined, weekdays: config.weekdays as number[] | undefined };
      case 'sun': return {
        type: 'sun', id,
        after: config.after as 'sunrise' | 'sunset' | undefined,
        before: config.before as 'sunrise' | 'sunset' | undefined,
        afterOffset: minutesOffset(config.afterOffsetMinutes),
        beforeOffset: minutesOffset(config.beforeOffsetMinutes),
      };
      case 'template': return { type: 'template', id, expression: (config.expression as string) ?? '' };
      case 'trigger': return { type: 'trigger', id, triggerId: (config.triggerId as string) ?? '' };
      default: return null;
    }
  })();
  if (!fresh) return raw ?? { type: 'template', id, expression: 'true' };
  if (fresh.type === 'sun' && raw && !isConditionBlock(raw) && raw.type === 'sun') {
    fresh.afterOffset = unchanged(raw.afterOffset, durationMinutes, num(config.afterOffsetMinutes), fresh.afterOffset);
    fresh.beforeOffset = unchanged(raw.beforeOffset, durationMinutes, num(config.beforeOffsetMinutes), fresh.beforeOffset);
  }
  return overRaw('condition', raw && !isConditionBlock(raw) ? raw : undefined, { ...fresh, ...common } as Condition);
}

// ── Actions ──────────────────────────────────────────────────────────────────

const LOGIC_TYPES = new Set(['if_then_else', 'choose', 'repeat', 'parallel', 'stop', 'wait_for_trigger', 'wait_for_template', 'variables', 'call_script', 'merge']);

export function editorActionType(engineType: string): string {
  switch (engineType) {
    case 'set_characteristic': return 'set_device';
    case 'set_service_group': return 'set_device';
    case 'execute_scene': return 'run_scene';
    case 'fire_webhook': return 'http_request';
    case 'if_then_else': return 'if';
    case 'wait_for_trigger': return 'wait';
    case 'call_script': return 'sub_workflow';
    default: return engineType;
  }
}

function conditionConfig(block: ConditionBlock | undefined): IfConditionConfig {
  return conditionBlockToIfConfig(block);
}

export function actionToData(action: Action): FlowNodeData {
  const nodeType = editorActionType(action.type);
  const category: NodeCategory = LOGIC_TYPES.has(action.type) ? 'logic' : 'action';
  const config: Record<string, unknown> = (() => {
    switch (action.type) {
      case 'set_characteristic': return { accessoryId: action.accessoryId, characteristicType: action.characteristicType, value: action.value };
      case 'set_service_group': return { serviceGroupId: action.groupId, characteristicType: action.characteristicType, value: action.value };
      case 'execute_scene': return { sceneId: action.sceneId };
      case 'delay': return { hours: action.duration?.hours, minutes: action.duration?.minutes, seconds: action.duration?.seconds };
      case 'notify': return { message: action.message, title: action.title, icon: action.icon, iconColor: action.iconColor };
      case 'agent': return { prompt: action.prompt, access: action.access === 'control' ? 'control' : 'read' };
      case 'fire_event': return { eventType: action.eventType };
      case 'fire_webhook': return { url: action.url, method: action.method, headers: action.headers, body: httpBodyToConfig(action.body), ...httpAuthToConfig(action.auth) };
      case 'stop': return { reason: action.reason };
      case 'repeat': return {
        mode: action.mode, count: action.count,
        repeatCondition: conditionConfig(action.mode === 'until' ? action.untilCondition : action.whileCondition),
        forEachItems: action.forEachItems !== undefined ? JSON.stringify(action.forEachItems) : undefined,
      };
      case 'wait_for_trigger': {
        const only = action.triggers?.length === 1 ? action.triggers[0] : undefined;
        const editable = !only || only.type === 'state' || only.type === 'numeric_state';
        return {
          waitMode: 'trigger',
          ...(only && editable ? triggerConfig(only).config : {}),
          waitTriggerId: only?.id,
          // Several triggers, or a kind the form has no fields for: kept whole.
          waitTriggersCustom: !editable || (action.triggers?.length ?? 0) > 1 ? true : undefined,
          timeoutSeconds: durationSeconds(action.timeout),
          continueOnTimeout: action.continueOnTimeout,
        };
      }
      case 'wait_for_template': return {
        waitMode: 'template', expression: action.expression,
        timeoutSeconds: durationSeconds(action.timeout), continueOnTimeout: action.continueOnTimeout,
      };
      case 'if_then_else': return { ...conditionConfig(action.condition) };
      case 'code': return { code: action.code, timeout: action.timeout };
      case 'merge': return { mergeMode: action.mode, combineKey: action.combineKey, inputIds: action.inputIds };
      case 'call_script': return { automationId: action.scriptId };
      case 'virtual': return { accessoryId: action.accessoryId, operation: action.operation, value: action.value, duration: action.duration, step: action.step };
      case 'variables': return { variables: action.variables };
      default: return {};
    }
  })();
  return makeData(category, nodeType, { ...config, ...commonConfig(action) }, action);
}

/**
 * The action for a step's form, with empty paths: the outline puts each path's
 * steps in.
 */
export function dataToAction(id: string, data: FlowNodeData, raw?: Action): Action {
  const config = data.config ?? {};
  const fresh: Action | null = (() => {
    switch (data.nodeType) {
      case 'set_device':
      case 'set_characteristic':
        if (config.serviceGroupId) {
          return { type: 'set_service_group', id, groupId: config.serviceGroupId as string, characteristicType: (config.characteristicType as string) ?? '', value: config.value };
        }
        return { type: 'set_characteristic', id, accessoryId: (config.accessoryId as string) ?? '', characteristicType: (config.characteristicType as string) ?? '', value: config.value };
      case 'run_scene':
      case 'execute_scene':
        return { type: 'execute_scene', id, sceneId: (config.sceneId as string) ?? '' };
      case 'delay':
        return { type: 'delay', id, duration: dropUndefined({ hours: num(config.hours), minutes: num(config.minutes), seconds: num(config.seconds) }) };
      case 'notify': {
        // Re-checked here, not only in the form: an imported automation reaches
        // this without passing through it, and an icon ends up in a URL.
        const icon = config.icon as string | undefined;
        const iconColor = config.iconColor as string | undefined;
        return {
          type: 'notify', id,
          message: (config.message as string) ?? '',
          title: (config.title as string) || undefined,
          icon: icon && isValidNotificationIcon(icon) ? icon : undefined,
          iconColor: iconColor && isNotificationIconColor(iconColor) ? iconColor : undefined,
        };
      }
      case 'agent':
        // Anything but an explicit 'control' is read-only.
        return { type: 'agent', id, prompt: (config.prompt as string) ?? '', access: config.access === 'control' ? 'control' : 'read' };
      case 'http_request':
      case 'fire_webhook': {
        const method = config.method as 'GET' | 'POST' | 'PUT' | 'DELETE' | undefined;
        return {
          type: 'fire_webhook', id,
          url: (config.url as string) ?? '',
          method,
          headers: config.headers as Record<string, string> | undefined,
          body: methodTakesBody(method) ? (config.body as string | undefined) || undefined : undefined,
          auth: httpConfigToAuth(config),
        };
      }
      case 'if':
      case 'if_then_else':
        return { type: 'if_then_else', id, condition: ifConfigToConditionBlock(config as IfConditionConfig, id), then: [], else: [] };
      case 'wait':
      case 'wait_for_trigger': {
        const custom = config.waitTriggersCustom === true;
        const hasTarget = !!(config.accessoryId || config.serviceGroupId);
        const triggers = custom
          ? ((raw && raw.type === 'wait_for_trigger') ? raw.triggers : [])
          : hasTarget ? [triggerFromConfig((config.waitTriggerId as string) || `${id}-for`, 'device_changed', config)] : [];
        const seconds = num(config.timeoutSeconds);
        return {
          type: 'wait_for_trigger', id,
          triggers: triggers.map((t) => dropUndefined(t)),
          timeout: seconds ? { seconds } : undefined,
          continueOnTimeout: typeof config.continueOnTimeout === 'boolean' ? config.continueOnTimeout : undefined,
        };
      }
      case 'wait_for_template': {
        const seconds = num(config.timeoutSeconds);
        return {
          type: 'wait_for_template', id,
          expression: (config.expression as string) ?? '',
          timeout: seconds ? { seconds } : undefined,
          continueOnTimeout: typeof config.continueOnTimeout === 'boolean' ? config.continueOnTimeout : undefined,
        };
      }
      case 'fire_event':
        return { type: 'fire_event', id, eventType: (config.eventType as string) ?? '' };
      case 'variables':
        return { type: 'variables', id, variables: (config.variables as Record<string, unknown>) ?? {} };
      case 'stop':
        return { type: 'stop', id, reason: (config.reason as string) || undefined };
      case 'repeat': {
        const mode = (config.mode as 'count' | 'while' | 'until' | 'for_each') ?? 'count';
        const block = config.repeatCondition ? ifConfigToConditionBlock(config.repeatCondition as IfConditionConfig, `${id}-c`) : undefined;
        let items: unknown[] | undefined;
        if (mode === 'for_each' && typeof config.forEachItems === 'string' && config.forEachItems.trim()) {
          try { const parsed = JSON.parse(config.forEachItems); items = Array.isArray(parsed) ? parsed : [parsed]; } catch { items = [config.forEachItems]; }
        }
        return {
          type: 'repeat', id, mode,
          count: mode === 'count' ? (num(config.count) ?? 1) : undefined,
          whileCondition: mode === 'while' ? block : undefined,
          untilCondition: mode === 'until' ? block : undefined,
          forEachItems: items,
          sequence: [],
        };
      }
      case 'parallel':
        return { type: 'parallel', id, branches: [] };
      case 'choose':
        return { type: 'choose', id, choices: [] };
      case 'code':
        return { type: 'code', id, code: (config.code as string) ?? '', timeout: num(config.timeout) };
      case 'virtual':
        return {
          type: 'virtual', id,
          accessoryId: (config.accessoryId as string) ?? '',
          operation: (config.operation as Extract<Action, { type: 'virtual' }>['operation']) ?? 'toggle',
          value: config.value,
          duration: config.duration as Extract<Action, { type: 'virtual' }>['duration'],
          step: num(config.step),
        };
      case 'sub_workflow':
      case 'call_script':
        return { type: 'call_script', id, scriptId: (config.automationId as string) ?? '' };
      case 'merge':
        return {
          type: 'merge', id,
          mode: (config.mergeMode as 'append' | 'combine' | 'wait_all') ?? 'append',
          combineKey: (config.combineKey as string) || undefined,
          inputIds: (config.inputIds as string[]) ?? [],
        };
      default:
        return null;
    }
  })();
  // A kind this editor has no form for is kept whole, with only the common fields applied.
  if (!fresh) {
    if (raw) return dropUndefined({ ...raw, ...commonFields(data) }) as Action;
    return { type: 'stop', id, reason: `Unknown step: ${data.nodeType}` };
  }
  keepUnchanged(fresh, config, raw);
  return overRaw('action', raw, { ...fresh, ...commonFields(data) } as Action);
}

/** Put back saved values the form still shows unchanged; see `unchanged`. */
function keepUnchanged(fresh: Action, config: Record<string, unknown>, raw: Action | undefined): void {
  if (!raw || raw.type !== fresh.type) return;
  switch (fresh.type) {
    case 'if_then_else':
      fresh.condition = conditionFromForm((raw as typeof fresh).condition, config as IfConditionConfig, fresh.id);
      break;
    case 'repeat': {
      const saved = raw as typeof fresh;
      if (fresh.mode === 'while' && config.repeatCondition) fresh.whileCondition = conditionFromForm(saved.whileCondition, config.repeatCondition as IfConditionConfig, `${fresh.id}-c`);
      if (fresh.mode === 'until' && config.repeatCondition) fresh.untilCondition = conditionFromForm(saved.untilCondition, config.repeatCondition as IfConditionConfig, `${fresh.id}-c`);
      if (fresh.mode === 'for_each') fresh.forEachItems = unchanged(saved.forEachItems, (v) => (v === undefined ? undefined : JSON.stringify(v)), config.forEachItems, fresh.forEachItems);
      break;
    }
    case 'fire_webhook':
      if (fresh.body !== undefined) fresh.body = unchanged((raw as typeof fresh).body, httpBodyToConfig, config.body, fresh.body);
      break;
    case 'wait_for_trigger':
    case 'wait_for_template':
      fresh.timeout = unchanged((raw as typeof fresh).timeout, durationSeconds, num(config.timeoutSeconds), fresh.timeout);
      break;
    case 'notify': {
      // Action buttons were removed as a feature; what is left of them is dropped.
      const data = (raw as typeof fresh).data;
      if (data && 'actions' in data) {
        const { actions: _gone, ...rest } = data;
        fresh.data = Object.keys(rest).length ? rest : undefined;
      }
      break;
    }
    case 'delay':
      fresh.duration = unchanged((raw as typeof fresh).duration, (d) => d && dropUndefined({ hours: d.hours, minutes: d.minutes, seconds: d.seconds }), dropUndefined({ hours: num(config.hours), minutes: num(config.minutes), seconds: num(config.seconds) }), fresh.duration);
      break;
    default:
      break;
  }
}
