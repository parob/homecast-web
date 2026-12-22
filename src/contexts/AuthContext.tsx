import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { clearStorageKeeping } from '@/lib/relay-preference';
import { useMutation, useLazyQuery } from '@apollo/client/react';
import { LOGIN, SIGNUP, SIGNUP_EXTENDED } from '@/lib/graphql/mutations';
import { GET_ME } from '@/lib/graphql/queries';
import { apolloClient } from '@/lib/apollo';
import type { User, GetMeResponse, LoginResponse, SignupResponse } from '@/lib/graphql/types';
import { serverConnection } from '@/server';
import { isRelayCapable } from '@/relay';
import { isCommunity, config, isRelaySetupComplete, isRelayMode } from '@/lib/config';
import { isRelayCapable as checkRelayCapable } from '@/relay';
import { handleGraphQL } from '@/server/local-graphql';
import { clearPersistedHomeKitCache } from '@/hooks/useHomeKitData';
import { forgetTileRetries } from '@/lib/apple-home/tile-retry';
import { forgetSources } from '@/tiles/sources';
import { clearSeriesCache } from '@/history/seriesCache';
import { clearCameraSnapshots, setCameraSnapshotAccount } from '@/lib/camera-snapshot-cache';
import { diagnoseConnection } from '@/lib/connectionDiagnosis';
import { isDemo } from '@/demo/mode';
import { isShare } from '@/share/mode';
import { unregisterThisDevice } from '@/lib/device-identity';

// Sync auth token to a cross-subdomain cookie so mqtt.homecast.cloud can read it.
// Max-Age must be long enough that a user who lives on the main domain for a
// while and then hops to mqtt.* doesn't find an expired cookie; 30 days
// comfortably covers JWT lifetimes and the login flow clears/refreshes on auth
// errors anyway.
const TOKEN_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;
function syncTokenCookie(token: string | null) {
  // The demo's token means nothing and must never reach the real cookie,
  // which every homecast.cloud subdomain shares. Nor a share link's page's:
  // it would sign a real visitor out of every subdomain at once.
  if (isDemo || isShare) return;
  try {
    const domain = location.hostname.includes('homecast.cloud')
      ? '; Domain=.homecast.cloud'
      : '';  // localhost — no cross-domain
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    if (token) {
      document.cookie = `hc_token=${encodeURIComponent(token)}${domain}; Path=/${secure}; SameSite=Lax; Max-Age=${TOKEN_COOKIE_MAX_AGE}`;
    } else {
      document.cookie = `hc_token=${domain}; Path=/${secure}; SameSite=Lax; Max-Age=0`;
    }
  } catch { /* ignore cookie errors */ }
}

// Return URL validator used by the mqtt-sync redirect handshake. Accepts only
// https URLs on mqtt.homecast.cloud or *.mqtt.homecast.cloud to prevent the
// `return` query param becoming an open redirect.
function isValidMqttReturnUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && /^(?:[a-z0-9-]+\.)?mqtt\.homecast\.cloud$/i.test(u.hostname);
  } catch {
    return false;
  }
}

// Wrapper that keeps localStorage and cookie in sync
export function setAuthToken(token: string) {
  localStorage.setItem('homecast-token', token);
  syncTokenCookie(token);
}
function clearAuthToken() {
  // The demo has no session to end, and what follows also clears stores that
  // are not sandboxed (camera stills in IndexedDB). The same goes for a share
  // link's page, opened in a browser that may hold someone's real session.
  if (isDemo || isShare) return;
  localStorage.removeItem('homecast-token');
  syncTokenCookie(null);
  // The HomeKit cache is persisted across reloads so a cold start can paint
  // immediately. That copy is account-specific, so it has to die with the
  // session — otherwise the next person to sign in on this device sees the
  // previous account's homes on the first frame.
  clearPersistedHomeKitCache();
  // Same argument for Analytics: recorded history is per-user data behind a
  // per-home opt-in, and must not outlive the session that fetched it.
  forgetTileRetries();
  forgetSources();
  clearSeriesCache();
  clearCameraSnapshots();
  // Same for Local Mode's id map, which is now adopted before auth answers
  // (see `loadLast`) and so would otherwise outlive the account that minted it.
  // Gated like the load below, so a browser never pulls the native chunk.
  void import('@/native/homekit-bridge').then(({ isLocalCapable }) => {
    if (!isLocalCapable()) return;
    void import('@/server/local-identity').then(({ localIdentity }) => localIdentity.forget());
  });
}

