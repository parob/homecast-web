/**
 * Community mode: Homecast automation engine MCP tool handlers.
 *
 * The sibling module `local-automations.ts` drives HomeKit's OWN automation
 * API. This one drives the Homecast engine — our automations, stored in
 * IndexedDB and executed by `AutomationEngine`. They are different products
 * with different limits, and the tool descriptions in local-mcp.ts spell out
 * which to reach for; in short, HomeKit runs on the home hub without this Mac
 * but can only compare equality, while the engine needs the relay running and
 * can do thresholds, state and multi-step logic.
 *
 * ## The grammar is the engine's, spoken in keys and names
 *
 * Every trigger, condition and action the engine runs has a form here, and
 * `get_hc_automations` returns each one in exactly the form create/update
 * accept. That is the contract that matters: an agent copies an automation,
 * changes one thing and sends it back, and nothing it did not touch may change
 * — not a disabled step, not an error policy, not a note, not a step's id. So
 * the compiler and the describer below are written as a pair, field by field,
 * and the tests send every step type round the loop and compare.
 *
 * Addressing matches get_state/set_state: home, accessory, group and virtual
 * accessory keys (or their names), scenes by name, simple property names —
 * never raw HomeKit ids or characteristic types, which are translated here.
 *
 * ## The canvas
 *
 * The editor draws an automation from `uiState` (positions and wires) when it
 * has one and lays one out itself when it does not. A layout describes the
 * steps it was drawn for; once the steps are recompiled it describes something
 * else, and the editor would draw wires to steps that are gone and none to the
 * ones that replaced them. So any update that recompiles steps drops positions
 * and wires (the person's sticky notes stay).
 *
 * Mirror: homecast-cloud server/homecast/api/homes_hc_automations.py. Keep the
 * grammar, the error text and the read-back shape identical.
 */

import { runActed } from '@/automation/run-acted';
import { SIMPLE_TO_CHAR, canonicalCharacteristic, snakeCaseProp } from '@/lib/characteristic-aliases';
import { VIRTUAL_CHARACTERISTIC } from '@/automation/types/automation';
import { uniqueKey } from '@/lib/slug';
import { executeHomeKitAction } from '../relay/local-handler';
import { doorWord, isDoorName } from '@/lib/garage-door';
import { resolveHome, convertSimpleValue } from './local-automations';
import * as db from './local-db';
import type {
  Action,
  Automation,
  AutomationMode,
  Condition,
  ConditionBlock,
  Duration,
  Trigger,
  VirtualAccessoryDefinition,
  VirtualOperation,
} from '../automation/types/automation';
import { randomUUID } from '@/lib/uuid';
import {
  isWebhookId,
  newWebhookId,
  webhookIdFromPath,
  webhookOrigin,
  webhookUrlAt,
} from '@/lib/automation-webhook';

type Raw = Record<string, any>;

/**
 * Tell the running engine about a write. Imported at write time, not at module
 * load, for the same reason community-automation.ts defers its own targets: the
 * engine pulls in modules that reach through lib/config to `window`, which
 * doesn't exist when this module is loaded in a node test.
 */
async function reloadEngine(what: 'automations' | 'virtual'): Promise<void> {
  const m = await import('./community-automation');
  await (what === 'automations'
    ? m.reloadCommunityAutomations()
    : m.reloadCommunityVirtualAccessories());
}

const AUTOMATION_MODES: AutomationMode[] = ['single', 'restart', 'queued', 'parallel'];

/**
 * Friendly virtual-accessory type names ↔ the engine's internal ones.
 *
 * The engine inherited Home Assistant's `input_*` vocabulary. That is an
 * implementation detail an agent should never have to know, so the tools take
 * the same seven names the app's palette and docs use.
 */
const VIRTUAL_TYPE_TO_ENGINE: Record<string, VirtualAccessoryDefinition['type']> = {
  switch: 'input_boolean',
  mode: 'input_select',
  number: 'input_number',
  text: 'input_text',
  date: 'input_datetime',
  timer: 'timer',
  counter: 'counter',
};

/** Engine type → the friendly name the tools speak, for messages and errors. */
const ENGINE_TO_FRIENDLY: Record<string, string> = Object.fromEntries(
  Object.entries(VIRTUAL_TYPE_TO_ENGINE).map(([friendly, engine]) => [engine, friendly]),
);

const VIRTUAL_OPERATIONS: VirtualOperation[] = [
  'turn_on', 'turn_off', 'toggle', 'set', 'increment', 'decrement', 'reset',
  'start', 'pause', 'resume', 'cancel', 'finish',
];

const TRIGGER_TYPES = ['device', 'numeric', 'virtual', 'time', 'interval', 'sun', 'webhook',
  'availability', 'event', 'system', 'template'];
const CONDITION_TYPES = ['device', 'numeric', 'virtual', 'time', 'sun', 'template', 'trigger'];
const ACTION_TYPES = ['device', 'virtual', 'scene', 'delay', 'notify', 'agent', 'http', 'code',
  'if', 'choose', 'parallel', 'repeat', 'wait', 'wait_template', 'variables', 'stop', 'call',
  'toggle_automation', 'event', 'merge'];
const ON_ERROR = ['stop', 'continue', 'retry'];
const HTTP_METHODS = ['GET', 'POST', 'PUT', 'DELETE'];
const REPEAT_MODES = ['count', 'while', 'until', 'for_each'];
const MERGE_MODES = ['append', 'combine', 'wait_all'];
const SYSTEM_EVENTS = ['relay_connected', 'relay_disconnected', 'automation_reloaded'];
const TOGGLE_ACTIONS = ['enable', 'disable', 'toggle', 'trigger'];
const SUN_EVENTS = ['sunrise', 'sunset'];

/**
 * A step id: what `{{ nodes.<id>.data }}` names. Letters, digits, `_`, `-`,
 * `.` and `:` — wide enough for every id the editor has ever written
 * (UUIDs, `choose-by-trigger-<uuid>`), narrow enough to be an identifier.
 */
const STEP_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;

/** Properties of a device action that are not characteristics to write. */
const DEVICE_RESERVED = new Set(['type', 'accessory', 'room', 'service_group', 'virtual',
  'operation', 'value', 'duration', 'step', 'scene', 'seconds', 'message', 'title', 'icon',
  'id', 'enabled', 'note', 'alias', 'on_error', 'max_retries', 'retry_delay_ms']);

/** A characteristic's simple name, invertible by `canonicalCharacteristic`. */
function charToSimple(charType: string): string {
  for (const [simple, char] of Object.entries(SIMPLE_TO_CHAR)) {
    if (char === charType) return simple;
  }
  return charType;
}

/**
 * The name a characteristic is described by, with its values in the same terms.
 *
 * A garage door is described as it is written, in words. A stored value that is
 * no door state keeps the characteristic's own name and stays as it is, so that
 * what is read back can always be saved again.
 */
function describeValues(charType: string, values: Raw): [string, Raw] {
  const simple = charToSimple(charType);
  if (!isDoorName(simple)) return [simple, values];
  const words = Object.fromEntries(Object.entries(values)
    .map(([key, value]) => [key, isTemplate(value) ? value : doorWord(simple, value)]));
  return Object.values(words).includes(undefined) ? [charType, values] : [simple, words];
}

