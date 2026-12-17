/**
 * What a step says about itself.
 *
 * A node used to be titled by its kind ("Device Changed", "Set Device") with
 * the part that matters in grey underneath, and that grey line was built in two
 * places that drifted: one printed a fragment of a UUID for an accessory it
 * could not name. A step now reads as a sentence, "Front Door opens" or "Turn
 * on Hall Lamp", and its kind is the small label above it.
 *
 * The canvas node and the phone's step list both draw from here, so the same
 * automation reads the same way in either.
 *
 * Read from the node's own settings, never from its name. Pure, so every
 * sentence can be tested without rendering the editor.
 */

import type { Trigger } from '@/automation/types/automation';
import { durationText, whenHcTrigger } from '@/components/automations/summary';
import { characteristicLabel, characteristicValueLabel } from './entity-labels';
import { summarizeIfConfig, type IfConditionConfig } from './serialization/if-condition';
import type { FlowNodeData } from './constants';

export interface StepNames {
  accessories?: { id: string; name: string; roomName?: string | null }[];
  serviceGroups?: { id: string; name: string }[];
  scenes?: { id: string; name: string }[];
  virtuals?: { id: string; name: string }[];
  automations?: { id: string; name: string }[];
  /**
   * The home's accessories have arrived. Until they have, a name that cannot
   * be found is only late; afterwards the accessory is really gone.
   */
  ready?: boolean;
}

export interface StepText {
  /** The small label: "When", "Notify", "If". */
  kind: string;
  /** The sentence. */
  title: string;
  /** A second, quieter line: a room, a message, a limit. */
  detail?: string;
  /** Something is wrong that the step cannot run past. Shown in amber. */
  problem?: string;
  /** Nothing has been chosen yet; the title is an invitation, not a fact. */
  empty?: boolean;
}

const GONE = 'This accessory is no longer in the home';
const GROUP_GONE = 'This group is no longer in the home';

const POWER_TYPES = new Set(['on', 'active', 'power_state', 'switch']);

