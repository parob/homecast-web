import { ApolloClient, InMemoryCache, createHttpLink, ApolloLink, Observable } from "@apollo/client/core";
import { SetContextLink } from "@apollo/client/link/context";
import { RetryLink } from "@apollo/client/link/retry";
import { ErrorLink } from "@apollo/client/link/error";
import { GraphQLError, print } from "graphql";
import { getMainDefinition } from "@apollo/client/utilities";
import { generateTraceId, getClientType } from "./tracing";
import { config } from "./config";
import { browserLogger } from "./browser-logger";
import { toastError } from "./toast-bus";
import { isRelayCapable } from "../native/homekit-bridge";
import { isDemo } from "../demo/mode";
import { isShare } from "../share/mode";

// Time-out individual GraphQL requests so a stuck backend surfaces as a visible
// error instead of hanging the page until the LB cuts the connection at 30s.
const GRAPHQL_REQUEST_TIMEOUT_MS = 15_000;

// `timeoutMs` rides along inside the fetch init and never reaches the wire —
// fetch ignores init properties it doesn't recognise. Use withRequestTimeout()
// rather than writing the shape by hand.
type TimeoutInit = RequestInit & { timeoutMs?: number };

/**
 * Per-operation override of GRAPHQL_REQUEST_TIMEOUT_MS, for the rare query that
 * is legitimately slower than an interactive one.
 *
 *   useQuery(GET_APP_INSTALLS, { context: withRequestTimeout(60_000) })
 *
 * Reach for this only when the server genuinely needs the time (a third-party
 * API round trip, say). The 15s default is what keeps a wedged backend from
 * looking like a hung page, so it stays the default for everything else.
 */
export const withRequestTimeout = (ms: number) => ({
  fetchOptions: { timeoutMs: ms } as TimeoutInit,
});

const fetchWithTimeout: typeof fetch = (input, init) => {
  const override = (init as TimeoutInit | undefined)?.timeoutMs;
  const timeoutMs =
    typeof override === "number" && override > 0 ? override : GRAPHQL_REQUEST_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const upstreamSignal = init?.signal;
  if (upstreamSignal) {
    if (upstreamSignal.aborted) controller.abort();
    else upstreamSignal.addEventListener("abort", () => controller.abort(), { once: true });
  }
  return fetch(input, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer));
};

const httpLink = createHttpLink({
  // A function, not a string: the relay's address can change under a running
  // app when the network moves, and a captured URL would keep posting to the
  // address we just left.
  uri: () => config.graphqlUrl,
  fetch: fetchWithTimeout,
});

// Auth link - adds authorization header
const authLink = new SetContextLink((prevContext) => {
  // A share link's page has no session: the token in its storage is a
  // placeholder that means nothing, and must not be sent as if it did.
  const token = isShare ? null : localStorage.getItem("homecast-token");
  const existingHeaders = prevContext?.headers || {};
  return {
    headers: {
      ...existingHeaders,
      authorization: token ? `Bearer ${token}` : "",
    },
  };
});

// Trace link - adds trace headers to mutations for distributed tracing
const traceLink = new ApolloLink((operation, forward) => {
  // Check if this is a mutation by looking at the operation definition
  const definition = operation.query.definitions[0];
  const isMutation = definition && 'operation' in definition && definition.operation === 'mutation';

  if (isMutation) {
    const traceId = generateTraceId();
    operation.setContext(({ headers = {} }: { headers?: Record<string, string> }) => ({
      headers: {
        ...headers,
        'X-Trace-ID': traceId,
        'X-Client-Timestamp': new Date().toISOString(),
        'X-Client-Type': getClientType(),
      },
    }));
  }

  return forward(operation);
});

// Logging link - captures GraphQL operations for the browser logs tab
const loggingLink = new ApolloLink((operation, forward) => {
  const def = operation.query.definitions[0];
  const opType = def && 'operation' in def ? def.operation : 'query';
  browserLogger.logGql(`${opType}:${operation.operationName}`);
  return new Observable(observer => {
    forward(operation).subscribe({
      next(result) {
        if (result.errors?.length) {
          browserLogger.logGql(
            `${opType}:${operation.operationName} error`,
            result.errors.map(e => e.message).join('; '),
            'error'
          );
        }
        observer.next(result);
      },
      error: observer.error.bind(observer),
      complete: observer.complete.bind(observer),
    });
  });
});

// Retry link — automatically re-attempts on transport errors (network blip,
// 502/503/504 from the LB, timeout). GraphQL errors are NOT retried; those
// are application-level and retrying makes nothing better. Max 3 attempts
// with exponential backoff + full jitter.
const retryLink = new RetryLink({
  delay: {
    initial: 300,
    max: 3_000,
    jitter: true,
  },
  attempts: {
    max: 3,
    retryIf: (error, operation) => {
      if (!error) return false;
      // Mutations are not idempotent, and a client-side abort says nothing
      // about whether the server ran them — on a weak link a request that
      // passed the 15s ceiling has usually arrived, so retrying turns one
      // write into several. This rule was documented here from the start but
      // never enforced: `retryIf` was declared with a single parameter, so the
      // operation was never consulted and every mutation was retried `max`
      // times. `operationType` is on the operation already; nothing needs to
      // parse the document to find it.
      if (operation?.operationType === "mutation") return false;
      // Only retry transport-layer failures (network errors / 5xx / aborts).
      // RetryLink invokes retryIf on the `networkError` shape only; it won't
      // fire for GraphQL errors in the result array, so we can be loose here.
      const msg = String(error?.message || "");
      if (msg.includes("aborted") || msg.includes("timeout") || msg.includes("NetworkError") || msg.includes("Failed to fetch")) {
        return true;
      }
      const status = (error as unknown as { statusCode?: number }).statusCode;
      if (status && status >= 500) return true;
      return false;
    },
  },
});

