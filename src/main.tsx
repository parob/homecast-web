import { initConsoleCapture } from "./lib/console-capture";
initConsoleCapture();

import { createRoot } from "react-dom/client";
import { ErrorBoundary } from "./components/ErrorBoundary";
import App from "./App.tsx";
import "./index.css";
import { markBoot } from "./lib/boot-timing";
import { isFetchingQuietly, isLikelyOffline, reloadForNewBundle } from "./lib/stale-bundle";

markBoot("module");

// Stand the boot watchdog down: reaching this line proves the entry script
// loaded and ran, which is the exact thing it exists to catch. Clearing its
// one-shot guard here — rather than never — is what lets the *next* deploy
// recover too. See the inline script in index.html.
{
  const w = window as Window & { __homecastBooted?: boolean };
  w.__homecastBooted = true;
  try { sessionStorage.removeItem('homecast-boot-recovery'); } catch { /* private mode */ }
}
import { browserLogger } from "./lib/browser-logger";
import { config } from "./lib/config";
import { isDemo } from "./demo/mode";
import { installDemoFetch } from "./demo/fetch";
import { isShare } from "./share/mode";

// On the demo, what the app fetches from the API is answered in the page.
// First, so nothing that follows can reach for the network before it is in place.
installDemoFetch();

// Install client-side log capture + ship WARN/ERROR to the server so they
// land in Cloud Logging alongside server events (correlated by user_id,
// trace_id where available). Community mode has no cloud endpoint so
// shipping is disabled there; the local ring buffer still works.
browserLogger.install(
  // The demo sends nothing anywhere, logs included.
  // Served by a relay, there is no endpoint to ship to — whichever mode the
  // page then runs in.
  config.isCommunityHost || isDemo
    ? undefined
    : {
        source: "web",
        url: () => `${config.apiUrl}/internal/logs`,
        token: () => {
          // A share link's page has no session; its stored token is a placeholder.
          if (isShare) return null;
          try {
            return localStorage.getItem("homecast-token");
          } catch {
            return null;
          }
        },
      }
);

// Web Vitals — LCP / INP / CLS reported once per metric per page to
// /internal/logs with source=web-vitals. Skipped in Community mode (no
// cloud endpoint). Imported lazily so it doesn't block initial paint.
if (!config.isCommunityHost && !isDemo) {
  import("web-vitals")
    .then(({ onLCP, onINP, onCLS, onFCP, onTTFB }) => {
      const report = (name: string) =>
        (metric: { name: string; value: number; id: string; rating?: string }) => {
          try {
            browserLogger.logInfo(
              `web-vital:${name}=${metric.value.toFixed(0)}`,
              { name: metric.name, value: metric.value, id: metric.id, rating: metric.rating ?? "unknown", vital: true }
            );
          } catch { /* noop */ }
        };
      onLCP(report("LCP"));
      onINP(report("INP"));
      onCLS(report("CLS"));
      onFCP(report("FCP"));
      onTTFB(report("TTFB"));
    })
    .catch(() => { /* web-vitals failed to load — not critical */ });
}

// Initialize native module (includes menu bar bridge for Mac app)
import "./native";

// Initialize cloud features (checks if @homecast/cloud is installed)
// Must complete before React renders so getCloud() returns the correct value.
import { initCloud } from "./lib/cloud";

// Initialize Community mode local server (handles external WebSocket clients).
//
// Imported dynamically and only in Community mode. Each of these bails on
// `!isCommunity` at the top of the function, but a *static* import still drags
// the whole tree behind them — local-graphql, local-db, local-auth, local-rest,
// the webhook and history engines — into the entry chunk for every cloud
// browser user, who can never run a local server.
//
// The extra tick this costs on the relay Mac is already tolerated by design:
// LocalHTTPServer answers 503 until the bridge is up, and AuthContext retries
// precisely because "the bridge may still be initializing".
if (config.isCommunity) {
  void Promise.all([
    import("./server/local-server").then(m => m.initLocalServer()),
    import("./server/local-broadcast").then(m => m.initLocalBroadcast()),
    import("./server/local-webhooks").then(m => m.initWebhooks()),
    import("./server/local-history").then(m => m.initLocalHistory()),
  ]).catch(err => console.error("[Homecast] Local server init failed:", err));
}

// Local Mode: let a device with its own Home access keep working when the
// relay cannot serve it. Loaded lazily and only where it could ever apply —
// the controller no-ops immediately on anything without a native HomeKit
// bridge, which is every browser.
// Not on a share link's page either: Local Mode serves the signed-in
// account's own homes, and there is no account there.
if (!config.isCommunity && !isDemo && !isShare) {
  void import("./server/local-mode-controller")
    .then(m => m.controller.start())
    .catch(err => console.error("[Homecast] Local Mode init failed:", err));
}

