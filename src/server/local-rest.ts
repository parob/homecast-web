/**
 * Community mode: REST API endpoints.
 * Same interface as the cloud REST API.
 */

import { executeHomeKitAction } from '../relay/local-handler';
import { executeHomeKitWrite } from './homekit-write';
import { communityRequest } from './connection';
import { limitedTo, type Caller } from './local-access';
import { DOOR_WORDS, doorNumber } from '@/lib/garage-door';

/** `executeHomeKitAction`, or that held to one caller's homes. */
type Act = (action: string, payload?: Record<string, unknown>) => Promise<unknown>;

interface HTTPRequest {
  method: string;
  path: string;
  body?: string;
  authorization?: string;
}

export async function handleREST(req: HTTPRequest, caller: Caller): Promise<unknown> {
  const act = limitedTo(caller, executeHomeKitAction);
  const request = limitedTo(caller, communityRequest);
  const write = limitedTo(caller, (action, payload) => executeHomeKitWrite(action, payload ?? {}));
  const { method, path } = req;
  // Parse query params from path
  const [cleanPath, queryString] = path.split('?');
  const params = new URLSearchParams(queryString || '');

  // Strip /rest prefix
  const route = cleanPath.replace(/^\/rest/, '');

  try {
    switch (true) {
      // GET /rest/homes
      case method === 'GET' && route === '/homes': {
        const result = await act('homes.list') as any;
        return result?.homes || [];
      }

      // GET /rest/state?home=X&room=X&type=X&name=X
      case method === 'GET' && (route === '/state' || route === ''): {
        return getState(params, act);
      }

      // GET /rest/accessories?home=X&room=X&type=X&name=X
      case method === 'GET' && route === '/accessories': {
        const payload: Record<string, unknown> = { includeValues: true, includeAll: true };
        if (params.get('home')) payload.homeId = params.get('home');
        if (params.get('room')) payload.roomId = params.get('room');
        const result = await act('accessories.list', payload) as any;
        let accessories = result?.accessories || [];
        // Filter by type/name if specified
        const typeFilter = params.get('type');
        const nameFilter = params.get('name');
        if (typeFilter) accessories = accessories.filter((a: any) => a.category?.toLowerCase() === typeFilter.toLowerCase());
        if (nameFilter) accessories = accessories.filter((a: any) => a.name?.toLowerCase().includes(nameFilter.toLowerCase()));
        return accessories;
      }

      // GET /rest/accessories/:id
      case method === 'GET' && route.startsWith('/accessories/'): {
        const accessoryId = route.replace('/accessories/', '');
        const result = await act('accessory.get', { accessoryId }) as any;
        return result?.accessory || null;
      }

      // POST /rest/state
      case method === 'POST' && route === '/state': {
        if (!req.body) return { error: 'Missing body' };
        const body = JSON.parse(req.body);

        // Community format: { state: { ... }, homeId: "..." }
        if ('state' in body) {
          const state = body.state;
          const homeId = body.homeId || body.home_id;
          await request('state.set', { state, homeId });
          return { success: true };
        }

        // Cloud format: { home_key: { room_key: { acc_key: { on: true } } } }
        // Resolve home slug keys to HomeKit UUIDs, pass room dict to setState
        const homesResult = await act('homes.list') as any;
        const homes = homesResult?.homes || [];
        const homeKeyToId: Record<string, string> = {};
        for (const home of homes) {
          homeKeyToId[uniqueKey(home.name, home.id)] = home.id;
        }

        let updated = 0;
        let failed = 0;
        const changes: string[] = [];
        const errors: string[] = [];

        for (const [homeKey, homeData] of Object.entries(body)) {
          if (homeKey.startsWith('_') || !homeData || typeof homeData !== 'object') continue;
          const homeId = homeKeyToId[homeKey];
          if (!homeId) { errors.push(`${homeKey}: home not found`); failed++; continue; }

          // A garage door asked for in anything but words is refused; the rest goes ahead.
          const accepted: Record<string, any> = {};
          for (const [roomKey, roomData] of Object.entries(homeData as Record<string, any>)) {
            if (typeof roomData !== 'object' || roomData === null) { accepted[roomKey] = roomData; continue; }
            for (const [accKey, props] of Object.entries(roomData as Record<string, any>)) {
              const refusal = doorRefusal(props);
              if (refusal) { errors.push(`${homeKey}/${roomKey}/${accKey}.door_target: ${refusal}`); failed++; continue; }
              (accepted[roomKey] ??= {})[accKey] = props;
            }
          }
          if (Object.keys(accepted).length === 0) continue;

          try {
            await request('state.set', { state: accepted, homeId });
            for (const [roomKey, roomData] of Object.entries(accepted)) {
              if (typeof roomData !== 'object' || roomData === null) continue;
              for (const [accKey, props] of Object.entries(roomData as Record<string, any>)) {
                if (typeof props !== 'object' || props === null) continue;
                updated++;
                const propList = Object.entries(props).filter(([k]) => k !== 'type' && k !== '_settable').map(([k, v]) => `${k}=${v}`).join(', ');
                changes.push(`${homeKey}/${roomKey}/${accKey}: ${propList}`);
              }
            }
          } catch (e: any) {
            errors.push(`${homeKey}: ${e.message}`);
            failed++;
          }
        }

        return { updated, failed, changes, errors, message: updated > 0 ? `Updated ${updated} accessor${updated === 1 ? 'y' : 'ies'}` : 'No updates' };
      }

      // GET /rest/history?accessory=X&home=X&characteristic=X&hours=24&max_points=200
      case method === 'GET' && route === '/history': {
        return handleGetHistory({
          home: params.get('home') || undefined,
          accessory: params.get('accessory') || '',
          characteristic: params.get('characteristic') || undefined,
          hours: params.get('hours') ? Number(params.get('hours')) : undefined,
          max_points: params.get('max_points') ? Number(params.get('max_points')) : undefined,
        }, act);
      }

      // GET /rest/scenes?home=X
      case method === 'GET' && route === '/scenes': {
        const homeId = params.get('home');
        if (!homeId) return { error: 'home parameter required' };
        const result = await act('scenes.list', { homeId }) as any;
        return result?.scenes || [];
      }

      // POST /rest/scenes — create a scene {homeId, name, actions}
      case method === 'POST' && route === '/scenes': {
        if (!req.body) return { error: 'Missing body' };
        const body = JSON.parse(req.body);
        return await write('scene.create', body);
      }

      // PATCH /rest/scenes/:id — update a scene {name?, actions?}
      case method === 'PATCH' && route.startsWith('/scenes/'): {
        const sceneId = route.replace('/scenes/', '');
        if (!req.body) return { error: 'Missing body' };
        const body = JSON.parse(req.body);
        return await write('scene.update', { sceneId, ...body });
      }

      // DELETE /rest/scenes/:id
      case method === 'DELETE' && route.startsWith('/scenes/'): {
        const sceneId = route.replace('/scenes/', '');
        return await write('scene.delete', { sceneId });
      }

      // POST /rest/scenes/:id/execute
      case method === 'POST' && route.match(/^\/scenes\/[^/]+\/execute$/): {
        const sceneId = route.split('/')[2];
        await act('scene.execute', { sceneId });
        return { success: true };
      }

      // POST /rest/scene — execute scene by home key + name (cloud-compatible)
      case method === 'POST' && route === '/scene': {
        if (!req.body) return { error: 'Missing body' };
        const body = JSON.parse(req.body);
        const homeKey = body.home;
        const sceneName = body.name;
        if (!homeKey || !sceneName) {
          return { error: "Both 'home' and 'name' are required" };
        }

        // Resolve home slug key to UUID
        const homesResult = await act('homes.list') as any;
        const homes = homesResult?.homes || [];
        const homeKeyToId: Record<string, string> = {};
        for (const home of homes) {
          homeKeyToId[uniqueKey(home.name, home.id)] = home.id;
        }

        const homeId = homeKeyToId[homeKey];
        if (!homeId) {
          return { error: `Home not found: ${homeKey}` };
        }

        // Get scenes and find by name
        const scenesResult = await act('scenes.list', { homeId }) as any;
        const scenes = scenesResult?.scenes || [];
        const scene = scenes.find((s: any) => (s.name || '').toLowerCase() === sceneName.toLowerCase());
        if (!scene) {
          const available = scenes.map((s: any) => s.name);
          return { error: `Scene '${sceneName}' not found. Available: ${JSON.stringify(available)}` };
        }

        await act('scene.execute', { sceneId: scene.id });
        return { success: true };
      }

      // GET /rest/rooms?home=X
      case method === 'GET' && route === '/rooms': {
        const homeId = params.get('home');
        if (!homeId) return { error: 'home parameter required' };
        const result = await act('rooms.list', { homeId }) as any;
        return result?.rooms || [];
      }

      default:
        return { error: 'Not found', path: route };
    }
  } catch (e: any) {
    return { error: e.message || 'Internal error' };
  }
}

