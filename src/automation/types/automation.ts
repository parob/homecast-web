// Homecast Automation Engine - Core Type Definitions
// Inspired by Home Assistant's Trigger-Condition-Action model

import { randomUUID } from '../../lib/uuid';

// ============================================================
// Utilities
// ============================================================

/**
 * The characteristic each virtual accessory type carries.
 *
 * Switch and Number reuse names the rest of the stack already understands, so
 * they render, publish and script exactly like the real thing.
 *
 * The other types have no HomeKit analogue — HomeKit has no enum, no countdown
 * and no free text — so they carry their own names. Those are real
 * characteristics on a real accessory, not a side channel: a client that
 * understands `virtual_mode` controls it, and one that doesn't still sees a
 * named value it can display, which is what it would do for any characteristic
 * it hasn't been taught.
 *
 * Lives here rather than in the relay because the engine needs it too — a
 * value change is announced under this name, which is the same name a trigger
 * is registered against.
 */
export const VIRTUAL_CHARACTERISTIC: Record<string, string> = {
  input_boolean: 'power_state',
  input_number: 'virtual_number',
  counter: 'virtual_count',
  input_select: 'virtual_mode',
  timer: 'virtual_timer',
  input_text: 'virtual_text',
  input_datetime: 'virtual_datetime',
};

export interface Duration {
  hours?: number;
  minutes?: number;
  seconds?: number;
}

export function durationToMs(d: Duration): number {
  return ((d.hours ?? 0) * 3600 + (d.minutes ?? 0) * 60 + (d.seconds ?? 0)) * 1000;
}

// ============================================================
// Automation (top-level)
// ============================================================

export type AutomationMode = 'single' | 'restart' | 'queued' | 'parallel';

export interface Automation {
  id: string;
  name: string;
  description?: string;
  homeId: string;
  enabled: boolean;
  mode: AutomationMode;
  maxRunning?: number;
  triggers: Trigger[];
  conditions: ConditionBlock;
  actions: Action[];
  variables?: Record<string, unknown>;
  blueprintId?: string;
  metadata: AutomationMetadata;
  uiState?: AutomationUIState;
}

export interface AutomationUIState {
  nodePositions?: Record<string, { x: number; y: number }>;
  edges?: Array<{
    id: string;
    source: string;
    target: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
  }>;
  stickyNotes?: Array<{
    id: string;
    position: { x: number; y: number };
    text: string;
    width?: number;
    height?: number;
  }>;
}

export interface AutomationMetadata {
  createdAt: string;
  updatedAt: string;
  lastTriggeredAt?: string;
  triggerCount: number;
}

// ============================================================
// Triggers
// ============================================================

export type Trigger =
  | StateTrigger
  | NumericStateTrigger
  | TimeTrigger
  | TimePatternTrigger
  | SunTrigger
  | WebhookTrigger
  | EventTrigger
  | SystemTrigger
  | TemplateTrigger
  | DeviceAvailabilityTrigger;

export type TriggerType = Trigger['type'];

interface BaseTrigger {
  id: string;
  enabled?: boolean;
  /** The person's own note on this step. */
  note?: string;
}

export interface StateTrigger extends BaseTrigger {
  type: 'state';
  accessoryId?: string;
  serviceGroupId?: string; // Mutually exclusive with accessoryId — triggers on any accessory in group
  characteristicType: string;
  from?: unknown;
  to?: unknown;
  for?: Duration;
}

export interface NumericStateTrigger extends BaseTrigger {
  type: 'numeric_state';
  accessoryId?: string;
  serviceGroupId?: string; // Mutually exclusive with accessoryId — triggers on any accessory in group
  characteristicType: string;
  above?: number;
  below?: number;
  for?: Duration;
}

export interface TimeTrigger extends BaseTrigger {
  type: 'time';
  at: string; // HH:MM:SS or HH:MM
  weekdays?: number[]; // 0=Sun .. 6=Sat
}

export interface TimePatternTrigger extends BaseTrigger {
  type: 'time_pattern';
  hours?: string; // "/2" = every 2 hours, "1" = at hour 1, "*" = every
  minutes?: string;
  seconds?: string;
}

export interface SunTrigger extends BaseTrigger {
  type: 'sun';
  event: 'sunrise' | 'sunset';
  offset?: Duration;
}

export interface WebhookTrigger extends BaseTrigger {
  type: 'webhook';
  webhookId: string;
  allowedMethods?: string[];
}

