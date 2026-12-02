/**
 * What the app tells Agent about this device, with each request that may run
 * a tool: nothing, unless it is reaching a home by itself with no relay
 * behind it (an iPhone or iPad, mostly). Then: which connection it is, and
 * which homes. See `server/local-serving.ts` for what the server does with it.
 *
 * Asked at the moment of each request rather than held, because it is true
 * only while it is true: a relay coming back takes the home over.
 */
import { getBrowserSessionId, getDeviceId } from '@/server/connection';
import { describeLocalServing, servedHomes, type LocalServing } from '@/server/local-serving';

export function localServingForAgent(): LocalServing | undefined {
  const homes = servedHomes();
  if (homes.length === 0) return undefined;
  // The key the server holds this connection under: the session id an app or a
  // browser tab connects with, or the device's own id where there is none
  // (a Mac). The same rule as the server's `connection_key`.
  return describeLocalServing(getBrowserSessionId() ?? getDeviceId(), homes);
}
