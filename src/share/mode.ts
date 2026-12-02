/**
 * Share mode: the real app, shown to someone holding a share link.
 *
 * At `/s/{hash}` the dashboard boots as it does for a signed-in customer, but
 * everything it asks for is answered from the share (`backend.ts`) — its
 * GraphQL operations by a link at the head of the Apollo chain, its relay
 * requests by a stand-in for the WebSocket (`socket.ts`). The only things that
 * reach the server are the public share operations, which carry the hash and
 * nothing else. So a link holder sees the screen the owner sees, drawn by the
 * same components, and can reach nothing the link does not grant.
 *
 * Like the demo (`src/demo/mode.ts`), this is decided for the whole document
 * before any of the app's code runs. A script at the top of `index.html`
 * gives the page a `localStorage` of its own: the dashboard keeps a great deal
 * there — the selected home, a cache of the home itself — and a link opened in
 * a browser that is also signed in must neither read that person's session
 * nor leave someone else's home in it. If the replacement cannot be made,
 * `isShare` is false and the page says so instead of running on real storage.
 *
 * A leaf on purpose — no imports — so anything may ask.
 */

interface ShareWindow {
  __HOMECAST_SHARE__?: { hash?: unknown };
  localStorage?: { __homecastShare?: boolean };
}

function boot(): { hash: string; sandboxed: boolean } | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as ShareWindow;
  const hash = w.__HOMECAST_SHARE__?.hash;
  if (typeof hash !== 'string' || !hash) return null;
  let sandboxed = false;
  try {
    sandboxed = w.localStorage?.__homecastShare === true;
  } catch { /* storage unreadable: not sandboxed */ }
  return { hash, sandboxed };
}

const booted = boot();

/** This document is a share link's page, on storage of its own. */
export const isShare: boolean = booted?.sandboxed === true;

/** The hash in the address, when this is a share link's page. */
export const shareHash: string | null = isShare ? booted!.hash : null;

/** The page is a share link's, but could not be given storage of its own. */
export const shareUnavailable: boolean = booted !== null && !booted.sandboxed;