// Error link — central place to log GraphQL/network failures and surface
// user-visible errors. Runs AFTER RetryLink, so anything that lands here
// has already exhausted retries.
const errorReportingLink = new ErrorLink(({ error, operation }) => {
  if (!error) return;
  const opName = operation.operationName || "anonymous";
  // Network-layer failures (no server response) get a toast; GraphQL errors
  // from the server are usually validation and are handled by callers, so
  // we just log those.
  const msg = String(error.message || error);
  const isNetwork = /NetworkError|Failed to fetch|aborted|timeout/i.test(msg);
  try {
    browserLogger.logError(
      `GraphQL ${opName} failed: ${msg}`.slice(0, 200),
      { operation: opName, kind: isNetwork ? "network" : "graphql" }
    );
  } catch { /* noop */ }
  if (isNetwork) {
    toastError("Request failed", `${opName} couldn't reach the server.`);
  }
});

// Demo mode: every operation is answered from the sandbox, and nothing below
// this link — auth, retry, HTTP — ever runs. See src/demo/mode.ts.
const demoLink = new ApolloLink((operation, forward) => {
  if (!isDemo) return forward(operation);
  return new Observable(observer => {
    import('../demo/backend').then(({ demoGraphQL, DEMO_ONLY }) => {
      // An operation the sandbox does not know gets empty data, never the network.
      const data = demoGraphQL(operation.operationName, operation.variables);
      if (data === undefined && import.meta.env.DEV) console.warn(`[demo] no sandbox answer for ${operation.operationName}`);
      // A change the sandbox cannot make is refused in so many words. Answering
      // it with nothing would read as having worked, or as a fault.
      const asked = getMainDefinition(operation.query);
      const refused = data === undefined && asked.kind === 'OperationDefinition' && asked.operation === 'mutation';
      observer.next(refused ? { errors: [new GraphQLError(DEMO_ONLY)] } : { data: data ?? {} });
      observer.complete();
    }).catch(error => observer.error(error));
  });
});

// A share link's page: the public share operations go to the server as they
// are, and everything else the dashboard asks is answered from the share.
// Nothing a signed-in account would send — a session, a setting, a layout —
// leaves the page. See src/share/mode.ts.
const shareLink = new ApolloLink((operation, forward) => {
  if (!isShare) return forward(operation);
  return new Observable(observer => {
    let inner: { unsubscribe(): void } | null = null;
    let cancelled = false;
    import('../share/backend').then(({ shareGraphQL, PUBLIC_OPERATIONS, SHARE_ONLY }) => {
      if (cancelled) return;
      if (PUBLIC_OPERATIONS.has(operation.operationName ?? '')) {
        inner = forward(operation).subscribe(observer);
        return;
      }
      const answer = shareGraphQL(operation.operationName, operation.variables);
      if (answer === undefined && import.meta.env.DEV) console.warn(`[share] no answer for ${operation.operationName}`);
      // A change the share cannot make is refused in so many words. Answering
      // it with nothing would read as having worked, or as a fault.
      const asked = getMainDefinition(operation.query);
      const refused = answer === undefined && asked.kind === 'OperationDefinition' && asked.operation === 'mutation';
      if (refused) {
        observer.next({ errors: [new GraphQLError(SHARE_ONLY)] });
        observer.complete();
        return;
      }
      // Some answers are the server's, asked through the share's own public
      // operations; a failure there is reported as one, not as an empty list.
      return Promise.resolve(answer).then(
        (data) => {
          if (cancelled) return;
          observer.next({ data: data ?? {} });
          observer.complete();
        },
        (error: unknown) => {
          if (cancelled) return;
          observer.next({ errors: [new GraphQLError(error instanceof Error ? error.message : String(error))] });
          observer.complete();
        },
      );
    }).catch(error => observer.error(error));
    return () => {
      cancelled = true;
      inner?.unsubscribe();
    };
  });
});

// Community mode on relay Mac: handle GraphQL locally (no HTTP round-trip).
// This avoids the circular request issue where WKWebView → HTTP → Swift → JS → same WKWebView.
const communityLocalLink = new ApolloLink((operation, forward) => {
  // A share link's page opened on the relay Mac itself is still answered
  // here: it is served by this relay, whatever paths the page then runs.
  if (!(config.isCommunityHost && isRelayCapable())) {
    return forward(operation);
  }

  return new Observable(observer => {
    // Lazy import to avoid circular dependency at module load time
    import('../server/local-graphql').then(({ handleGraphQL }) => {
      const token = !isShare && typeof localStorage !== 'undefined' ? localStorage.getItem('homecast-token') : null;
      handleGraphQL({
        operationName: operation.operationName,
        query: print(operation.query),
        variables: operation.variables,
        authorization: token ? `Bearer ${token}` : undefined,
        // This link only runs on the relay Mac — see the guard above.
        local: true,
      }).then(result => {
        observer.next(result as any);
        observer.complete();
      }).catch(error => {
        observer.error(error);
      });
    });
  });
});

export const apolloClient = new ApolloClient({
  // Order: local fast path → auth → trace → logging → error reporting →
  // retry (closest to network so backoff wraps the fetch) → http.
  link: ApolloLink.from([
    demoLink,
    shareLink,
    communityLocalLink,
    authLink,
    traceLink,
    loggingLink,
    errorReportingLink,
    retryLink,
    httpLink,
  ]),
  cache: new InMemoryCache(),
});