function newStepId(): string {
  return `step_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
}

/** `{{ … }}` is an expression the engine resolves at run time, not a name to look up. */
function isTemplate(value: unknown): value is string {
  return typeof value === 'string' && value.includes('{{');
}

/** Set to something: null and undefined are both "not given", as in the cloud's `is not None`. */
function present(value: unknown): boolean {
  return value !== undefined && value !== null;
}

function isPlainObject(value: unknown): value is Raw {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isBlock(value: unknown): value is ConditionBlock {
  return isPlainObject(value) && present(value.operator);
}

/**
 * Accept a duration as a number of seconds or as {hours, minutes, seconds} —
 * an agent writing "for 10 minutes" should not have to guess which. A signed
 * duration (a sun offset) may be negative: "30 minutes before sunset".
 */
export function parseDuration(value: unknown, field: string, signed = false): Duration {
  const bound = signed ? 'a number' : 'a non-negative number';
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || (!signed && value < 0)) {
      throw new Error(`${field} must be ${bound} of seconds`);
    }
    return { seconds: value };
  }
  if (isPlainObject(value)) {
    const out: Duration = {};
    for (const unit of ['hours', 'minutes', 'seconds'] as const) {
      const n = value[unit];
      if (n === undefined || n === null) continue;
      if (typeof n !== 'number' || !Number.isFinite(n) || (!signed && n < 0)) {
        throw new Error(`${field}.${unit} must be ${bound}`);
      }
      out[unit] = n;
    }
    if (Object.keys(out).length === 0) throw new Error(`${field} needs at least one of hours, minutes, seconds`);
    return out;
  }
  throw new Error(`${field} must be a number of seconds or {hours, minutes, seconds}`);
}

function finiteNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`"${field}" must be a number`);
  }
  return value;
}

/**
 * Coerce an initial value to what the accessory type actually stores.
 *
 * The cloud tool schema types `initial` loosely, so a switch can arrive as
 * "false" and a counter as "5" — and Boolean("false") is true while "5" is not a
 * number. Both would be stored wrong and silently: the accessory would look
 * created and behave incorrectly forever after. Mirrored in
 * homes_hc_automations.py::coerce_initial.
 */
function coerceInitial(value: unknown, engineType: string): unknown {
  if (value === undefined || value === null) return undefined;
  if (engineType === 'input_boolean') {
    if (typeof value === 'boolean') return value;
    const text = String(value).trim().toLowerCase();
    if (['true', 'on', 'yes', '1'].includes(text)) return true;
    if (['false', 'off', 'no', '0'].includes(text)) return false;
    throw new Error(`initial for a "switch" must be true or false (got "${value}")`);
  }
  if (engineType === 'input_number' || engineType === 'counter') {
    if (typeof value === 'number') return value;
    const n = Number(value);
    if (typeof value === 'boolean' || String(value).trim() === '' || !Number.isFinite(n)) {
      const label = engineType === 'input_number' ? 'number' : 'counter';
      throw new Error(`initial for a "${label}" must be a number (got "${value}")`);
    }
    return n;
  }
  return String(value);
}

// ============================================================
// Indexes: what a key or a name points at
// ============================================================

/** Key ↔ id for one kind of thing in a home. */
export interface NamedIndex {
  slugToId: Record<string, string>;
  byId: Record<string, { slug: string; name: string; type?: string }>;
}

function emptyIndex(): NamedIndex {
  return { slugToId: {}, byId: {} };
}

function indexOf(items: Array<{ id?: string; name?: string; type?: string }>): NamedIndex {
  const index = emptyIndex();
  for (const item of items) {
    if (!item?.id) continue;
    const name = item.name || 'Unknown';
    const slug = uniqueKey(name, item.id);
    index.slugToId[slug] = item.id;
    index.byId[item.id] = { slug, name, ...(item.type ? { type: item.type } : {}) };
  }
  return index;
}

export async function buildVirtualIndex(homeId: string): Promise<NamedIndex> {
  const items: Array<{ id: string; name: string; type: string }> = [];
  for (const row of await db.getVirtualAccessories(homeId)) {
    try {
      const def = JSON.parse(row.data) as VirtualAccessoryDefinition;
      if (def?.id) items.push({ id: def.id, name: def.name, type: def.type });
    } catch {
      // A corrupt row shouldn't hide the rest.
    }
  }
  return indexOf(items);
}

async function listed(action: string, homeId: string, key: string): Promise<any[]> {
  const result = await executeHomeKitAction(action, { homeId }) as any;
  return Array.isArray(result?.[key]) ? result[key] : [];
}

/**
 * Find the one thing a reference names.
 *
 * In order: its key exactly, its id, its name exactly, then a key containing
 * what was typed (spaces read as underscores, so "Hall Lights" finds
 * hall_lights_2d10). More than one match is refused with the candidates rather
 * than guessed between. An id the automation already held is kept even when
 * the home no longer lists it, so resending an automation unchanged never
 * fails on an accessory that has since gone.
 */
function resolveIn(
  index: NamedIndex,
  ref: unknown,
  kind: { label: string; title: string; hint?: string },
  preserved: Set<string>,
): string {
  if (typeof ref !== 'string' || !ref.trim()) {
    throw new Error(`${kind.title} must be given as a key or a name`);
  }
  if (index.slugToId[ref]) return index.slugToId[ref];
  const wanted = ref.trim().toLowerCase();
  for (const id of Object.keys(index.byId)) {
    if (id.toLowerCase() === wanted) return index.slugToId[index.byId[id].slug] ?? id;
  }
  const byName = Object.entries(index.byId)
    .filter(([, entry]) => entry.name.trim().toLowerCase() === wanted);
  const named = [...new Set(byName.map(([, entry]) => entry.slug))];
  if (named.length === 1) return index.slugToId[named[0]];
  if (named.length > 1) {
    throw new Error(`Ambiguous ${kind.label}: ${ref}. Matches: [${named.join(', ')}]`);
  }
  const typed = wanted.replace(/\s+/g, '_');
  const matches = Object.keys(index.slugToId).filter((slug) => slug.includes(typed));
  if (matches.length === 1) return index.slugToId[matches[0]];
  if (matches.length > 1) {
    throw new Error(`Ambiguous ${kind.label}: ${ref}. Matches: [${matches.join(', ')}]`);
  }
  if (preserved.has(ref.toUpperCase())) return ref;
  throw new Error(
    `${kind.title} not found: ${ref}. Available: [${Object.keys(index.slugToId).join(', ')}]` +
    (kind.hint ? `. ${kind.hint}` : ''),
  );
}

const ACCESSORY = { label: 'accessory', title: 'Accessory' };
const GROUP = { label: 'service group', title: 'Service group' };
const VIRTUAL = {
  label: 'virtual accessory', title: 'Virtual accessory',
  hint: 'Create one with create_virtual_accessory.',
};

export function resolveVirtual(index: NamedIndex, ref: string): string {
  return resolveIn(index, ref, VIRTUAL, new Set());
}

// ============================================================
// Compile: the MCP grammar → Automation
// ============================================================

export interface CompileContext {
  homeId: string;
  accessories: NamedIndex;
  groups: NamedIndex;
  scenes: NamedIndex;
  virtuals: NamedIndex;
  /** This home's automations, for steps that name another one. */
  automations: Array<{ id: string; name: string }>;
  /** Webhook ids the automation being updated already has. */
  webhooks: Set<string>;
  /** Ids (uppercased) the automation being updated already names. */
  preserved: Set<string>;
}

/** Every id the stored automation holds in an id position, uppercased. */
function heldIds(automation?: Automation): Set<string> {
  const out = new Set<string>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (!isPlainObject(node)) return;
    for (const [key, value] of Object.entries(node)) {
      if (['accessoryId', 'serviceGroupId', 'groupId', 'sceneId', 'scriptId', 'automationId']
        .includes(key) && typeof value === 'string') {
        out.add(value.toUpperCase());
      } else if (key !== 'uiState') {
        walk(value);
      }
    }
  };
  if (automation) {
    walk(automation.triggers);
    walk(automation.conditions);
    walk(automation.actions);
  }
  return out;
}

function webhookIdsOf(automation?: Automation): Set<string> {
  const out = new Set<string>();
  for (const trigger of automation?.triggers ?? []) {
    if (trigger.type === 'webhook' && trigger.webhookId) out.add(trigger.webhookId);
  }
  return out;
}

async function loadAutomations(homeId?: string): Promise<Array<{ rowId: string; automation: Automation }>> {
  const out: Array<{ rowId: string; automation: Automation }> = [];
  for (const row of await db.getHcAutomations(homeId)) {
    try {
      const automation = JSON.parse(row.data) as Automation;
      out.push({ rowId: row.id, automation: { ...automation, id: automation.id ?? row.id } });
    } catch {
      // A corrupt row shouldn't hide the rest of the home's automations.
    }
  }
  return out;
}

export async function buildCompileContext(homeId: string, existing?: Automation): Promise<CompileContext> {
  return {
    homeId,
    accessories: indexOf(await listed('accessories.list', homeId, 'accessories')),
    groups: indexOf(await listed('serviceGroups.list', homeId, 'serviceGroups')),
    scenes: indexOf(await listed('scenes.list', homeId, 'scenes')),
    virtuals: await buildVirtualIndex(homeId),
    automations: (await loadAutomations(homeId))
      .map(({ automation }) => ({ id: automation.id, name: automation.name })),
    webhooks: webhookIdsOf(existing),
    preserved: heldIds(existing),
  };
}

function stepIdOf(raw: Raw): string {
  if (!present(raw.id) || raw.id === null || raw.id === '') return newStepId();
  if (typeof raw.id !== 'string' || !STEP_ID.test(raw.id)) {
    throw new Error(`Step id "${raw.id}" must be letters, digits, _ or - (at most 128)`);
  }
  return raw.id;
}

/** id, enabled and note: what every step may carry. */
function compileCommon(raw: Raw, out: Raw): void {
  if (present(raw.enabled) && raw.enabled !== null) {
    if (typeof raw.enabled !== 'boolean') throw new Error('"enabled" must be true or false');
    out.enabled = raw.enabled;
  }
  if (present(raw.note) && raw.note !== null) {
    if (typeof raw.note !== 'string') throw new Error('"note" must be text');
    out.note = raw.note;
  }
}

/** What an action may carry beyond that: a title and an error policy. */
function compileActionCommon(raw: Raw, out: Raw): void {
  compileCommon(raw, out);
  if (present(raw.alias) && raw.alias !== null) {
    if (typeof raw.alias !== 'string') throw new Error('"alias" must be text');
    out.alias = raw.alias;
  }
  if (present(raw.on_error) && raw.on_error !== null) {
    if (!ON_ERROR.includes(raw.on_error)) throw new Error('"on_error" must be "stop", "continue" or "retry"');
    out.onError = raw.on_error;
  }
  if (present(raw.max_retries) && raw.max_retries !== null) {
    if (!Number.isInteger(raw.max_retries) || raw.max_retries < 0) {
      throw new Error('"max_retries" must be a whole number, 0 or more');
    }
    out.maxRetries = raw.max_retries;
  }
  if (present(raw.retry_delay_ms) && raw.retry_delay_ms !== null) {
    if (typeof raw.retry_delay_ms !== 'number' || !Number.isFinite(raw.retry_delay_ms) || raw.retry_delay_ms < 0) {
      throw new Error('"retry_delay_ms" must be a number of milliseconds, 0 or more');
    }
    out.retryDelayMs = raw.retry_delay_ms;
  }
}

function convertValue(prop: string, value: unknown): unknown {
  return isTemplate(value) ? value : convertSimpleValue(prop, value);
}

/** A raw step, kept exactly: the read-back of anything this grammar has no form for. */
function compileRaw(raw: Raw, what: string): Raw {
  const step = raw.step;
  if (!isPlainObject(step) || typeof step.type !== 'string' || typeof step.id !== 'string') {
    throw new Error(`a raw ${what} needs "step": the engine's own {id, type, ...}`);
  }
  return { ...step };
}

/** The accessory (or virtual accessory) a device step names, by `accessory` or `virtual`. */
function resolveTarget(raw: Raw, ctx: CompileContext): { id: string; virtualType?: string } {
  if (present(raw.virtual)) {
    const id = resolveIn(ctx.virtuals, raw.virtual, VIRTUAL, ctx.preserved);
    return { id, virtualType: ctx.virtuals.byId[id]?.type };
  }
  if (isTemplate(raw.accessory)) return { id: raw.accessory };
  try {
    return { id: resolveIn(ctx.accessories, raw.accessory, ACCESSORY, ctx.preserved) };
  } catch (e) {
    // A virtual accessory named as an accessory: it is listed beside real
    // ones in get_state, so this is an easy thing to send.
    if (typeof raw.accessory === 'string' && !ctx.accessories.slugToId[raw.accessory]) {
      const virtual = ctx.virtuals.slugToId[raw.accessory]
        ?? Object.keys(ctx.virtuals.byId).find((id) => id.toLowerCase() === raw.accessory.toLowerCase());
      if (virtual) return { id: virtual, virtualType: ctx.virtuals.byId[virtual]?.type };
    }
    throw e;
  }
}