// Cache the app shell so the native apps open instantly and keep working with
// no network. Only registers on the cloud hosts — Community mode is already
// served locally. See lib/service-worker.ts.
import { initServiceWorker } from "./lib/service-worker";
initServiceWorker();

// Notice a deploy that lands under a running session and reload onto it, so
// a fix reaches an open tab without waiting for it to trip over a renamed
// chunk. Bails on its own in dev, in Community mode and on the relay Mac. See
// lib/update-check.ts for what it compares and why it reloads the way it does.
import { initUpdateCheck } from "./lib/update-check-controller";
if (!isDemo) initUpdateCheck();

// Touch press feedback — JS-based because CSS :active is unreliable in iOS WKWebView
// (isTextInteractionEnabled=false suppresses :active, Tailwind preflight kills tap-highlight)
const PRESSABLE = 'button, a[href], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="tab"], [role="option"], [role="switch"]';
let pressedEl: Element | null = null;
document.addEventListener('touchstart', (e) => {
  const target = (e.target as HTMLElement).closest(PRESSABLE);
  if (target && !target.matches(':disabled, [data-disabled]')) {
    pressedEl = target;
    target.classList.add('pressed');
  }
}, { passive: true });
const clearPressed = () => { if (pressedEl) { pressedEl.classList.remove('pressed'); pressedEl = null; } };
document.addEventListener('touchend', clearPressed, { passive: true });
document.addEventListener('touchcancel', clearPressed, { passive: true });

// Detect if running inside Mac app's WKWebView and add class for native-like styling
const w = window as Window & {
  isHomecastMacApp?: boolean;
  webkit?: { messageHandlers?: { homecast?: unknown } };
  isHomecastIOSApp?: boolean;
};
if (w.isHomecastMacApp || (w.webkit?.messageHandlers?.homecast && !w.isHomecastIOSApp)) {
  document.documentElement.classList.add('mac-app');
}
if (w.isHomecastIOSApp) {
  document.documentElement.classList.add('ios-app');
}

window.addEventListener('vite:preloadError', (e) => {
  // Code fetched ahead of need: nobody is waiting, so nothing is interrupted.
  if (isFetchingQuietly()) return;
  // No network, so not a deploy. Reloading would drop the shell cache, which is
  // the only thing the app can open from until the network is back.
  if (isLikelyOffline()) return;
  // A deploy replaced the hashed chunks under a running session — reload to
  // pick up the new bundle. Only once per guard window to avoid loops; the
  // guard clears after the reloaded app has run stably (below), so each
  // future deploy gets its own reload rather than surfacing a raw error.
  //
  // reloadForNewBundle, not location.reload: the service worker answers
  // navigations from its shell cache, and that shell is the one naming the
  // chunks that just vanished. A plain reload re-serves it and fails again —
  // then the guard below swallows the second attempt and the user gets the
  // crash screen. See lib/stale-bundle.ts.
  const key = 'homecast-preload-reload';
  if (!sessionStorage.getItem(key)) {
    sessionStorage.setItem(key, '1');
    reloadForNewBundle();
  } else {
    console.error('[Homecast] Failed to load module after reload:', e);
  }
});
window.setTimeout(() => sessionStorage.removeItem('homecast-preload-reload'), 15_000);

// Race cloud init against a short timeout: if the chunk fetch is slow or fails,
// don't keep the user on the splash screen forever. Components that need cloud
// features can re-check via getCloud() once the import resolves.
let mounted = false;
const mount = () => {
  if (mounted) return;
  mounted = true;
  markBoot("mount");
  try {
    createRoot(document.getElementById("root")!).render(<ErrorBoundary><App /></ErrorBoundary>);
  } catch (e) {
    const root = document.getElementById("root");
    if (root) {
      root.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100vh;font-family:-apple-system,sans-serif;text-align:center;padding:24px"><div><div style="font-size:36px;margin-bottom:16px;opacity:.5">:(</div><p style="font-size:13px;opacity:.5;margin-bottom:20px">${(e as Error).message || 'Failed to load'}</p><button onclick="location.reload()" style="background:rgba(128,128,128,.1);color:inherit;border:1px solid rgba(128,128,128,.2);border-radius:8px;padding:8px 20px;font-size:14px;cursor:pointer">Reload</button></div></div>`;
    }
  }
};
initCloud().finally(mount);
setTimeout(mount, 1500);