// --- GET /rest/state — simplified, AI-friendly state representation ---

// Characteristic type → simple name mapping (matches cloud server)
export const CHAR_TO_SIMPLE: Record<string, string> = {
  on: 'on', power_state: 'on', active: 'active', status_active: 'status_active',
  brightness: 'brightness', hue: 'hue', saturation: 'saturation', color_temperature: 'color_temp',
  current_temperature: 'current_temp', heating_threshold: 'heat_target',
  cooling_threshold: 'cool_target', target_temperature: 'target_temp',
  lock_current_state: 'locked', lock_target_state: 'lock_target',
  security_system_current_state: 'alarm_state', security_system_target_state: 'alarm_target',
  current_door_state: 'door_state', target_door_state: 'door_target', obstruction_detected: 'obstruction',
  motion_detected: 'motion', contact_state: 'contact',
  battery_level: 'battery', status_low_battery: 'low_battery',
  volume: 'volume', mute: 'mute',
  // The names set_state has always accepted for these (`speed`, `target`,
  // `hvac_mode`), and the ones the automation tools, the MQTT bridge and
  // CharacteristicMapper use. Unmapped, the relay's own names passed through,
  // so get_state advertised `_settable: ["target_position"]` while set_state
  // only took `target` — a blind could be read but not moved.
  rotation_speed: 'speed', target_position: 'target',
  target_heater_cooler_state: 'hvac_mode', current_heater_cooler_state: 'hvac_state',
};

export const UUID_TO_SIMPLE: Record<string, string> = {
  '000000b1-0000-1000-8000-0026bb765291': 'hvac_state',
  '000000b2-0000-1000-8000-0026bb765291': 'hvac_mode',
};

// `battery` is NOT skipped: battery_level and status_low_battery live on the
// battery service, so skipping it meant no accessory ever reported `battery`.
const SKIP_SERVICES = new Set(['accessory_information', 'label']);

/** HomeKit enums that get_state reports as words, and set_state accepts as words. */
export const ENUM_WORDS: Record<string, Record<number, string>> = {
  alarm_state: { 0: 'home', 1: 'away', 2: 'night', 3: 'off', 4: 'triggered' },
  alarm_target: { 0: 'home', 1: 'away', 2: 'night', 3: 'off' },
  hvac_state: { 0: 'inactive', 1: 'idle', 2: 'heating', 3: 'cooling' },
  hvac_mode: { 0: 'auto', 1: 'heat', 2: 'cool' },
  ...DOOR_WORDS,
};

/**
 * Every property set_state accepts — the Cloud's `AccessoryUpdate` fields, so
 * the two editions take the same writes. MCP and REST both read this.
 */
export const SET_STATE_PROPERTIES: ReadonlySet<string> = new Set([
  'on', 'brightness', 'hue', 'saturation', 'color_temp', 'active',
  'heat_target', 'cool_target', 'hvac_mode', 'lock_target', 'alarm_target', 'door_target',
  'speed', 'volume', 'mute', 'target',
  // Climate settings get_state reports in `_settable` that used to be dropped:
  // a thermostat's setpoint and mode, and an air conditioner's swing.
  'target_temp', 'heating_cooling_target', 'swing_mode',
  'virtual_mode', 'virtual_count', 'virtual_number', 'virtual_text',
  'virtual_datetime', 'virtual_timer',
]);
const SKIP_CHARS = new Set(['name', 'manufacturer', 'model', 'serial_number', 'firmware_revision', 'hardware_revision', 'identify']);

