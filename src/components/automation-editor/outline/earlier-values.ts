/**
 * The values a step can use from what has already happened in the run: the
 * trigger, and the steps that ran before it. Offered by name ("Ask the Agent ·
 * Its answer"), written as the engine's expression (`nodes['a15'].data.text`),
 * and shown back by name wherever that expression appears.
 */

import { NODE_OUTPUT_SCHEMAS } from '../constants';
import { stepText, type StepNames } from '../step-text';
import { characteristicLabel } from '../entity-labels';
import type { Outline } from './model';
import { allSteps, stepsBefore } from './ops';

export interface EarlierValue {
  /** What it sits under: the step's own sentence. */
  group: string;
  /** What it is, in words. */
  label: string;
  /** What goes between {{ and }}. */
  expression: string;
  /** Short name for the value inside text: "Agent's answer". */
  chip: string;
  /** For a value read live from an accessory. */
  accessoryId?: string;
  characteristicType?: string;
}

/** Plainer names for the fields people reach for. Keyed `nodeType.field`. */
const FIELD_WORDS: Record<string, string> = {
  'agent.text': 'Its answer',
  'agent.ok': 'Whether it answered',
  'agent.changed': 'How many accessories it changed',
  'agent.skipped': 'Why it did nothing',
  'http_request.body': 'What came back',
  'http_request.status': 'Status code',
  'http_request.ok': 'Whether it worked',
  'code.result': 'What it returned',
  'virtual.state': 'Its new value',
  'if.branch': 'Which way it went',
  'wait.triggered': 'Whether it happened in time',
  'set_device.value': 'The value it set',
  'notify.delivered': 'Whether it was delivered',
  'sub_workflow.response': 'What it returned',
};

/** Fields not worth offering: ids and internals a person has no use for in text. */
const HIDDEN = new Set(['accessoryId', 'serviceGroupId', 'sceneId', 'characteristicType', 'iconRejected', 'channels', 'statusText', 'headers', 'durationMs', 'inputCount', 'operation', 'icon', 'title', 'message', 'reason', 'rateLimited', 'success']);

const KIND_CHIP: Record<string, string> = {
  agent: "Agent's",
  http_request: "Web request's",
  code: "Code's",
  virtual: '',
};

export function earlierValues(outline: Outline, stepId: string | null, names: StepNames): EarlierValue[] {
  const values: EarlierValue[] = [];

  // The trigger.
  if (outline.triggers.length) {
    const group = outline.triggers.length === 1
      ? `When · ${stepText(outline.triggers[0].data, names).title}`
      : 'When · whichever started it';
    const kinds = new Set(outline.triggers.map((t) => t.data.nodeType));
    if (kinds.has('device_changed') || kinds.has('device_offline')) {
      values.push({ group, label: 'What it changed to', expression: 'trigger.to_value', chip: 'New value' });
      values.push({ group, label: 'What it was before', expression: 'trigger.from_value', chip: 'Old value' });
    }
    if (kinds.has('webhook')) {
      values.push({ group, label: 'What was sent to the web address', expression: 'trigger.webhook_payload', chip: 'Web address data' });
    }
    values.push({ group, label: 'When it happened', expression: 'trigger.timestamp', chip: 'Time it started' });
  }

  // Steps that ran before this one.
  // No step: every step's values, for naming them wherever they appear.
  const before = stepId ? stepsBefore(outline, stepId) : allSteps(outline).filter((s) => s.data.category === 'action' || s.data.category === 'logic');
  for (const step of before) {
    const { data } = step;
    const text = stepText(data, names);
    const group = `${text.kind} · ${text.title}`;
    for (const field of NODE_OUTPUT_SCHEMAS[data.nodeType] ?? []) {
      if (HIDDEN.has(field.field)) continue;
      const label = FIELD_WORDS[`${data.nodeType}.${field.field}`] ?? field.label;
      const owner = KIND_CHIP[data.nodeType] ?? `${text.title}:`;
      values.push({
        group,
        label,
        expression: `nodes['${step.id}'].data.${field.field}`,
        chip: data.nodeType === 'agent' && field.field === 'text' ? "Agent's answer" : `${owner} ${label.charAt(0).toLowerCase()}${label.slice(1)}`.trim(),
      });
    }
    if (data.nodeType === 'variables' && data.config.variables && typeof data.config.variables === 'object') {
      for (const key of Object.keys(data.config.variables as Record<string, unknown>)) {
        values.push({ group, label: `Remembered: ${key}`, expression: `variables.${key}`, chip: key });
      }
    }
    // An accessory a step touched, as it is right now.
    const accessoryId = data.config.accessoryId as string | undefined;
    const characteristicType = data.config.characteristicType as string | undefined;
    if (accessoryId && characteristicType && data.nodeType !== 'virtual') {
      const name = names.accessories?.find((a) => a.id === accessoryId)?.name ?? 'The accessory';
      const label = `${name} ${characteristicLabel(characteristicType)}, right now`;
      if (!values.some((v) => v.expression === `states('${accessoryId}', '${characteristicType}')`)) {
        values.push({
          group, label,
          expression: `states('${accessoryId}', '${characteristicType}')`,
          chip: `${name} ${characteristicLabel(characteristicType)}`,
          accessoryId, characteristicType,
        });
      }
    }
  }
  return values;
}

/** The name to show for an expression inside text, if it is one of ours. */
export function chipFor(expression: string, values: EarlierValue[]): string | null {
  const flat = expression.replace(/\s+/g, '');
  const match = values.find((v) => v.expression.replace(/\s+/g, '') === flat);
  if (match) return match.chip;
  // An Agent step's answer, written the dotted way.
  const dotted = flat.match(/^nodes\.([A-Za-z0-9_]+)\.data\.text$/);
  if (dotted) {
    const bracket = values.find((v) => v.expression === `nodes['${dotted[1]}'].data.text`);
    if (bracket) return bracket.chip;
  }
  return null;
}
