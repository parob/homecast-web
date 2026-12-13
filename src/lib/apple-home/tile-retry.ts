import { randomUUID } from '@/lib/uuid';

const KEY = 'hc.tile-retry.v1';
const DAY = 24 * 60 * 60 * 1000;

type Retry = { hash: string; id: string; at: number };

function pending(): Retry[] {
  try {
    const rows = JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
    return rows.filter((r: Retry) =>
      typeof r.hash === 'string' && typeof r.id === 'string' && Date.now() - r.at < DAY);
  } catch {
    return [];
  }
}

function remember(rows: Retry[]) {
  try {
    if (rows.length) sessionStorage.setItem(KEY, JSON.stringify(rows.slice(-16)));
    else sessionStorage.removeItem(KEY);
  } catch { /* Private browsing may block storage. The live editor still retains the ID. */ }
}

export function forgetTileRetries() {
  remember([]);
}

/** Only an opaque digest and a random ID go into tab storage. Never store
 * source code, feed addresses, room names or the contents of a tile. */
export async function reserveTile(homeId: string, data: string, fallback?: string) {
  let hash = '';
  try {
    const bytes = new TextEncoder().encode(JSON.stringify([homeId, data]));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    hash = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
  } catch { /* LAN origins without Web Crypto use the editor's in-memory fallback. */ }
  const rows = hash ? pending() : [];
  const id = rows.find(r => r.hash === hash)?.id ?? fallback ?? randomUUID();
  if (hash) remember([...rows.filter(r => r.hash !== hash), { hash, id, at: Date.now() }]);
  return {
    id,
    confirm() {
      if (hash) remember(pending().filter(r => r.id !== id));
    },
  };
}