// Re-exported so every existing importer (and the parity test) keeps working;
// the definition lives in lib/slug so the relay can use it without pulling this
// module's whole dependency graph in.
import { sanitizeName, uniqueKey } from '@/lib/slug';
export { sanitizeName, uniqueKey };

export function getSimpleName(charType: string): string | null {
  if (CHAR_TO_SIMPLE[charType]) return CHAR_TO_SIMPLE[charType];
  if (UUID_TO_SIMPLE[charType.toLowerCase()]) return UUID_TO_SIMPLE[charType.toLowerCase()];
  if (SKIP_CHARS.has(charType)) return null;
  if (charType.includes('-') && charType.length > 20) return null;
  return charType;
}

export function formatValue(value: any, simpleName: string): any {
  if (value == null) return null;
  if (ENUM_WORDS[simpleName]) {
    return ENUM_WORDS[simpleName][Number(value)] ?? `unknown_${value}`;
  }
  if (simpleName === 'locked') return value === 1 || value === true;
  if (['on', 'active', 'motion', 'mute', 'low_battery', 'obstruction'].includes(simpleName)) return Boolean(value);
  if (['brightness', 'battery', 'volume', 'speed', 'target'].includes(simpleName)) return Math.round(Number(value));
  if (simpleName.includes('temp') || ['heat_target', 'cool_target'].includes(simpleName)) {
    return Math.round(Number(value) * 10) / 10;
  }
  return value;
}

/** Exported for the anonymous usage census in `local-telemetry.ts`, so the
 *  fleet's category mix is classified exactly the way `/rest/state` is. */
export function getDeviceType(accessory: any): string {
  const services = (accessory.services || []).map((s: any) => (s.serviceType || '').toLowerCase());
  const category = (accessory.category || '').toLowerCase();
  // Engine-owned helpers, as the cloud classifies them: their services are
  // named virtual_* and a boolean one is published as a switch, so without
  // this they came back as 'switch' or 'other' and filter_by_type="virtual"
  // could never match here.
  if (accessory.isVirtual || services.some((s: string) => s.startsWith('virtual_'))) return 'virtual';
  // Before the rest: an opener often has a light, a motion sensor or a lock of
  // its own, and none of those is what it is. The relay says `garage_door`;
  // HomeKit's own name for the service is the other one.
  if (services.includes('garage_door') || services.includes('garage_door_opener')) return 'garage';
  if (services.includes('lightbulb')) return 'light';
  if (services.includes('switch')) return 'switch';
  if (services.includes('outlet')) return 'outlet';
  if (services.includes('heater_cooler') || services.includes('thermostat')) return 'climate';
  if (services.includes('lock')) return 'lock';
  if (services.includes('security_system')) return 'alarm';
  if (services.includes('motion_sensor')) return 'motion';
  if (services.includes('contact_sensor')) return 'contact';
  if (services.includes('temperature_sensor')) return 'temperature';
  if (services.includes('fan') || services.includes('fanv2')) return 'fan';
  if (services.includes('window_covering')) return 'blind';
  if (services.includes('valve')) return 'valve';
  if (services.includes('speaker') || services.includes('microphone')) return 'speaker';
  if (services.includes('light_sensor')) return 'light_sensor';
  if (services.includes('doorbell')) return 'doorbell';
  if (services.includes('stateless_programmable_switch')) return 'button';
  if (category.includes('light')) return 'light';
  if (category.includes('thermostat')) return 'climate';
  if (category.includes('lock')) return 'lock';
  if (category.includes('garage')) return 'garage';
  if (category.includes('outlet')) return 'outlet';
  if (category.includes('switch')) return 'switch';
  return 'other';
}

/** A characteristic's validValues, in the form get_state reports the value. */
function validValues(valid: unknown, simpleName: string): unknown[] {
  if (!Array.isArray(valid) || valid.length === 0) return [];
  const out: unknown[] = [];
  for (const v of valid) {
    const formatted = formatValue(v, simpleName);
    if (formatted != null && !out.includes(formatted)) out.push(formatted);
  }
  return out;
}

export function simplifyAccessory(accessory: any): Record<string, any> {
  const result: Record<string, any> = { type: getDeviceType(accessory) };
  const settable: string[] = [];
  const options: Record<string, unknown[]> = {};

  for (const service of accessory.services || []) {
    if (SKIP_SERVICES.has((service.serviceType || '').toLowerCase())) continue;
    for (const char of service.characteristics || []) {
      const simpleName = getSimpleName(char.characteristicType || '');
      if (!simpleName) continue;
      const formatted = formatValue(char.value, simpleName);
      if (formatted != null) {
        result[simpleName] = formatted;
        if (char.isWritable && !settable.includes(simpleName)) {
          settable.push(simpleName);
          // The values this accessory actually accepts, where HomeKit says. A
          // radiator and an air conditioner are both heater-coolers, but only
          // one of them can cool.
          const valid = validValues(char.validValues, simpleName);
          if (valid.length > 0) options[simpleName] = valid;
        }
      }
    }
  }

  if (settable.length > 0) result._settable = settable;
  if (Object.keys(options).length > 0) result._options = options;
  return result;
}

/**
 * Does an accessory, group or room answer to what was typed — its slug, its
 * name, or either with spaces and underscores swapped? Room keys are
 * `bathroom_1_92f6`, so "Bathroom 1" — the name a person says and the one the
 * tool description lists — matched nothing when only the slug was tested.
 * Mirrors `_name_matches` in homecast-cloud's api/homes.py.
 */
export function nameMatches(needle: string, key: string, name: string | undefined): boolean {
  const wanted = needle.trim().toLowerCase();
  if (!wanted) return true;
  const base = [key.toLowerCase(), (name ?? '').toLowerCase()];
  const haystacks = new Set([...base, ...base.map(h => h.replace(/_/g, ' '))]);
  const underscored = wanted.replace(/ /g, '_');
  for (const h of haystacks) {
    if (h.includes(wanted) || h.includes(underscored)) return true;
  }
  return false;
}

/**
 * Whether an accessory is on, for the kinds that can be: a light, plug, switch
 * or fan reports `on`, heating and valves report `active`. Null for what has no
 * such state (a sensor, a lock, a blind).
 *
 * The power flag is the answer wherever there is one, and what the accessory
 * says it is doing is not. Real air conditioners report `hvac_state: heating`
 * with `active: false`: the mode they would run in, while switched off.
 * Reading "heating" as on listed three of them as on. Only an accessory with
 * no power flag at all, a plain thermostat, is judged by whether it is heating
 * or cooling.
 */