export function compileTrigger(raw: Raw, ctx: CompileContext): Trigger {
  if (!isPlainObject(raw)) throw new Error('Each trigger must be an object');
  let type = raw.type;
  if (type === 'raw') return compileRaw(raw, 'trigger') as Trigger;

  // Conditions and actions both take `virtual` as a type of their own, so
  // agents reach for it on triggers too. It is a device (or numeric, if a
  // threshold came with it) trigger whose target is engine-owned.
  if (type === 'virtual') {
    const ref = raw.virtual ?? raw.accessory;
    if (!ref) throw new Error('virtual trigger requires "virtual"');
    raw = { ...raw, virtual: ref, accessory: undefined };
    type = present(raw.above) || present(raw.below) ? 'numeric' : 'device';
  }

  const out: Raw = { id: stepIdOf(raw) };

  if (type === 'device' || type === 'numeric') {
    out.type = type === 'numeric' ? 'numeric_state' : 'state';
    let prop = raw.characteristic ?? raw.characteristicType;
    if (present(raw.service_group)) {
      out.serviceGroupId = resolveIn(ctx.groups, raw.service_group, GROUP, ctx.preserved);
    } else {
      if (!present(raw.accessory) && !present(raw.virtual)) {
        throw new Error(`${type} trigger requires "accessory", "virtual" or "service_group"`);
      }
      const target = resolveTarget(raw, ctx);
      out.accessoryId = target.id;
      if (target.virtualType !== undefined || present(raw.virtual)) {
        // A virtual accessory carries exactly one characteristic, decided by
        // its type — a timer emits virtual_timer, a mode virtual_mode. Asking
        // the caller for it invited an answer like "value", which no accessory
        // ever emits: the trigger validated, stored, and could never fire.
        const characteristic = target.virtualType ? VIRTUAL_CHARACTERISTIC[target.virtualType] : undefined;
        if (!characteristic) {
          throw new Error(`Unknown virtual accessory type for ${raw.virtual ?? raw.accessory}: ${target.virtualType ?? 'missing'}`);
        }
        prop = characteristic;
      }
    }
    if (!prop) throw new Error(`${type} trigger requires "characteristic"`);
    out.characteristicType = canonicalCharacteristic(prop);
    if (type === 'numeric') {
      if (!present(raw.above) && !present(raw.below)) {
        throw new Error('numeric trigger requires "above" and/or "below"');
      }
      if (present(raw.above)) out.above = finiteNumber(raw.above, 'above');
      if (present(raw.below)) out.below = finiteNumber(raw.below, 'below');
    } else {
      if (present(raw.to)) out.to = convertValue(prop, raw.to);
      if (present(raw.from)) out.from = convertValue(prop, raw.from);
    }
    if (present(raw.for)) out.for = parseDuration(raw.for, 'trigger.for');
  } else if (type === 'time') {
    if (!raw.at) throw new Error('time trigger requires "at" (HH:MM)');
    out.type = 'time';
    out.at = raw.at;
    if (present(raw.weekdays)) out.weekdays = raw.weekdays;
  } else if (type === 'interval') {
    out.type = 'time_pattern';
    for (const unit of ['hours', 'minutes', 'seconds']) {
      if (!present(raw[unit])) continue;
      if (typeof raw[unit] !== 'string' && typeof raw[unit] !== 'number') {
        throw new Error(`interval trigger "${unit}" must be like "/2", "*" or a number`);
      }
      out[unit] = String(raw[unit]);
    }
    if (out.hours === undefined && out.minutes === undefined && out.seconds === undefined) {
      throw new Error('interval trigger requires at least one of "hours", "minutes", "seconds"');
    }
  } else if (type === 'sun') {
    if (!SUN_EVENTS.includes(raw.event)) throw new Error('sun trigger requires "event": "sunrise" or "sunset"');
    out.type = 'sun';
    out.event = raw.event;
    if (present(raw.offset)) out.offset = parseDuration(raw.offset, 'trigger.offset', true);
  } else if (type === 'webhook') {
    // The id is the address's only lock, so it is never the caller's to pick:
    // one this automation already has is kept (its URL stays the same), and
    // anything else — a new trigger, a copy of another automation's, an old
    // hand-typed one — gets a fresh unguessable id.
    const given = raw.webhook_id ?? raw.webhookId;
    out.type = 'webhook';
    out.webhookId = isWebhookId(given) && ctx.webhooks.has(given) ? given : newWebhookId();
    if (present(raw.allowed_methods)) {
      if (!Array.isArray(raw.allowed_methods)
        || !raw.allowed_methods.every((m: unknown) => typeof m === 'string' && HTTP_METHODS.includes(m.toUpperCase()))) {
        throw new Error('webhook trigger "allowed_methods" must list GET, POST, PUT or DELETE');
      }
      out.allowedMethods = raw.allowed_methods.map((m: string) => m.toUpperCase());
    }
  } else if (type === 'availability') {
    if (!present(raw.accessory)) throw new Error('availability trigger requires "accessory"');
    out.type = 'device_availability';
    out.accessoryId = resolveTarget(raw, ctx).id;
    const to = raw.to ?? 'unavailable';
    if (to !== 'unavailable' && to !== 'available') {
      throw new Error('availability trigger "to" must be "unavailable" or "available"');
    }
    out.to = to;
    if (present(raw.for)) out.for = parseDuration(raw.for, 'trigger.for');
  } else if (type === 'event') {
    if (typeof raw.event_type !== 'string' || !raw.event_type) throw new Error('event trigger requires "event_type"');
    out.type = 'event';
    out.eventType = raw.event_type;
    if (present(raw.event_data)) {
      if (!isPlainObject(raw.event_data)) throw new Error('"event_data" must be an object');
      out.eventData = raw.event_data;
    }
  } else if (type === 'system') {
    if (!SYSTEM_EVENTS.includes(raw.event)) {
      throw new Error(`system trigger "event" must be one of [${SYSTEM_EVENTS.join(', ')}]`);
    }
    out.type = 'system';
    out.event = raw.event;
  } else if (type === 'template') {
    if (typeof raw.expression !== 'string' || !raw.expression) throw new Error('template trigger requires "expression"');
    out.type = 'template';
    out.expression = raw.expression;
    if (present(raw.for)) out.for = parseDuration(raw.for, 'trigger.for');
  } else {
    throw new Error(`Unsupported trigger type: ${type}. Supported: [${TRIGGER_TYPES.join(', ')}]`);
  }

  compileCommon(raw, out);
  return out as Trigger;
}

export function compileTriggers(raw: Raw[], ctx: CompileContext): Trigger[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('At least one trigger is required');
  }
  return raw.map((t) => compileTrigger(t, ctx));
}

export function compileCondition(raw: Raw, ctx: CompileContext): Condition | ConditionBlock {
  if (!isPlainObject(raw)) throw new Error('Each condition must be an object');
  // Nested block: {"operator": "or", "conditions": [...]}
  if (present(raw.operator)) {
    const operator = String(raw.operator).toLowerCase();
    if (!['and', 'or', 'not'].includes(operator)) {
      throw new Error(`Unsupported condition operator: ${raw.operator}. Supported: [and, or, not]`);
    }
    const nested = Array.isArray(raw.conditions) ? raw.conditions : [];
    return {
      operator: operator as ConditionBlock['operator'],
      conditions: nested.map((c: Raw) => compileCondition(c, ctx)),
    };
  }

  const type = raw.type;
  if (type === 'raw') return compileRaw(raw, 'condition') as Condition;
  const out: Raw = { id: stepIdOf(raw) };

  if (type === 'device' || type === 'numeric') {
    if (!present(raw.accessory) && !present(raw.virtual)) {
      throw new Error(`${type} condition requires "accessory"`);
    }
    const target = resolveTarget(raw, ctx);
    let prop = raw.characteristic ?? raw.characteristicType;
    if (!prop && target.virtualType) prop = VIRTUAL_CHARACTERISTIC[target.virtualType];
    if (!prop) throw new Error(`${type} condition requires "characteristic"`);
    out.type = type === 'numeric' ? 'numeric_state' : 'state';
    out.accessoryId = target.id;
    out.characteristicType = canonicalCharacteristic(prop);
    if (type === 'numeric') {
      if (!present(raw.above) && !present(raw.below)) {
        throw new Error('numeric condition requires "above" and/or "below"');
      }
      if (present(raw.above)) out.above = finiteNumber(raw.above, 'above');
      if (present(raw.below)) out.below = finiteNumber(raw.below, 'below');
    } else {
      if (raw.value === undefined) throw new Error('device condition requires "value"');
      out.value = convertValue(prop, raw.value);
    }
  } else if (type === 'virtual') {
    // A virtual accessory is read through the expression layer — the same
    // virtual('<id>') call the visual editor emits.
    const ref = raw.virtual ?? raw.accessory;
    if (!ref) throw new Error('virtual condition requires "virtual"');
    const id = resolveIn(ctx.virtuals, ref, VIRTUAL, ctx.preserved);
    if (!present(raw.equals) && !present(raw.above) && !present(raw.below)) {
      throw new Error('virtual condition requires "equals", "above" or "below"');
    }
    const parts: string[] = [];
    if (present(raw.equals)) parts.push(`virtual('${id}') == ${JSON.stringify(raw.equals)}`);
    if (present(raw.above)) parts.push(`virtual('${id}') > ${finiteNumber(raw.above, 'above')}`);
    if (present(raw.below)) parts.push(`virtual('${id}') < ${finiteNumber(raw.below, 'below')}`);
    out.type = 'template';
    out.expression = parts.join(' and ');
  } else if (type === 'time') {
    out.type = 'time';
    for (const key of ['after', 'before', 'weekdays']) {
      if (present(raw[key])) out[key] = raw[key];
    }
    if (!present(raw.after) && !present(raw.before) && !present(raw.weekdays)) {
      throw new Error('time condition requires at least one of "after", "before", "weekdays"');
    }
  } else if (type === 'sun') {
    out.type = 'sun';
    for (const key of ['after', 'before']) {
      if (!present(raw[key])) continue;
      if (!SUN_EVENTS.includes(raw[key])) throw new Error(`sun condition "${key}" must be "sunrise" or "sunset"`);
      out[key] = raw[key];
    }
    if (!present(raw.after) && !present(raw.before)) {
      throw new Error('sun condition requires "after" and/or "before" ("sunrise"/"sunset")');
    }
    if (present(raw.after_offset)) out.afterOffset = parseDuration(raw.after_offset, 'condition.after_offset', true);
    if (present(raw.before_offset)) out.beforeOffset = parseDuration(raw.before_offset, 'condition.before_offset', true);
  } else if (type === 'template') {
    if (!raw.expression) throw new Error('template condition requires "expression"');
    out.type = 'template';
    out.expression = raw.expression;
  } else if (type === 'trigger') {
    if (typeof raw.trigger !== 'string' || !raw.trigger) {
      throw new Error('trigger condition requires "trigger": the id of one of this automation\'s triggers');
    }
    out.type = 'trigger';
    out.triggerId = raw.trigger;
  } else {
    throw new Error(`Unsupported condition type: ${type}. Supported: [${CONDITION_TYPES.join(', ')}]`);
  }

  compileCommon(raw, out);
  return out as Condition;
}

/**
 * A condition list: all of it must pass.
 *
 * A list holding one {operator, conditions} block and nothing else is that
 * block — which is how a condition that is an OR (or a NOT) as a whole is
 * written, and how one is read back. A list is the only shape the cloud's tool
 * schema can take, so it is the only shape either edition reads back; a bare
 * block is accepted too, since it cannot mean anything else.
 */
export function compileConditionList(raw: unknown, ctx: CompileContext, field = 'conditions'): ConditionBlock {
  if (!present(raw)) return { operator: 'and', conditions: [] };
  if (isBlock(raw)) return compileCondition(raw, ctx) as ConditionBlock;
  if (!Array.isArray(raw)) throw new Error(`"${field}" must be a list of conditions`);
  if (raw.length === 1 && isBlock(raw[0])) return compileCondition(raw[0], ctx) as ConditionBlock;
  return { operator: 'and', conditions: raw.map((c: Raw) => compileCondition(c, ctx)) };
}

/** A step that branches or loops on a condition needs one: the engine will not run it without. */
function requireConditions(block: ConditionBlock, what: string): ConditionBlock {
  if (block.conditions.length === 0) throw new Error(`${what} requires at least one condition`);
  return block;
}

/** Kept for callers that compile an automation's top-level conditions. */
export function compileConditionBlock(raw: unknown, ctx: CompileContext): ConditionBlock {
  return compileConditionList(raw, ctx);
}

function compileStepList(raw: unknown, ctx: CompileContext, field: string): Action[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error(`"${field}" must be a list of steps`);
  const out: Action[] = [];
  for (const one of raw) out.push(...compileAction(one, ctx));
  return out;
}

function resolveAutomationRef(ref: unknown, ctx: CompileContext): string {
  if (typeof ref !== 'string' || !ref.trim()) throw new Error('"automation" must be an automation id or name');
  const wanted = ref.trim().toLowerCase();
  const byId = ctx.automations.find((a) => a.id.toLowerCase() === wanted);
  if (byId) return byId.id;
  const byName = ctx.automations.filter((a) => (a.name ?? '').trim().toLowerCase() === wanted);
  if (byName.length === 1) return byName[0].id;
  if (byName.length > 1) {
    throw new Error(`Ambiguous automation: ${ref}. Use its id: [${byName.map((a) => a.id).join(', ')}]`);
  }
  if (ctx.preserved.has(ref.toUpperCase())) return ref;
  throw new Error(
    `Homecast automation not found: ${ref}. Available: [${ctx.automations.map((a) => a.name).join(', ')}]`,
  );
}

function resolveScene(ref: unknown, ctx: CompileContext): string {
  if (typeof ref !== 'string' || !ref.trim()) throw new Error('scene action requires "scene"');
  const wanted = ref.trim().toLowerCase();
  for (const [id, entry] of Object.entries(ctx.scenes.byId)) {
    if (id.toLowerCase() === wanted || entry.name.trim().toLowerCase() === wanted) {
      return ctx.scenes.slugToId[entry.slug] ?? id;
    }
  }
  if (ctx.preserved.has(ref.toUpperCase())) return ref;
  const available = [...new Set(Object.values(ctx.scenes.byId).map((s) => s.name))];
  throw new Error(`Scene not found: ${ref}. Available: [${available.join(', ')}]`);
}

