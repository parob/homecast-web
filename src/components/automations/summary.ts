/**
 * What an automation's row says about it: when it runs, and when it last did.
 *
 * The list used to lead with the engine's logo and a subtitle that was either
 * "Device condition" or "1 trigger, 3 actions" — neither says what the
 * automation is for. A row now reads as its trigger: a clock and "Every day at
 * 07:00", a door and "When Front Door opens".
 *
 * Everything here is read from the trigger's own fields. The fallback this
 * replaces guessed a sentence out of the automation's *name* (it looked for the
 * word "when"), which is exactly the word matching the workspace rules forbid:
 * it breaks on the first name written another way, or in another language.
 * A trigger that cannot be read says so instead.
 *
 * Pure, so every sentence can be tested without rendering a row.
 */

import type { AutomationEvent, AutomationTrigger, AutomationTriggerCondition } from '@/lib/graphql/types';
import type { Duration, Trigger } from '@/automation/types/automation';
import {
  characteristicLabel,
  characteristicValueLabel,
  resolveEntityName,
  type EntityNameSource,
} from '@/components/automation-editor/entity-labels';
import { charLabel, formatValue } from './format';

/** The picture a row leads with. Chosen by the kind of trigger, never by name. */
export type AutomationGlyph =
  | 'clock' | 'sunrise' | 'sunset' | 'location' | 'people' | 'webhook'
  | 'motion' | 'contact' | 'power' | 'climate' | 'lock' | 'offline'
  | 'accessory' | 'none';

export interface WhenSummary {
  /** One sentence: "Every day at 07:00", "When Front Door opens". */
  text: string;
  glyph: AutomationGlyph;
}

// ── Shared pieces ───────────────────────────────────────────────────────────

/**
 * Sensor readings that are an event rather than a value. "Motion Detected is
 * Yes" is how a datasheet says it; a person says the sensor detected motion.
 * Keyed by characteristic id, which is a fixed vocabulary, not free text.
 */
const SENSOR_PHRASES: Record<string, { on: string; off: string; glyph: AutomationGlyph }> = {
  motion_detected: { on: 'detects motion', off: 'stops detecting motion', glyph: 'motion' },
  occupancy_detected: { on: 'is occupied', off: 'is empty', glyph: 'people' },
  contact_state: { on: 'opens', off: 'closes', glyph: 'contact' },
  contact_sensor_state: { on: 'opens', off: 'closes', glyph: 'contact' },
  smoke_detected: { on: 'detects smoke', off: 'stops detecting smoke', glyph: 'accessory' },
  leak_detected: { on: 'detects a leak', off: 'stops detecting a leak', glyph: 'accessory' },
  carbon_monoxide_detected: { on: 'detects carbon monoxide', off: 'stops detecting carbon monoxide', glyph: 'accessory' },
};

const POWER_TYPES = new Set(['on', 'active', 'power_state', 'switch']);

const CLIMATE_TYPES = new Set([
  'current_temperature', 'target_temperature', 'heating_threshold', 'cooling_threshold',
  'current_humidity', 'relative_humidity', 'target_relative_humidity', 'target_humidity',
  'heating_cooling_target', 'heating_cooling_current', 'target_heating_cooling',
  'target_heater_cooler_state', 'current_heater_cooler_state',
]);

function glyphForCharacteristic(type: string | undefined | null): AutomationGlyph {
  if (!type) return 'accessory';
  if (SENSOR_PHRASES[type]) return SENSOR_PHRASES[type].glyph;
  if (POWER_TYPES.has(type)) return 'power';
  if (CLIMATE_TYPES.has(type)) return 'climate';
  if (type.startsWith('lock_')) return 'lock';
  return 'accessory';
}

/** true / 1 / "1" / "true" — the forms a switch-like value arrives in. */
function truthiness(value: unknown): boolean | null {
  let v = value;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { /* a plain word; not a switch value */ }
  }
  if (v === true || v === 1) return true;
  if (v === false || v === 0) return false;
  return null;
}

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