function switchedOn(state: Record<string, any>): boolean | null {
  // A virtual accessory is a value the home keeps, not a thing switched on in
  // it: a virtual switch that reads `on` is a mode. Neither on nor off here.
  if (state.type === 'virtual') return null;
  for (const key of ['on', 'active']) {
    if (typeof state[key] === 'boolean') return state[key];
  }
  if (state.hvac_state === 'heating' || state.hvac_state === 'cooling') return true;
  return null;
}

/**
 * Which rooms a room filter means, given the home's rooms as [key, name].
 *
 * A filter that is exactly one room's name means that room. Asked for
 * "Bedroom 2", a home that also has "Bedroom 2 Ensuite" returned both, because
 * every room containing the words matched. Only when no room is called
 * exactly that does it fall back to matching part of a name or slug.
 */
function roomMatcher(roomFilter: string | null, rooms: Array<[string, string]>): (key: string, name: string) => boolean {
  if (!roomFilter) return () => true;
  const wanted = roomFilter.trim().toLowerCase();
  const spaced = wanted.replace(/_/g, ' ');
  const exact = new Set(rooms
    .filter(([key, name]) => [wanted, spaced].includes((name ?? '').trim().toLowerCase()) || key.toLowerCase() === wanted)
    .map(([key]) => key));
  if (exact.size > 0) return (key) => exact.has(key);
  return (key, name) => nameMatches(roomFilter, key, name);
}

async function getState(params: URLSearchParams, act: Act = executeHomeKitAction): Promise<Record<string, any>> {
  const homeFilter = params.get('home')?.toLowerCase() || null;
  // "What's on?" in one small read: only what is switched on (or off). A whole
  // home is hundreds of accessories, more than an assistant can be handed.
  const onParam = params.get('on');
  const onFilter = onParam === 'true' ? true : onParam === 'false' ? false : null;
  const roomFilter = params.get('room')?.toLowerCase() || null;
  const typeFilter = params.get('type')?.toLowerCase() || null;
  const nameFilter = params.get('name')?.toLowerCase() || null;

  // Get all homes
  const homesResult = await act('homes.list') as any;
  const homes = homesResult?.homes || [];

  const result: Record<string, any> = {};

  for (const home of homes) {
    const homeKey = uniqueKey(home.name, home.id);
    // A home answers to its key (my_home_0bf8) or the name a person calls it.
    if (homeFilter && !nameMatches(homeFilter, homeKey, home.name)) continue;

    // Get accessories for this home
    const accResult = await act('accessories.list', { homeId: home.id, includeValues: true }) as any;
    const accessories = accResult?.accessories || [];

    // Get scenes
    const scenesResult = await act('scenes.list', { homeId: home.id }) as any;
    const scenes = scenesResult?.scenes || [];

    // Get service groups
    const groupsResult = await act('serviceGroups.list', { homeId: home.id }) as any;
    const groups = groupsResult?.serviceGroups || [];

    const homeData: Record<string, any> = {};
    const accessoryById: Record<string, any> = {};
    for (const acc of accessories) accessoryById[acc.id] = acc;
    const inRoom = roomMatcher(roomFilter, accessories.map((acc: any): [string, string] =>
      [uniqueKey(acc.roomName || 'Unknown', acc.roomId || ''), acc.roomName || 'Unknown']));

    for (const acc of accessories) {
      const roomName = acc.roomName || 'Unknown';
      const roomId = acc.roomId || '';
      const roomKey = uniqueKey(roomName, roomId);
      const accKey = uniqueKey(acc.name || 'Unknown', acc.id || '');
      const simplified = simplifyAccessory(acc);

      if (!inRoom(roomKey, roomName)) continue;
      if (typeFilter && simplified.type !== typeFilter) continue;
      if (nameFilter && !nameMatches(nameFilter, accKey, acc.name)) continue;
      if (onFilter !== null && switchedOn(simplified) !== onFilter) continue;

      if (!homeData[roomKey]) homeData[roomKey] = {};
      simplified.name = `${homeKey}.${roomKey}.${accKey}`;
      homeData[roomKey][accKey] = simplified;
    }

    // Add service groups
    for (const group of groups) {
      const groupKey = uniqueKey(group.name || 'Unknown', group.id || '');
      const allMemberIds: string[] = group.accessoryIds || [];
      if (allMemberIds.length === 0) continue;
      // A group is on if any of its members is; only the members that match
      // are listed under it. Its room is still its first member's.
      const memberIds = onFilter === null
        ? allMemberIds
        : allMemberIds.filter(id => accessoryById[id] && switchedOn(simplifyAccessory(accessoryById[id])) === onFilter);
      if (memberIds.length === 0) continue;

      const firstMember = accessoryById[allMemberIds[0]];
      if (!firstMember) continue;

      const roomKey = uniqueKey(firstMember.roomName || 'Unknown', firstMember.roomId || '');
      if (!inRoom(roomKey, firstMember.roomName || 'Unknown')) continue;

      // A group's own state is its first member's — under the on/off filter,
      // the first that matches: a group listed as on must not say it is off.
      const groupState = simplifyAccessory(accessoryById[memberIds[0]] ?? firstMember);
      groupState.group = true;
      if (typeFilter && groupState.type !== typeFilter) continue;
      if (nameFilter && !nameMatches(nameFilter, groupKey, group.name)) continue;

      groupState.name = `${homeKey}.${roomKey}.${groupKey}`;

      const accessoriesDict: Record<string, any> = {};
      for (const accId of memberIds) {
        const member = accessoryById[accId];
        if (!member) continue;
        const memberKey = uniqueKey(member.name || 'Unknown', accId);
        const memberState = simplifyAccessory(member);
        memberState.name = `${homeKey}.${roomKey}.${groupKey}.${memberKey}`;
        accessoriesDict[memberKey] = memberState;
      }
      groupState.accessories = accessoriesDict;

      if (!homeData[roomKey]) homeData[roomKey] = {};
      homeData[roomKey][groupKey] = groupState;
    }

    // Add scenes (prefixed with _ so parsers skip it)
    homeData._scenes = scenes.map((s: any) => s.name);

    result[homeKey] = homeData;
  }

  // Include home key → UUID mapping so clients can subscribe with full UUIDs
  result._homes = Object.fromEntries(homes.map((h: any) => [uniqueKey(h.name, h.id), h.id]));

  // Build contextual message
  const homeKeys = Object.keys(result).filter(k => !k.startsWith('_'));
  let totalAccessories = 0;
  for (const hk of homeKeys) {
    for (const [rk, rv] of Object.entries(result[hk])) {
      if (!rk.startsWith('_') && typeof rv === 'object' && rv !== null) {
        totalAccessories += Object.keys(rv).length;
      }
    }
  }
  const hasFilters = !!(homeFilter || roomFilter || typeFilter || nameFilter) || onFilter !== null;
  let message: string;
  if (homeKeys.length === 0 && homes.length === 0) {
    message = 'No homes available. Connect a device to get started.';
  } else if (homeFilter && homeKeys.length === 0) {
    // Not "no accessories": the home itself was not found.
    message = `No home matches "${params.get('home')}". Homes: ${homes.map((h: any) => uniqueKey(h.name, h.id)).join(', ')}`;
  } else if (totalAccessories === 0 && onFilter !== null && !(roomFilter || typeFilter || nameFilter)) {
    // A complete answer, not a failed search.
    message = `Nothing is switched ${onFilter ? 'on' : 'off'} in ${homeKeys.join(', ')}`;
  } else if (totalAccessories === 0 && hasFilters) {
    message = 'No accessories match filters';
  } else if (totalAccessories === 0) {
    message = 'No accessories found';
  } else {
    const homeWord = homeKeys.length === 1 ? 'home' : 'homes';
    message = `Found ${totalAccessories} accessor${totalAccessories === 1 ? 'y' : 'ies'} across ${homeKeys.length} ${homeWord}`;
  }

  // Use seconds precision for fetched_at (matches cloud format)
  const now = new Date();
  const fetched_at = now.toISOString().replace(/\.\d{3}Z$/, '+00:00');
  result._meta = { fetched_at, message };
  return result;
}