function compileHttpAuth(raw: unknown): Raw {
  if (!isPlainObject(raw)) throw new Error('http "auth" must be an object');
  if (raw.type === 'bearer' && typeof raw.token === 'string') return { type: 'bearer', token: raw.token };
  if (raw.type === 'api_key' && typeof raw.header === 'string' && typeof raw.value === 'string') {
    return { type: 'api_key', header: raw.header, value: raw.value };
  }
  if (raw.type === 'basic' && typeof raw.username === 'string' && typeof raw.password === 'string') {
    return { type: 'basic', username: raw.username, password: raw.password };
  }
  throw new Error('http "auth" must be {"type":"bearer","token"}, {"type":"api_key","header","value"} or {"type":"basic","username","password"}');
}

function optionalTimeoutFields(raw: Raw, out: Raw, ctx: CompileContext, what: string): void {
  if (present(raw.timeout)) out.timeout = parseDuration(raw.timeout, `${what}.timeout`);
  if (present(raw.continue_on_timeout)) {
    if (typeof raw.continue_on_timeout !== 'boolean') throw new Error('"continue_on_timeout" must be true or false');
    out.continueOnTimeout = raw.continue_on_timeout;
  }
  if (present(raw.on_timeout)) out.onTimeout = compileStepList(raw.on_timeout, ctx, 'on_timeout');
}

export function compileAction(raw: Raw, ctx: CompileContext): Action[] {
  if (!isPlainObject(raw)) throw new Error('Each action must be an object');
  const type = raw.type ?? (present(raw.accessory) || present(raw.service_group) ? 'device' : undefined);
  if (type === 'raw') return [compileRaw(raw, 'action') as Action];

  if (type === 'device') {
    // Reserved names are all snake_case, and a camelCased `serviceGroup` would
    // otherwise read as a characteristic to write.
    const props = Object.keys(raw).filter((k) => !DEVICE_RESERVED.has(snakeCaseProp(k)));
    if (props.length === 0) {
      throw new Error('device action requires at least one property to set (e.g. on, brightness, cool_target)');
    }
    if (props.length > 1 && present(raw.id) && raw.id !== null && raw.id !== '') {
      throw new Error('A device action with an "id" sets one property: give each property its own step');
    }
    // One property per engine action: SetCharacteristicAction writes a single
    // characteristic, so {accessory, on, brightness} becomes two actions.
    let target: Raw;
    if (present(raw.service_group)) {
      target = { type: 'set_service_group', groupId: resolveIn(ctx.groups, raw.service_group, GROUP, ctx.preserved) };
    } else {
      if (!present(raw.accessory) && !present(raw.virtual)) {
        throw new Error('device action requires "accessory" or "service_group"');
      }
      target = { type: 'set_characteristic', accessoryId: resolveTarget(raw, ctx).id };
    }
    return props.map((prop) => {
      const out: Raw = { id: stepIdOf(raw), ...target, characteristicType: canonicalCharacteristic(prop),
        value: convertValue(prop, raw[prop]) };
      if (target.type === 'set_service_group') out.homeId = ctx.homeId;
      compileActionCommon(raw, out);
      return out as Action;
    });
  }

  const out: Raw = { id: stepIdOf(raw) };

  if (type === 'virtual') {
    const ref = raw.virtual ?? raw.accessory;
    if (!ref) throw new Error('virtual action requires "virtual"');
    const operation = raw.operation ?? 'set';
    if (!VIRTUAL_OPERATIONS.includes(operation)) {
      throw new Error(`Unsupported virtual operation: ${operation}. Supported: [${VIRTUAL_OPERATIONS.join(', ')}]`);
    }
    if (operation === 'set' && raw.value === undefined) {
      throw new Error('virtual action with operation "set" requires "value"');
    }
    out.type = 'virtual';
    out.accessoryId = resolveIn(ctx.virtuals, ref, VIRTUAL, ctx.preserved);
    out.operation = operation;
    if (raw.value !== undefined) out.value = raw.value;
    if (present(raw.duration)) out.duration = parseDuration(raw.duration, 'action.duration');
    if (present(raw.step)) out.step = finiteNumber(raw.step, 'step');
  } else if (type === 'scene') {
    out.type = 'execute_scene';
    out.sceneId = resolveScene(raw.scene, ctx);
    out.homeId = ctx.homeId;
  } else if (type === 'delay') {
    const source = present(raw.duration) ? raw.duration : raw.seconds;
    if (!present(source)) throw new Error('delay action requires "seconds" or "duration"');
    out.type = 'delay';
    out.duration = parseDuration(source, 'action.duration');
  } else if (type === 'notify') {
    if (!raw.message) throw new Error('notify action requires "message"');
    out.type = 'notify';
    out.message = raw.message;
    if (present(raw.title)) out.title = raw.title;
    if (present(raw.icon)) out.icon = raw.icon;
    if (present(raw.icon_color)) out.iconColor = raw.icon_color;
    if (present(raw.data)) {
      if (!isPlainObject(raw.data)) throw new Error('notify "data" must be an object');
      out.data = raw.data;
    }
  } else if (type === 'agent') {
    if (typeof raw.prompt !== 'string' || !raw.prompt.trim()) {
      throw new Error('agent action requires "prompt"');
    }
    // Read-only unless control is asked for by name: an unattended step that
    // can change the home is something to opt into, never to arrive at through
    // a typo.
    const access = !present(raw.access) ? 'read' : raw.access;
    if (access !== 'read' && access !== 'control') {
      throw new Error('agent action "access" must be "read" or "control"');
    }
    out.type = 'agent';
    out.prompt = raw.prompt;
    out.access = access;
  } else if (type === 'http') {
    if (typeof raw.url !== 'string' || !raw.url.trim()) throw new Error('http action requires "url"');
    out.type = 'fire_webhook';
    out.url = raw.url;
    if (present(raw.method)) {
      const method = typeof raw.method === 'string' ? raw.method.toUpperCase() : '';
      if (!HTTP_METHODS.includes(method)) throw new Error('http "method" must be GET, POST, PUT or DELETE');
      out.method = method;
    }
    if (present(raw.headers)) {
      if (!isPlainObject(raw.headers) || !Object.values(raw.headers).every((v) => typeof v === 'string')) {
        throw new Error('http "headers" must be an object of text values');
      }
      out.headers = raw.headers;
    }
    if (present(raw.body)) out.body = raw.body;
    if (present(raw.auth)) out.auth = compileHttpAuth(raw.auth);
  } else if (type === 'code') {
    if (typeof raw.code !== 'string' || !raw.code.trim()) throw new Error('code action requires "code"');
    out.type = 'code';
    out.code = raw.code;
    if (present(raw.timeout)) out.timeout = finiteNumber(raw.timeout, 'timeout');
  } else if (type === 'if') {
    if (!present(raw.conditions)) throw new Error('if action requires "conditions"');
    out.type = 'if_then_else';
    out.condition = requireConditions(compileConditionList(raw.conditions, ctx), 'if action');
    out.then = compileStepList(raw.then, ctx, 'then');
    if (present(raw.else)) out.else = compileStepList(raw.else, ctx, 'else');
  } else if (type === 'choose') {
    if (!Array.isArray(raw.choices) || raw.choices.length === 0) {
      throw new Error('choose action requires "choices": a list of {conditions, actions}');
    }
    out.type = 'choose';
    out.choices = raw.choices.map((choice: unknown) => {
      if (!isPlainObject(choice)) throw new Error('Each choice must be {conditions, actions}');
      const branch: Raw = {};
      if (present(choice.alias)) branch.alias = choice.alias;
      branch.conditions = compileConditionList(choice.conditions, ctx);
      branch.actions = compileStepList(choice.actions, ctx, 'actions');
      return branch;
    });
    if (present(raw.default)) out.default = compileStepList(raw.default, ctx, 'default');
  } else if (type === 'parallel') {
    if (!Array.isArray(raw.branches) || raw.branches.length === 0) {
      throw new Error('parallel action requires "branches": a list of step lists');
    }
    out.type = 'parallel';
    out.branches = raw.branches.map((branch: unknown) => compileStepList(branch, ctx, 'branches'));
  } else if (type === 'repeat') {
    if (!REPEAT_MODES.includes(raw.mode)) {
      throw new Error(`repeat action "mode" must be one of [${REPEAT_MODES.join(', ')}]`);
    }
    out.type = 'repeat';
    out.mode = raw.mode;
    if (raw.mode === 'count') {
      if (!Number.isInteger(raw.count) || raw.count < 0) throw new Error('repeat "count" must be a whole number');
    }
    if (present(raw.count)) out.count = raw.count;
    if (raw.mode === 'while' && !present(raw.while)) throw new Error('repeat "while" needs "while": conditions');
    if (raw.mode === 'until' && !present(raw.until)) throw new Error('repeat "until" needs "until": conditions');
    if (present(raw.while)) out.whileCondition = requireConditions(compileConditionList(raw.while, ctx, 'while'), 'repeat "while"');
    if (present(raw.until)) out.untilCondition = requireConditions(compileConditionList(raw.until, ctx, 'until'), 'repeat "until"');
    if (raw.mode === 'for_each' && !Array.isArray(raw.items)) throw new Error('repeat "for_each" needs "items": a list');
    if (present(raw.items)) {
      if (!Array.isArray(raw.items)) throw new Error('repeat "items" must be a list');
      out.forEachItems = raw.items;
    }
    out.sequence = compileStepList(raw.actions, ctx, 'actions');
  } else if (type === 'wait') {
    out.type = 'wait_for_trigger';
    if (present(raw.trigger)) out.triggers = [compileTrigger(raw.trigger, ctx)];
    else if (Array.isArray(raw.triggers)) out.triggers = raw.triggers.map((t: Raw) => compileTrigger(t, ctx));
    else throw new Error('wait action requires "trigger": what to wait for (same form as a trigger)');
    optionalTimeoutFields(raw, out, ctx, 'wait');
  } else if (type === 'wait_template') {
    if (typeof raw.expression !== 'string' || !raw.expression) throw new Error('wait_template action requires "expression"');
    out.type = 'wait_for_template';
    out.expression = raw.expression;
    optionalTimeoutFields(raw, out, ctx, 'wait_template');
  } else if (type === 'variables') {
    if (!isPlainObject(raw.variables)) throw new Error('variables action requires "variables": an object');
    out.type = 'variables';
    out.variables = raw.variables;
  } else if (type === 'stop') {
    out.type = 'stop';
    if (present(raw.reason)) out.reason = raw.reason;
    if (present(raw.error)) {
      if (typeof raw.error !== 'boolean') throw new Error('stop "error" must be true or false');
      out.error = raw.error;
    }
    if (present(raw.response_variable)) out.responseVariable = raw.response_variable;
  } else if (type === 'call') {
    out.type = 'call_script';
    out.scriptId = resolveAutomationRef(raw.automation, ctx);
    if (present(raw.variables)) {
      if (!isPlainObject(raw.variables)) throw new Error('call "variables" must be an object');
      out.variables = raw.variables;
    }
    if (present(raw.response_variable)) out.responseVariable = raw.response_variable;
  } else if (type === 'toggle_automation') {
    if (!TOGGLE_ACTIONS.includes(raw.action)) {
      throw new Error(`toggle_automation "action" must be one of [${TOGGLE_ACTIONS.join(', ')}]`);
    }
    out.type = 'toggle_automation';
    out.automationId = resolveAutomationRef(raw.automation, ctx);
    out.action = raw.action;
  } else if (type === 'event') {
    if (typeof raw.event_type !== 'string' || !raw.event_type) throw new Error('event action requires "event_type"');
    out.type = 'fire_event';
    out.eventType = raw.event_type;
    if (present(raw.event_data)) {
      if (!isPlainObject(raw.event_data)) throw new Error('"event_data" must be an object');
      out.eventData = raw.event_data;
    }
  } else if (type === 'merge') {
    const mode = raw.mode ?? 'append';
    if (!MERGE_MODES.includes(mode)) throw new Error(`merge "mode" must be one of [${MERGE_MODES.join(', ')}]`);
    if (!Array.isArray(raw.inputs) || !raw.inputs.every((i: unknown) => typeof i === 'string')) {
      throw new Error('merge action requires "inputs": the ids of the steps to merge');
    }
    out.type = 'merge';
    out.mode = mode;
    if (present(raw.combine_key)) out.combineKey = raw.combine_key;
    out.inputIds = raw.inputs;
  } else {
    throw new Error(`Unsupported action type: ${type}. Supported: [${ACTION_TYPES.join(', ')}]`);
  }

  compileActionCommon(raw, out);
  return [out as Action];
}