function sentenceCase(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

/** "When Front Door opens" → "Front Door opens": the label already says When. */
function withoutWhen(text: string): string {
  return sentenceCase(text.replace(/^When /, ''));
}

function clip(text: string, max = 80): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

function truthiness(value: unknown): boolean | null {
  if (value === true || value === 1 || value === '1' || value === 'true') return true;
  if (value === false || value === 0 || value === '0' || value === 'false') return false;
  return null;
}

interface Target {
  /** Its name, or a neutral stand-in. Never an id. */
  name: string;
  room?: string;
  chosen: boolean;
  problem?: string;
}

function targetOf(config: Record<string, unknown>, names: StepNames): Target {
  const groupId = config.serviceGroupId as string | undefined;
  const accessoryId = config.accessoryId as string | undefined;
  if (groupId) {
    const group = names.serviceGroups?.find((g) => g.id === groupId);
    if (group) return { name: group.name, room: 'Group', chosen: true };
    const held = config.serviceGroupName as string | undefined;
    if (held && !names.ready) return { name: held, chosen: true };
    return { name: 'a group', chosen: true, problem: names.ready ? GROUP_GONE : undefined };
  }
  if (accessoryId) {
    const accessory = names.accessories?.find((a) => a.id === accessoryId);
    if (accessory) return { name: accessory.name, room: accessory.roomName ?? undefined, chosen: true };
    const virtual = names.virtuals?.find((v) => v.id === accessoryId);
    if (virtual) return { name: virtual.name, room: 'Virtual accessory', chosen: true };
    const held = config.accessoryName as string | undefined;
    if (held && !names.ready) return { name: held, chosen: true };
    return { name: 'an accessory', chosen: true, problem: names.ready ? GONE : undefined };
  }
  return { name: 'an accessory', chosen: false };
}

function durationOf(hours: unknown, minutes: unknown, seconds: unknown): string {
  return durationText({
    hours: Number(hours) || undefined,
    minutes: Number(minutes) || undefined,
    seconds: Number(seconds) || undefined,
  });
}

/** An interval field as the editor holds it: 5, "5", or the engine's "/5". */
function intervalNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return Number(value.replace(/^\//, '')) || 0;
  return 0;
}

// ── Triggers ────────────────────────────────────────────────────────────────

function triggerText(data: FlowNodeData, names: StepNames): StepText {
  const config = data.config ?? {};
  const kind = 'When';

  switch (data.nodeType) {
    case 'device_changed': {
      const target = targetOf(config, names);
      if (!target.chosen) return { kind, title: 'Choose an accessory', empty: true };
      const mode = (config.filterMode as string) ?? (isBlank(config.to) ? 'any' : 'value');
      const held = {
        hours: Number(config.forHours) || undefined,
        minutes: Number(config.forMinutes) || undefined,
        seconds: Number(config.forSeconds) || undefined,
      };
      const hasHold = held.hours || held.minutes || held.seconds;
      const base = {
        id: 'preview',
        // The sentence is written against the same names the list uses; a
        // target that cannot be found reads "an accessory" there too.
        accessoryId: config.accessoryId as string | undefined,
        serviceGroupId: config.serviceGroupId as string | undefined,
        characteristicType: (config.characteristicType as string) ?? '',
        ...(hasHold ? { for: held } : {}),
      };
      const trigger = (mode === 'above' || mode === 'below' || mode === 'range'
        ? {
          ...base, type: 'numeric_state',
          ...(mode !== 'below' && !isBlank(config.above) ? { above: Number(config.above) } : {}),
          ...(mode !== 'above' && !isBlank(config.below) ? { below: Number(config.below) } : {}),
        }
        : { ...base, type: 'state', ...(mode === 'value' ? { to: config.to } : {}) }) as Trigger;
      // A virtual accessory is watched the same way and named from its own list.
      const known = { ...names, accessories: [...(names.accessories ?? []), ...(names.virtuals ?? [])] };
      const sentence = whenHcTrigger(trigger, target.problem ? undefined : known).text;
      return { kind, title: withoutWhen(sentence), detail: target.room, problem: target.problem };
    }
    case 'schedule': {
      const mode = (config.scheduleMode as string) ?? 'time';
      if (mode === 'interval') {
        const hours = intervalNumber(config.hours);
        const minutes = intervalNumber(config.minutes);
        if (!hours && !minutes) return { kind, title: 'Choose how often', empty: true };
        const text = whenHcTrigger({
          id: 'preview', type: 'time_pattern',
          ...(hours ? { hours: `/${hours}` } : { minutes: `/${minutes}` }),
        } as Trigger).text;
        return { kind, title: text };
      }
      if (mode === 'sun') {
        const text = whenHcTrigger({
          id: 'preview', type: 'sun', event: config.event === 'sunrise' ? 'sunrise' : 'sunset',
          ...(Number(config.offsetMinutes) ? { offset: { minutes: Number(config.offsetMinutes) } } : {}),
        } as Trigger).text;
        return { kind, title: text };
      }
      if (!config.at) return { kind, title: 'Choose a time', empty: true };
      return {
        kind,
        title: whenHcTrigger({ id: 'preview', type: 'time', at: config.at as string, weekdays: config.weekdays as number[] | undefined } as Trigger).text,
      };
    }
    case 'webhook':
      // Never the id: it is what lets anyone start the automation.
      return { kind, title: 'Its web address is called' };
    case 'error':
      return { kind, title: 'Another automation fails' };
    case 'device_offline': {
      const target = targetOf(config, names);
      if (!target.chosen) return { kind, title: 'Choose an accessory', empty: true };
      const held = durationOf(config.forHours, config.forMinutes, config.forSeconds);
      return {
        kind,
        title: `${sentenceCase(target.name)} ${config.availability === 'available' ? 'comes back' : 'stops responding'}${held ? ` for ${held}` : ''}`,
        detail: target.room,
        problem: target.problem,
      };
    }
    default:
      return { kind, title: data.label || 'A custom trigger' };
  }
}

// ── Actions ─────────────────────────────────────────────────────────────────

function actionText(data: FlowNodeData, names: StepNames): StepText {
  const config = data.config ?? {};

  switch (data.nodeType) {
    case 'set_device': {
      const kind = 'Set accessory';
      const target = targetOf(config, names);
      if (!target.chosen) return { kind, title: 'Choose an accessory', empty: true };
      const type = config.characteristicType as string | undefined;
      const on = truthiness(config.value);
      if (type && POWER_TYPES.has(type) && on !== null) {
        return { kind, title: `Turn ${on ? 'on' : 'off'} ${target.name}`, detail: target.room, problem: target.problem };
      }
      if (isBlank(config.value)) {
        return { kind, title: `Set ${target.name}`, detail: 'Choose what to set it to', problem: target.problem };
      }
      const label = characteristicLabel(type);
      const value = characteristicValueLabel(type, config.value);
      return {
        kind,
        title: `Set ${target.name} ${label} to ${value}`.replace(/\s+/g, ' '),
        detail: target.room,
        problem: target.problem,
      };
    }
    case 'run_scene': {
      const kind = 'Scene';
      if (!config.sceneId) return { kind, title: 'Choose a scene', empty: true };
      const scene = names.scenes?.find((s) => s.id === config.sceneId);
      if (scene) return { kind, title: `Run ${scene.name}` };
      return { kind, title: 'Run a scene', problem: names.ready ? 'This scene is no longer in the home' : undefined };
    }
    case 'delay': {
      const text = durationOf(config.hours, config.minutes, config.seconds);
      return text ? { kind: 'Wait', title: `Wait ${text}` } : { kind: 'Wait', title: 'Choose how long to wait', empty: true };
    }
    case 'notify': {
      const message = (config.message as string | undefined)?.trim();
      const title = (config.title as string | undefined)?.trim();
      if (!message) return { kind: 'Notify', title: 'Write a notification', empty: true };
      // The sentence says what the step does, as every other step's does. It
      // used to be the notification's own title, which only reads as a
      // notification under the small "Notify" label — and the outline has no
      // such label, so a step read "Living room" and nothing more.
      // Not clipped through a value: the outline shows `{{ … }}` by name.
      const body = message.includes('{{') ? message.replace(/\s+/g, ' ') : clip(message);
      return { kind: 'Notify', title: 'Send a notification', detail: title ? `${title}: ${body}` : body };
    }
    case 'agent': {
      const prompt = (config.prompt as string | undefined)?.trim();
      if (!prompt) return { kind: 'Agent', title: 'Tell the Agent what to do', empty: true };
      return { kind: 'Agent', title: 'Ask the Agent', detail: clip(prompt) };
    }
    case 'http_request': {
      const url = (config.url as string | undefined)?.trim();
      if (!url) return { kind: 'Web request', title: 'Choose an address', empty: true };
      return { kind: 'Web request', title: `Send a ${(config.method as string) ?? 'POST'} request`, detail: clip(url, 48) };
    }
    case 'code': {
      const code = (config.code as string | undefined) ?? '';
      if (!code.trim()) return { kind: 'Code', title: 'Write some code', empty: true };
      const lines = code.split('\n').length;
      return { kind: 'Code', title: 'Run code', detail: `${lines} line${lines === 1 ? '' : 's'}` };
    }
    case 'virtual': {
      const kind = 'Virtual accessory';
      const id = config.accessoryId as string | undefined;
      if (!id) return { kind, title: 'Choose a virtual accessory', empty: true };
      const virtual = names.virtuals?.find((v) => v.id === id);
      const name = virtual?.name ?? 'a virtual accessory';
      const operation = ((config.operation as string) ?? 'set').replace(/_/g, ' ');
      const value = isBlank(config.value) ? '' : ` to ${String(config.value)}`;
      const title = operation === 'set' ? `Set ${name}${value}` : `${sentenceCase(operation)} ${name}`;
      return { kind, title, problem: !virtual && names.ready ? 'This virtual accessory no longer exists' : undefined };
    }
    default:
      return { kind: 'Step', title: data.label || data.nodeType, detail: data.subtitle };
  }
}

// ── Logic ───────────────────────────────────────────────────────────────────

function logicText(data: FlowNodeData, names: StepNames): StepText {
  const config = data.config ?? {};

  switch (data.nodeType) {
    case 'if': {
      const summary = summarizeIfConfig(config as IfConditionConfig, names);
      return summary ? { kind: 'If', title: sentenceCase(summary) } : { kind: 'If', title: 'Choose a condition', empty: true };
    }
    case 'wait':
    case 'wait_for_template': {
      const seconds = Number(config.timeoutSeconds) || 0;
      const limit = seconds ? durationText({ seconds: seconds % 60 || undefined, minutes: Math.floor(seconds / 60) % 60 || undefined, hours: Math.floor(seconds / 3600) || undefined }) : '';
      const detail = limit ? `For up to ${limit}` : 'With no time limit';
      if (data.nodeType === 'wait_for_template') {
        return { kind: 'Wait until', title: 'Wait until a formula is true', detail };
      }
      if (config.waitTriggersCustom) return { kind: 'Wait until', title: 'Wait for something to happen', detail };
      if (!config.accessoryId && !config.serviceGroupId) return { kind: 'Wait until', title: 'Choose what to wait for', empty: true };
      // What it waits for, said the way a trigger is: "Front Door closes".
      const until = triggerText({ ...data, category: 'trigger', nodeType: 'device_changed' }, names);
      return { kind: 'Wait until', title: `Wait until ${until.title}`, detail, problem: until.problem };
    }
    case 'merge':
      return { kind: 'Merge', title: 'Combine earlier results', detail: (config.mergeMode as string) ?? 'append' };
    case 'sub_workflow': {
      if (!config.automationId) return { kind: 'Automation', title: 'Choose an automation', empty: true };
      const other = names.automations?.find((a) => a.id === config.automationId);
      return { kind: 'Automation', title: other ? `Run ${other.name}` : 'Run another automation' };
    }
    case 'repeat': {
      const mode = (config.mode as string) ?? 'count';
      if (mode === 'count') {
        const count = Number(config.count) || 0;
        return count
          ? { kind: 'Repeat', title: `Repeat ${count} time${count === 1 ? '' : 's'}` }
          : { kind: 'Repeat', title: 'Choose how many times', empty: true };
      }
      return { kind: 'Repeat', title: mode === 'for_each' ? 'Repeat for each item' : `Repeat ${mode} a condition holds` };
    }
    case 'choose':
      return { kind: 'Choose', title: 'Choose one path', detail: 'The first that matches' };
    case 'parallel':
      return { kind: 'Together', title: 'At the same time', detail: 'Carries on when every path is done' };
    case 'variables': {
      const keys = config.variables && typeof config.variables === 'object'
        ? Object.keys(config.variables as Record<string, unknown>) : [];
      return keys.length
        ? { kind: 'Remember', title: `Remember ${keys.join(', ')}` }
        : { kind: 'Remember', title: 'Choose a value to remember', empty: true };
    }
    case 'stop':
      return { kind: 'Stop', title: 'Stop here', detail: (config.reason as string) || undefined };
    default:
      return { kind: 'Step', title: data.label || data.nodeType, detail: data.subtitle };
  }
}

// ── Conditions (loaded from older automations) ──────────────────────────────

function conditionText(data: FlowNodeData, names: StepNames): StepText {
  const config = data.config ?? {};
  const kind = 'Only if';
  switch (data.nodeType) {
    case 'state':
    case 'numeric_state': {
      const target = targetOf(config, names);
      if (!target.chosen) return { kind, title: 'Choose an accessory', empty: true };
      const type = config.characteristicType as string | undefined;
      const label = characteristicLabel(type);
      const subject = `${sentenceCase(target.name)} ${label}`.trim();
      if (!isBlank(config.above) && !isBlank(config.below)) {
        return { kind, title: `${subject} is between ${config.above} and ${config.below}`, problem: target.problem };
      }
      if (!isBlank(config.above)) return { kind, title: `${subject} is above ${config.above}`, problem: target.problem };
      if (!isBlank(config.below)) return { kind, title: `${subject} is below ${config.below}`, problem: target.problem };
      const value = characteristicValueLabel(type, config.value);
      return { kind, title: value ? `${subject} is ${value}` : subject, detail: target.room, problem: target.problem };
    }
    case 'time': {
      const after = config.after as string | undefined;
      const before = config.before as string | undefined;
      if (after && before) return { kind, title: `Between ${after} and ${before}` };
      if (after) return { kind, title: `After ${after}` };
      if (before) return { kind, title: `Before ${before}` };
      return { kind, title: 'Choose a time of day', empty: true };
    }
    case 'template':
      return { kind, title: 'A formula is true', detail: clip((config.expression as string) ?? '', 48) };
    case 'sun': {
      const event = (value: unknown) => (value === 'sunrise' ? 'sunrise' : 'sunset');
      const offset = (minutes: unknown) => {
        const m = Number(minutes) || 0;
        return m ? ` (${Math.abs(m)} min ${m < 0 ? 'early' : 'late'})` : '';
      };
      const after = config.after ? `after ${event(config.after)}${offset(config.afterOffsetMinutes)}` : '';
      const before = config.before ? `before ${event(config.before)}${offset(config.beforeOffsetMinutes)}` : '';
      if (!after && !before) return { kind, title: 'Choose sunrise or sunset', empty: true };
      return { kind, title: sentenceCase(`It's ${[after, before].filter(Boolean).join(' and ')}`) };
    }
    case 'trigger':
      return { kind, title: 'A particular trigger started it' };
    case 'condition_group': {
      const summary = summarizeIfConfig(config as IfConditionConfig, names);
      return { kind, title: summary ? sentenceCase(summary) : 'A group of conditions', detail: 'Kept as written' };
    }
    default:
      return { kind, title: data.label || data.nodeType, detail: data.subtitle };
  }
}

export function stepText(data: FlowNodeData, names: StepNames = {}): StepText {
  switch (data.category) {
    case 'trigger': return triggerText(data, names);
    case 'action': return actionText(data, names);
    case 'logic': return logicText(data, names);
    case 'condition': return conditionText(data, names);
    default: return { kind: '', title: data.label };
  }
}