// POST the (likely expired) JWT to /auth/refresh. The server accepts tokens
// up to 30 days past expiry (auth.refresh_expired_token) and re-issues a fresh
// one. Mirrors the WebSocket reconnect path in server/websocket.ts so cold-open
// page loads can also recover instead of bouncing users to /login.
async function tryRefreshExpiredToken(oldToken: string): Promise<string | null> {
  if (isDemo || isShare) return null;
  try {
    const response = await fetch(`${config.apiUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: oldToken }),
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (!data?.token) return null;
    setAuthToken(data.token);
    // Keep the Mac app's Keychain in sync if we're inside the WKWebView —
    // otherwise the next cold launch would read the old expired token back.
    const win = window as Window & { webkit?: { messageHandlers?: { homecast?: { postMessage: (msg: { action: string; token?: string }) => void } } } };
    win.webkit?.messageHandlers?.homecast?.postMessage({ action: 'login', token: data.token });
    return data.token;
  } catch {
    return null;
  }
}

// Check if we might be in a Mac app (before native bridge is fully ready)
function mightBeMacApp(): boolean {
  return !!(window as any).isHomecastMacApp;
}

// Wait for native bridge to be ready (Mac app only)
// Returns true if relay capable, false if timeout or browser mode
async function waitForNativeBridge(maxWaitMs = 500): Promise<boolean> {
  if (!mightBeMacApp()) {
    // Browser mode - don't wait
    return false;
  }

  // Already ready?
  if (isRelayCapable()) {
    return true;
  }

  // Wait for isRelayCapable to become true
  const startTime = Date.now();
  const checkInterval = 50; // ms

  return new Promise((resolve) => {
    const check = () => {
      if (isRelayCapable()) {
        console.log(`[Homecast] Native bridge ready after ${Date.now() - startTime}ms`);
        resolve(true);
        return;
      }
      if (Date.now() - startTime >= maxWaitMs) {
        console.warn(`[Homecast] Native bridge not ready after ${maxWaitMs}ms, proceeding as browser mode`);
        resolve(false);
        return;
      }
      setTimeout(check, checkInterval);
    };
    check();
  });
}

/** What signup sends besides the account, to a server that takes it. */
export interface SignupExtra {
  /** This browser's marker for the verification link (lib/signup-verification). */
  verifyMarker?: string;
  /** The reference from an advert's link (lib/ad-click). */
  adClickRef?: string;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  hasStagingAccess: boolean;
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  /** `extra`: what a newer server takes besides the account. Passed only once the server has said it does. */
  signup: (email: string, password: string, name?: string, extra?: SignupExtra) => Promise<{ success: boolean; error?: string; message?: string }>;
  logout: () => void | Promise<void>;
  resetAndUninstall?: () => Promise<void>;
  switchAccount: (token: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/**
 * In Community mode, auth is handled locally via IndexedDB.
 * HA-style: first user creates owner account, then login required.
 */
const CommunityAuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Stable relay detection — wait for bridge once at mount
  const isRelayRef = React.useRef(false);
  const [bridgeReady, setBridgeReady] = React.useState(false);
  React.useEffect(() => {
    waitForNativeBridge(500).then(result => {
      isRelayRef.current = result;
      setBridgeReady(true);
    });
  }, []);

  const checkAuth = async () => {
    // Relay Mac: always authenticated as owner — but only after first-launch setup.
    if (isRelayRef.current && isRelaySetupComplete()) {
      setUser({
        id: 'relay-owner',
        email: 'owner',
        name: 'Owner',
        isAdmin: true,
        accountType: 'standard',
        stagingAccess: false,
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      });
      setIsLoading(false);
      return;
    }

    // Check if relay requires auth — retry up to 5 times (bridge may still be initializing).
    //
    // The delays are backed off from a short first wait rather than a flat 1s
    // each. Nothing here is rate-limited; the retry exists purely to outlast a
    // bridge that is still coming up, and that usually takes far less than a
    // second. Flat 1s spacing meant a relay that never becomes ready — a plain
    // browser pointed at a Mac with no relay set up, which is a deterministic
    // answer, not a transient one — spent 4s on a black screen before the login
    // page appeared. Backing off costs the same five attempts but bounds the
    // worst case at ~2.2s, and the common transient case now recovers in 150ms
    // instead of a full second.
    const RETRY_DELAYS_MS = [150, 300, 600, 1200];
    let status: { data?: { authEnabled?: boolean; relayReady?: boolean } } | null = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const r = await fetch(config.graphqlUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ operationName: 'IsOnboarded', query: '{ isOnboarded }', variables: {} }),
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`); // 503 = bridge not ready, retry
        status = await r.json();
        if (status?.data?.relayReady) break; // Got a real response
      } catch {
        // Network error or 503 — retry
      }
      if (attempt < 4) await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
    }

    if (!status) {
      // Can't reach relay after retries — stay unauthenticated
      setIsLoading(false);
      return;
    }

    const authEnabled = status?.data?.authEnabled ?? false;
    const relayReady = status?.data?.relayReady ?? false;

    if (!relayReady) {
      // Relay not set up yet — stay unauthenticated (Login page will handle)
      setIsLoading(false);
      return;
    }

    if (!authEnabled) {
      // Auth disabled — everyone gets guest access, straight to Dashboard
      // Ensure relay-setup flag is set so the HTTP server gate passes
      if (isRelayRef.current) {
        localStorage.setItem('homecast-relay-setup', 'true');
        localStorage.setItem('homecast-mode', 'relay');
      }
      setUser({
        id: 'guest',
        email: 'guest',
        name: 'Guest',
        isAdmin: false,
        accountType: 'standard',
        stagingAccess: false,
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      });
      setIsLoading(false);
      return;
    }

    // Auth enabled: verify token via HTTP
    const token = localStorage.getItem('homecast-token');
    if (token && token !== 'community') {
      try {
        const result = await fetch(config.graphqlUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
          body: JSON.stringify({ operationName: 'GetMe', query: '{ me { id email name isAdmin accountType } }', variables: {} }),
        }).then(r => r.json());
        const me = result?.data?.me;
        if (me) {
          setUser({
            id: me.id,
            email: me.email || me.name,
            name: me.name,
            isAdmin: me.isAdmin ?? false,
            accountType: me.accountType || 'standard',
            stagingAccess: false,
            createdAt: new Date().toISOString(),
            lastLoginAt: new Date().toISOString(),
          });
        } else {
          clearAuthToken();
        }
      } catch {
        clearAuthToken();
      }
    }
    setIsLoading(false);
  };

  // Wait for bridge detection before checking auth (ensures correct routing)
  useEffect(() => { if (bridgeReady) checkAuth(); }, [bridgeReady]);

  // Activate WS for external browser clients
  useEffect(() => {
    if (user && serverConnection.shouldActivate()) {
      serverConnection.activate();
    }
    return () => { serverConnection.deactivate(); };
  }, [user]);

  // Route GraphQL to Mac's server (works for both relay Mac and external browsers)
  const communityGraphQL = async (operationName: string, variables: Record<string, unknown>) => {
    if (isRelayRef.current) {
      // Relay Mac: call directly (same IndexedDB). Attach the current token so
      // that when auth-enabled is on, resolvers can verify the caller.
      const token = typeof localStorage !== 'undefined' ? localStorage.getItem('homecast-token') : null;
      return handleGraphQL({
        operationName,
        variables,
        authorization: token ? `Bearer ${token}` : undefined,
        local: true,   // relay Mac, in-process — see isRelayRef above
      });
    }
    // External browser/iOS client: HTTP POST to the relay server
    // Retry on 503 (bridge still initializing)
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        // Send the token. Without it, every mutation an external client makes
        // — creating a user, turning auth off — arrives unauthenticated and is
        // refused, however correctly the client just signed in.
        const clientToken =
          typeof localStorage !== 'undefined' ? localStorage.getItem('homecast-token') : null;
        const res = await fetch(config.graphqlUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(clientToken && clientToken !== 'community'
              ? { Authorization: `Bearer ${clientToken}` }
              : {}),
          },
          body: JSON.stringify({ operationName, query: '', variables }),
        });
        console.log(`[communityGraphQL] ${operationName} attempt ${attempt + 1}: HTTP ${res.status}`);
        if (res.ok) return res.json();
        if (res.status === 503 && attempt < 2) {
          await new Promise(r => setTimeout(r, 1000));
          continue;
        }
        const text = await res.text();
        console.log(`[communityGraphQL] ${operationName} error body: ${text.slice(0, 200)}`);
        try { return JSON.parse(text); } catch { return { errors: [{ message: `HTTP ${res.status}: ${text.slice(0, 100)}` }] }; }
      } catch (e) {
        console.log(`[communityGraphQL] ${operationName} attempt ${attempt + 1} failed: ${e}`);
        if (attempt < 2) { await new Promise(r => setTimeout(r, 1000)); continue; }
        throw e;
      }
    }
  };

  const login = async (email: string, password: string) => {
    let result: any;
    try {
      result = await communityGraphQL('Login', { email, password });
    } catch (e) {
      return { success: false, error: `Network error: ${e}` };
    }
    if (!result) return { success: false, error: 'No response from relay' };
    const loginResult = result?.data?.login;
    if (!loginResult) {
      return { success: false, error: `Relay response: ${JSON.stringify(result).slice(0, 500)}` };
    }
    if (loginResult?.success && loginResult.token) {
      setAuthToken(loginResult.token);
      const win = window as Window & { webkit?: { messageHandlers?: { homecast?: { postMessage: (msg: { action: string }) => void } } } };
      win.webkit?.messageHandlers?.homecast?.postMessage({ action: 'authSuccess' });
      // Set user directly — don't re-verify via checkAuth which can fail on flaky connections
      setUser({
        id: 'authenticated',
        email: email,
        name: email,
        isAdmin: false,
        accountType: 'standard',
        stagingAccess: false,
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      });
      setIsLoading(false);
      // Fetch full user info in background (non-blocking)
      checkAuth();
      return { success: true };
    }
    return { success: false, error: loginResult?.error || 'Login failed' };
  };

  const signup = async (email: string, password: string) => {
    const result = await communityGraphQL('Signup', { email, password }) as any;
    const signupResult = result?.data?.signup;
    if (signupResult?.success && signupResult.token) {
      setAuthToken(signupResult.token);
      const win = window as Window & { webkit?: { messageHandlers?: { homecast?: { postMessage: (msg: { action: string }) => void } } } };
      win.webkit?.messageHandlers?.homecast?.postMessage({ action: 'authSuccess' });
      setUser({
        id: 'authenticated',
        email: email,
        name: email,
        isAdmin: false,
        accountType: 'standard',
        stagingAccess: false,
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      });
      setIsLoading(false);
      checkAuth();
      return { success: true, message: signupResult.message };
    }
    return { success: false, error: signupResult?.error || 'Signup failed' };
  };

  const logout = () => {
    // Simple logout — just clear token, keep data
    clearAuthToken();
    setUser(null);
    // Notify Swift so it shows "Change install type" on the login page
    const win = window as Window & { webkit?: { messageHandlers?: { homecast?: { postMessage: (msg: { action: string }) => void } } } };
    win.webkit?.messageHandlers?.homecast?.postMessage({ action: 'logout' });
    window.location.href = '/login';
  };

  // Full reset — wipe all data and return to mode selector (called from Settings)
  const resetAndUninstall = async () => {
    clearStorageKeeping();
    sessionStorage.clear();
    try {
      const { wipeAllData } = await import('@/server/local-db');
      await wipeAllData();
    } catch {}
    const win = window as Window & { webkit?: { messageHandlers?: { homecast?: { postMessage: (msg: { action: string }) => void } } } };
    if (win.webkit?.messageHandlers?.homecast) {
      win.webkit.messageHandlers.homecast.postMessage({ action: 'resetMode' });
    } else {
      // Full reload clears cached config (relay URL etc)
      window.location.reload();
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token: localStorage.getItem('homecast-token'),
        isLoading,
        isAuthenticated: !!user,
        isAdmin: !!user?.isAdmin,
        hasStagingAccess: false,
        login,
        signup,
        logout,
        resetAndUninstall,
        switchAccount: async () => {},
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  // Community mode: local auth via IndexedDB
  if (isCommunity) {
    return <CommunityAuthProvider>{children}</CommunityAuthProvider>;
  }

  return <CloudAuthProvider>{children}</CloudAuthProvider>;
};

const CloudAuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Disk-backed camera stills must only be read in the verified account's
  // namespace. Do not clear on the initial null user: that is an auth check,
  // not a sign-out. Explicit sign-out paths clear both memory and disk.
  useEffect(() => {
    if (user?.id) setCameraSnapshotAccount(user.id);
  }, [user?.id]);

  // Point Local Mode's identity cache at whoever is signed in. Keyed by user so
  // switching accounts cannot serve one person's home layout against another's
  // HomeKit ids. One effect rather than a call beside each of the many
  // setUser() sites, so a new sign-in path cannot forget it.
  useEffect(() => {
    if (!user?.id) return;
    void import('../native/homekit-bridge').then(({ isLocalCapable }) => {
      if (!isLocalCapable()) return;
      void import('../server/local-identity').then(({ localIdentity }) => {
        localIdentity.load(user.id);
      });
    });
  }, [user?.id]);

  const [loginMutation] = useMutation<LoginResponse>(LOGIN);
  const [signupMutation] = useMutation<SignupResponse>(SIGNUP);
  const [signupExtendedMutation] = useMutation<SignupResponse>(SIGNUP_EXTENDED);
  const [getMe] = useLazyQuery<GetMeResponse>(GET_ME, { fetchPolicy: 'network-only' });

  const checkAuth = async () => {
    const token = localStorage.getItem('homecast-token');
    console.log(`[AuthContext] checkAuth: token=${token ? 'exists' : 'missing'}`);
    if (token) {
      // Re-sync the cross-subdomain cookie on every page load. Without this,
      // a user whose token is in localStorage from a prior session (or one
      // who navigated straight here without re-logging-in) has no cookie on
      // .homecast.cloud, and the MQTT Browser on staging.mqtt.homecast.cloud
      // (which reads document.cookie, not localStorage) thinks they're
      // signed out.
      syncTokenCookie(token);
      try {
        const { data, error } = await getMe();
        console.log(`[AuthContext] getMe result: data=${!!data?.me}, error=${!!error}`);
        if (data?.me) {
          setUser(data.me);
          console.log(`[AuthContext] User set: ${data.me.email}`);
        } else if (error) {
          // Check if it's an auth error vs network error
          const gqlErrors = 'graphQLErrors' in error ? (error.graphQLErrors as Array<{ message?: string }>) : [];
          const isAuthError = gqlErrors?.some(
            (e) => e.message?.toLowerCase().includes('authentication')
          );
          if (isAuthError) {
            const refreshed = await tryRefreshExpiredToken(token);
            if (refreshed) {
              const retry = await getMe();
              if (retry.data?.me) {
                setUser(retry.data.me);
              } else {
                clearAuthToken();
              }
            } else {
              clearAuthToken();
            }
          } else {
            // Network error - keep token, user might be offline
            console.log('Network error during auth check, keeping token');
          }
        }
      } catch (error: any) {
        console.error('Auth check failed:', error);
        // Only clear token on explicit auth errors
        if (error?.message?.toLowerCase().includes('authentication')) {
          const refreshed = await tryRefreshExpiredToken(token);
          if (refreshed) {
            const retry = await getMe();
            if (retry.data?.me) {
              setUser(retry.data.me);
            } else {
              clearAuthToken();
            }
          } else {
            clearAuthToken();
          }
        }
      }
    }
    // mqtt-sync handshake: staging.mqtt.homecast.cloud (and prod mqtt.*)
    // redirects here when it can't find hc_token, so that checkAuth above
    // rewrites the Domain=.homecast.cloud cookie from localStorage, and we
    // can bounce the user straight back. No session at all → hand off to
    // /login via its existing ?redirect= (relative path) param; once the
    // user logs in, Login sends them back here and we finish the bounce.
    try {
      const params = new URLSearchParams(location.search);
      if (params.get('mqtt_sync') === '1' && location.hostname.endsWith('homecast.cloud')) {
        const rawReturn = params.get('return') || '';
        const target = isValidMqttReturnUrl(rawReturn) ? rawReturn : null;
        if (target && token) {
          location.replace(target);
          return;
        }
        if (target) {
          const afterLogin = `/?mqtt_sync=1&return=${encodeURIComponent(target)}`;
          location.replace(`/login?redirect=${encodeURIComponent(afterLogin)}`);
          return;
        }
      }
    } catch { /* ignore */ }
    setIsLoading(false);
  };

  useEffect(() => {
    checkAuth();
  }, [getMe]);

  // Listen for storage events (token changes from Mac app)
  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'homecast-token') {
        if (e.newValue && !user) {
          // Token added (e.g., restored from keychain)
          console.log('[Homecast] Token detected from native app, checking auth...');
          checkAuth();
        } else if (!e.newValue && user) {
          // Token removed (e.g., signed out from Mac menu)
          console.log('[Homecast] Token removed by native app, clearing session...');
          setUser(null);
          apolloClient.clearStore();
          forgetTileRetries();
          forgetSources();
          clearSeriesCache();
          clearCameraSnapshots();
        }
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, [user]);

  // Initialize/deactivate server connection based on auth state
  const connectionActivatedRef = React.useRef(false);
  const activatingRef = React.useRef(false);

  useEffect(() => {
    const actuallyConnected = serverConnection.getState().isActive;
    const shouldActivate = user && !actuallyConnected && !activatingRef.current;

    console.log(`[AuthContext] Connection effect: user=${!!user}, isLoading=${isLoading}, actuallyConnected=${actuallyConnected}, activating=${activatingRef.current}`);

    if (shouldActivate) {
      console.log(`[AuthContext] Starting connection activation...`);
      activatingRef.current = true;

      (async () => {
        console.log(`[AuthContext] Waiting for native bridge...`);
        const isRelay = await waitForNativeBridge();
        console.log(`[AuthContext] Native bridge result: isRelay=${isRelay}`);
        const mode = isRelay ? 'relay' : 'browser';
        console.log(`[Homecast] User authenticated, connecting to server (${mode} mode)...`);
        serverConnection.activate();
        connectionActivatedRef.current = true;
        activatingRef.current = false;
      })();
    } else if (!user && !isLoading && connectionActivatedRef.current) {
      console.log('[Homecast] User not authenticated, disconnecting from server...');
      serverConnection.deactivate();
      connectionActivatedRef.current = false;
    }
  }, [user, isLoading]);

  const cleanupTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (cleanupTimeoutRef.current) {
      clearTimeout(cleanupTimeoutRef.current);
      cleanupTimeoutRef.current = null;
    }

    return () => {
      if (connectionActivatedRef.current) {
        cleanupTimeoutRef.current = setTimeout(() => {
          if (connectionActivatedRef.current) {
            console.log('[Homecast] AuthProvider unmounting, disconnecting from server...');
            serverConnection.deactivate();
            connectionActivatedRef.current = false;
          }
        }, 100);
      }
    };
  }, []);

  const login = async (email: string, password: string) => {
    try {
      const { data } = await loginMutation({ variables: { email, password } });
      if (data?.login?.success && data.login.token) {
        setAuthToken(data.login.token);

        const win = window as Window & { webkit?: { messageHandlers?: { homecast?: { postMessage: (msg: { action: string; token?: string }) => void } } } };
        if (win.webkit?.messageHandlers?.homecast) {
          win.webkit.messageHandlers.homecast.postMessage({ action: 'login', token: data.login.token });
        }

        const { data: meData } = await getMe();
        if (meData?.me) {
          setUser(meData.me);
        }
        return { success: true };
      }
      return { success: false, error: data?.login?.error || 'Login failed' };
    } catch (error: any) {
      console.error('Login error:', error);
      const msg = error.message || '';
      const isNetwork = msg === 'Failed to fetch' || msg === 'Load failed' || msg === 'NetworkError when attempting to reach resource.' || error.networkError;
      if (isNetwork) {
        const diag = await diagnoseConnection();
        if (diag === 'offline') {
          return { success: false, error: 'You appear to be offline. Check your internet connection and try again.' };
        }
        if (diag === 'backend-down') {
          return { success: false, error: 'Homecast is temporarily unavailable. Please try again in a moment.' };
        }
        return { success: false, error: 'Unable to connect. Please try again.' };
      }
      return { success: false, error: msg || 'Login failed' };
    }
  };

  const signup = async (email: string, password: string, name?: string, extra?: SignupExtra) => {
    try {
      const { data } = extra
        ? await signupExtendedMutation({ variables: { email, password, name, adClickRef: extra.adClickRef, verifyMarker: extra.verifyMarker } })
        : await signupMutation({ variables: { email, password, name } });
      if (data?.signup?.success) {
        if (data.signup.token) {
          setAuthToken(data.signup.token);

          const win = window as Window & { webkit?: { messageHandlers?: { homecast?: { postMessage: (msg: { action: string; token?: string }) => void } } } };
          if (win.webkit?.messageHandlers?.homecast) {
            win.webkit.messageHandlers.homecast.postMessage({ action: 'login', token: data.signup.token });
          }

          const { data: meData } = await getMe();
          if (meData?.me) {
            setUser(meData.me);
          }
        }
        return { success: true, message: data.signup.message || undefined };
      }
      return { success: false, error: data?.signup?.error || 'Signup failed' };
    } catch (error: any) {
      console.error('Signup error:', error);
      const msg = error.message || '';
      const isNetwork = msg === 'Failed to fetch' || msg === 'Load failed' || msg === 'NetworkError when attempting to reach resource.' || error.networkError;
      if (isNetwork) {
        const diag = await diagnoseConnection();
        if (diag === 'offline') {
          return { success: false, error: 'You appear to be offline. Check your internet connection and try again.' };
        }
        if (diag === 'backend-down') {
          return { success: false, error: 'Homecast is temporarily unavailable. Please try again in a moment.' };
        }
        return { success: false, error: 'Unable to connect. Please try again.' };
      }
      return { success: false, error: msg || 'Signup failed' };
    }
  };

  const switchAccount = async (newToken: string) => {
    if (connectionActivatedRef.current) {
      serverConnection.deactivate();
      connectionActivatedRef.current = false;
    }
    activatingRef.current = false;

    // A token switch ends the previous account's cache session just like logout.
    clearAuthToken();
    setAuthToken(newToken);
    const win = window as Window & { webkit?: { messageHandlers?: { homecast?: { postMessage: (msg: { action: string; token?: string }) => void } } } };
    if (win.webkit?.messageHandlers?.homecast) {
      win.webkit.messageHandlers.homecast.postMessage({ action: 'login', token: newToken });
    }

    await apolloClient.clearStore();
    const { data } = await getMe();
    if (data?.me) {
      setUser(data.me);
    }
  };

  const logout = async () => {
    // Nothing to sign out of, and the frame should not be left on the sign-in page.
    // A share link's page has no session either.
    if (isDemo || isShare) return;
    const win = window as Window & { webkit?: { messageHandlers?: { homecast?: { postMessage: (msg: { action: string }) => void } } } };
    if (win.webkit?.messageHandlers?.homecast) {
      win.webkit.messageHandlers.homecast.postMessage({ action: 'logout' });
    }

    // Stop push arriving here for the account being signed out. Must happen
    // before clearAuthToken() (the mutation needs the JWT) and before the
    // redirect below tears the page down. It is time-boxed internally.
    await unregisterThisDevice();

    clearAuthToken();
    localStorage.removeItem('homecast-selected-home');
    localStorage.removeItem('homecast-selected-room');
    // Hard redirect — full page reload clears Apollo cache and all React state
    window.location.href = '/login';
  };

  const token = typeof window !== 'undefined' ? localStorage.getItem('homecast-token') : null;

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        isAuthenticated: !!user,
        isAdmin: !!user?.isAdmin,
        hasStagingAccess: !!user?.stagingAccess,
        login,
        signup,
        logout,
        switchAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    // Return safe defaults for components rendered outside AuthProvider (e.g. shared pages)
    return { user: null, token: null, isLoading: false, isAuthenticated: false, isAdmin: false, hasStagingAccess: false } as AuthContextType;
  }
  return context;
};