export function compileActions(raw: Raw[], ctx: CompileContext): Action[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('At least one action is required');
  }
  return compileStepList(raw, ctx, 'actions');
}

function validateMode(mode?: string): void {
  if (mode && !AUTOMATION_MODES.includes(mode as AutomationMode)) {
    throw new Error(`Unsupported mode: ${mode}. Supported: [${AUTOMATION_MODES.join(', ')}]`);
  }
}

/**
 * Every step of an automation, nested ones included, for the checks that span
 * the whole thing.
 */
function eachStep(automation: Pick<Automation, 'triggers' | 'conditions' | 'actions'>,
  visit: (step: Raw, kind: 'trigger' | 'condition' | 'action') => void): void {
  const triggers = (list: unknown): void => {
    for (const t of Array.isArray(list) ? list : []) visit(t, 'trigger');
  };
  const conditions = (node: unknown): void => {
    if (!isPlainObject(node)) return;
    if (present(node.operator)) { for (const c of node.conditions ?? []) conditions(c); return; }
    visit(node, 'condition');
  };
  const actions = (list: unknown): void => {
    for (const a of Array.isArray(list) ? list : []) {
      if (!isPlainObject(a)) continue;
      visit(a, 'action');
      if (a.condition) conditions(a.condition);
      actions(a.then); actions(a.else); actions(a.default); actions(a.sequence); actions(a.onTimeout);
      for (const choice of a.choices ?? []) { conditions(choice.conditions); actions(choice.actions); }
      for (const branch of a.branches ?? []) actions(branch);
      if (a.whileCondition) conditions(a.whileCondition);
      if (a.untilCondition) conditions(a.untilCondition);
      triggers(a.type === 'wait_for_trigger' ? a.triggers : undefined);
    }
  };
  triggers(automation.triggers);
  conditions(automation.conditions);
  actions(automation.actions);
}

/**
 * Checks that only make sense across the whole automation.
 *
 * A step id must name one step: `{{ nodes.<id> }}` and a merge's inputs look
 * it up. The editor serializes a step that both branches of an IF lead to into
 * both branches, under one id, so the same id is allowed twice when the two
 * steps are identical — it is still one step. And what a condition or a merge
 * points at has to exist.
 */
export function validateAutomation(automation: Pick<Automation, 'triggers' | 'conditions' | 'actions'>): void {
  const seen = new Map<string, string>();
  const triggerIds = new Set((automation.triggers ?? []).map((t) => t.id));
  eachStep(automation, (step) => {
    if (typeof step.id !== 'string') return;
    const signature = JSON.stringify(step);
    const before = seen.get(step.id);
    if (before !== undefined && before !== signature) {
      throw new Error(`Step id "${step.id}" is used for two different steps; ids must be unique`);
    }
    seen.set(step.id, signature);
  });
  eachStep(automation, (step, kind) => {
    if (kind === 'condition' && step.type === 'trigger' && !triggerIds.has(step.triggerId)) {
      throw new Error(`trigger condition names trigger "${step.triggerId}", which this automation does not have`);
    }
    if (kind === 'action' && step.type === 'merge') {
      for (const input of step.inputIds ?? []) {
        if (!seen.has(input)) throw new Error(`merge input "${input}" is not a step in this automation`);
      }
    }
  });
}

export async function compileAutomation(args: {
  homeId: string;
  name: string;
  triggers: Raw[];
  conditions?: unknown;
  actions: Raw[];
  enabled?: boolean;
  mode?: string;
  description?: string;
  existing?: Automation;
  ctx?: CompileContext;
}): Promise<Automation> {
  const ctx = args.ctx ?? await buildCompileContext(args.homeId, args.existing);
  validateMode(args.mode);

  const triggers = compileTriggers(args.triggers, ctx);
  const actions = compileActions(args.actions, ctx);
  const conditions = compileConditionList(args.conditions ?? [], ctx);

  const now = new Date().toISOString();
  const automation: Automation = {
    id: args.existing?.id ?? randomUUID(),
    name: args.name,
    description: args.description ?? args.existing?.description,
    homeId: args.homeId,
    enabled: args.enabled ?? args.existing?.enabled ?? true,
    mode: (args.mode || undefined) as AutomationMode ?? args.existing?.mode ?? 'single',
    triggers,
    conditions,
    actions,
    metadata: {
      createdAt: args.existing?.metadata?.createdAt ?? now,
      updatedAt: now,
      lastTriggeredAt: args.existing?.metadata?.lastTriggeredAt,
      triggerCount: args.existing?.metadata?.triggerCount ?? 0,
    },
    // No uiState: the editor lays out an automation that arrives without one.
    uiState: undefined,
  };
  validateAutomation(automation);
  return automation;
}

/**
 * The layout an automation keeps once its steps have been recompiled: the
 * person's sticky notes, and nothing drawn for steps that may no longer be
 * there.
 */
export function layoutAfterRecompile(uiState: Automation['uiState']): Automation['uiState'] {
  const notes = uiState?.stickyNotes;
  return notes && notes.length > 0 ? { stickyNotes: notes } : undefined;
}

// ============================================================
// Describe: Automation → the MCP grammar (get_hc_automations)
// ============================================================

export interface DescribeContext {
  accessories: NamedIndex;
  groups: NamedIndex;
  scenes: NamedIndex;
  virtuals: NamedIndex;
  /** Where webhook URLs are served; empty if it could not be learned. */
  webhookOrigin: string;
}

/** The key for an id, or the id itself if this home has no such thing. */
function keyFor(index: NamedIndex, id: unknown): unknown {
  if (typeof id !== 'string') return id;
  return index.byId[id]?.slug ?? index.byId[id.toUpperCase()]?.slug ?? id;
}

function describeCommon(step: Raw, out: Raw): void {
  if (present(step.enabled)) out.enabled = step.enabled;
  if (present(step.note)) out.note = step.note;
}

function describeActionCommon(step: Raw, out: Raw): void {
  describeCommon(step, out);
  if (present(step.alias)) out.alias = step.alias;
  if (present(step.onError)) out.on_error = step.onError;
  if (present(step.maxRetries)) out.max_retries = step.maxRetries;
  if (present(step.retryDelayMs)) out.retry_delay_ms = step.retryDelayMs;
}

/** A device step's target: an accessory, a virtual accessory or a group. */
function describeTarget(step: Raw, out: Raw, ctx: DescribeContext, virtualKey: boolean): void {
  if (present(step.serviceGroupId)) {
    out.service_group = keyFor(ctx.groups, step.serviceGroupId);
  } else if (typeof step.accessoryId === 'string' && ctx.virtuals.byId[step.accessoryId]) {
    out[virtualKey ? 'virtual' : 'accessory'] = keyFor(ctx.virtuals, step.accessoryId);
  } else if (present(step.accessoryId)) {
    out.accessory = keyFor(ctx.accessories, step.accessoryId);
  }
}

export function describeTrigger(t: Raw, ctx: DescribeContext): Raw {
  const out: Raw = { id: t.id };
  switch (t.type) {
    case 'state':
    case 'numeric_state':
      out.type = t.type === 'numeric_state' ? 'numeric' : 'device';
      describeTarget(t, out, ctx, true);
      {
        const compared = Object.fromEntries(['to', 'from'].filter((k) => present(t[k])).map((k) => [k, t[k]]));
        const [characteristic, values] = describeValues(t.characteristicType ?? '', compared);
        Object.assign(out, { characteristic }, values);
      }
      for (const k of ['above', 'below', 'for']) if (present(t[k])) out[k] = t[k];
      break;
    case 'time':
      out.type = 'time';
      out.at = t.at;
      if (present(t.weekdays)) out.weekdays = t.weekdays;
      break;
    case 'time_pattern':
      out.type = 'interval';
      for (const k of ['hours', 'minutes', 'seconds']) if (present(t[k])) out[k] = t[k];
      break;
    case 'sun':
      out.type = 'sun';
      out.event = t.event;
      if (present(t.offset)) out.offset = t.offset;
      break;
    case 'webhook':
      out.type = 'webhook';
      out.webhook_id = t.webhookId;
      if (present(t.allowedMethods)) out.allowed_methods = t.allowedMethods;
      out.url = isWebhookId(t.webhookId) && ctx.webhookOrigin ? webhookUrlAt(ctx.webhookOrigin, t.webhookId) : null;
      break;
    case 'device_availability':
      out.type = 'availability';
      describeTarget(t, out, ctx, false);
      out.to = t.to;
      if (present(t.for)) out.for = t.for;
      break;
    case 'event':
      out.type = 'event';
      out.event_type = t.eventType;
      if (present(t.eventData)) out.event_data = t.eventData;
      break;
    case 'system':
      out.type = 'system';
      out.event = t.event;
      break;
    case 'template':
      out.type = 'template';
      out.expression = t.expression;
      if (present(t.for)) out.for = t.for;
      break;
    default:
      return { type: 'raw', step: t };
  }
  describeCommon(t, out);
  return out;
}

export function describeCondition(c: Raw, ctx: DescribeContext): Raw {
  if (present(c.operator)) {
    return { operator: c.operator, conditions: (c.conditions ?? []).map((n: Raw) => describeCondition(n, ctx)) };
  }
  const out: Raw = { id: c.id };
  switch (c.type) {
    case 'state':
    case 'numeric_state':
      out.type = c.type === 'numeric_state' ? 'numeric' : 'device';
      describeTarget(c, out, ctx, true);
      {
        const [characteristic, values] = describeValues(c.characteristicType ?? '', c.value === undefined ? {} : { value: c.value });
        Object.assign(out, { characteristic }, values);
      }
      for (const k of ['above', 'below']) if (present(c[k])) out[k] = c[k];
      break;
    case 'time':
      out.type = 'time';
      for (const k of ['after', 'before', 'weekdays']) if (present(c[k])) out[k] = c[k];
      break;
    case 'sun':
      out.type = 'sun';
      for (const k of ['after', 'before']) if (present(c[k])) out[k] = c[k];
      if (present(c.afterOffset)) out.after_offset = c.afterOffset;
      if (present(c.beforeOffset)) out.before_offset = c.beforeOffset;
      break;
    case 'template':
      out.type = 'template';
      out.expression = c.expression;
      break;
    case 'trigger':
      out.type = 'trigger';
      out.trigger = c.triggerId;
      break;
    default:
      return { type: 'raw', step: c };
  }
  describeCommon(c, out);
  return out;
}

/**
 * An AND root as the list of what it holds; any other root — or an AND whose
 * only member is a block, which would read the same — as a list of just itself.
 */
export function describeConditionList(block: Raw | undefined, ctx: DescribeContext): Raw[] {
  if (!block) return [];
  const members: Raw[] = block.conditions ?? [];
  const andRoot = !present(block.operator) || block.operator === 'and';
  if (andRoot && !(members.length === 1 && isBlock(members[0]))) {
    return members.map((c) => describeCondition(c, ctx));
  }
  return [describeCondition(block, ctx)];
}

