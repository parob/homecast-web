/**
 * Community mode: MCP (Model Context Protocol) endpoint.
 * Exposes HomeKit capabilities as tools for AI assistants.
 * Uses JSON-RPC over HTTP (Streamable HTTP transport).
 *
 * Tools match the Cloud edition's HomesAPI:
 *   - get_state: Read state across all homes
 *   - set_state: Set accessory state with flat update list
 *   - run_scene: Execute a scene by home + name
 *   - create_scene / update_scene / delete_scene: Manage scenes
 *   - get_automations: List HomeKit automations
 *   - create_automation / update_automation / delete_automation: Manage HomeKit automations
 *   - get_hc_automations: List Homecast-engine automations, every step in full
 *   - get_hc_automation_runs: What one Homecast automation did, and why a run stopped
 *   - create_hc_automation / update_hc_automation / delete_hc_automation: Manage them
 *   - run_hc_automation: Run one now, as the editor's Test does
 *   - get_hc_automation_versions / restore_hc_automation_version: Its saved versions
 *   - create_virtual_accessory / update_virtual_accessory / delete_virtual_accessory
 *
 * The two automation engines are different products — see local-hc-automations.ts
 * for the split and the tool descriptions for which to reach for.
 */

// uniqueKey MUST be the shared one: a private copy here sanitized punctuation
// differently ("rob's house" -> rob_s_house vs local-rest's rob's_house), so
// the slugs get_state emitted didn't resolve in run_scene/delete_scene.
import { hasRole, limitedTo, requireHomes, type Caller } from './local-access';
import { handleGetState, handleSetState, uniqueKey } from './local-rest';
import {
  handleGetAutomations,
  handleCreateAutomation,
  handleUpdateAutomation,
  handleDeleteAutomation,
  resolveHome,
  buildAccessoryIndex,
  buildActionsPayload,
  validateAutomationName,
} from './local-automations';
import {
  handleGetHcAutomations,
  handleGetHcAutomationRuns,
  handleCreateHcAutomation,
  handleUpdateHcAutomation,
  handleDeleteHcAutomation,
  handleRunHcAutomation,
  handleGetHcAutomationVersions,
  handleRestoreHcAutomationVersion,
  handleCreateVirtualAccessory,
  handleUpdateVirtualAccessory,
  handleDeleteVirtualAccessory,
} from './local-hc-automations';
import { executeHomeKitAction } from '../relay/local-handler';
import { executeHomeKitWrite } from './homekit-write';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number;
  method: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id?: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

const SERVER_INFO = {
  name: 'homecast-community',
  version: '1.0.0',
};

