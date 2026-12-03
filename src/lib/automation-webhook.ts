/**
 * Webhook triggers: their ids, their address, and the event the engine hears.
 *
 * A webhook trigger runs its automation when something outside the home sends
 * a request to its address. The id is the only thing standing between that
 * address and the world — there is no login on it, because the services that
 * call webhooks (a doorbell's cloud, IFTTT, a shell script) cannot log in — so
 * it is minted here, 128 random bits, and an id that is not that strong is not
 * given an address at all.
 *
 * Both editions serve the same path:
 *   Cloud      https://api.homecast.cloud/rest/hooks/<id>
 *   Community  http://<the relay's address>:5656/rest/hooks/<id>
 * Community stays under /rest/ because the Mac's LocalHTTPServer forwards
 * exactly that prefix to the web app; anything else would need a native
 * release. Mirrored in homecast-cloud: homecast/automation_webhook.py.
 */

import { randomUUID } from './uuid';

/** Where a webhook trigger is served, on either edition. */
export const WEBHOOK_PATH = '/rest/hooks/';

/** 24 to 128 characters an id may be made of. Mirrors WEBHOOK_ID_PATTERN in the cloud. */
const WEBHOOK_ID = /^[A-Za-z0-9_-]{24,128}$/;

/** A fresh, unguessable webhook id: 128 random bits as 32 hex characters. */
export function newWebhookId(): string {
  const webCrypto = globalThis.crypto as Crypto | undefined;
  if (typeof webCrypto?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    webCrypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return randomUUID().replace(/-/g, '');
}

/**
 * Whether an id is strong enough to be an address.
 *
 * Ids typed by hand in older versions of the editor ("webhook-1") are not:
 * anyone could guess them. Those triggers keep their id but get no address,
 * and are given a new id the next time the automation is saved through MCP.
 */
export function isWebhookId(id: unknown): id is string {
  return typeof id === 'string' && WEBHOOK_ID.test(id);
}

/** The engine event a webhook trigger listens for. */
export function webhookEventType(webhookId: string): string {
  return `webhook.${webhookId}`;
}

/** The id at the end of a webhook path, or null if the path is not one. */
export function webhookIdFromPath(path: string): string | null {
  const clean = path.split('?')[0];
  if (!clean.startsWith(WEBHOOK_PATH)) return null;
  const id = clean.slice(WEBHOOK_PATH.length).replace(/\/+$/, '');
  return isWebhookId(id) ? id : null;
}

/** A webhook's full URL at a known origin. */
export function webhookUrlAt(origin: string, webhookId: string): string {
  return `${origin.replace(/\/+$/, '')}${WEBHOOK_PATH}${webhookId}`;
}

let relayOriginCache: string | null = null;

/**
 * The address other devices reach this relay at.
 *
 * On the relay Mac the page is served from `http://localhost:5656`, which on
 * any other device means "that device" — so a URL built from it works only on
 * the Mac itself. Only the native server knows the real answer, and it reports
 * it on /health. Cached: it does not change while the process is up.
 */
export async function relayPublicOrigin(): Promise<string> {
  if (relayOriginCache) return relayOriginCache;
  const fallback = typeof window !== 'undefined' ? window.location.origin : '';
  try {
    const resp = await fetch('/health', { signal: AbortSignal.timeout(3000) });
    const d = await resp.json();
    const first = Array.isArray(d?.addresses) ? d.addresses.find((a: unknown) => typeof a === 'string') : null;
    relayOriginCache = first || (d?.lanAddress ? `http://${d.lanAddress}:${d.port || 5656}` : fallback);
  } catch {
    relayOriginCache = fallback;
  }
  return relayOriginCache;
}

function isLoopback(origin: string): boolean {
  try {
    const host = new URL(origin).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  } catch {
    return false;
  }
}

/**
 * The origin webhook URLs are given at, for the edition this is running in.
 *
 * Cloud: the API host. Community: the relay — its own reported address when
 * this is the relay Mac (whose page origin is loopback), otherwise the
 * address this device already reaches it at.
 */
export async function webhookOrigin(): Promise<string> {
  const { config } = await import('./config');
  const api = config.apiUrl;
  if (config.isCommunity && isLoopback(api)) return relayPublicOrigin();
  return api;
}

/**
 * The full URL of a webhook trigger, for whichever edition this is.
 *
 * Use this anywhere a person is shown where to send a request — the editor's
 * webhook trigger settings, the MCP read-back. Ids that are not strong enough
 * to be an address (see isWebhookId) have none, and give null.
 */
export async function webhookUrl(webhookId: string): Promise<string | null> {
  if (!isWebhookId(webhookId)) return null;
  const origin = await webhookOrigin();
  return origin ? webhookUrlAt(origin, webhookId) : null;
}
