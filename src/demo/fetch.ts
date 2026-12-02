/**
 * The demo's answer to everything the app fetches from the API directly.
 *
 * Most of the app talks GraphQL through Apollo, which the demo answers in
 * `demoLink`. A few things call the API with `fetch` instead: Agent's
 * settings, a background upload, a problem report. On the demo those would
 * leave the page, be stopped by its content policy, and show the visitor a
 * failure for something that was never going to work.
 *
 * So on the demo `fetch` is answered here. A request to this site itself goes
 * through untouched (the app's own files), and so does the automation
 * editor's help text, which is public documentation. Everything else is
 * answered from the sandbox, or told plainly that the demo does not do it.
 * Nothing is sent anywhere.
 */

import { isDemo } from './mode';

/** Public help pages the automation editor reads. The page's policy allows this origin and no other. */
const DOCS_ORIGIN = 'https://docs.homecast.cloud';

export interface DemoAnswer {
  status: number;
  body: unknown;
}

/** Answer one API request from the sandbox. `body` is the request's JSON text, if it had one. */
export async function demoApi(method: string, path: string, body: string | null): Promise<DemoAnswer> {
  const { DEMO_ONLY, demoGraphQL } = await import('./backend');
  let sent: Record<string, unknown> = {};
  try {
    sent = body ? JSON.parse(body) as Record<string, unknown> : {};
  } catch { /* not JSON: a file upload, say */ }

  if (path.startsWith('/agent/')) {
    const { demoAgentRest } = await import('./agent');
    const answer = demoAgentRest(method, path.slice('/agent'.length), sent);
    if (answer !== undefined) return { status: 200, body: answer };
  }

  // GraphQL posted by hand names its operation in the body.
  if (method === 'POST' && typeof sent.operationName === 'string') {
    const data = demoGraphQL(sent.operationName, (sent.variables as Record<string, unknown>) ?? {});
    return { status: 200, body: { data: data ?? {} } };
  }

  // Whatever is left needs a real account or a real server behind it.
  return { status: 403, body: { error: DEMO_ONLY } };
}

/** Put the sandbox behind `fetch`. Called once, before the app starts, and only on the demo. */
export function installDemoFetch(): void {
  if (!isDemo || typeof window === 'undefined') return;
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const request = input instanceof Request ? input : null;
    const url = new URL(request ? request.url : String(input), window.location.href);
    if (url.origin === window.location.origin || url.origin === DOCS_ORIGIN) return real(input, init);
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
    const answer = await demoApi(method, url.pathname, typeof init?.body === 'string' ? init.body : null);
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { 'content-type': 'application/json' } });
  };
}