function describeSteps(list: unknown, ctx: DescribeContext): Raw[] {
  return (Array.isArray(list) ? list : []).map((a: Raw) => describeAction(a, ctx));
}

function describeTimeoutFields(a: Raw, out: Raw, ctx: DescribeContext): void {
  if (present(a.timeout)) out.timeout = a.timeout;
  if (present(a.continueOnTimeout)) out.continue_on_timeout = a.continueOnTimeout;
  if (present(a.onTimeout)) out.on_timeout = describeSteps(a.onTimeout, ctx);
}

export function describeAction(a: Raw, ctx: DescribeContext): Raw {
  const out: Raw = { id: a.id };
  switch (a.type) {
    case 'set_characteristic':
    case 'set_service_group':
      out.type = 'device';
      if (a.type === 'set_service_group') out.service_group = keyFor(ctx.groups, a.groupId);
      else describeTarget(a, out, ctx, false);
      {
        const [prop, written] = describeValues(a.characteristicType ?? '', { value: a.value });
        out[prop] = written.value;
      }
      break;
    case 'virtual':
      out.type = 'virtual';
      out.virtual = keyFor(ctx.virtuals, a.accessoryId);
      out.operation = a.operation;
      for (const k of ['value', 'duration', 'step']) if (k === 'value' ? a[k] !== undefined : present(a[k])) out[k] = a[k];
      break;
    case 'execute_scene':
      out.type = 'scene';
      out.scene = ctx.scenes.byId[a.sceneId]?.name ?? ctx.scenes.byId[String(a.sceneId).toUpperCase()]?.name ?? a.sceneId;
      break;
    case 'delay':
      out.type = 'delay';
      out.duration = a.duration;
      break;
    case 'notify':
      out.type = 'notify';
      out.message = a.message;
      if (present(a.title)) out.title = a.title;
      if (present(a.icon)) out.icon = a.icon;
      if (present(a.iconColor)) out.icon_color = a.iconColor;
      if (present(a.data)) out.data = a.data;
      break;
    case 'agent':
      out.type = 'agent';
      out.prompt = a.prompt;
      out.access = a.access === 'control' ? 'control' : 'read';
      break;
    case 'fire_webhook':
      out.type = 'http';
      out.url = a.url;
      for (const k of ['method', 'headers', 'body', 'auth']) if (present(a[k])) out[k] = a[k];
      break;
    case 'code':
      out.type = 'code';
      out.code = a.code;
      if (present(a.timeout)) out.timeout = a.timeout;
      break;
    case 'if_then_else':
      out.type = 'if';
      out.conditions = describeConditionList(a.condition, ctx);
      out.then = describeSteps(a.then, ctx);
      if (present(a.else)) out.else = describeSteps(a.else, ctx);
      break;
    case 'choose':
      out.type = 'choose';
      out.choices = (a.choices ?? []).map((choice: Raw) => ({
        ...(present(choice.alias) ? { alias: choice.alias } : {}),
        conditions: describeConditionList(choice.conditions, ctx),
        actions: describeSteps(choice.actions, ctx),
      }));
      if (present(a.default)) out.default = describeSteps(a.default, ctx);
      break;
    case 'parallel':
      out.type = 'parallel';
      out.branches = (a.branches ?? []).map((branch: unknown) => describeSteps(branch, ctx));
      break;
    case 'repeat':
      out.type = 'repeat';
      out.mode = a.mode;
      if (present(a.count)) out.count = a.count;
      if (present(a.whileCondition)) out.while = describeConditionList(a.whileCondition, ctx);
      if (present(a.untilCondition)) out.until = describeConditionList(a.untilCondition, ctx);
      if (present(a.forEachItems)) out.items = a.forEachItems;
      out.actions = describeSteps(a.sequence, ctx);
      break;
    case 'wait_for_trigger': {
      out.type = 'wait';
      const waited = (Array.isArray(a.triggers) ? a.triggers : []).map((t: Raw) => describeTrigger(t, ctx));
      if (waited.length === 1) out.trigger = waited[0];
      else out.triggers = waited;
      describeTimeoutFields(a, out, ctx);
      break;
    }
    case 'wait_for_template':
      out.type = 'wait_template';
      out.expression = a.expression;
      describeTimeoutFields(a, out, ctx);
      break;
    case 'variables':
      out.type = 'variables';
      out.variables = a.variables;
      break;
    case 'stop':
      out.type = 'stop';
      if (present(a.reason)) out.reason = a.reason;
      if (present(a.error)) out.error = a.error;
      if (present(a.responseVariable)) out.response_variable = a.responseVariable;
      break;
    case 'call_script':
      out.type = 'call';
      out.automation = a.scriptId;
      if (present(a.variables)) out.variables = a.variables;
      if (present(a.responseVariable)) out.response_variable = a.responseVariable;
      break;
    case 'toggle_automation':
      out.type = 'toggle_automation';
      out.automation = a.automationId;
      out.action = a.action;
      break;
    case 'fire_event':
      out.type = 'event';
      out.event_type = a.eventType;
      if (present(a.eventData)) out.event_data = a.eventData;
      break;
    case 'merge':
      out.type = 'merge';
      out.mode = a.mode;
      if (present(a.combineKey)) out.combine_key = a.combineKey;
      out.inputs = a.inputIds ?? [];
      break;
    default:
      return { type: 'raw', step: a };
  }
  describeActionCommon(a, out);
  return out;
}

export function describeAutomation(automation: Automation, ctx: DescribeContext): Record<string, unknown> {
  return {
    id: automation.id,
    name: automation.name,
    description: automation.description ?? null,
    enabled: automation.enabled ?? true,
    mode: automation.mode || 'single',
    triggers: (automation.triggers ?? []).map((t) => describeTrigger(t as Raw, ctx)),
    conditions: describeConditionList(automation.conditions as Raw | undefined, ctx),
    actions: describeSteps(automation.actions, ctx),
    last_triggered: automation.metadata?.lastTriggeredAt ?? null,
    trigger_count: automation.metadata?.triggerCount ?? 0,
    updated_at: automation.metadata?.updatedAt ?? null,
  };
}

async function safeWebhookOrigin(): Promise<string> {
  try {
    return await webhookOrigin();
  } catch {
    return '';
  }
}

export async function buildDescribeContext(homeId: string): Promise<DescribeContext> {
  return {
    accessories: indexOf(await listed('accessories.list', homeId, 'accessories')),
    groups: indexOf(await listed('serviceGroups.list', homeId, 'serviceGroups')),
    scenes: indexOf(await listed('scenes.list', homeId, 'scenes')),
    virtuals: await buildVirtualIndex(homeId),
    webhookOrigin: await safeWebhookOrigin(),
  };
}

async function describeContextFrom(ctx: CompileContext): Promise<DescribeContext> {
  return {
    accessories: ctx.accessories,
    groups: ctx.groups,
    scenes: ctx.scenes,
    virtuals: await buildVirtualIndex(ctx.homeId),
    webhookOrigin: await safeWebhookOrigin(),
  };
}

// ============================================================
// Handlers
// ============================================================

/** An automation by id (any case), or — where `byName` — by its exact name. */
async function findAutomation(homeId: string, ref: string, byName: boolean): Promise<{ rowId: string; automation: Automation }> {
  const wanted = String(ref ?? '').trim().toUpperCase();
  const all = await loadAutomations(homeId);
  const found = all.find(({ rowId, automation }) =>
    rowId.toUpperCase() === wanted || String(automation.id ?? '').toUpperCase() === wanted)
    ?? (byName ? all.find(({ automation }) => String(automation.name ?? '').trim().toUpperCase() === wanted) : undefined);
  if (!found) {
    throw new Error(`Homecast automation not found: ${ref}. Use get_hc_automations to list them.`);
  }
  return found;
}

export async function handleGetHcAutomations(filterByHome?: string, filterByName?: string, listHomes: () => Promise<unknown> = () => executeHomeKitAction('homes.list')): Promise<Record<string, any>> {
  const homesResult = await listHomes() as any;
  const homes = homesResult?.homes || [];
  const filter = filterByHome?.toLowerCase();
  const nameFilter = filterByName?.toLowerCase();

  const out: Record<string, any> = {};
  let total = 0;
  for (const home of homes) {
    const key = uniqueKey(home.name, home.id);
    if (filter && !key.toLowerCase().includes(filter) && !String(home.name).toLowerCase().includes(filter)) {
      continue;
    }
    let stored = (await loadAutomations(home.id)).map(({ automation }) => automation);
    if (nameFilter) stored = stored.filter((a) => String(a.name ?? '').toLowerCase().includes(nameFilter));
    if (nameFilter && stored.length === 0) continue;
    const ctx = await buildDescribeContext(home.id);
    const automations = stored.map((a) => describeAutomation(a, ctx));
    out[key] = automations;
    total += automations.length;
  }

  out._meta = {
    message: `Found ${total} Homecast automation${total === 1 ? '' : 's'}`,
    engine: 'homecast',
    note: 'These run in the Homecast engine on the relay Mac. HomeKit-native automations are separate — use get_automations for those.',
  };
  return out;
}

// --- Run history ---
// Every finished run is saved as an ExecutionTrace (IndexedDB here, an
// `hc_trace` row in the cloud). It is the only record anywhere of *why*
// something happened, so it is what answers "why didn't it run?".

const MAX_RUNS = 20;
const MAX_OUTPUT_TEXT = 500;

/** The simple values of an object. A trace carries whole payloads; a reader
 *  of run history wants what triggered it, not every byte that came with it. */
function plainValues(values: unknown): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!values || typeof values !== 'object') return out;
  for (const [key, value] of Object.entries(values as Record<string, unknown>)) {
    if (typeof value === 'string') out[key] = value.length > MAX_OUTPUT_TEXT ? `${value.slice(0, MAX_OUTPUT_TEXT)}…` : value;
    else if (typeof value === 'number' || typeof value === 'boolean') out[key] = value;
  }
  return out;
}

/** One run, as an assistant or a person would want it told. Mirrors
 *  describe_run in homecast-cloud (api/homes_hc_automations.py). */
export function describeRun(trace: Record<string, unknown>): Record<string, unknown> {
  const steps: Record<string, unknown>[] = [];
  for (const raw of Array.isArray(trace.steps) ? trace.steps : []) {
    if (!raw || typeof raw !== 'object') continue;
    const step = raw as Record<string, unknown>;
    const described: Record<string, unknown> = {
      id: step.nodeId ?? null,
      kind: step.type ?? null,
      what: step.nodeSummary || step.nodeType || null,
      result: step.result ?? null,
    };
    if (step.error) described.error = step.error;
    if (typeof step.durationMs === 'number') described.duration_ms = step.durationMs;
    if (step.parentNodeId) described.parent = step.parentNodeId;
    if (step.branch !== undefined && step.branch !== null) described.branch = step.branch;
    const output = plainValues(step.output);
    if (Object.keys(output).length > 0) described.output = output;
    steps.push(described);
  }
  const run: Record<string, unknown> = {
    started_at: trace.startedAt ?? null,
    finished_at: trace.finishedAt ?? null,
    status: trace.status ?? null,
    triggered_by: plainValues(trace.triggerData),
    steps,
  };
  if (trace.error) run.error = trace.error;
  // The run never started: rate limited, already running, or disabled.
  if (trace.blockedReason) run.blocked_reason = trace.blockedReason;
  return run;
}

/** Every run in the time asked about, however few of them are returned. */
interface RunSummary {
  runs: number;
  acted: number;
  did_nothing: number;
  failed: number;
  first: string | null;
  last: string | null;
  oldest_kept: string | null;
}