const TOOLS = [
  {
    name: 'get_state',
    description:
      'Get state across all homes. Returns nested dict: {home_key: {room_key: {accessory_key: {type, on, brightness, ...}}}}. ' +
      'Settable properties listed in _settable array. Scene names in _scenes per home. ' +
      'VIRTUAL ACCESSORIES appear here alongside real devices: values the home owns rather than hardware, ' +
      'read and written exactly like a device. Recognise one by its characteristic — ' +
      'virtual_mode (a named choice like "Home"/"Away"), virtual_count (a number you add to), ' +
      'virtual_number (a setting), virtual_text (free text), virtual_datetime (a date and/or time), ' +
      'virtual_timer ("idle"/"active"/"paused"); a virtual switch carries plain on. ' +
      'They are the home\'s memory: HomeKit stores whether a light is on, never whether the house is in Away mode ' +
      'or whether you have already reported the leak. Read one before deciding rather than guessing, ' +
      'and set one after acting so the next thing to look knows what happened. ' +
      'A Homecast automation can read one in a condition and change one in an action — build those with ' +
      'create_hc_automation, and create the accessory itself with create_virtual_accessory. ' +
      'A HomeKit automation cannot use one at all — HomeKit cannot see them, so the slug will not resolve. ' +
      'Changing one does not itself fire an automation: it is a value to read, not an event to react to.',
    inputSchema: {
      type: 'object',
      properties: {
        filter_by_home: { type: 'string', description: 'Filter by home name substring' },
        filter_by_room: { type: 'string', description: 'Filter by room name or slug substring (e.g. "Living Room", "living_room", "living")' },
        filter_by_type: { type: 'string', description: 'Filter by device type (light, switch, climate, lock, alarm, garage, fan, blind, etc.)' },
        filter_by_name: { type: 'string', description: 'Filter by accessory name substring' },
        filter_by_on: { type: 'boolean', description: 'true = only what is switched on right now (lights, plugs, switches, fans, heating); false = only what is switched off. Accessories that are neither (sensors, locks, blinds) are left out. Use this for "what is on?" instead of reading the whole home.' },
      },
    },
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'get_history',
    description:
      'Get recorded history for one accessory: how its characteristics changed over time. ' +
      'Use it to answer questions like "what was the temperature last night?", "when did the door open?", ' +
      '"how long was the heating on today?". Returns per-characteristic series — numeric ones as ' +
      '[isoTime, value] pairs with a min/avg/max summary, on/off and mode ones as [isoTime, state] ' +
      'transitions. History is OPT-IN and off by default. When nothing comes back, _meta.message says why — ' +
      'history off for the home (the owner turns it on in Settings → Homes → the home → Analytics; say so ' +
      'rather than retrying), or on but nothing recorded for what you asked. Recording only captures ' +
      'changes, so a flat line costs nothing and gaps mean the value simply held.',
    inputSchema: {
      type: 'object',
      properties: {
        accessory: { type: 'string', description: 'Accessory name substring, slug, or id (required)' },
        home: { type: 'string', description: 'Home name substring — narrows the search when names repeat across homes' },
        characteristic: { type: 'string', description: 'One characteristic (e.g. current_temperature, on, motion). Omit for all recorded ones (up to 24, most informative first)' },
        hours: { type: 'number', description: 'How far back to look, in hours (default 24, max 8784)' },
        max_points: { type: 'number', description: 'Maximum points per series (default 200)' },
      },
      required: ['accessory'],
    },
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'query_history',
    description:
      'Bulk access to recorded history for pattern and behaviour analysis — YOU do the analysis, this hands ' +
      'you the data flexibly and fast. Query any subset of accessories and characteristics over any date range ' +
      'in one call. Control the level of detail with resolution: "hourly"/"daily" read precomputed summaries ' +
      '(a month of data is a few hundred rows per series — use these for long ranges and rhythm/trend analysis; ' +
      'each numeric bucket carries [time, min, avg, max], each on/off-or-mode bucket carries [time, transitions, ' +
      'msInEachState]), "raw" returns every recorded change (short ranges, exact event times), "auto" picks for ' +
      'you. Filter with accessories/characteristics (names, slugs, or characteristic types like ' +
      'current_temperature, power_state, motion). Large pulls paginate: a truncated series includes ' +
      'continue_from — repeat the call with start=continue_from. Recording is change-based, so gaps mean the ' +
      'value simply held. History is OPT-IN and off by default. When nothing matches, _meta.message says ' +
      'whether history is off for the home (the owner turns it on in Settings → Homes → the home → Analytics; ' +
      'say so rather than retrying) or your filters matched nothing — it then lists the characteristic types ' +
      'this home records. Use get_history instead for a quick single-accessory look.',
    inputSchema: {
      type: 'object',
      properties: {
        home: { type: 'string', description: 'Home name substring. Omit for the first home' },
        accessories: { type: 'array', items: { type: 'string' }, description: 'Accessory name/slug/id substrings. Omit for all recorded accessories' },
        characteristics: { type: 'array', items: { type: 'string' }, description: 'Characteristic types (e.g. current_temperature, power_state, motion). Omit for all' },
        start: { type: 'string', description: 'ISO 8601 start. Default: 24h before end' },
        end: { type: 'string', description: 'ISO 8601 end. Default: now' },
        resolution: { type: 'string', enum: ['auto', 'raw', 'hourly', 'daily'], description: 'Level of detail. Default auto' },
        max_points_per_series: { type: 'number', description: 'Per-series cap (default 500, max 2000). Response capped at 50k points total' },
      },
    },
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'set_state',
    description:
      'Set accessory state using a flat list of updates. Each update has home/room/accessory path and settings. ' +
      'Settable properties by type: light (on, brightness, hue, saturation, color_temp), ' +
      'climate (active, heat_target, cool_target, hvac_mode, speed, swing_mode; a thermostat takes ' +
      'target_temp and heating_cooling_target 0 off/1 heat/2 cool/3 auto), switch/outlet (on), ' +
      'lock (lock_target), alarm (alarm_target), garage (door_target "open" or "closed"; door_state says ' +
      'what the door is doing now), fan (on, active, speed), speaker (volume, mute), ' +
      'blind (target), valve (active). Where get_state lists `_options` for a property, only those ' +
      'values are accepted by that accessory. Virtual accessories take the characteristic get_state ' +
      'reports for them: virtual_mode, virtual_count (sets the count), virtual_number, virtual_text, ' +
      'virtual_datetime, virtual_timer ("active" starts it, anything else cancels); a virtual ' +
      'switch uses on. Returns {updated, failed, changes, errors, message}.',
    inputSchema: {
      type: 'object',
      properties: {
        updates: {
          type: 'array',
          description: 'List of updates, each with home/room/accessory path and settings to change',
          items: {
            type: 'object',
            properties: {
              home: { type: 'string', description: 'Home slug key (e.g., "my_house_0bf8")' },
              room: { type: 'string', description: 'Room slug key (e.g., "living_a1b2")' },
              accessory: { type: 'string', description: 'Accessory slug key (e.g., "ceiling_light_c3d4")' },
              on: { type: 'boolean' },
              brightness: { type: 'integer', description: '0-100' },
              hue: { type: 'integer', description: '0-360' },
              saturation: { type: 'integer', description: '0-100' },
              color_temp: { type: 'integer', description: '140-500 mirek' },
              active: { type: 'boolean' },
              heat_target: { type: 'number' },
              cool_target: { type: 'number' },
              hvac_mode: { type: 'string', description: 'auto/heat/cool' },
              lock_target: { type: 'boolean' },
              alarm_target: { type: 'string', description: 'home/away/night/off' },
              door_target: { type: 'string', description: 'open/closed (garage doors)' },
              speed: { type: 'integer', description: '0-100' },
              volume: { type: 'integer', description: '0-100' },
              mute: { type: 'boolean' },
              target_temp: { type: 'number', description: 'Thermostat setpoint' },
              heating_cooling_target: { type: 'integer', description: 'Thermostat mode: 0 off, 1 heat, 2 cool, 3 auto' },
              swing_mode: { type: 'integer', description: '0 off, 1 on' },
              virtual_mode: { type: 'string', description: 'Virtual accessory: the option to select' },
              virtual_count: { type: 'integer', description: 'Virtual accessory: sets the count' },
              virtual_number: { type: 'number', description: 'Virtual accessory: the value' },
              virtual_text: { type: 'string', description: 'Virtual accessory: the text' },
              virtual_datetime: { type: 'string', description: 'Virtual accessory: ISO date and/or time' },
              virtual_timer: { type: 'string', description: 'Virtual accessory: "active" starts, anything else cancels' },
              target: { type: 'integer', description: '0-100 (blinds)' },
            },
            required: ['home', 'room', 'accessory'],
          },
        },
      },
      required: ['updates'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'run_scene',
    description: 'Execute a scene by name in a specific home. Use get_state to see available scenes in _scenes.',
    inputSchema: {
      type: 'object',
      properties: {
        home: { type: 'string', description: 'Home slug key (e.g., "my_house_0bf8")' },
        name: { type: 'string', description: 'Scene name (e.g., "Good Morning")' },
      },
      required: ['home', 'name'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'create_scene',
    description:
      'Create a scene: a named snapshot of device states that can be run on demand (run_scene). ' +
      'actions is a list of {"accessory":"<slug>","room":"<slug>" (optional), plus settable properties as in set_state: ' +
      'on, brightness, hue, saturation, color_temp, active, heat_target, cool_target, hvac_mode, lock_target, ' +
      'alarm_target, door_target, speed, volume, mute, target}. ' +
      'Scene names must end with a letter or number (HomeKit rejects trailing punctuation). ' +
      'Get home/accessory slugs and properties from get_state. ' +
      'Requires a relay app version with scene management support; older relays return an unsupported-method error.',
    inputSchema: {
      type: 'object',
      properties: {
        home: { type: 'string', description: 'Home slug key (e.g., "my_house_0bf8")' },
        name: { type: 'string', description: 'Scene name' },
        actions: {
          type: 'array',
          description: 'Accessory state changes the scene applies when run',
          items: {
            type: 'object',
            properties: {
              accessory: { type: 'string', description: 'Accessory slug key (e.g., "ceiling_light_c3d4")' },
              room: { type: 'string', description: 'Room slug key (optional, informational)' },
              on: { type: 'boolean' },
              brightness: { type: 'integer', description: '0-100' },
              hue: { type: 'integer', description: '0-360' },
              saturation: { type: 'integer', description: '0-100' },
              color_temp: { type: 'integer', description: '140-500 mirek' },
              active: { type: 'boolean' },
              heat_target: { type: 'number' },
              cool_target: { type: 'number' },
              hvac_mode: { type: 'string', description: 'auto/heat/cool' },
              lock_target: { type: 'boolean' },
              alarm_target: { type: 'string', description: 'home/away/night/off' },
              door_target: { type: 'string', description: 'open/closed (garage doors)' },
              speed: { type: 'integer', description: '0-100' },
              volume: { type: 'integer', description: '0-100' },
              mute: { type: 'boolean' },
              target: { type: 'integer', description: '0-100 (blinds)' },
            },
            required: ['accessory'],
          },
        },
      },
      required: ['home', 'name', 'actions'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'update_scene',
    description:
      'Update a scene identified by name: rename it (new_name) and/or REPLACE all of its actions ' +
      '(same format as create_scene). Built-in scenes and scenes that belong to an automation cannot be modified. ' +
      'Requires a relay app version with scene management support.',
    inputSchema: {
      type: 'object',
      properties: {
        home: { type: 'string', description: 'Home slug key (e.g., "my_house_0bf8")' },
        name: { type: 'string', description: 'Current scene name (e.g., "Movie Night")' },
        new_name: { type: 'string', description: 'New scene name' },
        actions: {
          type: 'array',
          description: 'New accessory state changes (replaces all existing actions; same format as create_scene)',
          items: { type: 'object' },
        },
      },
      required: ['home', 'name'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'delete_scene',
    description:
      'Permanently delete a scene by name in a specific home. This cannot be undone. ' +
      'Built-in scenes and scenes that belong to an automation cannot be deleted this way ' +
      '(delete the automation instead — the error will say which one). ' +
      'Use get_state to see available scenes in _scenes. ' +
      'Requires a relay app version with scene deletion support; older relays return an unsupported-method error.',
    inputSchema: {
      type: 'object',
      properties: {
        home: { type: 'string', description: 'Home slug key (e.g., "my_house_0bf8")' },
        name: { type: 'string', description: 'Scene name (e.g., "Movie Night")' },
      },
      required: ['home', 'name'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: true },
  },
  {
    name: 'get_automations',
    description:
      'List HomeKit automations in every home (or filter by home). Returns {home_key: [automation], _meta}. ' +
      'Each automation has id, name, enabled, editable, trigger, actions, and last_fired. ' +
      'trigger and actions are returned in exactly the format create_automation/update_automation accept, ' +
      'so you can copy one, edit it, and send it back. ' +
      'trigger.conditions is a list ALL of which must hold. An entry {"operator":"or","conditions":[...]} holds when ' +
      'ANY ONE of its conditions does, {"operator":"not","conditions":[...]} when NONE does, and ' +
      '{"operator":"and",...} groups inside those; they nest. So [{"operator":"or","conditions":[A,B]}] means A or B, ' +
      'never A and B. trigger.conditionsNote means the relay could not say how its conditions combine: do not read ' +
      'them as all or as any. ' +
      'editable=false means the trigger was created outside Homecast (presence, location, or app-specific) ' +
      'and cannot be recreated: the automation can still be renamed, enabled/disabled (update_automation) or deleted, ' +
      'but its trigger/actions cannot be changed. ' +
      'trigger.activation_issue (e.g. "disabledNoHomeHub") means HomeKit has deactivated it — usually a home hub is required. ' +
      "Homes where the relay's Apple ID is view-only in Apple Home are listed in _meta.view_only_homes " +
      '(their automations are read-only from Homecast — note this restriction does NOT apply to Homecast ' +
      'automations, which are ours to write regardless). ' +
      'This lists HomeKit-native automations only; Homecast engine automations are separate — use get_hc_automations.',
    inputSchema: {
      type: 'object',
      properties: {
        filter_by_home: { type: 'string', description: 'Filter by home name substring' },
      },
    },
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'create_automation',
    description:
      'Create a HOMEKIT automation: WHEN the trigger fires (and all conditions pass), the actions set device properties. ' +
      'Homecast has TWO automation engines — pick deliberately. HOMEKIT (this tool) runs on the Apple home hub, so it ' +
      'keeps working when the relay Mac is off and appears in the Apple Home app; in exchange it can only test ' +
      'EQUALITY, cannot store state, cannot see virtual accessories, and needs the relay\'s Apple ID to have edit ' +
      'access. HOMECAST (create_hc_automation) runs on the relay Mac and supports numeric thresholds (above/below), ' +
      'AND/OR/NOT conditions, delays, notifications and virtual accessories, with no edit permission needed. ' +
      'Use this tool when it must survive the Mac being off or must show up in Apple Home; otherwise prefer ' +
      'create_hc_automation. ' +
      'Call get_state first to learn home/accessory slug keys and property names — automations use the same vocabulary. ' +
      'TRIGGER is exactly one of two forms. ' +
      '(1) TIMER — fires at a time: {"type":"timer","hour":7,"minute":30,"recurrenceType":"daily"|"weekly"|"once",' +
      '"timeZone":"Europe/London" (optional, defaults to home timezone)} or {"type":"timer","fireDate":"<ISO8601>"} for one-off. ' +
      '(2) EVENT: {"type":"event","events":[<event>,...],"conditions":[<condition>,...] (optional),' +
      '"endEvents":[<event>,...] (optional, deactivates it),"recurrences":[{"weekday":1},...] ' +
      '(optional, limits which days it may fire; weekday 1=Sunday...7=Saturday),"executeOnce":true|false (optional)}. ' +
      'The ONLY creatable event types: ' +
      '{"type":"characteristic","accessory":"<slug>","characteristic":"<property>","value":<v>} — fires when a device ' +
      'property becomes that value (e.g. characteristic "motion" value true; "contact" value 1; "on" value true) | ' +
      '{"type":"significantTime","significantEvent":"sunrise"|"sunset","offsetMinutes":-30 (optional, negative=before)} | ' +
      '{"type":"calendar","calendarComponents":{"hour":22,"minute":0,"weekday":6 (optional),"day","month" (optional)}} — time-of-day | ' +
      '{"type":"duration","durationSeconds":3600} — repeating interval. ' +
      'Presence and location (arrive/leave home) triggers CANNOT be created — Apple restricts them to the Home app; ' +
      'tell the user to create those in Apple Home. ' +
      'Virtual accessories CANNOT appear anywhere in a HomeKit automation — not as an event, a condition or an ' +
      'action — because HomeKit cannot see them, so their slug will not resolve. If the automation needs to remember ' +
      'state, use create_hc_automation with a virtual accessory instead; that is what they are for. ' +
      'CONDITIONS is a list that must ALL be true for actions to run, and support equality only ' +
      '(e.g. only while alarm_state is "away"): {"type":"characteristic","accessory":"<slug>","characteristic":"<property>","value":<v>}. ' +
      'For "any of" put them in a group: {"operator":"or","conditions":[...]} holds when ANY ONE does, ' +
      '{"operator":"not","conditions":[...]} when NONE does, {"operator":"and","conditions":[...]} when all do ' +
      '(for use inside those); groups nest. E.g. only while the alarm is home or off: ' +
      '[{"operator":"or","conditions":[{...alarm_state "home"},{...alarm_state "off"}]}]. ' +
      'Groups need an up-to-date Homecast app on the relay Mac; an older one refuses them with an error that says so. ' +
      'No greater/less-than or time-window conditions — if the user asked for a threshold ("above 65%", "below 5°C"), ' +
      'HomeKit cannot express it: use create_hc_automation with a "numeric" trigger rather than reporting it as ' +
      'impossible. ' +
      'ACTIONS is a list of device property changes using the set_state vocabulary: {"accessory":"<slug>","room":"<slug>" (optional), ' +
      'plus any of on, brightness, hue, saturation, color_temp, active, heat_target, cool_target, hvac_mode ("auto"/"heat"/"cool"), ' +
      'lock_target, alarm_target ("home"/"away"/"night"/"off"), door_target ("open"/"closed"), speed, volume, mute, target}. ' +
      'Actions can only set device properties — running a scene from an automation is not supported ' +
      '(set the same properties the scene would). ' +
      'NAME rule: automation names must end with a letter or number — HomeKit rejects trailing punctuation ' +
      '(e.g. "Lights (evening)" fails; use "Lights evening" or "Evening lights"). ' +
      'Returns {home, automation, message}; automation.id identifies it for update_automation/delete_automation. ' +
      'Requires the Homecast relay\'s Apple ID to have edit access in Apple Home ' +
      '("Add & Edit Accessories" / "Allow Editing"); if it doesn\'t, the error will say so. ' +
      'If a timer\'s hour/minute has already passed today, older relays may reject with ' +
      '"Fire date is in the past" — retry with fireDate set to tomorrow.',
    inputSchema: {
      type: 'object',
      properties: {
        home: { type: 'string', description: 'Home slug key (e.g., "my_house_0bf8")' },
        name: { type: 'string', description: 'Automation name' },
        trigger: { type: 'object', description: 'Trigger definition (timer or event, see tool description)' },
        actions: {
          type: 'array',
          description: 'Accessory state changes to apply when triggered',
          items: {
            type: 'object',
            properties: {
              accessory: { type: 'string', description: 'Accessory slug key (e.g., "ceiling_light_c3d4")' },
              room: { type: 'string', description: 'Room slug key (optional, informational)' },
              on: { type: 'boolean' },
              brightness: { type: 'integer', description: '0-100' },
              hue: { type: 'integer', description: '0-360' },
              saturation: { type: 'integer', description: '0-100' },
              color_temp: { type: 'integer', description: '140-500 mirek' },
              active: { type: 'boolean' },
              heat_target: { type: 'number' },
              cool_target: { type: 'number' },
              hvac_mode: { type: 'string', description: 'auto/heat/cool' },
              lock_target: { type: 'boolean' },
              alarm_target: { type: 'string', description: 'home/away/night/off' },
              door_target: { type: 'string', description: 'open/closed (garage doors)' },
              speed: { type: 'integer', description: '0-100' },
              volume: { type: 'integer', description: '0-100' },
              mute: { type: 'boolean' },
              target: { type: 'integer', description: '0-100 (blinds)' },
            },
            required: ['accessory'],
          },
        },
      },
      required: ['home', 'name', 'trigger', 'actions'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'update_automation',
    description:
      'Update a HomeKit automation. Provide home and id (from get_automations) plus any of: name, trigger, actions, enabled. ' +
      'enabled=true/false enables or disables it (the usual way to turn automations on/off). ' +
      'trigger and actions use exactly the create_automation format; supplying actions REPLACES all existing actions. ' +
      'Names must end with a letter or number (HomeKit rejects trailing punctuation). ' +
      'Send only what you are changing: to rename it or change its actions, leave trigger out. A trigger you do send is the ' +
      'whole trigger, conditions included (omitted conditions mean none), so copy them, groups and all, from ' +
      'get_automations when changing something else. Each part is compared with HomeKit and edited in ' +
      'place, so the automation keeps its id — except when the trigger switches between timer and event, or on older relays, ' +
      'which recreate it whenever the trigger changes. Always use the id from the response afterwards. ' +
      'Actions of an automation made in the Apple Home app can only be changed there. ' +
      'Automations with editable=false (presence/location/app-specific triggers) accept only name and enabled changes. ' +
      'A trigger with a conditionsNote cannot be changed until the relay\'s Homecast app is updated; its name, ' +
      'actions and enabled still can. ' +
      'Requires the Homecast relay\'s Apple ID to have edit access in Apple Home ' +
      '("Add & Edit Accessories" / "Allow Editing"); if it doesn\'t, the error will say so.',
    inputSchema: {
      type: 'object',
      properties: {
        home: { type: 'string', description: 'Home slug key (e.g., "my_house_0bf8")' },
        id: { type: 'string', description: 'Automation id from get_automations' },
        name: { type: 'string', description: 'New automation name' },
        trigger: { type: 'object', description: 'New trigger definition (same format as create_automation)' },
        actions: {
          type: 'array',
          description: 'New accessory state changes (replaces all existing actions)',
          items: { type: 'object' },
        },
        enabled: { type: 'boolean', description: 'Enable or disable the automation' },
      },
      required: ['home', 'id'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'delete_automation',
    description:
      'Permanently delete a HomeKit automation (get id from get_automations). This cannot be undone — ' +
      'the automation is removed from HomeKit and Apple Home immediately. ' +
      'To temporarily stop an automation, use update_automation with enabled=false instead.',
    inputSchema: {
      type: 'object',
      properties: {
        home: { type: 'string', description: 'Home slug key (e.g., "my_house_0bf8")' },
        id: { type: 'string', description: 'Automation id from get_automations' },
      },
      required: ['home', 'id'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: true },
  },

  // --- Homecast engine automations ---
  // A second, more capable automation engine that is NOT HomeKit. Every
  // description below leads with the distinction, because choosing the wrong
  // engine is the single most likely mistake: HomeKit silently cannot express
  // thresholds or stored state, and an agent that only knows create_automation
  // will report the request as impossible when it isn't.
  {
    name: 'get_hc_automations',
    description:
      'List HOMECAST automations (the Homecast engine, NOT HomeKit — see create_hc_automation for which is ' +
      'which). Narrow by home and/or by automation name (substring, any case).\n\n' +
      'Returns {home_key: [automation], _meta}. Each automation has id, name, description, enabled, mode, ' +
      'triggers, conditions, actions, last_triggered, trigger_count and updated_at. Every step comes back ' +
      'in full, with its id, in exactly the form create_hc_automation and update_hc_automation accept: copy ' +
      'one, change what you need and send it back, and nothing you did not change is lost. A webhook ' +
      'trigger carries its url.\n\n' +
      'For HomeKit-native automations use get_automations instead.',
    inputSchema: {
      type: 'object',
      properties: {
        filter_by_home: { type: 'string', description: 'Filter by home name substring' },
        filter_by_name: { type: 'string', description: 'Filter by automation name substring' },
      },
    },
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'get_hc_automation_runs',
    description:
      'Recent runs of one HOMECAST automation, newest first: when it ran, what triggered it, each step it ' +
      'took (with the step\'s id), how that step ended and what it produced. Use this to answer "why didn\'t ' +
      'it run?", "why did it stop?" and "what turned that on?" with what actually happened rather than a ' +
      'guess.\n\n' +
      'home is the home key and id is the automation\'s id (or its exact name), both from ' +
      'get_hc_automations. limit is 1 to 20, default 5.\n\n' +
      'To ask about a particular time ("last night"), give start and end as ISO 8601 times with their ' +
      'offset. An automation that checks every few minutes mostly stops at its conditions; acted_only leaves ' +
      'those runs out. summary counts every run in the window, however few are returned: acted, did_nothing ' +
      '(stopped at its conditions, or never started) and failed.\n\n' +
      'A run with blocked_reason never started: "disabled", "rate_limit", or "mode_single"/"mode_queued" ' +
      '(it was already running). A step whose result is "error" or "timeout" is where a run stopped, and ' +
      'its error says why. An empty list means it has not run in that time. The latest 100 runs that ' +
      'acted and the latest 100 that did nothing are kept; summary.oldest_kept is as far back as they go.\n\n' +
      '"executed" means the command was accepted, not that the accessory did it. For an alarm, a lock or a ' +
      'garage door the step\'s output says which: arrival is "arrived", "waiting", "not_arrived" (stillReads is ' +
      'what it says instead), "superseded" or "unknown". Where there is no arrival, compare with the ' +
      'accessory\'s history before saying that it worked.\n\n' +
      'Only Homecast-engine automations keep a run record. HomeKit-native automations (get_automations) and ' +
      'changes made by hand or in Apple Home leave none, so their cause cannot be looked up here.',
    inputSchema: {
      type: 'object',
      properties: {
        home: { type: 'string', description: 'Home key (e.g., "my_home_0bf8")' },
        id: { type: 'string', description: 'Automation id (or exact name) from get_hc_automations' },
        limit: { type: 'number', description: 'How many runs to return, 1 to 20 (default 5)' },
        start: { type: 'string', description: 'ISO 8601 time: only runs from then on' },
        end: { type: 'string', description: 'ISO 8601 time: only runs before then' },
        acted_only: { type: 'boolean', description: 'Leave out runs that did nothing (default false)' },
      },
      required: ['home', 'id'],
    },
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'create_hc_automation',
    description:
      'Create a HOMECAST automation. Homecast has TWO separate automation engines and this is the more ' +
      'capable one — pick deliberately.\n\n' +
      'HOMECAST (this tool) runs in the Homecast engine on the relay Mac. It supports numeric thresholds ' +
      '(above/below), AND/OR/NOT condition trees, branches, loops, waits, delays, notifications, HTTP ' +
      'requests, code, Homecast Agent steps and virtual accessories, and it does NOT need the relay\'s Apple ' +
      'ID to have edit access in Apple Home. It only runs while the relay Mac is awake and Homecast is ' +
      'running.\n\n' +
      'HOMEKIT (create_automation) runs on the Apple home hub, so it keeps working when the Mac is off — ' +
      'but it can only test equality (never "above 65"), cannot store state, cannot see virtual ' +
      'accessories, and needs edit permission.\n\n' +
      'DEFAULT TO THIS TOOL unless the automation must survive the Mac being off, or the user asked for it ' +
      'to appear in the Apple Home app. Build what was asked with the steps below rather than reporting it ' +
      'as impossible.\n\n' +
      'Call get_state first for home, accessory and group keys and property names — same vocabulary ' +
      'throughout. Accessories, groups and virtual accessories may be named by key or by name; an unknown ' +
      'or ambiguous one is refused with the candidates. Durations are seconds or ' +
      '{"hours":..,"minutes":..,"seconds":..}.\n\n' +
      'EVERY STEP (trigger, condition or action) may carry "id" (your own short name for it: letters, ' +
      'digits, _ or -, unique in the automation), "enabled":false (kept but skipped) and "note". Actions ' +
      'may also carry "alias" (a title), "on_error" ("stop", "continue" or "retry"), "max_retries" and ' +
      '"retry_delay_ms".\n\n' +
      'TRIGGERS (a list, at least one; ANY of them firing runs the automation): ' +
      '{"type":"device","accessory":"<key>","characteristic":"<prop>","to":<v>,"from":<v>,"for":<duration>} ' +
      '— "service_group":"<key>" in place of "accessory" for a group | {"type":"numeric", same target and ' +
      'characteristic, "above":<n>,"below":<n>,"for":<duration>} — the threshold trigger HomeKit cannot do ' +
      '| {"type":"virtual","virtual":"<key>","to":<v>} (or "above"/"below") — a virtual accessory\'s value ' +
      'changing; no characteristic needed | {"type":"time","at":"07:30","weekdays":[1,2,3,4,5]} (0 is ' +
      'Sunday) | {"type":"interval","hours":"/2","minutes":"0"} — "/n" every n, "*" every one, a number at ' +
      'that value | {"type":"sun","event":"sunrise"|"sunset","offset":<duration>} — negative for before, ' +
      'e.g. {"minutes":-30} | {"type":"webhook"} — runs when its URL is called; the id and URL are made for ' +
      'you and returned | ' +
      '{"type":"availability","accessory":"<key>","to":"unavailable"|"available","for":<duration>} | ' +
      '{"type":"event","event_type":"automation.error"} — another automation failed (or any event type) | ' +
      '{"type":"system","event":"relay_connected"|"relay_disconnected"|"automation_reloaded"} | ' +
      '{"type":"template","expression":"<expression>","for":<duration>}.\n\n' +
      'CONDITIONS (a list, ALL of which must pass; {"operator":"and"|"or"|"not","conditions":[...]} nests ' +
      'anywhere, and a list holding just one block is that block): ' +
      '{"type":"device","accessory":"<key>","characteristic":"<prop>","value":<v>} | ' +
      '{"type":"numeric","accessory":"<key>","characteristic":"<prop>","above":<n>,"below":<n>} | ' +
      '{"type":"virtual","virtual":"<key>","equals":<v>} (or "above"/"below") | ' +
      '{"type":"time","after":"09:00","before":"21:00","weekdays":[...]} | ' +
      '{"type":"sun","after":"sunset","before":"sunrise","after_offset":<duration>,"before_offset":<duration>} ' +
      '| {"type":"template","expression":"<expression>"} | {"type":"trigger","trigger":"<trigger id>"} — ' +
      'which trigger fired.\n\n' +
      'ACTIONS (a list, at least one, run in order; the blocks nest freely): ' +
      '{"type":"device","accessory":"<key>" or "service_group":"<key>", plus any of on, brightness, hue, ' +
      'saturation, color_temp, active, heat_target, cool_target, hvac_mode, lock_target, alarm_target, ' +
      'door_target, speed, volume, mute, target} — same vocabulary as set_state | ' +
      '{"type":"virtual","virtual":"<key>","operation":"set","value":<v>} — operations set, turn_on, ' +
      'turn_off, toggle, increment, decrement, reset, start, pause, resume, cancel, finish (optional ' +
      '"duration", "step") | {"type":"scene","scene":"<name>"} | {"type":"delay","seconds":300} | ' +
      '{"type":"notify","message":"...","title":"...","icon":"<icon name or https ' +
      'URL>","icon_color":"<colour>"} | {"type":"agent","prompt":"<what to check or do>","access":"read" ' +
      '(default) or "control"} — asks Homecast Agent part-way through the run; Homecast Cloud only; it ' +
      'never unlocks, opens, disarms, deletes or runs scenes, and it spends from the account\'s daily Agent ' +
      'allowance | ' +
      '{"type":"http","url":"...","method":"GET"|"POST"|"PUT"|"DELETE","headers":{...},"body":...,"auth":{"type":"bearer","token":"..."}} ' +
      '| {"type":"code","code":"return input.value * 2","timeout":5000} — JavaScript; what it returns is ' +
      'the step\'s result | {"type":"if","conditions":[...],"then":[...],"else":[...]} | ' +
      '{"type":"choose","choices":[{"conditions":[...],"actions":[...]}],"default":[...]} — the first path ' +
      'whose conditions pass | {"type":"parallel","branches":[[...],[...]]} | ' +
      '{"type":"repeat","mode":"count","count":3,"actions":[...]} — or "mode":"while" / "until" with ' +
      '"while" / "until" conditions, or "for_each" with "items":[...] | {"type":"wait","trigger":<a ' +
      'trigger, as above>,"timeout":<duration>,"continue_on_timeout":true,"on_timeout":[...]} — pause until ' +
      'it happens | {"type":"wait_template","expression":"<expression>", the same timeout fields} | ' +
      '{"type":"variables","variables":{"name":<v>}} | {"type":"stop","reason":"...","error":false} | ' +
      '{"type":"call","automation":"<id or name>","variables":{...}} — runs another Homecast automation | ' +
      '{"type":"toggle_automation","automation":"<id or ' +
      'name>","action":"enable"|"disable"|"toggle"|"trigger"} | ' +
      '{"type":"event","event_type":"...","event_data":{...}} | ' +
      '{"type":"merge","mode":"append"|"combine"|"wait_all","inputs":["<step id>",...]}.\n\n' +
      'USING EARLIER STEPS: text and values take {{ expressions }}. Give a step an "id" to use what it ' +
      'produced later: {{ nodes.<id>.data.text }} is an Agent step\'s answer, {{ nodes.<id>.data.body }} an ' +
      'HTTP response\'s body, {{ nodes.<id>.data.result }} a code step\'s return value; an id with "-" in it ' +
      'is written nodes[\'<id>\']. {{ trigger.to_value }} is the value that fired it, {{ ' +
      'trigger.webhook_payload }} a webhook call\'s body, {{ variables.<name> }} a variable.\n\n' +
      'To remember state between runs (e.g. "a dry cycle is already running"), create a virtual accessory ' +
      'with create_virtual_accessory, then read it in a condition and set it in an action. Names are ' +
      'free-form — the HomeKit trailing-punctuation rule does not apply here.\n\n' +
      'Returns {home, automation, message}: automation is exactly what get_hc_automations returns for it, ' +
      'with every step\'s id and any webhook\'s url. Check it with run_hc_automation. It opens in the app\'s ' +
      'visual editor, laid out automatically.',
    inputSchema: {
      type: 'object',
      properties: {
        home: { type: 'string', description: 'Home slug key (e.g., "my_house_0bf8")' },
        name: { type: 'string', description: 'Automation name' },
        triggers: {
          type: 'array',
          description: 'Trigger definitions — any one firing runs the automation (see tool description)',
          items: { type: 'object' },
        },
        conditions: {
          type: 'array',
          description: 'Optional conditions that must ALL pass (a list holding one block is that block)',
          items: { type: 'object' },
        },
        actions: {
          type: 'array',
          description: 'Actions to run in order (see tool description)',
          items: { type: 'object' },
        },
        enabled: { type: 'boolean', description: 'Defaults to true' },
        mode: {
          type: 'string',
          description: 'What happens if it re-triggers mid-run: single (default, ignore), restart, queued, parallel',
        },
        description: { type: 'string', description: 'Optional note shown in the editor' },
      },
      required: ['home', 'name', 'triggers', 'actions'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'update_hc_automation',
    description:
      'Update a HOMECAST automation (NOT a HomeKit one — use update_automation for those). Provide home and ' +
      'id from get_hc_automations, plus any of name, triggers, conditions, actions, enabled, mode, ' +
      'description. Formats are exactly create_hc_automation\'s.\n\n' +
      'enabled=true/false alone enables or disables it without resending the definition — the usual way to ' +
      'pause one.\n\n' +
      'Supplying triggers, conditions or actions REPLACES that whole list, so send the complete list: take ' +
      'it from get_hc_automations, change what you need and send it back with the ids its steps came with. ' +
      'Steps keep their ids, a webhook trigger keeps its URL, and a step sent without an id gets a new one. ' +
      'The automation\'s own id never changes. The version it replaces is kept: get_hc_automation_versions ' +
      'lists them and restore_hc_automation_version undoes a change.\n\n' +
      'Returns {home, automation, message}: automation is exactly what get_hc_automations returns for it.',
    inputSchema: {
      type: 'object',
      properties: {
        home: { type: 'string', description: 'Home slug key' },
        id: { type: 'string', description: 'Automation id from get_hc_automations' },
        name: { type: 'string', description: 'New name' },
        triggers: { type: 'array', description: 'New triggers (replaces all)', items: { type: 'object' } },
        conditions: { type: 'array', description: 'New conditions (replaces all)', items: { type: 'object' } },
        actions: { type: 'array', description: 'New actions (replaces all)', items: { type: 'object' } },
        enabled: { type: 'boolean', description: 'Enable or disable' },
        mode: { type: 'string', description: 'single, restart, queued or parallel' },
        description: { type: 'string' },
      },
      required: ['home', 'id'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'delete_hc_automation',
    description:
      'Permanently delete a HOMECAST automation (get id from get_hc_automations). This cannot be undone. To ' +
      'temporarily stop one, use update_hc_automation with enabled=false instead. For HomeKit-native ' +
      'automations use delete_automation.\n\n' +
      'Returns {home, deleted: {id, name}, message}.',
    inputSchema: {
      type: 'object',
      properties: {
        home: { type: 'string', description: 'Home slug key' },
        id: { type: 'string', description: 'Automation id from get_hc_automations' },
      },
      required: ['home', 'id'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: true },
  },
  {
    name: 'run_hc_automation',
    description:
      'Run a HOMECAST automation once, now, as if its trigger had fired — the same test the app\'s editor ' +
      'runs — and report what happened. Provide home and id (or exact name) from get_hc_automations; ' +
      'trigger is the id of the trigger to run it as (default: its first).\n\n' +
      'Its conditions are checked and then its actions really run: accessories change and notifications are ' +
      'sent, so say so before testing something with effects.\n\n' +
      'Returns {home, automation, run, message}. run has status, any error, and every step it took: its id, ' +
      'what it was, its result ("executed", "passed", "failed", "skipped", "error" or "timeout"), any ' +
      'error, and what it produced. A run still going after a minute carries on; run is then null, and ' +
      'get_hc_automation_runs shows how it ended.',
    inputSchema: {
      type: 'object',
      properties: {
        home: { type: 'string', description: 'Home key (e.g., "my_home_0bf8")' },
        id: { type: 'string', description: 'Automation id (or exact name) from get_hc_automations' },
        trigger: { type: 'string', description: 'Optional: the id of the trigger to run it as (default: its first)' },
      },
      required: ['home', 'id'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'get_hc_automation_versions',
    description:
      'The saved versions of a HOMECAST automation, newest first. Each time it is changed — in the app, by ' +
      'update_hc_automation or by a restore — the version it replaced is kept (the most recent 50). Provide ' +
      'home and id (or exact name) from get_hc_automations.\n\n' +
      'Each version has its number, when it was saved, its name, whether it was enabled, and how many ' +
      'triggers, conditions and actions it had. Give version to see that one in full, in ' +
      'get_hc_automations\' form. Put one back with restore_hc_automation_version.',
    inputSchema: {
      type: 'object',
      properties: {
        home: { type: 'string', description: 'Home key' },
        id: { type: 'string', description: 'Automation id (or exact name) from get_hc_automations' },
        version: { type: 'number', description: 'Optional: one version number, to see it in full' },
      },
      required: ['home', 'id'],
    },
    annotations: { readOnlyHint: true, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'restore_hc_automation_version',
    description:
      'Put a HOMECAST automation back to one of its saved versions (version from ' +
      'get_hc_automation_versions). The version it replaces is kept first, so a restore can itself be ' +
      'undone.\n\n' +
      'Returns {home, automation, restored_version, message}: automation is the restored automation as ' +
      'get_hc_automations returns it.',
    inputSchema: {
      type: 'object',
      properties: {
        home: { type: 'string', description: 'Home key' },
        id: { type: 'string', description: 'Automation id (or exact name) from get_hc_automations' },
        version: { type: 'number', description: 'Version number from get_hc_automation_versions' },
      },
      required: ['home', 'id', 'version'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'create_virtual_accessory',
    description:
      'Create a virtual accessory — a value the home remembers, which HomeKit has nowhere to store.\n\n' +
      'Use one whenever an automation needs memory: whether a cycle is already running, what mode the house ' +
      'is in, how many times something happened, or a setpoint to restore later. It appears in get_state ' +
      'alongside real devices, is writable with set_state, and can be read in a Homecast automation ' +
      'condition and written by a Homecast automation action.\n\n' +
      'HomeKit CANNOT see it: it will not resolve in create_automation, so an automation that depends on ' +
      'one must be a Homecast automation (create_hc_automation).\n\n' +
      'TYPES and their extra fields: "switch" — on/off, optional initial (true/false) | "mode" — a named ' +
      'choice; REQUIRES options (e.g. ["Idle","Running","Cancelled"]), optional initial (defaults to the ' +
      'first option) | "number" — a setting; REQUIRES min and max, optional step (default 1), unit, initial ' +
      '| "counter" — a tally; optional initial, step, min, max | "timer" — idle/active/paused; optional ' +
      'duration ({"hours":..,"minutes":..,"seconds":..}) | "text" — free text; optional initial | "date" — ' +
      'a date and time; optional initial (ISO 8601).\n\n' +
      'ROOM is optional and names the room it sits in, so it appears with that room\'s accessories in the ' +
      'app. Give the room it belongs with — a dry cycle for Bedroom 1 belongs in Bedroom 1 — and leave it ' +
      'out only for something genuinely house-wide, which sits at the top of the home instead. Unlike a ' +
      'real accessory it can be moved freely afterwards, with update_virtual_accessory.\n\n' +
      'Returns {home, virtual_accessory: {id, slug, name, type, room}, message} — use the slug to reference ' +
      'it.',
    inputSchema: {
      type: 'object',
      properties: {
        home: { type: 'string', description: 'Home slug key' },
        name: { type: 'string', description: 'Display name (e.g. "Bedroom 1 Dry Cycle")' },
        type: {
          type: 'string',
          description: 'switch, mode, number, counter, timer, text or date',
        },
        options: {
          type: 'array',
          description: 'Required for type "mode" — the named choices',
          items: { type: 'string' },
        },
        initial: { type: 'string', description: 'Starting value, as text ("true", "5", "Idle")' },
        min: { type: 'number', description: 'Required for type "number"' },
        max: { type: 'number', description: 'Required for type "number"' },
        step: { type: 'number', description: 'Increment for number/counter' },
        unit: { type: 'string', description: 'Display unit for number (e.g. "°C")' },
        duration: { type: 'object', description: 'Default duration for a timer: {hours, minutes, seconds}' },
        controllable: { type: 'boolean', description: 'Whether a person can change it from the dashboard (default true)' },
        icon: { type: 'string', description: 'Optional icon slug' },
        room: { type: 'string', description: 'Room name to place it in (omit for the top of the home)' },
      },
      required: ['home', 'name', 'type'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'update_virtual_accessory',
    description:
      'Change a virtual accessory\'s DEFINITION — its name, which room it sits in, or the settings that ' +
      'shape it (a mode\'s options, a number\'s min/max/step/unit, a counter\'s step, a timer\'s duration, the ' +
      'icon, whether it is controllable from the dashboard). Provide home and id (slug or id from ' +
      'get_state) plus only the fields you are changing.\n\n' +
      'ROOM moves it: name a room to put it there, pass an empty string to move it to the top of the home ' +
      'above the rooms, or omit it to leave it where it is. A virtual accessory is ours rather than ' +
      'HomeKit\'s, so it can be moved as often as you like — a real accessory cannot.\n\n' +
      'This does NOT change its current value — use set_state for that, exactly as you would for a real ' +
      'device.\n\n' +
      'The type cannot be changed: a mode is not a counter, and the stored value would not survive. Delete ' +
      'and recreate instead.\n\n' +
      'Changing a mode\'s options replaces the whole list; if the option it starts on is no longer in it, ' +
      'the start value moves to the first option so it cannot be left in a state nothing can select or ' +
      'match.\n\n' +
      'Automations referencing the accessory keep working — they resolve it by id, not by name — but a ' +
      'rename changes its slug, so re-read get_state before referring to it again.',
    inputSchema: {
      type: 'object',
      properties: {
        home: { type: 'string', description: 'Home slug key' },
        id: { type: 'string', description: 'Virtual accessory slug or id' },
        name: { type: 'string', description: 'New display name' },
        options: {
          type: 'array',
          description: 'Replacement choices for a "mode" accessory',
          items: { type: 'string' },
        },
        initial: { type: 'string', description: 'New starting value, as text (not the current value — use set_state for that)' },
        min: { type: 'number' },
        max: { type: 'number' },
        step: { type: 'number' },
        unit: { type: 'string' },
        duration: { type: 'object', description: 'New default duration for a timer: {hours, minutes, seconds}' },
        controllable: { type: 'boolean' },
        icon: { type: 'string' },
        room: { type: 'string', description: 'Room to move it to; "" moves it to the top of the home' },
      },
      required: ['home', 'id'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: false },
  },
  {
    name: 'delete_virtual_accessory',
    description:
      'Permanently delete a virtual accessory (slug or id from get_state). This cannot be undone, and any ' +
      'Homecast automation still referencing it will fail to resolve it — check get_hc_automations first.\n\n' +
      'Returns {home, deleted: {id, name}, message}.',
    inputSchema: {
      type: 'object',
      properties: {
        home: { type: 'string', description: 'Home slug key' },
        id: { type: 'string', description: 'Virtual accessory slug or id' },
      },
      required: ['home', 'id'],
    },
    annotations: { readOnlyHint: false, openWorldHint: true, destructiveHint: true },
  },
];


// --- Personalized tool descriptions ---
// tools/list appends the account's actual home keys and room names to the
// get_state/get_automations descriptions so the model knows valid filter
// values without a discovery call. Cached briefly — homes/rooms rarely change.

const HOME_CONTEXT_TTL_MS = 60_000;
const HOME_CONTEXT_MAX_HOMES = 10;
const HOME_CONTEXT_MAX_ROOMS = 15;
const PERSONALIZED_TOOLS = new Set(['get_state', 'get_automations']);

let homeContextCache: { expires: number; block: string } | null = null;

export function resetHomeContextCache(): void {
  homeContextCache = null;
}

async function getHomeContextBlock(caller: Caller): Promise<string> {
  // The cached line names every home, so it is only for a caller who has them all.
  const everyHome = caller.homes === null;
  const act = limitedTo(caller, executeHomeKitAction);
  if (everyHome && homeContextCache && homeContextCache.expires > Date.now()) {
    return homeContextCache.block;
  }
  let block = '';
  try {
    const homesResult = await act('homes.list') as any;
    const allHomes = homesResult?.homes || [];
    const homes = allHomes.slice(0, HOME_CONTEXT_MAX_HOMES);
    if (homes.length > 0) {
      const parts: string[] = [];
      for (const home of homes) {
        const slug = uniqueKey(home.name, home.id);
        let rooms: string[] = [];
        try {
          const roomsResult = await act('rooms.list', { homeId: home.id }) as any;
          // Display names, as the cloud lists them: filter_by_room matches
          // "Bathroom 1" as well as bathroom_1_92f6.
          const seen = new Map<string, string>();
          for (const r of roomsResult?.rooms || []) {
            const name = String(r.name || '').trim();
            if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
          }
          rooms = [...seen.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, name]) => name);
        } catch {
          // Rooms unavailable — list the home without them
        }
        const shown = rooms.slice(0, HOME_CONTEXT_MAX_ROOMS);
        const more = rooms.length - shown.length;
        const annotations: string[] = [];
        if (shown.length > 0) {
          annotations.push(`rooms: ${shown.join(', ')}${more > 0 ? `, +${more} more` : ''}`);
        }
        // Relay's Apple ID is view-only in Apple Home (undefined = unknown/older relay)
        if (home.isAdmin === false) {
          annotations.push('HomeKit automations read-only');
        }
        parts.push(annotations.length > 0 ? `${slug} (${annotations.join('; ')})` : slug);
      }
      const extraHomes = allHomes.length - homes.length;
      block =
        `\n\nThis account's homes: ${parts.join('; ')}` +
        (extraHomes > 0 ? `; +${extraHomes} more homes` : '') +
        `. Use the exact home key for home/filter_by_home parameters; room names work as filter_by_room values.`;
    }
  } catch {
    block = '';
  }
  if (everyHome) homeContextCache = { expires: Date.now() + HOME_CONTEXT_TTL_MS, block };
  return block;
}

/** Tools that find their own homes, and so are held to the caller's by what they are given to look with. */
const FINDS_ITS_HOMES = new Set(['get_state', 'get_history', 'query_history', 'get_automations', 'get_hc_automations']);

function changesSomething(tool: (typeof TOOLS)[number]): boolean {
  return !tool.annotations.readOnlyHint;
}

function mayControlSomewhere(caller: Caller): boolean {
  return hasRole(caller, 'control') && (!caller.homes || [...caller.homes.values()].includes('control'));
}

async function listToolsPersonalized(caller: Caller): Promise<typeof TOOLS> {
  const tools = mayControlSomewhere(caller) ? TOOLS : TOOLS.filter(tool => !changesSomething(tool));
  const block = await getHomeContextBlock(caller);
  if (!block) return tools;
  return tools.map((tool) =>
    PERSONALIZED_TOOLS.has(tool.name) ? { ...tool, description: tool.description + block } : tool
  );
}

async function callTool(name: string, args: Record<string, unknown>, caller: Caller): Promise<unknown> {
  const act = limitedTo(caller, executeHomeKitAction);
  const listHomes = () => act('homes.list');
  const tool = TOOLS.find(t => t.name === name);
  if (tool && !FINDS_ITS_HOMES.has(name)) {
    const named = Array.isArray(args.updates)
      ? args.updates.map(update => (update as Record<string, unknown> | null)?.home)
      : [args.home];
    await requireHomes(caller, named, changesSomething(tool), executeHomeKitAction);
  }
  switch (name) {
    case 'get_state': {
      return await handleGetState({
        home: args.filter_by_home as string | undefined,
        room: args.filter_by_room as string | undefined,
        type: args.filter_by_type as string | undefined,
        name: args.filter_by_name as string | undefined,
        on: typeof args.filter_by_on === 'boolean' ? args.filter_by_on : undefined,
      }, act);
    }

    case 'get_history': {
      const { handleGetHistory } = await import('./local-rest');
      return await handleGetHistory({
        home: args.home as string | undefined,
        accessory: args.accessory as string,
        characteristic: args.characteristic as string | undefined,
        hours: args.hours as number | undefined,
        max_points: args.max_points as number | undefined,
      }, act);
    }

    case 'query_history': {
      const { handleQueryHistory } = await import('./local-rest');
      return await handleQueryHistory({
        home: args.home as string | undefined,
        accessories: args.accessories as string[] | undefined,
        characteristics: args.characteristics as string[] | undefined,
        start: args.start as string | undefined,
        end: args.end as string | undefined,
        resolution: args.resolution as 'auto' | 'raw' | 'hourly' | 'daily' | undefined,
        max_points_per_series: args.max_points_per_series as number | undefined,
      }, act);
    }

    case 'set_state': {
      const updates = args.updates as Array<Record<string, unknown>>;
      if (!updates || !Array.isArray(updates)) {
        throw new Error('updates must be an array');
      }
      return await handleSetState(updates);
    }

    case 'run_scene': {
      const homeSlug = args.home as string;
      const sceneName = args.name as string;
      if (!homeSlug || !sceneName) {
        throw new Error("Both 'home' and 'name' are required");
      }

      // Resolve home slug key to HomeKit UUID
      const homesResult = await executeHomeKitAction('homes.list') as any;
      const homes = homesResult?.homes || [];
      const homeEntry = homes.find((h: any) => uniqueKey(h.name, h.id) === homeSlug);
      if (!homeEntry) {
        throw new Error(`Home not found: ${homeSlug}`);
      }

      // Find scene by name in that home
      const scenesResult = await executeHomeKitAction('scenes.list', { homeId: homeEntry.id }) as any;
      const scenes = scenesResult?.scenes || [];
      const scene = scenes.find((s: any) =>
        s.name?.toLowerCase() === sceneName.toLowerCase()
      );
      if (!scene) {
        throw new Error(`Scene not found: "${sceneName}" in ${homeSlug}`);
      }

      await executeHomeKitAction('scene.execute', { sceneId: scene.id });
      return { success: true, scene: scene.name, home: homeSlug };
    }

    case 'create_scene': {
      const homeSlug = args.home as string;
      const sceneName = args.name as string;
      const actions = args.actions as Array<Record<string, unknown>>;
      if (!homeSlug || !sceneName || !actions) {
        throw new Error("'home', 'name' and 'actions' are required");
      }

      const { homeId } = await resolveHome(homeSlug);
      const name = validateAutomationName(sceneName);
      const index = await buildAccessoryIndex(homeId);
      const actionsPayload = buildActionsPayload(actions, index);

      await executeHomeKitWrite('scene.create', { homeId, name, actions: actionsPayload });
      return { success: true, scene: name, home: homeSlug, message: 'Scene created' };
    }

    case 'update_scene': {
      const homeSlug = args.home as string;
      const sceneName = args.name as string;
      if (!homeSlug || !sceneName) {
        throw new Error("Both 'home' and 'name' are required");
      }

      const { homeId } = await resolveHome(homeSlug);
      const scenesResult = await executeHomeKitAction('scenes.list', { homeId }) as any;
      const scenes = scenesResult?.scenes || [];
      const scene = scenes.find((s: any) =>
        s.name?.toLowerCase() === sceneName.toLowerCase()
      );
      if (!scene) {
        const available = scenes.map((s: any) => s.name);
        throw new Error(`Scene not found: "${sceneName}" in ${homeSlug}. Available: [${available.join(', ')}]`);
      }
      if (scene.automationName) {
        throw new Error(
          `Scene "${scene.name}" is used by automation "${scene.automationName}" — ` +
          'it cannot be modified; delete or edit the automation instead (update_automation).'
        );
      }

      const payload: Record<string, unknown> = { sceneId: scene.id };
      if (args.new_name !== undefined) {
        payload.name = validateAutomationName(args.new_name as string);
      }
      if (args.actions !== undefined) {
        const index = await buildAccessoryIndex(homeId);
        payload.actions = buildActionsPayload(args.actions as Array<Record<string, unknown>>, index);
      }
      if (Object.keys(payload).length === 1) {
        throw new Error('Provide at least one of: new_name, actions');
      }

      await executeHomeKitWrite('scene.update', payload);
      return { success: true, scene: (payload.name as string) || scene.name, home: homeSlug, message: 'Scene updated' };
    }

    case 'delete_scene': {
      const homeSlug = args.home as string;
      const sceneName = args.name as string;
      if (!homeSlug || !sceneName) {
        throw new Error("Both 'home' and 'name' are required");
      }

      const homesResult = await executeHomeKitAction('homes.list') as any;
      const homes = homesResult?.homes || [];
      const homeEntry = homes.find((h: any) => uniqueKey(h.name, h.id) === homeSlug);
      if (!homeEntry) {
        throw new Error(`Home not found: ${homeSlug}`);
      }

      const scenesResult = await executeHomeKitAction('scenes.list', { homeId: homeEntry.id }) as any;
      const scenes = scenesResult?.scenes || [];
      const scene = scenes.find((s: any) =>
        s.name?.toLowerCase() === sceneName.toLowerCase()
      );
      if (!scene) {
        const available = scenes.map((s: any) => s.name);
        throw new Error(`Scene not found: "${sceneName}" in ${homeSlug}. Available: [${available.join(', ')}]`);
      }
      if (scene.automationName) {
        throw new Error(
          `Scene "${scene.name}" is used by automation "${scene.automationName}" — ` +
          'delete the automation instead (delete_automation).'
        );
      }

      await executeHomeKitWrite('scene.delete', { sceneId: scene.id });
      return { success: true, scene: scene.name, home: homeSlug, message: 'Scene deleted' };
    }

    case 'get_automations': {
      return await handleGetAutomations(args.filter_by_home as string | undefined, listHomes);
    }

    case 'create_automation': {
      const { home, name: automationName, trigger, actions } = args as {
        home?: string; name?: string; trigger?: Record<string, unknown>; actions?: Array<Record<string, unknown>>;
      };
      if (!home || !automationName || !trigger || !actions) {
        throw new Error("'home', 'name', 'trigger' and 'actions' are required");
      }
      return await handleCreateAutomation({ home, name: automationName, trigger, actions });
    }

    case 'update_automation': {
      const { home, id } = args as { home?: string; id?: string };
      if (!home || !id) {
        throw new Error("'home' and 'id' are required");
      }
      return await handleUpdateAutomation({
        home,
        id,
        name: args.name as string | undefined,
        trigger: args.trigger as Record<string, unknown> | undefined,
        actions: args.actions as Array<Record<string, unknown>> | undefined,
        enabled: args.enabled as boolean | undefined,
      });
    }

    case 'delete_automation': {
      const { home, id } = args as { home?: string; id?: string };
      if (!home || !id) {
        throw new Error("'home' and 'id' are required");
      }
      return await handleDeleteAutomation({ home, id });
    }

    // --- Homecast engine automations ---

    case 'get_hc_automations': {
      return await handleGetHcAutomations(
        args.filter_by_home as string | undefined,
        args.filter_by_name as string | undefined,
        listHomes,
      );
    }

    case 'get_hc_automation_runs': {
      const { home, id, limit, start, end, acted_only } = args as {
        home?: string; id?: string; limit?: number; start?: string; end?: string; acted_only?: boolean;
      };
      if (!home || !id) throw new Error("'home' and 'id' are required");
      return await handleGetHcAutomationRuns({ home, id, limit, start, end, acted_only });
    }

    case 'create_hc_automation': {
      const { home, name: automationName, triggers, actions } = args as {
        home?: string; name?: string;
        triggers?: Array<Record<string, unknown>>; actions?: Array<Record<string, unknown>>;
      };
      if (!home || !automationName || !triggers || !actions) {
        throw new Error("'home', 'name', 'triggers' and 'actions' are required");
      }
      return await handleCreateHcAutomation({
        home,
        name: automationName,
        triggers,
        conditions: args.conditions as Array<Record<string, unknown>> | undefined,
        actions,
        enabled: args.enabled as boolean | undefined,
        mode: args.mode as string | undefined,
        description: args.description as string | undefined,
      });
    }

    case 'update_hc_automation': {
      const { home, id } = args as { home?: string; id?: string };
      if (!home || !id) {
        throw new Error("'home' and 'id' are required");
      }
      return await handleUpdateHcAutomation({
        home,
        id,
        name: args.name as string | undefined,
        triggers: args.triggers as Array<Record<string, unknown>> | undefined,
        conditions: args.conditions as Array<Record<string, unknown>> | undefined,
        actions: args.actions as Array<Record<string, unknown>> | undefined,
        enabled: args.enabled as boolean | undefined,
        mode: args.mode as string | undefined,
        description: args.description as string | undefined,
      });
    }

    case 'delete_hc_automation': {
      const { home, id } = args as { home?: string; id?: string };
      if (!home || !id) {
        throw new Error("'home' and 'id' are required");
      }
      return await handleDeleteHcAutomation({ home, id });
    }

    case 'run_hc_automation': {
      const { home, id, trigger } = args as { home?: string; id?: string; trigger?: string };
      if (!home || !id) throw new Error("'home' and 'id' are required");
      return await handleRunHcAutomation({ home, id, trigger });
    }

    case 'get_hc_automation_versions': {
      const { home, id, version } = args as { home?: string; id?: string; version?: number };
      if (!home || !id) throw new Error("'home' and 'id' are required");
      return await handleGetHcAutomationVersions({ home, id, version });
    }

    case 'restore_hc_automation_version': {
      const { home, id, version } = args as { home?: string; id?: string; version?: number };
      if (!home || !id || version === undefined || version === null) {
        throw new Error("'home', 'id' and 'version' are required");
      }
      return await handleRestoreHcAutomationVersion({ home, id, version });
    }

    case 'create_virtual_accessory': {
      const { home, name: accessoryName, type } = args as {
        home?: string; name?: string; type?: string;
      };
      if (!home || !accessoryName || !type) {
        throw new Error("'home', 'name' and 'type' are required");
      }
      return await handleCreateVirtualAccessory({
        home,
        name: accessoryName,
        type,
        options: args.options as string[] | undefined,
        initial: args.initial,
        min: args.min as number | undefined,
        max: args.max as number | undefined,
        step: args.step as number | undefined,
        unit: args.unit as string | undefined,
        duration: args.duration,
        controllable: args.controllable as boolean | undefined,
        icon: args.icon as string | undefined,
        room: args.room as string | undefined,
      });
    }

    case 'update_virtual_accessory': {
      const { home, id } = args as { home?: string; id?: string };
      if (!home || !id) {
        throw new Error("'home' and 'id' are required");
      }
      return await handleUpdateVirtualAccessory({
        home,
        id,
        name: args.name as string | undefined,
        options: args.options as string[] | undefined,
        initial: args.initial,
        min: args.min as number | undefined,
        max: args.max as number | undefined,
        step: args.step as number | undefined,
        unit: args.unit as string | undefined,
        duration: args.duration,
        controllable: args.controllable as boolean | undefined,
        icon: args.icon as string | undefined,
        room: args.room as string | undefined,
      });
    }

    case 'delete_virtual_accessory': {
      const { home, id } = args as { home?: string; id?: string };
      if (!home || !id) {
        throw new Error("'home' and 'id' are required");
      }
      return await handleDeleteVirtualAccessory({ home, id });
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function handleJsonRpc(request: JsonRpcRequest, caller: Caller): Promise<JsonRpcResponse> {
  return (async () => {
    switch (request.method) {
      case 'initialize':
        return {
          jsonrpc: '2.0' as const,
          id: request.id ?? null,
          result: {
            protocolVersion: '2024-11-05',
            serverInfo: SERVER_INFO,
            capabilities: { tools: {} },
          },
        };

      case 'notifications/initialized':
        return { jsonrpc: '2.0' as const, id: request.id ?? null, result: {} };

      case 'tools/list':
        return {
          jsonrpc: '2.0' as const,
          id: request.id ?? null,
          result: { tools: await listToolsPersonalized(caller) },
        };

      case 'tools/call': {
        const toolName = (request.params as any)?.name as string;
        const toolArgs = (request.params as any)?.arguments || {};
        try {
          const result = await callTool(toolName, toolArgs, caller);
          return {
            jsonrpc: '2.0' as const,
            id: request.id ?? null,
            result: {
              content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
            },
          };
        } catch (e: any) {
          return {
            jsonrpc: '2.0' as const,
            id: request.id ?? null,
            result: {
              content: [{ type: 'text', text: `Error: ${e.message}` }],
              isError: true,
            },
          };
        }
      }

      case 'ping':
        return { jsonrpc: '2.0' as const, id: request.id ?? null, result: {} };

      default:
        return {
          jsonrpc: '2.0' as const,
          id: request.id ?? null,
          error: { code: -32601, message: `Method not found: ${request.method}` },
        };
    }
  })();
}

export async function handleMCP(body: string, caller: Caller): Promise<string> {
  try {
    const request = JSON.parse(body) as JsonRpcRequest;
    const response = await handleJsonRpc(request, caller);
    return JSON.stringify(response);
  } catch (e: any) {
    return JSON.stringify({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Parse error: ' + e.message },
    });
  }
}