export interface EventTrigger extends BaseTrigger {
  type: 'event';
  eventType: string;
  eventData?: Record<string, unknown>;
}

export interface SystemTrigger extends BaseTrigger {
  type: 'system';
  event: 'relay_connected' | 'relay_disconnected' | 'automation_reloaded';
}

export interface TemplateTrigger extends BaseTrigger {
  type: 'template';
  expression: string;
  for?: Duration;
}

/**
 * Fires when an accessory stops (or starts) responding.
 *
 * Apple Home cannot express this at all — an automation that reads an offline
 * accessory fails silently rather than reporting "No Response", which is why
 * the community workaround is a two-switch oscillator heartbeat built from four
 * virtual accessories and six automations.
 *
 * `for` matters here: HMAccessory.isReachable is known to go stale and flap, so
 * firing on the raw edge produces false alarms. Defaults to DEFAULT_UNAVAILABLE_FOR.
 */
export interface DeviceAvailabilityTrigger extends BaseTrigger {
  type: 'device_availability';
  accessoryId: string;
  /** Which edge to fire on. */
  to: 'unavailable' | 'available';
  for?: Duration;
}

/** Debounce applied when a device_availability trigger doesn't specify one. */
export const DEFAULT_UNAVAILABLE_FOR: Duration = { minutes: 5 };

// Data passed to the execution context when a trigger fires
export interface TriggerData {
  triggerId: string;
  triggerType: TriggerType;
  fromValue?: unknown;
  toValue?: unknown;
  accessoryId?: string;
  serviceGroupId?: string;
  characteristicType?: string;
  eventType?: string;
  eventData?: Record<string, unknown>;
  webhookPayload?: unknown;
  timestamp: number;
}

// ============================================================
// Conditions
// ============================================================

export interface ConditionBlock {
  operator: 'and' | 'or' | 'not';
  conditions: (Condition | ConditionBlock)[];
}

export type Condition =
  | StateCondition
  | NumericStateCondition
  | TimeCondition
  | SunCondition
  | TemplateCondition
  | TriggerCondition;

export type ConditionType = Condition['type'];

interface BaseCondition {
  id: string;
  enabled?: boolean;
  /** The person's own note on this step. */
  note?: string;
}

export interface StateCondition extends BaseCondition {
  type: 'state';
  accessoryId: string;
  characteristicType: string;
  value: unknown;
}

export interface NumericStateCondition extends BaseCondition {
  type: 'numeric_state';
  accessoryId: string;
  characteristicType: string;
  above?: number;
  below?: number;
}

export interface TimeCondition extends BaseCondition {
  type: 'time';
  after?: string; // HH:MM:SS
  before?: string; // HH:MM:SS
  weekdays?: number[]; // 0=Sun .. 6=Sat
}

export interface SunCondition extends BaseCondition {
  type: 'sun';
  after?: 'sunrise' | 'sunset';
  afterOffset?: Duration;
  before?: 'sunrise' | 'sunset';
  beforeOffset?: Duration;
}

export interface TemplateCondition extends BaseCondition {
  type: 'template';
  expression: string;
}

export interface TriggerCondition extends BaseCondition {
  type: 'trigger';
  triggerId: string;
}

// Type guard: is this a ConditionBlock or a leaf Condition?
export function isConditionBlock(c: Condition | ConditionBlock): c is ConditionBlock {
  return 'operator' in c && 'conditions' in c;
}

// ============================================================
// Actions
// ============================================================

export type Action =
  | SetCharacteristicAction
  | SetServiceGroupAction
  | ExecuteSceneAction
  | DelayAction
  | WaitForTriggerAction
  | WaitForTemplateAction
  | ChooseAction
  | IfThenElseAction
  | RepeatAction
  | ParallelAction
  | VariablesAction
  | StopAction
  | FireEventAction
  | FireWebhookAction
  | ToggleAutomationAction
  | CallScriptAction
  | NotifyAction
  | AgentAction
  | CodeAction
  | MergeAction
  | VirtualAccessoryAction;

export type ActionType = Action['type'];

interface BaseAction {
  id: string;
  alias?: string;
  enabled?: boolean;
  /** Error handling strategy: stop (default), continue, or retry */
  onError?: 'stop' | 'continue' | 'retry';
  /** Max retry attempts (only used when onError is 'retry') */
  maxRetries?: number;
  /** Delay between retries in ms (only used when onError is 'retry') */
  retryDelayMs?: number;
  /** The person's own note on this step. */
  note?: string;
}