function runWindow(start?: string, end?: string): [number | undefined, number | undefined] {
  const [from, to] = ([['start', start], ['end', end]] as const).map(([name, value]) => {
    if (!value) return undefined;
    const at = Date.parse(value);
    if (Number.isNaN(at)) throw new Error(`${name} is not an ISO 8601 time: ${value}`);
    return at;
  });
  if (from !== undefined && to !== undefined && from >= to) throw new Error('start must be before end');
  return [from, to];
}

export async function handleGetHcAutomationRuns(args: {
  home: string;
  id: string;
  limit?: number;
  start?: string;
  end?: string;
  acted_only?: boolean;
}): Promise<{
  automation: { id: string; name: string | null; enabled: boolean };
  summary: RunSummary;
  runs: Record<string, unknown>[];
  _meta: { message: string; engine: 'homecast' };
}> {
  const { homeId } = await resolveHome(args.home);
  const { automation: found } = await findAutomation(homeId, args.id, true);

  const limit = Math.max(1, Math.min(Math.trunc(args.limit ?? 5) || 1, MAX_RUNS));
  const [start, end] = runWindow(args.start, args.end);

  const kept: Record<string, unknown>[] = [];
  for (const stored of await db.getExecutionTraces(found.id, Infinity)) {
    try {
      kept.push(JSON.parse(stored.traceJson));
    } catch {
      // A corrupt trace shouldn't hide the rest.
    }
  }
  const startedAt = (trace: Record<string, unknown> | undefined) => (trace?.startedAt as string | undefined) ?? null;
  const inside = kept.filter((trace) => {
    const at = Date.parse(startedAt(trace) ?? '');
    return (start === undefined || at >= start) && (end === undefined || at < end);
  });
  const acted = inside.filter(runActed);
  const runs = (args.acted_only ? acted : inside).slice(0, limit).map(describeRun);
  return {
    automation: { id: found.id, name: found.name ?? null, enabled: found.enabled ?? true },
    summary: {
      runs: inside.length,
      acted: acted.length,
      did_nothing: inside.length - acted.length,
      failed: inside.filter((trace) => trace.status === 'error' || trace.status === 'timeout').length,
      first: startedAt(inside[inside.length - 1]),
      last: startedAt(inside[0]),
      oldest_kept: startedAt(kept[kept.length - 1]),
    },
    runs,
    _meta: { message: `${runs.length} recent run${runs.length === 1 ? '' : 's'}`, engine: 'homecast' },
  };
}

export async function handleCreateHcAutomation(args: {
  home: string;
  name: string;
  triggers: Raw[];
  conditions?: unknown;
  actions: Raw[];
  enabled?: boolean;
  mode?: string;
  description?: string;
}): Promise<Record<string, any>> {
  const { homeId, homeKey } = await resolveHome(args.home);
  if (!args.name || !args.name.trim()) throw new Error('Automation name is required');

  const ctx = await buildCompileContext(homeId);
  const automation = await compileAutomation({ ...args, homeId, ctx });
  await db.saveHcAutomation(homeId, automation.id, JSON.stringify(automation));
  await reloadEngine('automations');

  return {
    home: homeKey,
    automation: describeAutomation(automation, await describeContextFrom(ctx)),
    message: `Created Homecast automation "${automation.name}". It runs in the Homecast engine on the relay Mac and is editable in the app's automation editor.`,
  };
}

export async function handleUpdateHcAutomation(args: {
  home: string;
  id: string;
  name?: string;
  triggers?: Raw[];
  conditions?: unknown;
  actions?: Raw[];
  enabled?: boolean;
  mode?: string;
  description?: string;
}): Promise<Record<string, any>> {
  const { homeId, homeKey } = await resolveHome(args.home);
  const { automation: existing } = await findAutomation(homeId, args.id, false);
  validateMode(args.mode);

  // Every part is optional and merged independently against what is already
  // stored. Compiling the whole automation from the arguments instead would
  // mean "change just the actions" arrived with no triggers — which reads as an
  // automation with none — and an omitted `conditions` would silently delete
  // the conditions the automation had. Only what the caller actually sent is
  // recompiled.
  const recompile = args.triggers !== undefined || args.conditions !== undefined || args.actions !== undefined;
  const ctx = await buildCompileContext(homeId, existing);

  const automation: Automation = {
    ...existing,
    name: args.name ?? existing.name,
    description: args.description ?? existing.description,
    enabled: args.enabled ?? existing.enabled,
    mode: (args.mode || existing.mode || 'single') as AutomationMode,
    triggers: args.triggers !== undefined ? compileTriggers(args.triggers, ctx) : existing.triggers,
    conditions: args.conditions !== undefined ? compileConditionList(args.conditions, ctx) : existing.conditions,
    actions: args.actions !== undefined ? compileActions(args.actions, ctx) : existing.actions,
    metadata: { ...existing.metadata, updatedAt: new Date().toISOString() },
  };
  if (recompile) {
    const layout = layoutAfterRecompile(existing.uiState);
    if (layout) automation.uiState = layout;
    else delete automation.uiState;
  }
  validateAutomation(automation);

  await db.saveHcAutomation(homeId, automation.id, JSON.stringify(automation));
  await reloadEngine('automations');

  return {
    home: homeKey,
    automation: describeAutomation(automation, await describeContextFrom(ctx)),
    message: `Updated Homecast automation "${automation.name}".`,
  };
}

export async function handleDeleteHcAutomation(args: {
  home: string;
  id: string;
}): Promise<Record<string, any>> {
  const { homeId, homeKey } = await resolveHome(args.home);
  const { rowId, automation } = await findAutomation(homeId, args.id, false);

  await db.deleteHcAutomation(rowId);
  await reloadEngine('automations');

  return {
    home: homeKey,
    deleted: { id: automation.id, name: automation.name ?? null },
    message: `Deleted Homecast automation "${automation.name ?? automation.id}".`,
  };
}

// --- Run now ---

/** How long a test waits for the run to finish before saying it is still going. */
export const RUN_WAIT_MS = 60_000;

/**
 * What a test run says fired it: one of the automation's own triggers, the way
 * the editor's Test button does it.
 */
export function runTriggerData(automation: Automation, triggerRef?: string): Record<string, unknown> {
  const triggers = automation.triggers ?? [];
  const trigger = triggerRef
    ? triggers.find((t) => t.id === triggerRef)
    : triggers[0];
  if (triggerRef && !trigger) {
    throw new Error(`Trigger not found: ${triggerRef}. This automation's triggers: [${triggers.map((t) => t.id).join(', ')}]`);
  }
  const t = (trigger ?? {}) as Raw;
  const data: Record<string, unknown> = {
    triggerId: t.id ?? '__manual__',
    triggerType: t.type ?? 'event',
    eventType: 'manual_trigger',
    timestamp: Date.now(),
  };
  if (present(t.accessoryId)) data.accessoryId = t.accessoryId;
  if (present(t.serviceGroupId)) data.serviceGroupId = t.serviceGroupId;
  if (present(t.characteristicType)) data.characteristicType = t.characteristicType;
  return data;
}