/**
 * Get state with simple filter object (used by MCP and REST).
 * `act` holds an app or token to its own homes.
 */
export async function handleGetState(filters: {
  home?: string;
  room?: string;
  type?: string;
  name?: string;
  on?: boolean;
}, act: Act = executeHomeKitAction): Promise<Record<string, any>> {
  const params = new URLSearchParams();
  if (typeof filters.on === 'boolean') params.set('on', String(filters.on));
  if (filters.home) params.set('home', filters.home);
  if (filters.room) params.set('room', filters.room);
  if (filters.type) params.set('type', filters.type);
  if (filters.name) params.set('name', filters.name);
  return getState(params, act);
}

/** Why one accessory's settings cannot be carried out, for a garage door asked for in anything but words. */
function doorRefusal(props: unknown): string | null {
  const target = (props as Record<string, unknown> | null | undefined)?.door_target;
  if (target == null) return null;
  try {
    doorNumber('door_target', target);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

/**
 * Set state with flat update list (used by MCP and REST).
 * Matches the Cloud edition's HomesAPI.set_state interface.
 */
export async function handleSetState(updates: Array<Record<string, unknown>>): Promise<{
  updated: number;
  failed: number;
  changes: string[];
  errors: string[];
  message: string;
}> {
  // Build nested dict: { home_key: { room_key: { acc_key: { prop: val } } } }
  const homesResult = await executeHomeKitAction('homes.list') as any;
  const homes = homesResult?.homes || [];
  const homeKeyToId: Record<string, string> = {};
  for (const home of homes) {
    homeKeyToId[uniqueKey(home.name, home.id)] = home.id;
  }

  // Group updates by home
  const byHome: Record<string, Array<Record<string, unknown>>> = {};
  for (const update of updates) {
    const homeKey = update.home as string;
    if (!byHome[homeKey]) byHome[homeKey] = [];
    byHome[homeKey].push(update);
  }

  let updated = 0;
  let failed = 0;
  const changes: string[] = [];
  const errors: string[] = [];

  const settableProps = SET_STATE_PROPERTIES;

  for (const [homeKey, asked] of Object.entries(byHome)) {
    const homeId = homeKeyToId[homeKey];
    if (!homeId) {
      failed += asked.length;
      errors.push(`${homeKey}: home not found`);
      continue;
    }

    const homeUpdates = asked.filter((update) => {
      const refusal = doorRefusal(update);
      if (refusal) {
        failed++;
        errors.push(`${homeKey}/${update.room}/${update.accessory}.door_target: ${refusal}`);
      }
      return !refusal;
    });
    if (homeUpdates.length === 0) continue;

    // Build nested state for this home
    const homeState: Record<string, Record<string, Record<string, unknown>>> = {};
    for (const update of homeUpdates) {
      const room = update.room as string;
      const acc = update.accessory as string;
      if (!homeState[room]) homeState[room] = {};
      const props: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(update)) {
        if (settableProps.has(k) && v !== undefined && v !== null) {
          props[k] = v;
        }
      }
      homeState[room][acc] = props;
    }

    try {
      await communityRequest('state.set', { state: homeState, homeId });
      for (const update of homeUpdates) {
        updated++;
        const props = Object.entries(update)
          .filter(([k]) => settableProps.has(k) && update[k] !== undefined && update[k] !== null)
          .map(([k, v]) => `${k}=${typeof v === 'boolean' ? (v ? 'true' : 'false') : v}`)
          .join(', ');
        changes.push(`${homeKey}/${update.room}/${update.accessory}: ${props}`);
      }
    } catch (e: any) {
      failed += homeUpdates.length;
      errors.push(`${homeKey}: ${e.message}`);
    }
  }

  let message: string;
  if (updated === 0 && failed === 0) message = 'No updates provided';
  else if (failed === 0) message = `Updated ${updated} accessor${updated === 1 ? 'y' : 'ies'}`;
  else if (updated === 0) message = `All ${failed} updates failed`;
  else message = `Updated ${updated} accessor${updated === 1 ? 'y' : 'ies'}, ${failed} failed`;

  return { updated, failed, changes, errors, message };
}

/**
 * History query for MCP and REST (`get_history` / GET /rest/history).
 * Matches the Cloud edition's HomesAPI.get_history interface and output
 * shape: compact [iso, value] pairs plus a per-series summary — sized for an
 * AI assistant answering "what was the temperature last night?", not for
 * charting (the GraphQL surface serves the charts).
 */
/** Mirrors `_history_off_message` in homecast-cloud's api/homes.py. */
function historyOffMessage(homeName: string | undefined): string {
  return `History is off for ${homeName || 'this home'}: nothing is being recorded. ` +
    'It is opt-in — the home owner turns it on in Settings → Homes → the home → ' +
    'Analytics. Say so rather than retrying.';
}

const RECORDING_OFF_NOTE = ' Recording is currently off for this home, so nothing newer is being kept.';

async function historyRecording(homeId: string): Promise<boolean> {
  const { getHistoryHomeConfigs } = await import('./local-history');
  return !!(await getHistoryHomeConfigs())[homeId.toUpperCase()]?.enabled;
}

export async function handleGetHistory(args: {
  home?: string;
  accessory: string;
  characteristic?: string;
  hours?: number;
  max_points?: number;
}, act: Act = executeHomeKitAction): Promise<Record<string, any>> {
  const hours = Math.min(Math.max(Number(args.hours) || 24, 0.25), 24 * 366);
  const maxPoints = Math.min(Math.max(Number(args.max_points) || 200, 10), 1000);
  if (!args.accessory) {
    return { error: 'accessory is required (name substring, slug, or id)' };
  }

  const homesResult = await act('homes.list') as any;
  let homes: any[] = homesResult?.homes || [];
  if (args.home) {
    const homeFilter = args.home.toLowerCase();
    homes = homes.filter((h: any) =>
      uniqueKey(h.name, h.id).includes(homeFilter) || h.name?.toLowerCase().includes(homeFilter));
  }
  if (homes.length === 0) {
    return { error: args.home ? `No home matches "${args.home}"` : 'No homes found' };
  }

  // Find the accessory by slug, name substring, or raw id across the
  // candidate homes — same matching the state tools use.
  const wanted = args.accessory.toLowerCase();
  let matchedHome: any = null;
  let matchedAccessory: any = null;
  for (const home of homes) {
    const result = await act('accessories.list', { homeId: home.id, includeAll: true }) as any;
    for (const acc of result?.accessories || []) {
      if (
        acc.id?.toLowerCase() === wanted ||
        uniqueKey(acc.name || '', acc.id || '').includes(wanted) ||
        acc.name?.toLowerCase().includes(wanted)
      ) {
        matchedHome = home;
        matchedAccessory = acc;
        break;
      }
    }
    if (matchedAccessory) break;
  }
  if (!matchedAccessory) {
    return { error: `No accessory matches "${args.accessory}"${args.home ? ` in home "${args.home}"` : ''}` };
  }

  const [{ getRecordableCharacteristics, sortByHistoryImportance }, { canonicalHistoryType, seriesKey }, { queryHistorySeries }, historyDb, { getProfile }] =
    await Promise.all([
      import('@/components/automations/characteristics'),
      import('@/history/keys'),
      import('@/history/query'),
      import('./local-db'),
      import('@/history/policy'),
    ]);

  const recording = await historyRecording(matchedHome.id);
  const recordedTypes = [...new Set(
    (await historyDb.getHistorySeries(matchedHome.id))
      .filter(r => r.accessoryId.toUpperCase() === String(matchedAccessory.id).toUpperCase())
      .map(r => r.characteristicType),
  )].sort();

  let recordable = getRecordableCharacteristics(matchedAccessory);
  let canonical: string | null = null;
  if (args.characteristic) {
    canonical = canonicalHistoryType(args.characteristic);
    recordable = recordable.filter(c => c.type === canonical);
    if (recordable.length === 0) {
      return { error: `Characteristic "${args.characteristic}" is not recordable on ${matchedAccessory.name}` };
    }
  }
  // Most informative first, then cap — mirrors the cloud tool ([:24] over
  // HISTORY_CHAR_ORDER; the old flat 6 hid lux/air quality on multi-sensors).
  recordable = sortByHistoryImportance(recordable).slice(0, 24);

  const toTs = Date.now();
  const fromTs = toTs - hours * 3_600_000;
  const store = {
    getSamples: async (sid: string, from: number, to: number) =>
      (await historyDb.getHistorySamples(sid, from, to)).map(r => ({ ts: r.ts, v: r.v, vt: r.vt })),
    getLastSampleBefore: async (sid: string, ts: number) => {
      const row = await historyDb.getLastHistorySampleBefore(sid, ts);
      return row ? { ts: row.ts, v: row.v, vt: row.vt } : undefined;
    },
    getFirstSampleTs: async (sid: string) =>
      (await historyDb.getHistorySamples(sid, 0, Number.MAX_SAFE_INTEGER, 1))[0]?.ts ?? null,
    getRollups: (sid: string, tier: 'h' | 'd', from: number, to: number) =>
      historyDb.getHistoryRollups(sid, tier, from, to),
    getLastRollupBefore: (sid: string, tier: 'h' | 'd', bucket: number) =>
      historyDb.getLastHistoryRollupBefore(sid, tier, bucket),
  };

  const series = [];
  for (const char of recordable) {
    const profile = getProfile(char.type);
    if (!profile) continue;
    const sid = seriesKey(matchedHome.id, matchedAccessory.id, char.type);
    const data = await queryHistorySeries(store, sid, profile.kind, fromTs, toTs, maxPoints);
    const iso = (ms: number) => new Date(ms).toISOString();

    if (profile.kind === 'numeric') {
      const values = data.points.map(p => [iso(p.ts), Math.round(p.avg * 100) / 100]);
      let summary: Record<string, unknown> | null = null;
      if (data.points.length > 0) {
        summary = {
          min: Math.min(...data.points.map(p => p.min)),
          max: Math.max(...data.points.map(p => p.max)),
          avg: Math.round((data.points.reduce((a, p) => a + p.avg, 0) / data.points.length) * 100) / 100,
          latest: data.points[data.points.length - 1].last,
        };
      }
      series.push({
        characteristic: char.type, kind: profile.kind, unit: profile.unit ?? null,
        resolution: data.resolution, values, summary,
      });
    } else {
      // string kind: the text IS the state — emit it, not the 0 sentinel.
      const source = data.states.length > 0
        ? data.states.map(s => [iso(s.ts), s.valueText ?? s.value])
        : data.stateBuckets.map(b => [iso(b.ts), b.dominantText ?? b.dominant]);
      series.push({
        characteristic: char.type, kind: profile.kind, unit: null,
        resolution: data.resolution,
        transitions: source,
        openingValue: data.prevValueText ?? data.prevValue,
      });
    }
  }

  const recorded = series.filter(s =>
    ('values' in s && (s as any).values.length > 0) ||
    ('transitions' in s && (s as any).transitions.length > 0));
  // Say WHY nothing came back. "History is opt-in" for every empty answer sent
  // agents to tell users to switch on something that was already on.
  const accessoryName = matchedAccessory.name || args.accessory;
  let message: string;
  if (recorded.length > 0) {
    message = `${recorded.length} of ${series.length} characteristics have recorded history in the last ${hours}h`;
  } else if (!recording && recordedTypes.length === 0) {
    message = historyOffMessage(matchedHome.name);
  } else if (canonical && !recordedTypes.includes(canonical)) {
    message = `Nothing recorded for "${canonical}" on ${accessoryName}` + (recordedTypes.length > 0
      ? `; recorded characteristics: ${recordedTypes.join(', ')}.`
      : ' — no characteristic of this accessory has been recorded yet.');
  } else if (recordedTypes.length === 0) {
    message = `History is on for this home, but nothing has been recorded for ${accessoryName} yet: ` +
      'recording captures changes, so a value that has not changed since recording began has nothing to show.';
  } else {
    message = `No changes recorded in the last ${hours}h. Recording captures changes only, ` +
      'so the value held throughout — widen hours to find the last change.';
  }
  if (!recording && recordedTypes.length > 0 && recorded.length === 0) message += RECORDING_OFF_NOTE;
  return {
    home: uniqueKey(matchedHome.name, matchedHome.id),
    accessory: { key: uniqueKey(matchedAccessory.name, matchedAccessory.id), name: matchedAccessory.name, id: matchedAccessory.id },
    from: new Date(fromTs).toISOString(),
    to: new Date(toTs).toISOString(),
    series,
    _meta: { message },
  };
}

/**
 * Bulk history access for the `query_history` MCP tool — the AI-analysis
 * surface. Not an analysis endpoint: it hands the model the data flexibly
 * and cheaply and lets it do its own reasoning. Any subset of accessories
 * and characteristics, any date range, explicit resolution control (hourly/
 * daily read the rollup tables — a month costs hundreds of rows per series,
 * not hundreds of thousands of samples), many series per call, pagination
 * via continue_from when a series is truncated. Matches the Cloud edition's
 * HomesAPI.query_history output shape.
 */
export async function handleQueryHistory(args: {
  home?: string;
  accessories?: string[];
  characteristics?: string[];
  start?: string;
  end?: string;
  resolution?: 'auto' | 'raw' | 'hourly' | 'daily';
  max_points_per_series?: number;
}, act: Act = executeHomeKitAction): Promise<Record<string, any>> {
  const perSeriesCap = Math.min(Math.max(Number(args.max_points_per_series) || 500, 10), 2000);
  const TOTAL_BUDGET = 50_000;
  const SERIES_CAP = 100;

  const endTs = args.end ? Date.parse(args.end) : Date.now();
  const startTs = args.start ? Date.parse(args.start) : endTs - 24 * 3_600_000;
  if (!Number.isFinite(startTs) || !Number.isFinite(endTs) || endTs <= startTs) {
    return { error: 'start/end must be ISO 8601 datetimes with start < end' };
  }
  const resolution = args.resolution ?? 'auto';

  const homesResult = await act('homes.list') as any;
  let homes: any[] = homesResult?.homes || [];
  if (args.home) {
    const homeFilter = args.home.toLowerCase();
    homes = homes.filter((h: any) =>
      uniqueKey(h.name, h.id).includes(homeFilter) || h.name?.toLowerCase().includes(homeFilter));
  }
  const home = homes[0];
  if (!home) {
    return { error: args.home ? `No home matches "${args.home}"` : 'No homes found' };
  }

  const [{ canonicalHistoryType, seriesKey }, { queryHistorySeries }, historyDb] = await Promise.all([
    import('@/history/keys'),
    import('@/history/query'),
    import('./local-db'),
  ]);

  const accessoriesResult = await act('accessories.list', { homeId: home.id, includeAll: true }) as any;
  const accessoryInfo = new Map<string, { name: string; room: string | null; key: string }>();
  for (const acc of accessoriesResult?.accessories || []) {
    accessoryInfo.set((acc.id || '').toUpperCase(), {
      name: acc.name || acc.id,
      room: acc.roomName ?? null,
      key: uniqueKey(acc.name || '', acc.id || ''),
    });
  }

  // Filter recorded series by the requested accessory/characteristic subsets.
  const accessoryFilters = (args.accessories ?? []).map(a => a.toLowerCase()).filter(Boolean);
  const charFilters = (args.characteristics ?? []).map(c => canonicalHistoryType(c));
  let rows = await historyDb.getHistorySeries(home.id);
  const recording = await historyRecording(home.id);
  const homeHasSeries = rows.length > 0;
  if (accessoryFilters.length > 0) {
    rows = rows.filter(row => {
      const info = accessoryInfo.get(row.accessoryId.toUpperCase());
      return accessoryFilters.some(f =>
        row.accessoryId.toLowerCase() === f ||
        (info && (info.key.includes(f) || info.name.toLowerCase().includes(f))));
    });
  }
  // What these accessories DO record — the hint a model needs to correct a
  // characteristic filter that matched nothing.
  const recordedTypes = [...new Set(rows.map(row => row.characteristicType))].sort();
  if (charFilters.length > 0) {
    rows = rows.filter(row => charFilters.includes(row.characteristicType));
  }

  const seriesMatched = rows.length;
  rows = rows.slice(0, SERIES_CAP);

  const iso = (ms: number) => new Date(ms).toISOString();
  const store = {
    getSamples: async (sid: string, from: number, to: number) =>
      (await historyDb.getHistorySamples(sid, from, to)).map(r => ({ ts: r.ts, v: r.v, vt: r.vt })),
    getLastSampleBefore: async (sid: string, ts: number) => {
      const row = await historyDb.getLastHistorySampleBefore(sid, ts);
      return row ? { ts: row.ts, v: row.v, vt: row.vt } : undefined;
    },
    getFirstSampleTs: async (sid: string) =>
      (await historyDb.getHistorySamples(sid, 0, Number.MAX_SAFE_INTEGER, 1))[0]?.ts ?? null,
    getRollups: (sid: string, tier: 'h' | 'd', from: number, to: number) =>
      historyDb.getHistoryRollups(sid, tier, from, to),
    getLastRollupBefore: (sid: string, tier: 'h' | 'd', bucket: number) =>
      historyDb.getLastHistoryRollupBefore(sid, tier, bucket),
  };

  const series: Array<Record<string, any>> = [];
  const truncated: string[] = [];
  let pointsReturned = 0;

  for (const row of rows) {
    if (pointsReturned >= TOTAL_BUDGET) {
      truncated.push(`response budget of ${TOTAL_BUDGET} points reached — ${rows.length - series.length} series omitted; narrow the range or filters`);
      break;
    }
    const info = accessoryInfo.get(row.accessoryId.toUpperCase());
    const label = {
      accessory: info?.key ?? row.accessoryId.toLowerCase(),
      accessoryName: info?.name ?? null,
      room: info?.room ?? null,
      characteristic: row.characteristicType,
      kind: row.kind,
      unit: row.unit ?? null,
    };
    const sid = seriesKey(home.id, row.accessoryId, row.characteristicType);
    const budget = Math.min(perSeriesCap, TOTAL_BUDGET - pointsReturned);

    if (resolution === 'raw') {
      const samples = await historyDb.getHistorySamples(sid, startTs, endTs, budget + 1);
      const page = samples.slice(0, budget);
      const entry: Record<string, any> = { ...label, resolution: 'raw' };
      if (row.kind === 'numeric') {
        entry.values = page.map(s => [iso(s.ts), s.v]);
      } else {
        // string kind: the text IS the state — emit it, not the 0 sentinel.
        entry.transitions = page.map(s => [iso(s.ts), s.vt ?? s.v]);
      }
      if (samples.length > budget) {
        entry.continue_from = iso(page[page.length - 1].ts + 1);
        truncated.push(`${label.accessory}/${row.characteristicType}: raw truncated at ${budget} points — resume with start=continue_from`);
      }
      pointsReturned += page.length;
      series.push(entry);
    } else if (resolution === 'hourly' || resolution === 'daily') {
      const tier = resolution === 'hourly' ? 'h' : 'd';
      const rollups = await historyDb.getHistoryRollups(sid, tier, startTs, endTs);
      const page = rollups.slice(0, budget);
      const entry: Record<string, any> = { ...label, resolution };
      if (row.kind === 'numeric') {
        entry.values = page.map(r => [iso(r.bucket), r.vMin, r.vAvg, r.vMax]);
        entry.values_format = '[time, min, avg, max]';
      } else {
        entry.buckets = page.map(r => [iso(r.bucket), r.transitions ?? 0, r.stateMs ?? {}]);
        entry.buckets_format = '[time, transitions, msInEachState]';
      }
      if (rollups.length > budget) {
        entry.continue_from = iso(page[page.length - 1].bucket + 1);
        truncated.push(`${label.accessory}/${row.characteristicType}: ${resolution} truncated at ${budget} buckets — resume with start=continue_from`);
      }
      pointsReturned += page.length;
      series.push(entry);
    } else {
      // auto: the tier planner picks raw/hourly/daily to fit the budget.
      const data = await queryHistorySeries(store, sid, row.kind, startTs, endTs, budget);
      const entry: Record<string, any> = { ...label, resolution: data.resolution };
      if (row.kind === 'numeric') {
        entry.values = data.resolution === 'raw'
          ? data.points.map(p => [iso(p.ts), p.avg])
          : data.points.map(p => [iso(p.ts), p.min, p.avg, p.max]);
        if (data.resolution !== 'raw') entry.values_format = '[time, min, avg, max]';
        pointsReturned += data.points.length;
      } else if (data.states.length > 0) {
        // string kind: the text IS the state — emit it, not the 0 sentinel.
        entry.transitions = data.states.map(s => [iso(s.ts), s.valueText ?? s.value]);
        if (data.prevValue !== null) entry.opening_value = data.prevValueText ?? data.prevValue;
        pointsReturned += data.states.length;
      } else {
        entry.buckets = data.stateBuckets.map(b => [iso(b.ts), b.transitions, b.stateMs]);
        entry.buckets_format = '[time, transitions, msInEachState]';
        pointsReturned += data.stateBuckets.length;
      }
      series.push(entry);
    }
  }

  let message: string;
  if (seriesMatched > 0) {
    message = `${series.length} of ${seriesMatched} matched series over ${((endTs - startTs) / 86_400_000).toFixed(1)} days`;
  } else if (!homeHasSeries && !recording) {
    message = historyOffMessage(home.name);
  } else if (!homeHasSeries) {
    message = 'History is on for this home, but nothing has been recorded yet: ' +
      'recording captures changes, and none have happened since it began.';
  } else {
    message = 'No recorded series match these filters.';
    if (accessoryFilters.length > 0 && recordedTypes.length === 0) {
      message += ` No recorded accessory matches ${(args.accessories ?? []).map(a => `'${a}'`).join(', ')}.`;
    } else if (charFilters.length > 0) {
      const shown = recordedTypes.slice(0, 40).join(', ') + (recordedTypes.length > 40 ? ', …' : '');
      message += ` Characteristics were read as: ${[...new Set(charFilters)].sort().join(', ')}.` +
        ` Recorded${accessoryFilters.length > 0 ? ' for those accessories' : ''}: ${shown}.`;
    }
    if (!recording) message += RECORDING_OFF_NOTE;
  }

  return {
    home: uniqueKey(home.name, home.id),
    from: iso(startTs),
    to: iso(endTs),
    series,
    _meta: {
      series_returned: series.length,
      series_matched: seriesMatched,
      points_returned: pointsReturned,
      ...(truncated.length > 0 ? { truncated } : {}),
      message,
    },
  };
}
