/**
 * Demo mode: the real app, running on a sandbox.
 *
 * The public site shows the app itself rather than pictures of it. At `/demo`
 * the dashboard boots as it does for a signed-in customer, but everything it
 * asks for is answered from memory (`backend.ts`) — its GraphQL operations by
 * a link at the head of the Apollo chain, its relay requests by a stand-in for
 * the WebSocket (`socket.ts`). Nothing reaches the network, and nothing
 * touches the visitor's own session.
 *
 * That last part is decided before any of the app's code runs. A script at the
 * top of `index.html` replaces `localStorage` and `sessionStorage` with
 * in-memory ones for this document and seeds a token that means nothing. A
 * frame on the same origin would otherwise share storage with the real app —
 * read a signed-in visitor's token, and sign them out on its own first auth
 * error. If the replacement cannot be made, `isDemo` is false and the demo
 * does not start: it never runs against real storage.
 *
 * A leaf on purpose — no imports — so anything may ask.
 */

interface DemoWindow {
  __HOMECAST_DEMO__?: boolean;
  localStorage?: { __homecastDemo?: boolean };
}

function detect(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as DemoWindow;
  if (w.__HOMECAST_DEMO__ !== true) return false;
  try {
    // Asked for, and the sandboxed storage is really in place.
    return w.localStorage?.__homecastDemo === true;
  } catch {
    return false;
  }
}

export const isDemo: boolean = detect();

/** The page asked to be the demo, but could not be given storage of its own. */
export const demoUnavailable: boolean =
  typeof window !== 'undefined' && (window as unknown as DemoWindow).__HOMECAST_DEMO__ === true && !isDemo;