export async function handleRunHcAutomation(args: {
  home: string;
  id: string;
  trigger?: string;
}): Promise<Record<string, any>> {
  const { homeId, homeKey } = await resolveHome(args.home);
  const { automation } = await findAutomation(homeId, args.id, true);
  const triggerData = runTriggerData(automation, args.trigger);

  // The same relay action the editor's Test sends, answered by the engine in
  // this window. It resolves when the run ends; a long one (a delay, a wait)
  // is left running and reported as such.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<'timeout'>((resolve) => { timer = setTimeout(() => resolve('timeout'), RUN_WAIT_MS); });
  try {
    const result = await Promise.race([
      executeHomeKitAction('automation.test', { automationId: automation.id, homeId, triggerData }),
      timedOut,
    ]);
    const header = { id: automation.id, name: automation.name ?? null };
    if (result === 'timeout') {
      return {
        home: homeKey,
        automation: header,
        run: null,
        message: 'The run is still going after a minute. get_hc_automation_runs shows how it ends.',
      };
    }
    const trace = (result as { trace?: Record<string, unknown> } | null)?.trace;
    if (!trace) throw new Error('The engine did not run it. Is the relay running this automation?');
    const run = describeRun(trace);
    return { home: homeKey, automation: header, run, message: `Ran "${automation.name}": ${run.status}.` };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// --- Versions ---

function versionSummary(version: { version: number; savedAt: string; dataJson: string }): Record<string, unknown> {
  let parsed: Raw = {};
  try { parsed = JSON.parse(version.dataJson) ?? {}; } catch { /* unreadable: counts stay zero */ }
  let triggers = 0; let conditions = 0; let actions = 0;
  eachStep(parsed as Automation, (_step, kind) => {
    if (kind === 'trigger') triggers += 1;
    else if (kind === 'condition') conditions += 1;
    else actions += 1;
  });
  return {
    version: version.version,
    saved_at: version.savedAt,
    name: parsed.name ?? null,
    enabled: parsed.enabled ?? true,
    triggers,
    conditions,
    actions,
  };
}

export async function handleGetHcAutomationVersions(args: {
  home: string;
  id: string;
  version?: number;
}): Promise<Record<string, any>> {
  const { homeId, homeKey } = await resolveHome(args.home);
  const { automation } = await findAutomation(homeId, args.id, true);
  const versions = await db.getAutomationVersions(automation.id);
  const header = { id: automation.id, name: automation.name ?? null };

  if (args.version !== undefined && args.version !== null) {
    const one = versions.find((v) => v.version === Number(args.version));
    if (!one) {
      throw new Error(`Version ${args.version} not found. Versions: [${versions.map((v) => v.version).join(', ')}]`);
    }
    const ctx = await buildDescribeContext(homeId);
    return {
      home: homeKey,
      automation: header,
      version: { ...versionSummary(one), automation: describeAutomation(JSON.parse(one.dataJson), ctx) },
    };
  }
  return {
    home: homeKey,
    automation: header,
    versions: versions.map(versionSummary),
    _meta: { message: `${versions.length} saved version${versions.length === 1 ? '' : 's'}` },
  };
}

export async function handleRestoreHcAutomationVersion(args: {
  home: string;
  id: string;
  version: number;
}): Promise<Record<string, any>> {
  const { homeId, homeKey } = await resolveHome(args.home);
  const { automation } = await findAutomation(homeId, args.id, true);
  const versions = await db.getAutomationVersions(automation.id);
  const one = versions.find((v) => v.version === Number(args.version));
  if (!one) {
    throw new Error(`Version ${args.version} not found. Versions: [${versions.map((v) => v.version).join(', ')}]`);
  }
  // saveHcAutomation keeps the version being replaced, so a restore can be undone.
  const restored = { ...JSON.parse(one.dataJson), id: automation.id } as Automation;
  await db.saveHcAutomation(homeId, automation.id, JSON.stringify(restored));
  await reloadEngine('automations');
  return {
    home: homeKey,
    automation: describeAutomation(restored, await buildDescribeContext(homeId)),
    restored_version: one.version,
    message: `Restored "${restored.name}" to version ${one.version}. The version it replaced was kept.`,
  };
}

// --- Webhook triggers (Community's /rest/hooks/<id>) ---

const WEBHOOK_LIMIT = 60;
const WEBHOOK_WINDOW_MS = 60_000;
const webhookCalls = new Map<string, number[]>();

/** Sliding window per webhook id, mirroring the cloud's. */
function webhookAllowed(webhookId: string, now = Date.now()): boolean {
  const recent = (webhookCalls.get(webhookId) ?? []).filter((t) => now - t < WEBHOOK_WINDOW_MS);
  if (recent.length >= WEBHOOK_LIMIT) { webhookCalls.set(webhookId, recent); return false; }
  recent.push(now);
  webhookCalls.set(webhookId, recent);
  if (webhookCalls.size > 1000) webhookCalls.clear();
  return true;
}

function parseBody(body: string | undefined): unknown {
  if (body === undefined || body === '') return undefined;
  try { return JSON.parse(body); } catch { return body; }
}

/**
 * Someone called a webhook trigger's address on this relay.
 *
 * The id is the credential, so nothing here says which automation it belongs
 * to or whether it exists beyond "not found". The engine runs it through its
 * own trigger matching — enabled, conditions, mode and rate limits all apply,
 * exactly as for any other trigger.
 */
export async function handleWebhookRequest(request: { method: string; path: string; body?: string }): Promise<Record<string, unknown>> {
  const webhookId = webhookIdFromPath(request.path);
  if (!webhookId) return { error: 'Not found' };

  let trigger: Raw | undefined;
  for (const { automation } of await loadAutomations()) {
    trigger = (automation.triggers ?? []).find((t) => t.type === 'webhook' && t.webhookId === webhookId) as Raw | undefined;
    if (trigger) break;
  }
  if (!trigger) return { error: 'Not found' };

  const method = (request.method || 'POST').toUpperCase();
  const allowed: string[] = Array.isArray(trigger.allowedMethods) && trigger.allowedMethods.length > 0
    ? trigger.allowedMethods : ['GET', 'POST', 'PUT'];
  if (!allowed.includes(method)) return { error: 'Method not allowed' };
  if (!webhookAllowed(webhookId)) return { error: 'Too many requests' };

  const query = Object.fromEntries(new URLSearchParams(request.path.split('?')[1] ?? ''));
  await executeHomeKitAction('automation.webhook_trigger', {
    webhookId, method, query, body: parseBody(request.body),
  });
  return { accepted: true };
}

// ============================================================
// Virtual accessories
// ============================================================

/**
 * The one room `room` names, by id, exact name, or unambiguous substring.
 *
 * Exactness first and ambiguity refused: placing an accessory in the wrong room
 * is silent — it simply appears somewhere else — so a guess between "Bedroom 1"
 * and "Bedroom 1 Ensuite" is worth an error rather than a coin toss. Substring
 * still resolves "bedroom 1 ensuite" typed in any case, and an id is accepted
 * because a caller reading get_state has one to hand.
 */
export function matchRoom(rooms: Array<{ id?: string; name?: string }>, room: string): { id?: string; name?: string } {
  const wanted = room.trim().toLowerCase();
  const names = rooms.map(r => r.name || '').join(', ');

  const byId = rooms.find(r => (r.id || '').toLowerCase() === wanted);
  if (byId) return byId;
  const byName = rooms.find(r => (r.name || '').trim().toLowerCase() === wanted);
  if (byName) return byName;

  const partial = rooms.filter(r => (r.name || '').toLowerCase().includes(wanted));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    throw new Error(
      `"${room}" matches more than one room: [${partial.map(r => r.name || '').join(', ')}] — name one exactly`
    );
  }
  throw new Error(`No room named "${room}" in this home. Available: [${names}]`);
}

/**
 * The room id to store for a room named `room`, or undefined for "no room".
 *
 * A virtual accessory is ours rather than HomeKit's, so it can sit in a room or
 * above them at the top of the home — which is what an empty `room` asks for,
 * and what one created without a room gets.
 *
 * Mirrors `resolve_room_id` in homecast-cloud's homes_hc_automations.py; the
 * cloud additionally reduces the id to its hc_id, which Community has no need
 * of because HomeKit's own ids are the only ones here.
 */
export async function resolveRoomId(homeId: string, room: string | undefined): Promise<string | undefined> {
  if (room === undefined || !room.trim()) return undefined;

  const result = await executeHomeKitAction('rooms.list', { homeId }) as any;
  return matchRoom(result?.rooms || [], room).id;
}

export async function handleCreateVirtualAccessory(args: {
  home: string;
  name: string;
  type: string;
  options?: string[];
  initial?: unknown;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  duration?: unknown;
  controllable?: boolean;
  icon?: string;
  room?: string;
}): Promise<Record<string, any>> {
  const { homeId, homeKey } = await resolveHome(args.home);
  if (!args.name || !args.name.trim()) throw new Error('Virtual accessory name is required');

  const engineType = VIRTUAL_TYPE_TO_ENGINE[args.type];
  if (!engineType) {
    throw new Error(
      `Unsupported virtual accessory type: ${args.type}. ` +
      `Supported: [${Object.keys(VIRTUAL_TYPE_TO_ENGINE).join(', ')}]`
    );
  }

  const def: Record<string, unknown> = {
    id: randomUUID(),
    name: args.name.trim(),
    homeId,
    type: engineType,
  };
  // Absent rather than null when there is no room: the app reads a missing
  // roomId as "top of the home", and the two must not be different states.
  const roomId = await resolveRoomId(homeId, args.room);
  if (roomId) def.roomId = roomId;
  if (args.icon !== undefined) def.icon = args.icon;
  if (args.controllable !== undefined) def.controllable = args.controllable;

  if (engineType === 'input_select') {
    if (!Array.isArray(args.options) || args.options.length === 0) {
      throw new Error('A "mode" virtual accessory requires "options" (e.g. ["Idle", "Running"])');
    }
    def.options = args.options;
    if (args.initial !== undefined && !args.options.includes(String(args.initial))) {
      // Starting outside the option list leaves a mode no control can reach —
      // a condition comparing against it can never pass.
      throw new Error(
        `initial "${args.initial}" is not one of the options [${args.options.join(', ')}]`
      );
    }
    def.initialValue = present(args.initial) ? String(args.initial) : args.options[0];
  } else if (engineType === 'input_number') {
    if (args.min === undefined || args.max === undefined) {
      throw new Error('A "number" virtual accessory requires "min" and "max"');
    }
    def.min = Number(args.min);
    def.max = Number(args.max);
    def.step = args.step === undefined ? 1 : Number(args.step);
    if (args.unit !== undefined) def.unit = args.unit;
    if (args.initial !== undefined) def.initialValue = coerceInitial(args.initial, engineType);
  } else if (engineType === 'counter') {
    if (args.initial !== undefined) def.initial = coerceInitial(args.initial, engineType);
    if (args.step !== undefined) def.step = Number(args.step);
    if (args.min !== undefined) def.min = Number(args.min);
    if (args.max !== undefined) def.max = Number(args.max);
  } else if (engineType === 'timer') {
    if (args.duration !== undefined) def.duration = parseDuration(args.duration, 'duration');
  } else if (engineType === 'input_boolean') {
    if (args.initial !== undefined) def.initialValue = coerceInitial(args.initial, engineType);
  } else if (engineType === 'input_text') {
    if (args.initial !== undefined) def.initialValue = String(args.initial);
  } else if (engineType === 'input_datetime') {
    // Both halves unless the caller narrows it — a bare date and a bare time
    // are both useful, and guessing wrong makes the control unusable.
    def.hasDate = true;
    def.hasTime = true;
    if (args.initial !== undefined) def.initialValue = String(args.initial);
  }

  await db.saveVirtualAccessory(homeId, def.id as string, JSON.stringify(def));
  await reloadEngine('virtual');

  return {
    home: homeKey,
    virtual_accessory: {
      id: def.id,
      slug: uniqueKey(def.name as string, def.id as string),
      name: def.name,
      type: args.type,
      room: args.room?.trim() || null,
    },
    message:
      `Created virtual accessory "${def.name}". Reference it in Homecast automations by this slug ` +
      '(create_hc_automation) and read its value with get_state. HomeKit cannot see it, so it will ' +
      'not work in a HomeKit automation.',
  };
}

export async function handleUpdateVirtualAccessory(args: {
  home: string;
  id: string;
  name?: string;
  options?: string[];
  initial?: unknown;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  duration?: unknown;
  controllable?: boolean;
  icon?: string;
  room?: string;
}): Promise<Record<string, any>> {
  const { homeId, homeKey } = await resolveHome(args.home);
  const index = await buildVirtualIndex(homeId);
  const id = resolveVirtual(index, args.id);

  const rows = await db.getVirtualAccessories(homeId);
  const row = rows.find((r) => r.id === id);
  if (!row) throw new Error(`Virtual accessory not found: ${args.id}`);
  const def = JSON.parse(row.data) as Record<string, any>;
  const engineType = def.type as string;

  if (args.name !== undefined) {
    if (!args.name.trim()) throw new Error('Virtual accessory name cannot be empty');
    def.name = args.name.trim();
  }
  if (args.icon !== undefined) def.icon = args.icon;
  if (args.controllable !== undefined) def.controllable = args.controllable;
  // An empty string is a move to the top of the home; an absent one leaves it
  // where it is. Both resolve to no room id, so only the argument itself
  // separates "move it out" from "don't move it".
  if (args.room !== undefined) {
    const roomId = await resolveRoomId(homeId, args.room);
    if (roomId) def.roomId = roomId; else delete def.roomId;
  }
  if (args.unit !== undefined) def.unit = args.unit;
  if (args.step !== undefined) def.step = Number(args.step);
  if (args.min !== undefined) def.min = Number(args.min);
  if (args.max !== undefined) def.max = Number(args.max);
  if (args.duration !== undefined) def.duration = parseDuration(args.duration, 'duration');

  if (args.options !== undefined) {
    if (engineType !== 'input_select') {
      throw new Error(`"options" only applies to a "mode" virtual accessory (this one is ${ENGINE_TO_FRIENDLY[engineType] ?? engineType})`);
    }
    if (!Array.isArray(args.options) || args.options.length === 0) {
      throw new Error('"options" must be a non-empty list');
    }
    def.options = args.options;
    // Dropping the option it currently starts on would leave a value no
    // control can select and no condition can match.
    if (def.initialValue !== undefined && !args.options.includes(String(def.initialValue))) {
      def.initialValue = args.options[0];
    }
  }

  if (args.initial !== undefined) {
    if (engineType === 'input_select') {
      const options: string[] = def.options ?? [];
      if (!options.includes(String(args.initial))) {
        throw new Error(
          `initial "${args.initial}" is not one of the options [${options.join(', ')}]`
        );
      }
      def.initialValue = String(args.initial);
    } else if (engineType === 'counter') {
      def.initial = coerceInitial(args.initial, engineType);
    } else {
      def.initialValue = coerceInitial(args.initial, engineType);
    }
  }

  await db.saveVirtualAccessory(homeId, id, JSON.stringify(def));
  await reloadEngine('virtual');

  return {
    home: homeKey,
    virtual_accessory: {
      id,
      slug: uniqueKey(def.name, id),
      name: def.name,
      type: ENGINE_TO_FRIENDLY[engineType] ?? engineType,
    },
    message:
      `Updated virtual accessory "${def.name}".` +
      (args.room === undefined
        ? ''
        : args.room.trim() ? ` Moved to ${args.room.trim()}.` : ' Moved to the top of the home.') +
      ' Its current value is unchanged — use set_state to change that.',
  };
}

export async function handleDeleteVirtualAccessory(args: {
  home: string;
  id: string;
}): Promise<Record<string, any>> {
  const { homeId, homeKey } = await resolveHome(args.home);
  const index = await buildVirtualIndex(homeId);
  const id = resolveVirtual(index, args.id);
  const name = index.byId[id]?.name ?? id;

  await db.deleteVirtualAccessory(id);
  await reloadEngine('virtual');

  return {
    home: homeKey,
    deleted: { id, name },
    message:
      `Deleted virtual accessory "${name}". Any automation still referencing it will fail to ` +
      'resolve it — check get_hc_automations.',
  };
}