/** "2 minutes", "1 hour 30 minutes". Empty when there is no duration. */
export function durationText(duration: Duration | undefined | null): string {
  if (!duration) return '';
  const parts: string[] = [];
  if (duration.hours) parts.push(plural(duration.hours, 'hour'));
  if (duration.minutes) parts.push(plural(duration.minutes, 'minute'));
  if (duration.seconds) parts.push(plural(duration.seconds, 'second'));
  return parts.join(' ');
}

function sunText(event: string | undefined, offsetMinutes: number | undefined | null): string {
  const name = event === 'sunrise' ? 'sunrise' : 'sunset';
  if (!offsetMinutes) return `At ${name}`;
  const amount = durationText(minutesToDuration(Math.abs(offsetMinutes)));
  return `${amount} ${offsetMinutes < 0 ? 'before' : 'after'} ${name}`;
}

function minutesToDuration(total: number): Duration {
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return { ...(hours ? { hours } : {}), ...(minutes ? { minutes } : {}) };
}

/**
 * "When X turns on", "When X opens", "When X Brightness is 50%".
 *
 * `valueText` is the already-formatted value, used only when the
 * characteristic has no phrase of its own.
 */
function changeSentence(
  entity: string,
  characteristicType: string | undefined | null,
  value: unknown,
  label: string,
  valueText: string,
): string {
  const type = characteristicType ?? '';
  const sensor = SENSOR_PHRASES[type];
  const on = truthiness(value);
  if (sensor && on !== null) return `When ${entity} ${on ? sensor.on : sensor.off}`;
  if (POWER_TYPES.has(type) && on !== null) return `When ${entity} turns ${on ? 'on' : 'off'}`;
  // A virtual accessory holds exactly one value, so naming the value's kind
  // ("Home Mode Mode is Away") only repeats the accessory's own name.
  const named = type.startsWith('virtual_') ? '' : label;
  if (valueText) return `When ${entity} ${named} is ${valueText}`.replace(/\s+/g, ' ');
  return `When ${entity} ${named} changes`.replace(/\s+/g, ' ');
}

/**
 * The two things a switch-like reading can do, as a person would say them:
 * "Opens" and "Closes", "Turns on" and "Turns off". Null for a reading that is
 * a number or a list of choices, which has no such pair.
 */
export function eventChoices(characteristicType: string | undefined | null): { on: string; off: string } | null {
  if (!characteristicType) return null;
  const cap = (text: string) => text[0].toUpperCase() + text.slice(1);
  const sensor = SENSOR_PHRASES[characteristicType];
  if (sensor) return { on: cap(sensor.on), off: cap(sensor.off) };
  if (POWER_TYPES.has(characteristicType)) return { on: 'Turns on', off: 'Turns off' };
  return null;
}

/** How a value is compared: exactly, or against a threshold. */
export type Comparison = 'equal' | 'greater' | 'less';

/**
 * A trigger on an accessory, from the pieces a form holds: "When Front Door
 * opens", "When Thermostat Temperature goes above 25".
 */
export function accessoryEvent(
  name: string,
  characteristicType: string,
  value: unknown,
  comparison: Comparison = 'equal',
): WhenSummary {
  const label = charLabel(characteristicType);
  const shown = value == null || value === '' ? '' : formatValue(value, characteristicType || undefined);
  const glyph = glyphForCharacteristic(characteristicType);
  if (comparison !== 'equal' && shown) {
    return { text: `When ${name} ${label} ${comparison === 'greater' ? 'goes above' : 'drops below'} ${shown}`, glyph };
  }
  return { text: changeSentence(name, characteristicType, value, label, shown), glyph };
}

/** The same vocabulary as a state rather than an event: "is open", not "opens". */
const SENSOR_STATES: Record<string, { on: string; off: string }> = {
  motion_detected: { on: 'detects motion', off: 'detects no motion' },
  occupancy_detected: { on: 'is occupied', off: 'is empty' },
  contact_state: { on: 'is open', off: 'is closed' },
  contact_sensor_state: { on: 'is open', off: 'is closed' },
  smoke_detected: { on: 'detects smoke', off: 'detects no smoke' },
  leak_detected: { on: 'detects a leak', off: 'detects no leak' },
  carbon_monoxide_detected: { on: 'detects carbon monoxide', off: 'detects no carbon monoxide' },
};