export interface SetCharacteristicAction extends BaseAction {
  type: 'set_characteristic';
  accessoryId: string; // Can contain {{ template }}
  characteristicType: string;
  value: unknown; // Can contain {{ template }}
}

export interface SetServiceGroupAction extends BaseAction {
  type: 'set_service_group';
  groupId: string;
  characteristicType: string;
  value: unknown;
  homeId?: string;
}

export interface ExecuteSceneAction extends BaseAction {
  type: 'execute_scene';
  sceneId: string;
  homeId?: string;
}

export interface DelayAction extends BaseAction {
  type: 'delay';
  duration: Duration;
}

export interface WaitForTriggerAction extends BaseAction {
  type: 'wait_for_trigger';
  triggers: Trigger[];
  timeout?: Duration;
  continueOnTimeout?: boolean; // default true
  /** Steps to run if the wait times out, before carrying on (or stopping, if continueOnTimeout is false). */
  onTimeout?: Action[];
}

export interface WaitForTemplateAction extends BaseAction {
  type: 'wait_for_template';
  expression: string;
  timeout?: Duration;
  continueOnTimeout?: boolean;
  /** Steps to run if the wait times out, before carrying on (or stopping, if continueOnTimeout is false). */
  onTimeout?: Action[];
}

export interface ChooseAction extends BaseAction {
  type: 'choose';
  choices: ChoiceBranch[];
  default?: Action[];
}

export interface ChoiceBranch {
  alias?: string;
  conditions: ConditionBlock;
  actions: Action[];
}

export interface IfThenElseAction extends BaseAction {
  type: 'if_then_else';
  condition: ConditionBlock;
  then: Action[];
  else?: Action[];
}

export interface RepeatAction extends BaseAction {
  type: 'repeat';
  mode: 'count' | 'while' | 'until' | 'for_each';
  count?: number;
  whileCondition?: ConditionBlock;
  untilCondition?: ConditionBlock;
  forEachItems?: unknown[]; // Can contain {{ template }} strings
  sequence: Action[];
}

export interface ParallelAction extends BaseAction {
  type: 'parallel';
  branches: Action[][]; // Each inner array is a sequential action chain
}

export interface VariablesAction extends BaseAction {
  type: 'variables';
  variables: Record<string, unknown>; // Values can contain {{ template }}
}

export interface StopAction extends BaseAction {
  type: 'stop';
  reason?: string;
  error?: boolean;
  responseVariable?: string;
}

export interface FireEventAction extends BaseAction {
  type: 'fire_event';
  eventType: string;
  eventData?: Record<string, unknown>;
}

/**
 * Credentials for an HTTP Request, kept as the editor's own fields rather than
 * a pre-built header so they reopen exactly as typed. The executor turns them
 * into a header at send time, and keeps them out of the trace.
 */
export type HttpAuth =
  | { type: 'bearer'; token: string }
  | { type: 'api_key'; header: string; value: string }
  | { type: 'basic'; username: string; password: string };

export interface FireWebhookAction extends BaseAction {
  type: 'fire_webhook';
  url: string;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  headers?: Record<string, string>;
  /**
   * Text, or a JSON value. Text that parses as JSON has templates resolved in
   * each string inside it; other text is interpolated and sent as written.
   */
  body?: unknown;
  auth?: HttpAuth;
}

export interface ToggleAutomationAction extends BaseAction {
  type: 'toggle_automation';
  automationId: string;
  action: 'enable' | 'disable' | 'toggle' | 'trigger';
}

export interface CallScriptAction extends BaseAction {
  type: 'call_script';
  scriptId: string;
  variables?: Record<string, unknown>;
  responseVariable?: string;
}

export interface NotifyAction extends BaseAction {
  type: 'notify';
  message: string; // Can contain {{ template }}
  title?: string;
  /**
   * The picture on the notification: either a built-in slug from
   * `components/automation-editor/notificationIcons.ts`, or an https URL.
   * Can contain {{ template }}, so an upstream node can supply a snapshot.
   */
  icon?: string;
  /**
   * Palette colour slug for the icon's tile. Only applies to a built-in icon —
   * a custom URL is the author's own image and isn't recoloured. Absent means
   * the default, which is also what the pre-colour icon URLs serve.
   */
  iconColor?: string;
  data?: Record<string, unknown>; // Platform-specific extras carried on the wire (icon/iconColor are folded in here)
}

