/**
 * This device answering the server, for itself.
 *
 * A home is reached server → relay → Apple Home. A device in Local Mode (an
 * iPhone or iPad with no relay behind it, mostly) reaches Apple Home directly,
 * for its own screen, and the server has no part in that. So anything that
 * runs on the server and needs the home had nothing to go through: Agent,
 * above all, opened and could not see or change a thing.
 *
 * This is the app's half of the one addition that closes it. It is not a
 * second way of running tools. The server treats this device as the relay for
 * the request and sends it the messages a relay gets, over the socket it is
 * already on, and this device answers with the executor a relay runs
 * (`executeHomeKitAction`, from the very gate in `websocket.ts` that turns a
 * relay's requests into HomeKit calls). Agent, its tools, its cards and its
 * Undo are untouched and cannot tell.
 *
 * What makes it safe is that it is narrow, here and again on the server
 * (homecast-cloud `server/homecast/local_serving.py`, which is the authority):
 *
 *   - **Only for itself.** The server sends these only for a turn this device
 *     started, to the connection it named. Nobody else's request, no
 *     automation, no share link: this device is there only while its app is
 *     open, so nothing else may depend on it.
 *   - **Only a home it is serving itself right now.** A relay always wins;
 *     Local Mode disengages when one is back, and this goes with it.
 *   - **Only reading, changing and running a scene.** `LOCAL_SERVING_ACTIONS`.
 *
 * Ids are this device's own HomeKit ids throughout, in and out, exactly as a
 * relay speaks its own. Local Mode's translation to the account's stable ids
 * (`local-identity.ts`) is for this device's screen and is not applied here:
 * the server keeps nothing it is told, and `state.set` addresses accessories
 * by keys built from the ids `accessories.list` returned, so the two must be
 * the same ids or a change would miss.
 *
 * Pure, with one small registration (who knows which homes are served), so
 * `websocket.ts` can ask without importing the controller, and the rules are
 * tested without a socket.
 */

/** The relay actions this device answers for the server. The server's list is the one that binds. */
export const LOCAL_SERVING_ACTIONS: ReadonlySet<string> = new Set([
  'accessories.list',
  'serviceGroups.list',
  'scenes.list',
  'rooms.list',
  'state.set',
  'scene.execute',
]);

export interface LocalServingHome {
  /** This device's own HomeKit id for the home. */
  id: string;
  name: string;
  /** The account's stable id for it, when known: how the server tells a relay already has this home. */
  stableId?: string;
}

/** What the app says about this device with a request of Agent's that may run a tool. */
export interface LocalServing {
  /** The key the server holds this device's connection under. */
  connection: string;
  homes: LocalServingHome[];
}

/** Whether the server may be answered: an allowed action, for a home this device is serving itself. */
export function mayAnswerServer(
  action: string, payload: Record<string, unknown> | undefined, servedHomeIds: ReadonlySet<string>,
): boolean {
  if (!LOCAL_SERVING_ACTIONS.has(action)) return false;
  const homeId = payload?.homeId;
  return typeof homeId === 'string' && servedHomeIds.has(homeId.toUpperCase());
}

/**
 * What to tell the server, or undefined when there is nothing to say: no
 * connection to name, or no home being served. Undefined is every browser,
 * and every device whose homes have a relay.
 */
export function describeLocalServing(
  connection: string | undefined, homes: readonly LocalServingHome[],
): LocalServing | undefined {
  if (!connection || homes.length === 0) return undefined;
  return {
    connection,
    homes: homes.map(({ id, name, stableId }) => (stableId ? { id, name, stableId } : { id, name })),
  };
}

// ── who is serving ──────────────────────────────────────────────────────────
// Registered by the Local Mode controller, so the dependency points one way:
// the controller knows about this module, never the reverse.

let source: (() => LocalServingHome[]) | null = null;

export function setLocalServingSource(homes: (() => LocalServingHome[]) | null): void {
  source = homes;
}

/** The homes this device is serving from its own HomeKit right now. Empty on every device that is not. */
export function servedHomes(): LocalServingHome[] {
  try {
    return source?.() ?? [];
  } catch {
    return [];
  }
}

/** The gate `websocket.ts` asks before refusing a request as "not the relay". */
export function answersServer(action: string, payload: Record<string, unknown> | undefined): boolean {
  if (!LOCAL_SERVING_ACTIONS.has(action)) return false;
  return mayAnswerServer(action, payload, new Set(servedHomes().map((home) => home.id.toUpperCase())));
}