/** A condition: something that has to be true. "Bedroom Window is closed". */
export function conditionSentence(
  name: string,
  characteristicType: string,
  value: unknown,
  comparison: Comparison = 'equal',
): WhenSummary {
  const glyph = glyphForCharacteristic(characteristicType);
  if (!characteristicType) return { text: name, glyph };
  const label = charLabel(characteristicType);
  const shown = value == null || value === '' ? '' : formatValue(value, characteristicType || undefined);
  if (comparison !== 'equal' && shown) {
    return { text: `${name} ${label} is ${comparison === 'greater' ? 'above' : 'below'} ${shown}`, glyph };
  }
  const on = truthiness(value);
  const state = SENSOR_STATES[characteristicType];
  if (state && on !== null) return { text: `${name} ${on ? state.on : state.off}`, glyph };
  if (POWER_TYPES.has(characteristicType) && on !== null) return { text: `${name} is ${on ? 'on' : 'off'}`, glyph };
  return { text: shown ? `${name} ${label} is ${shown}` : `${name} ${label}`, glyph };
}

/** What an action does to an accessory: "Turn on", "Brightness 80%". */
export function actionPhrase(characteristicType: string, value: unknown): string {
  if (!characteristicType) return '';
  const on = truthiness(value);
  if (POWER_TYPES.has(characteristicType) && on !== null) return on ? 'Turn on' : 'Turn off';
  // A blind or a door is opened and closed, not given a "Target Position".
  if (characteristicType === 'target_position') {
    const position = Number(typeof value === 'string' ? value.replace(/"/g, '') : value);
    if (position === 100) return 'Open fully';
    if (position === 0) return 'Close';
    if (Number.isFinite(position)) return `Open to ${position}%`;
  }
  // A garage door is 0 open, 1 closed.
  if (characteristicType === 'target_door_state' && on !== null) return on ? 'Close' : 'Open';
  const shown = value == null || value === '' ? '' : formatValue(value, characteristicType || undefined);
  return shown ? `${charLabel(characteristicType)} ${shown}` : charLabel(characteristicType);
}

// ── Apple Home automations ──────────────────────────────────────────────────

const WEEKDAYS = ['', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function parseJson<T>(raw: unknown): T | null {
  if (raw == null) return null;
  if (typeof raw !== 'string') return raw as T;
  try { return JSON.parse(raw) as T; } catch { return null; }
}

function clockTime(hour: number, minute: number, locale?: string): string {
  const d = new Date(2000, 0, 1, hour, minute);
  return d.toLocaleTimeString(locale ?? [], { hour: 'numeric', minute: '2-digit' });
}

function recurrenceText(recurrence: string | null | undefined): string {
  const rc = parseJson<{ day?: number; weekOfYear?: number; weekday?: number }>(recurrence);
  if (!recurrence) return 'Once';
  if (!rc) return 'Repeats';
  if (rc.day === 1) return 'Every day';
  if (rc.weekday) return `Every ${WEEKDAYS[rc.weekday] ?? 'week'}`;
  if (rc.weekOfYear === 1) return 'Every week';
  return 'Repeats';
}

function homeKitEvent(event: AutomationEvent, locale?: string): WhenSummary | null {
  switch (event.type) {
    case 'characteristic': {
      const entity = event.accessoryName || 'an accessory';
      const type = event.characteristicType || '';
      const text = changeSentence(
        entity, type, event.triggerValue, charLabel(type),
        event.triggerValue != null ? formatValue(event.triggerValue, type || undefined) : '',
      );
      return { text, glyph: glyphForCharacteristic(type) };
    }
    case 'significantTime':
    case 'significant_event':
      return {
        text: sunText(event.significantEvent, event.offsetMinutes),
        glyph: event.significantEvent === 'sunrise' ? 'sunrise' : 'sunset',
      };
    case 'location':
      return { text: event.notifyOnEntry ? 'When you arrive' : 'When you leave', glyph: 'location' };
    case 'presence': {
      const arriving = event.presenceEvent === 'atHome' || event.presenceEvent === 'everyEntry'
        || event.presenceEvent === 'firstEntry';
      if (event.presenceType === 'currentUser') {
        return { text: arriving ? 'When you arrive home' : 'When you leave home', glyph: 'people' };
      }
      return {
        text: arriving ? 'When somebody arrives home' : 'When the last person leaves home',
        glyph: 'people',
      };
    }
    case 'calendar': {
      const cc = parseJson<{ hour?: number; minute?: number; weekday?: number }>(event.calendarComponents);
      if (!cc || cc.hour === undefined || cc.minute === undefined) return { text: 'At a set time', glyph: 'clock' };
      const time = clockTime(cc.hour, cc.minute, locale);
      return {
        text: cc.weekday ? `Every ${WEEKDAYS[cc.weekday] ?? 'week'} at ${time}` : `At ${time}`,
        glyph: 'clock',
      };
    }
    case 'duration': {
      const total = event.durationSeconds || 0;
      const text = durationText({
        hours: Math.floor(total / 3600) || undefined,
        minutes: Math.floor((total % 3600) / 60) || undefined,
        seconds: total % 60 || undefined,
      });
      return { text: text ? `After ${text}` : 'After a delay', glyph: 'clock' };
    }
    default:
      return null;
  }
}

function homeKitCondition(cond: AutomationTriggerCondition): WhenSummary | null {
  // A group's parts are JSON in the relay's shape; their fields read the same.
  // "Any of" says its first part and how many others could do instead; a
  // "none of" has no sentence of this kind, so it says nothing rather than
  // something it doesn't mean.
  if (cond.type === 'group') {
    if (cond.operator === 'not') return null;
    const parts = parseJson<AutomationTriggerCondition[]>(cond.conditions) ?? [];
    const first = parts.map(homeKitCondition).find((s): s is WhenSummary => s !== null);
    if (!first) return null;
    const more = parts.length - 1;
    if (more === 0) return first;
    return cond.operator === 'or'
      ? { ...first, text: `${first.text}, or ${plural(more, 'other')}` }
      : { ...first, text: `${first.text}, and ${more} more` };
  }
  if (cond.type === 'characteristic' && cond.accessoryName) {
    const type = cond.characteristicType || '';
    return {
      text: changeSentence(
        cond.accessoryName, type, cond.value, charLabel(type),
        cond.value != null ? formatValue(cond.value, type || undefined) : '',
      ),
      glyph: glyphForCharacteristic(type),
    };
  }
  if (cond.type === 'significantEvent') {
    const event = cond.afterEvent || cond.beforeEvent;
    if (!event) return null;
    return {
      text: `${cond.afterEvent ? 'After' : 'Before'} ${event === 'sunrise' ? 'sunrise' : 'sunset'}`,
      glyph: event === 'sunrise' ? 'sunrise' : 'sunset',
    };
  }
  return null;
}

/** The trigger of an Apple Home automation, as the relay reports it. */
export function whenHomeKit(trigger: AutomationTrigger | undefined | null, locale?: string): WhenSummary {
  if (!trigger) return { text: 'No trigger', glyph: 'none' };

  if (trigger.type === 'timer' || trigger.type === 'time') {
    const repeats = recurrenceText(trigger.recurrence);
    const at = trigger.fireDate ? new Date(trigger.fireDate) : null;
    const time = at && !Number.isNaN(at.getTime())
      ? at.toLocaleTimeString(locale ?? [], { hour: 'numeric', minute: '2-digit', timeZone: trigger.timeZone || undefined })
      : '';
    return { text: time ? `${repeats} at ${time}` : repeats, glyph: 'clock' };
  }

  const events = trigger.events ?? [];
  for (const event of events) {
    const summary = homeKitEvent(event, locale);
    if (summary) {
      const more = events.length - 1;
      return more > 0 ? { ...summary, text: `${summary.text}, or ${plural(more, 'other trigger')}` } : summary;
    }
  }

  // An event trigger with no events describes itself through its predicate.
  for (const cond of trigger.conditions ?? []) {
    const summary = homeKitCondition(cond);
    if (summary) return summary;
  }

  // Readable by nothing above. Say that, rather than inventing a sentence.
  return { text: 'Set up in Apple Home', glyph: 'none' };
}

// ── Homecast automations ────────────────────────────────────────────────────

/** "07:30:00" → "07:30". */
function shortClock(at: string | undefined): string {
  if (!at) return '';
  const [h, m] = at.split(':');
  return m === undefined ? at : `${h.padStart(2, '0')}:${m.padStart(2, '0')}`;
}

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function weekdaysText(days: number[] | undefined): string {
  if (!days?.length || days.length === 7) return 'Every day';
  const set = new Set(days);
  if (set.size === 5 && [1, 2, 3, 4, 5].every((d) => set.has(d))) return 'Weekdays';
  if (set.size === 2 && set.has(0) && set.has(6)) return 'Weekends';
  return [...set].sort((a, b) => a - b).map((d) => SHORT_DAYS[d] ?? '').filter(Boolean).join(', ');
}

/** "/5" → 5, "*" or absent → null. */
function everyN(pattern: string | undefined): number | null {
  if (!pattern?.startsWith('/')) return null;
  const n = Number(pattern.slice(1));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** One trigger of a Homecast automation. */
export function whenHcTrigger(trigger: Trigger, names?: EntityNameSource): WhenSummary {
  // Before the home's accessories have arrived there is no name to give, and
  // afterwards a missing one means the accessory has gone. Neither is worth an
  // id in a list row; the editor is where a missing accessory is dealt with.
  const entityOf = (ids: { accessoryId?: string; serviceGroupId?: string }) => {
    const resolvable = ids.serviceGroupId
      ? names?.serviceGroups?.some((g) => g.id === ids.serviceGroupId)
      : names?.accessories?.some((a) => a.id === ids.accessoryId);
    if (resolvable) return resolveEntityName(names, ids);
    return ids.serviceGroupId ? 'a group' : 'an accessory';
  };
  const held = (duration: Duration | undefined) => {
    const text = durationText(duration);
    return text ? ` for ${text}` : '';
  };

  switch (trigger.type) {
    case 'state': {
      const text = changeSentence(
        entityOf(trigger), trigger.characteristicType, trigger.to,
        characteristicLabel(trigger.characteristicType),
        characteristicValueLabel(trigger.characteristicType, trigger.to),
      );
      return { text: text + held(trigger.for), glyph: glyphForCharacteristic(trigger.characteristicType) };
    }
    case 'numeric_state': {
      const subject = `${entityOf(trigger)} ${characteristicLabel(trigger.characteristicType)}`.trim();
      const above = trigger.above != null ? characteristicValueLabel(trigger.characteristicType, trigger.above) : '';
      const below = trigger.below != null ? characteristicValueLabel(trigger.characteristicType, trigger.below) : '';
      const text = above && below ? `When ${subject} is between ${above} and ${below}`
        : above ? `When ${subject} goes above ${above}`
        : below ? `When ${subject} drops below ${below}`
        : `When ${subject} changes`;
      return { text: text + held(trigger.for), glyph: glyphForCharacteristic(trigger.characteristicType) };
    }
    case 'device_availability':
      return {
        text: `When ${entityOf(trigger)} ${trigger.to === 'available' ? 'comes back' : 'stops responding'}`,
        glyph: 'offline',
      };
    case 'time': {
      const at = shortClock(trigger.at);
      return { text: at ? `${weekdaysText(trigger.weekdays)} at ${at}` : weekdaysText(trigger.weekdays), glyph: 'clock' };
    }
    case 'time_pattern': {
      const hours = everyN(trigger.hours);
      const minutes = everyN(trigger.minutes);
      const seconds = everyN(trigger.seconds);
      const text = hours ? `Every ${plural(hours, 'hour')}`
        : minutes ? `Every ${plural(minutes, 'minute')}`
        : seconds ? `Every ${plural(seconds, 'second')}`
        : 'On a repeating schedule';
      return { text: text.replace('Every 1 ', 'Every '), glyph: 'clock' };
    }
    case 'sun': {
      const offset = trigger.offset;
      const minutes = offset
        ? (offset.hours ?? 0) * 60 + (offset.minutes ?? 0)
        : 0;
      return { text: sunText(trigger.event, minutes), glyph: trigger.event === 'sunrise' ? 'sunrise' : 'sunset' };
    }
    case 'webhook':
      return { text: 'When its webhook is called', glyph: 'webhook' };
    case 'system':
      return {
        text: trigger.event === 'relay_connected' ? 'When the relay connects'
          : trigger.event === 'relay_disconnected' ? 'When the relay disconnects'
          : 'When automations reload',
        glyph: 'offline',
      };
    default:
      return { text: 'A custom trigger', glyph: 'none' };
  }
}

/** A Homecast automation's triggers as one sentence; any of them runs it. */
export function whenHomecast(triggers: Trigger[] | undefined | null, names?: EntityNameSource): WhenSummary {
  const active = (triggers ?? []).filter((t) => t.enabled !== false);
  if (active.length === 0) return { text: 'No trigger yet', glyph: 'none' };
  const first = whenHcTrigger(active[0], names);
  const more = active.length - 1;
  return more > 0 ? { ...first, text: `${first.text}, or ${plural(more, 'other trigger')}` } : first;
}

// ── When it last ran ────────────────────────────────────────────────────────

export interface LastRun {
  at: string;
  /** The run ended in an error or timed out. Only Homecast keeps this. */
  failed?: boolean;
}

/** The newest stored run of a Homecast automation, from its trace rows (newest first). */
export function lastRunFromTraces(
  entities: { dataJson?: string | null; updatedAt?: string | null }[] | undefined | null,
): LastRun | null {
  const newest = entities?.[0];
  if (!newest) return null;
  try {
    const trace = JSON.parse(newest.dataJson || '{}') as { startedAt?: string; status?: string; blockedReason?: unknown };
    // A run that was blocked before it started did not run.
    if (trace.blockedReason) return null;
    const at = trace.startedAt || newest.updatedAt;
    if (!at) return null;
    return { at, failed: trace.status === 'error' || trace.status === 'timeout' };
  } catch {
    return null;
  }
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/**
 * "today at 07:00", "yesterday at 15:38", "Monday at 08:52", "12 minutes ago",
 * "on 3 March". Lower case: it follows "Ran" or "Failed".
 */
export function relativeRunTime(at: Date, now: Date, locale?: string): string {
  const elapsed = now.getTime() - at.getTime();
  const time = at.toLocaleTimeString(locale ?? [], { hour: 'numeric', minute: '2-digit' });
  if (elapsed < 60_000) return 'just now';
  if (elapsed < 60 * 60_000) return `${plural(Math.floor(elapsed / 60_000), 'minute')} ago`;
  if (sameDay(at, now)) return `today at ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(at, yesterday)) return `yesterday at ${time}`;
  if (elapsed < 7 * 24 * 60 * 60_000) {
    return `${at.toLocaleDateString(locale ?? [], { weekday: 'long' })} at ${time}`;
  }
  const sameYear = at.getFullYear() === now.getFullYear();
  return `on ${at.toLocaleDateString(locale ?? [], { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) })}`;
}

export interface RunStatus {
  text: string;
  tone: 'quiet' | 'warning';
}

/** The last thing a row says: paused, when it ran, that it failed, or that it never has. */
export function runStatus(
  enabled: boolean,
  lastRun: LastRun | null | undefined,
  now: Date,
  locale?: string,
): RunStatus {
  if (!enabled) return { text: 'Paused', tone: 'quiet' };
  const at = lastRun?.at ? new Date(lastRun.at) : null;
  if (!at || Number.isNaN(at.getTime())) return { text: 'Not run yet', tone: 'quiet' };
  const when = relativeRunTime(at, now, locale);
  return lastRun?.failed
    ? { text: `Failed ${when}`, tone: 'warning' }
    : { text: `Ran ${when}`, tone: 'quiet' };
}