/**
 * Ask Homecast Agent to look at, or do, something part-way through a run.
 *
 * Cloud only. Its answer is the node's output — `{ text, ok, skipped, changed }`
 * — so a later Notify can send `{{ nodes.<id>.data.text }}`. Runs unattended,
 * so the server never lets it unlock, open, disarm, delete or run a scene
 * whatever `access` says; `read` additionally withholds every change.
 */
export interface AgentAction extends BaseAction {
  type: 'agent';
  prompt: string; // Can contain {{ template }}
  access: 'read' | 'control';
}

export interface CodeAction extends BaseAction {
  type: 'code';
  code: string; // JavaScript source — receives `input` object, returns result
  timeout?: number; // Max execution time in ms (default 5000)
}

export interface MergeAction extends BaseAction {
  type: 'merge';
  mode: 'append' | 'combine' | 'wait_all';
  combineKey?: string; // For 'combine' mode: key field to merge on
  inputIds: string[]; // Node IDs whose outputs to merge
}

/**
 * Mutate a helper (virtual switch, timer, counter, mode…).
 *
 * One action with an operation rather than a dozen action types — the editor
 * renders it as a single node whose operations narrow to the helper's type.
 */
export type VirtualOperation =
  // input_boolean
  | 'turn_on' | 'turn_off' | 'toggle'
  // input_number / input_text / input_select / input_datetime / counter
  | 'set'
  // counter / input_number
  | 'increment' | 'decrement' | 'reset'
  // timer
  | 'start' | 'pause' | 'resume' | 'cancel' | 'finish';

export interface VirtualAccessoryAction extends BaseAction {
  type: 'virtual';
  accessoryId: string;
  operation: VirtualOperation;
  /** For `set` — may contain a {{ template }}. */
  value?: unknown;
  /** For timer `start` — overrides the helper's configured duration. */
  duration?: Duration;
  /** For `increment`/`decrement` — overrides the helper's configured step. */
  step?: number;
}

// ============================================================
// Scripts (reusable action sequences)
// ============================================================

export type ScriptMode = 'single' | 'restart' | 'queued' | 'parallel';

export interface Script {
  id: string;
  name: string;
  description?: string;
  homeId: string;
  mode: ScriptMode;
  maxRunning?: number;
  inputs?: ScriptInput[];
  actions: Action[];
  variables?: Record<string, unknown>;
  metadata: {
    createdAt: string;
    updatedAt: string;
  };
}

export interface ScriptInput {
  name: string;
  label: string;
  description?: string;
  required?: boolean;
  default?: unknown;
  selector: InputSelector;
}

export type InputSelector =
  | { type: 'device'; category?: string }
  | { type: 'characteristic'; deviceInput: string }
  | { type: 'number'; min?: number; max?: number; step?: number; unit?: string }
  | { type: 'text'; multiline?: boolean }
  | { type: 'boolean' }
  | { type: 'select'; options: { value: string; label: string }[] }
  | { type: 'time' }
  | { type: 'duration' }
  | { type: 'scene' };

// ============================================================
// Helpers (virtual entities)
// ============================================================

export type VirtualAccessoryDefinition =
  | BooleanVirtualAccessory
  | NumberVirtualAccessory
  | ModeVirtualAccessory
  | TextVirtualAccessory
  | DateTimeVirtualAccessory
  | TimerVirtualAccessory
  | CounterVirtualAccessory
  | ScheduleVirtualAccessory
  | TemplateSensorVirtualAccessory
  | GroupVirtualAccessory;

export type VirtualAccessoryType = VirtualAccessoryDefinition['type'];

