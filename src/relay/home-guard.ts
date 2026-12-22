/**
 * Holding a request from the cloud to the home it names.
 *
 * HomeKit finds an accessory, a scene or an automation by its id alone, in
 * whichever home this Mac can reach, and one Mac may serve several households.
 * The server checks that the person asking may use the home they name; only
 * here is it known what is in that home. So whatever a request names has to be
 * in it, and what is not is "not found", the same as an id nobody has.
 *
 * What a home holds is remembered, so a command waits for HomeKit only the
 * first time, or when it names something that is not in the list we have. A
 * thing moves to another home only by being removed and added there, under a new
 * id, so what we remember of a home does not go out of date.
 */
import { HomeKit } from '../native/homekit-bridge';

type Kind = 'accessory' | 'scene' | 'group' | 'automation';

const NOT_FOUND: Record<Kind, { code: string; message: string }> = {
  accessory: { code: 'ACCESSORY_NOT_FOUND', message: 'Accessory not found in this home' },
  scene: { code: 'SCENE_NOT_FOUND', message: 'Scene not found in this home' },
  group: { code: 'ACCESSORY_NOT_FOUND', message: 'Group not found in this home' },
  automation: { code: 'INVALID_REQUEST', message: 'Automation not found in this home' },
};

const LISTS: Record<Kind, (homeId: string) => Promise<Array<{ id: string }>>> = {
  accessory: (homeId) => HomeKit.listAccessories({ homeId, includeValues: false }),
  scene: (homeId) => HomeKit.listScenes(homeId),
  group: (homeId) => HomeKit.listServiceGroups(homeId),
  automation: (homeId) => HomeKit.listAutomations(homeId),
};

const held = new Map<string, Set<string>>();
const asking = new Map<string, Promise<Set<string>>>();

/** For tests. */
export function forgetWhatHomesHold(): void {
  held.clear();
  asking.clear();
}

function ask(kind: Kind, homeId: string): Promise<Set<string>> {
  const key = `${kind}:${homeId}`;
  let answer = asking.get(key);
  if (!answer) {
    answer = LISTS[kind](homeId)
      .then((things) => {
        const ids = new Set(things.map((thing) => thing.id.toUpperCase()));
        held.set(key, ids);
        return ids;
      })
      .finally(() => asking.delete(key));
    asking.set(key, answer);
  }
  return answer;
}

/** Homecast's own accessories and automations say which home they are in. */
async function homeOfOurs(kind: Kind, id: string): Promise<string | undefined> {
  if (kind !== 'accessory' && kind !== 'automation') return undefined;
  const { getAutomationEngine } = await import('../automation');
  const engine = getAutomationEngine();
  const ours = kind === 'accessory' ? engine?.getVirtualAccessory(id) : engine?.getAutomation(id);
  return ours?.homeId?.toUpperCase();
}

function named(payload: Record<string, unknown>): Array<[Kind, string]> {
  const found: Array<[Kind, unknown]> = [
    ['accessory', payload.accessoryId],
    ['scene', payload.sceneId],
    ['group', payload.groupId],
    ['automation', payload.automationId],
  ];
  if (Array.isArray(payload.writes)) {
    for (const write of payload.writes) found.push(['accessory', (write as { accessoryId?: unknown } | null)?.accessoryId]);
  }
  return found.filter((one): one is [Kind, string] => typeof one[1] === 'string' && one[1] !== '');
}

/** What the server tells this Mac about its own engine, by ids that are the engine's. */
const ABOUT_THE_ENGINE = new Set(['automation.sync', 'automation.unload', 'automation.virtual_sync', 'automation.virtual_unload']);

/** Throws when the request names something that is not in the home it names. */
export async function assertInItsHome(action: string, payload: Record<string, unknown>): Promise<void> {
  const homeId = typeof payload.homeId === 'string' ? payload.homeId.toUpperCase() : '';
  if (!homeId || ABOUT_THE_ENGINE.has(action)) return;
  for (const [kind, id] of named(payload)) {
    const wanted = id.toUpperCase();
    const known = () => held.get(`${kind}:${homeId}`)?.has(wanted);
    if (known()) continue;
    const ours = await homeOfOurs(kind, id);
    if (known()) continue; // two at once, and the other has just asked
    if (ours ? ours === homeId : (await ask(kind, homeId)).has(wanted)) continue;
    const { code, message } = NOT_FOUND[kind];
    throw Object.assign(new Error(message), { code });
  }
}
