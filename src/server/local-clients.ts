/**
 * Community mode: who is signed in on each open WebSocket.
 *
 * Kept apart from local-server.ts so that sending an update does not have to
 * load the whole request handler.
 */

import { sameId } from '../lib/collection-items';
import type { Caller } from './local-access';

/** Signed-in callers by connection id. */
export const authenticatedClients = new Map<string, Caller>();

/** Share pages open on a link, which nobody signs in to, by connection id. */
export const shareViewers = new Map<string, { shareHash: string; passcode?: string }>();

let signInRequired = false;

export function setSignInRequired(required: boolean): void {
  signInRequired = required;
}

/**
 * The connections an update about this home may go to, or null for all of them.
 *
 * With sign-in off everyone may see everything. With it on, a connection nobody
 * has signed in on gets nothing, and an app or token gets only its own homes. An
 * update that does not say which home it is about goes to nobody held to a list.
 */
export function clientsAllowed(homeId: string | null | undefined): string[] | null {
  if (!signInRequired) return null;
  const allowed: string[] = [];
  for (const [clientId, caller] of authenticatedClients) {
    if (!caller.homes || (homeId && caller.homes.has(sameId(homeId)))) allowed.push(clientId);
  }
  return allowed;
}