interface BaseVirtualAccessory {
  id: string;
  name: string;
  homeId: string;
  icon?: string;
  /**
   * The HomeKit room this helper accessory sits in, or undefined for the
   * home-level Helpers folder that renders above the rooms.
   *
   * Deliberately outside HomeKit: a helper is ours, so it can be moved between
   * rooms freely, which a real accessory cannot be — HomeKit owns that
   * assignment and rejects our writes to it.
   */
  roomId?: string;
  /**
   * Whether a person may change the value from the dashboard.
   *
   * Undefined means adjustable — the useful default, and the one that keeps
   * every helper created before this field existed working as it did. A
   * read-only helper still shows its value and is still fully writable by
   * automations; it just isn't something to prod by hand.
   */
  controllable?: boolean;
  /**
   * Also show it in the Apple Home app, through the home's Apple Home bridge.
   *
   * Undefined means no, so every accessory made before this existed stays
   * where it was. It says where the accessory is shown and changes nothing
   * about what it is: it works the same in Homecast either way, and the switch
   * can be set before the home has been added to Apple Home at all, in which
   * case the accessory simply appears once it has. Only the kinds Apple Home
   * has an accessory for can be shown; see `lib/apple-home/things.ts`.
   */
  appleHome?: boolean;
  /**
   * The room above is the one Apple Home has it in. Set by the server when it
   * follows a move made in the Home app, and cleared when the accessory stops
   * being shown there. While it is set the room is Apple Home's to decide, as
   * it is for every real accessory, and Homecast does not offer to change it.
   */
  roomFromAppleHome?: boolean;
  /**
   * The name above is the one Apple Home has for it. Set by the server once
   * the relay has read what the Home app calls it, and cleared when the
   * accessory stops being shown there. While it is set the name is Apple
   * Home's to decide: a rename there is followed, and Homecast shows the name
   * without offering to change it.
   */
  nameFromAppleHome?: boolean;
}

export interface BooleanVirtualAccessory extends BaseVirtualAccessory {
  type: 'input_boolean';
  initialValue?: boolean;
}

export interface NumberVirtualAccessory extends BaseVirtualAccessory {
  type: 'input_number';
  min: number;
  max: number;
  step: number;
  initialValue?: number;
  unit?: string;
  /**
   * How the dashboard offers to change it. A slider suits a range you move
   * through by feel (a comfort temperature, a volume); a field suits a value
   * you already know. 'stepper' is what older definitions hold and is drawn as
   * the field — nudging to 40 one press at a time was a punishment, not a
   * control. Absent means the field.
   */
  control?: 'stepper' | 'field' | 'slider';
}

export interface ModeVirtualAccessory extends BaseVirtualAccessory {
  type: 'input_select';
  options: string[];
  initialValue?: string;
}

export interface TextVirtualAccessory extends BaseVirtualAccessory {
  type: 'input_text';
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  initialValue?: string;
}

export interface DateTimeVirtualAccessory extends BaseVirtualAccessory {
  type: 'input_datetime';
  hasDate: boolean;
  hasTime: boolean;
  initialValue?: string;
}

export interface TimerVirtualAccessory extends BaseVirtualAccessory {
  type: 'timer';
  duration?: Duration;
  restoreOnRestart?: boolean;
}

export interface CounterVirtualAccessory extends BaseVirtualAccessory {
  type: 'counter';
  initial?: number;
  step?: number;
  min?: number;
  max?: number;
}

export interface ScheduleBlock {
  day: number; // 0=Sun .. 6=Sat
  from: string; // HH:MM
  to: string; // HH:MM
}

export interface ScheduleVirtualAccessory extends BaseVirtualAccessory {
  type: 'schedule';
  blocks: ScheduleBlock[];
}

export interface TemplateSensorVirtualAccessory extends BaseVirtualAccessory {
  type: 'template_sensor';
  expression: string;
  unit?: string;
}

export interface GroupVirtualAccessory extends BaseVirtualAccessory {
  type: 'group';
  accessoryIds: string[];
  characteristicType: string;
  aggregation: 'any' | 'all' | 'min' | 'max' | 'mean';
}

// ============================================================
// Blueprints
// ============================================================

export interface Blueprint {
  id: string;
  name: string;
  description: string;
  author?: string;
  category: string;
  icon?: string;
  inputs: BlueprintInput[];
  automation: Automation; // Template with {{ input.xxx }} placeholders
}

export interface BlueprintInput {
  name: string;
  label: string;
  description?: string;
  required?: boolean;
  default?: unknown;
  selector: InputSelector;
}

// ============================================================
// Empty/default factories
// ============================================================

export function createEmptyConditionBlock(): ConditionBlock {
  return { operator: 'and', conditions: [] };
}

export function createEmptyAutomation(homeId: string): Automation {
  return {
    id: randomUUID(),
    name: '',
    homeId,
    enabled: true,
    mode: 'single',
    triggers: [],
    conditions: createEmptyConditionBlock(),
    actions: [],
    metadata: {
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      triggerCount: 0,
    },
  };
}
