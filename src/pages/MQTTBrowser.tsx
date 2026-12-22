import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApolloClient } from '@apollo/client/react';
import { print } from 'graphql';
import { Search, ChevronDown, Key } from 'lucide-react';
import { GET_MQTT_HOMES } from '@/lib/graphql/queries';
import { cn } from '@/lib/utils';
import {
  isMqttDomain, getApiBase, getAuthHeaders, getJWT, useIsLgUp,
  requestMqttToken, mqttSyncUrl, markSyncAttempted, syncAlreadyAttempted, clearSyncAttempt,
  MQTT_BROKER_WS_URL, MQTT_SUBSCRIPTION,
} from './mqtt-browser/util';
import type { PublishEntry } from './mqtt-browser/helpers';
import { ConnectDialog } from './mqtt-browser/ConnectDialog';
import { HomePanel } from './mqtt-browser/HomePanel';
import { SessionPanel } from './mqtt-browser/SessionPanel';
import { StatusBar } from './mqtt-browser/StatusBar';
import { TreePane, type TreeHome } from './mqtt-browser/TreePane';
import { InspectorPanel, type InspectorTab } from './mqtt-browser/InspectorPanel';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { parseDeviceInfo, type DeviceInfo } from './mqtt-browser/widget-adapter';
import { Drawer, DrawerContent, DrawerTitle } from '@/components/ui/drawer';
import {
  buildSlugToTopicMap, buildTopicTree, findGroupForTopic, filterTopics, expandAll,
  getEffectivePayload as getEffectivePayloadPure, rowTypeForTopic,
} from './mqtt-browser/topic-tree';
import type { TopicMessage } from './mqtt-browser/topic-tree';
import { pendingPayload, usePendingMqttWrites } from './mqtt-browser/usePendingMqttWrites';
// The browser's homes come from GraphQL rather than homes.list, so it feeds
// the serving store itself and reads the fact back like every other surface.
import { beginHomesList, ingestHomesList, invalidateHomeServing, isHomesListCurrent, type HomeServing } from '@/server/home-serving';
import { useHomeServingVersion, useHomeServing } from '@/hooks/useHomeServing';
import { getHomeServing } from '@/server/home-serving';
import { homeRelayStatus } from './mqtt-browser/home-relay-status';
import { useStatusLog } from '@/hooks/useStatusLog';

interface CookieUser { id: string; email: string; name: string; accountType?: string }
interface CookieHome { id: string; hcId?: string | null; serving?: HomeServing; name: string; role?: string; mqttEnabled?: boolean; ownerEmail?: string | null }

// The server's topic suffix uses the stable ID, so equal names stay distinct.
function homeSlug(home: Pick<CookieHome, 'id' | 'name'>): string {
  const base = home.name.toLowerCase().replace(/\s+/g, '-').replace(/'/g, '').replace(/"/g, '').replace(/[^a-z0-9-]/g, '');
  const suffix = home.id.replace(/-/g, '').slice(0, 4).toLowerCase();
  return `${base}-${suffix}`;
}

export default function MQTTBrowser() {
  // On mqtt.* the only auth signal is the cross-subdomain cookie. If it's
  // not there we can't read localStorage either (different origin), so we
  // hand off to homecast.cloud with ?mqtt_sync=1&return=… — that page's
  // AuthContext rewrites the cookie from localStorage (or sends the user
  // through /login) and bounces them back here with the cookie set.
  const [searchParams, setSearchParams] = useSearchParams();
  const mockMode = searchParams.get('mock') === '1';
  // In mock mode we never need cookie sync — we skip the broker entirely.
  // The handshake runs at most once per tab: arriving back here still without a
  // usable cookie means the main domain had no session to hand over either, and
  // bouncing again would just shuttle the user between two domains. Past that
  // point the page stays put and offers a Sign in button instead.
  const needsMqttSync = !mockMode && isMqttDomain() && !getJWT() && !syncAlreadyAttempted();
  const [connected, setConnected] = useState(mockMode);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set when the server refuses our credential and refreshing it didn't help.
  // Retrying can't fix that, so the retry loop stands down and the error banner
  // grows a Sign in button — the page otherwise has no auth UI at all.
  const [authBlocked, setAuthBlocked] = useState(false);
  const [messages, setMessages] = useState<Record<string, TopicMessage>>({});
  const { pending, errors: publishErrors, begin: beginWrite, receive: receiveState,
    fail: failWrite, forget: forgetWrite, disconnect: disconnectWrites } = usePendingMqttWrites();
  const [filter, setFilter] = useState(() => searchParams.get('filter') || '');
  // The tree row whose inspector is showing. Selection never collapses or
  // expands tree sections — those are the open* sets below.
  const [selectedTopic, setSelectedTopic] = useState<string | null>(() => searchParams.get('topic'));
  // Which inspector section the mobile sheet shows. `?view=json` is the
  // payload — the name it had when there were only two.
  const [tab, setTab] = useState<InspectorTab>(() => {
    const view = searchParams.get('view');
    return view === 'json' ? 'payload' : view === 'published' ? 'published' : 'control';
  });
  const [publishValues, setPublishValues] = useState<Record<string, string>>({});
  const [availability, setAvailability] = useState<Record<string, string>>({});  // baseTopic → "online"|"offline"
  const [deviceInfo, setDeviceInfo] = useState<Record<string, DeviceInfo>>({});  // baseTopic → retained /info
  const [groupMembers, setGroupMembers] = useState<Record<string, string[]>>({});  // groupTopic → [accessory slugs]
  const [publishHistory, setPublishHistory] = useState<PublishEntry[]>([]);
  const [connStats, setConnStats] = useState({ connectedAt: 0, totalMessages: 0, clientId: '' });
  const [msgRate, setMsgRate] = useState(0);
  const msgTimestamps = useRef<number[]>([]);
  const [connectDialogOpen, setConnectDialogOpen] = useState(false);
  // The inspector shows one thing: a topic, a home, or — with neither — this
  // browser's session. On a wide screen the session simply fills the pane; on
  // a narrow one there is no pane, so opening it is a choice of its own.
  const [infoHomeId, setInfoHomeId] = useState<string | null>(null);
  const [sessionOpen, setSessionOpen] = useState(false);
  const filterRef = useRef<HTMLInputElement>(null);
  const clientRef = useRef<any>(null);
  const mqttLibRef = useRef<any>(null);
  const userDisconnected = useRef(false);
  const filterTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const failureCountRef = useRef(0);
  const [retryDelay, setRetryDelay] = useState(0);
  const [groupByHome, setGroupByHome] = useState(() => {
    const p = searchParams.get('groupByHome');
    return p === '0' ? false : true;
  });
  const [groupByRoom, setGroupByRoom] = useState(() => {
    const p = searchParams.get('groupByRoom');
    return p === '1' ? true : p === '0' ? false : true;
  });
  // Show service groups, each with its accessories nested under it. Off, the
  // groups are gone and every accessory sits in its own room — which is where
  // it actually is, since a group can span rooms.
  const [groupByGroup, setGroupByGroup] = useState(() => searchParams.get('groupByGroup') !== '0');
  // Sections default to collapsed; the user opens the ones they care about.
  const [openHomes, setOpenHomes] = useState<Set<string>>(new Set());
  const [openRooms, setOpenRooms] = useState<Set<string>>(new Set());  // keyed `${homeSlug}/${roomSlug}`
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());  // keyed by group topic
  // A search opens everything it finds; these are the headers folded since.
  // Kept apart from the open* sets so clearing the search puts the tree back
  // exactly as it was left.
  const [filterClosed, setFilterClosed] = useState<Set<string>>(new Set());
  const isLgUp = useIsLgUp();

  // Member slugs resolve to full topics via last-path-segment lookup —
  // built once per message batch instead of scanning per member per render.
  const slugToTopic = useMemo(() => buildSlugToTopicMap(messages), [messages]);
  const getEffectivePayloadFor = useCallback(
    (topic: string, payload: string) => pendingPayload(topic,
      getEffectivePayloadPure(topic, payload, groupMembers, slugToTopic, messages), pending),
    [groupMembers, slugToTopic, messages, pending],
  );

  const updateUrlParams = useCallback((params: Record<string, string | null>) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      for (const [key, value] of Object.entries(params)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  // Keep the JSON textarea in sync with the selected topic's payload, so
  // publishes that came from the widget show up live. Skip while the user is
  // actively typing into the textarea.
  useEffect(() => {
    if (!selectedTopic) return;
    if (document.activeElement?.tagName === 'TEXTAREA') return;
    const raw = getEffectivePayloadFor(selectedTopic, messages[selectedTopic]?.payload || '{}');
    const formatted = (() => {
      try { return JSON.stringify(JSON.parse(raw), null, 2); }
      catch { return raw; }
    })();
    setPublishValues(prev => ({ ...prev, [selectedTopic]: formatted }));
  }, [selectedTopic, messages, getEffectivePayloadFor]);

  const selectTopic = useCallback((topic: string) => {
    setSelectedTopic(topic);
    setInfoHomeId(null);
    setSessionOpen(false);
    setTab('control');
    updateUrlParams({ topic, view: null });
  }, [updateUrlParams]);

  const clearSelection = useCallback(() => {
    setSelectedTopic(null);
    setInfoHomeId(null);
    setSessionOpen(false);
    updateUrlParams({ topic: null, view: null });
  }, [updateUrlParams]);

  const selectHome = useCallback((homeId: string) => {
    setSelectedTopic(null);
    setSessionOpen(false);
    setInfoHomeId(homeId);
    updateUrlParams({ topic: null, view: null });
  }, [updateUrlParams]);

  const showSession = useCallback(() => {
    setSelectedTopic(null);
    setInfoHomeId(null);
    setSessionOpen(true);
    updateUrlParams({ topic: null, view: null });
  }, [updateUrlParams]);

  const changeTab = useCallback((next: InspectorTab) => {
    setTab(next);
    updateUrlParams({ view: next === 'payload' ? 'json' : next === 'published' ? 'published' : null });
  }, [updateUrlParams]);

  // Esc closes the inspector, and "/" jumps to the filter — unless the user is
  // typing, or a dialog/drawer is open (those own their keys and close
  // themselves).
  const hasSelection = !!selectedTopic || !!infoHomeId;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === 'Escape' && hasSelection) clearSelection();
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); filterRef.current?.focus(); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hasSelection, clearSelection]);

  // Deep link (?topic=…): once the topic is known, open its ancestors so the
  // selected row is actually visible in the tree. Runs once.
  const revealDoneRef = useRef(false);
  useEffect(() => {
    if (revealDoneRef.current || !selectedTopic) return;
    if (!messages[selectedTopic] && !groupMembers[selectedTopic]) return;
    revealDoneRef.current = true;
    const groupTopic = groupMembers[selectedTopic]
      ? selectedTopic
      : findGroupForTopic(selectedTopic, groupMembers, slugToTopic);
    const anchor = groupTopic ?? selectedTopic;
    const parts = anchor.split('/');
    if (parts[0] === 'homecast' && parts.length >= 2) {
      const homeSlug = parts[1];
      setOpenHomes(prev => new Set(prev).add(homeSlug));
      if (parts.length >= 4) setOpenRooms(prev => new Set(prev).add(`${homeSlug}/${parts[2]}`));
    }
    if (groupTopic && groupTopic !== selectedTopic) setOpenGroups(prev => new Set(prev).add(groupTopic));
  }, [selectedTopic, messages, groupMembers, slugToTopic]);

  const debouncedUpdateFilter = useCallback((value: string) => {
    clearTimeout(filterTimerRef.current);
    filterTimerRef.current = setTimeout(() => {
      updateUrlParams({ filter: value || null });
    }, 400);
  }, [updateUrlParams]);

  useEffect(() => () => clearTimeout(filterTimerRef.current), []);

  const onMqttDomain = isMqttDomain();
  const api = getApiBase();

  const apollo = useApolloClient();
  const [cookieUser, setCookieUser] = useState<CookieUser | null>(null);
  const [cookieHomes, setCookieHomes] = useState<CookieHome[]>([]);
  useHomeServingVersion();

  // Both entry points poll the same full serving fact. Capture its revision
  // before the request so a newer WebSocket push always wins over the reply.
  useEffect(() => {
    if (mockMode) return;
    let disposed = false;
    let fetching = false;
    let pending: AbortController | null = null;
    if (onMqttDomain) invalidateHomeServing();
    const fetchOnce = async () => {
      if (fetching || disposed) return;
      fetching = true;
      const startedAt = beginHomesList();
      const token = getJWT();
      const abort = new AbortController();
      pending = abort;
      const timeout = setTimeout(() => abort.abort(), 10000);
      try {
        let data: { me?: CookieUser; cachedHomes?: CookieHome[] };
        if (onMqttDomain) {
          const headers = getAuthHeaders();
          if (!headers) {
            setCookieHomes([]); setCookieUser(null);
            throw new Error('Not signed in');
          }
          const response = await fetch(api + '/', {
            method: 'POST', headers, signal: abort.signal,
            body: JSON.stringify({ query: print(GET_MQTT_HOMES) }),
          });
          const result = await response.json();
          if (!response.ok || result.errors?.length) throw new Error('Home status unavailable');
          data = result.data;
        } else {
          const result = await apollo.query<{ me?: CookieUser; cachedHomes?: CookieHome[] }>({
            query: GET_MQTT_HOMES, fetchPolicy: 'network-only',
            context: { fetchOptions: { signal: abort.signal } },
          });
          data = result.data;
        }
        if (disposed || token !== getJWT() || !isHomesListCurrent(startedAt)) return;
        if (!Array.isArray(data?.cachedHomes)) throw new Error('Home status unavailable');
        const homes = data.cachedHomes.map(home => ({ ...home, id: home.hcId ?? home.id }));
        ingestHomesList(homes, { startedAt });
        setCookieHomes(homes);
        if (data.me) setCookieUser(data.me);
      } catch {
        // The standalone MQTT origin has no WebSocket provider to expire facts.
        if (!disposed && onMqttDomain) invalidateHomeServing();
      } finally {
        clearTimeout(timeout);
        pending = null;
        fetching = false;
      }
    };
    void fetchOnce();
    const interval = setInterval(() => void fetchOnce(), 15000);
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (onMqttDomain) invalidateHomeServing();
      void fetchOnce();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => { disposed = true; pending?.abort(); clearInterval(interval); document.removeEventListener('visibilitychange', onVisible); };
  }, [onMqttDomain, api, apollo, mockMode]);

  const user = cookieUser;
  const homes = useMemo(() => {
    const byId = new Map<string, CookieHome>();
    for (const home of cookieHomes) {
      const key = home.id.toUpperCase();
      if (!byId.has(key) || home.role === 'owner') byId.set(key, home);
    }
    return [...byId.values()];
  }, [cookieHomes]);
  const managed = user?.accountType === 'cloud' || user?.accountType === 'managed';
  const selectedHome = homes.find(home => home.id === infoHomeId);
  const selectedHomeSlug = selectedHome ? homeSlug(selectedHome) : null;
  const selectedServing = useHomeServing(selectedHome?.id, 'cloud');
  useStatusLog('mqtt_browser_home', { homeId: selectedHome?.id ?? null, serving: selectedServing });

  // Derive topic counts + rooms per home from messages
  const { topicCountByHome, roomsByHome } = useMemo(() => {
    const counts: Record<string, number> = {};
    const rooms: Record<string, Set<string>> = {};
    for (const topic of Object.keys(messages)) {
      const p = topic.split('/');
      if (p[0] === 'homecast' && p.length >= 3) {
        counts[p[1]] = (counts[p[1]] || 0) + 1;
        if (p.length >= 4) {
          if (!rooms[p[1]]) rooms[p[1]] = new Set();
          rooms[p[1]].add(p[2]);
        }
      }
    }
    return { topicCountByHome: counts, roomsByHome: Object.fromEntries(Object.entries(rooms).map(([k, v]) => [k, Array.from(v).sort()])) };
  }, [messages]);

  // Redirect off the mqtt.* domain for the cookie handshake before we
  // start loading mqtt.js or touching the broker.
  useEffect(() => {
    if (!needsMqttSync) return;
    markSyncAttempted();
    location.replace(mqttSyncUrl());
  }, [needsMqttSync]);

  // Load mqtt.js (skipped in mock mode — no broker needed)
  useEffect(() => {
    if (needsMqttSync || mockMode) return;
    const s = document.createElement('script');
    s.src = 'https://unpkg.com/mqtt@5.10.0/dist/mqtt.min.js';
    s.onload = () => { mqttLibRef.current = (window as any).mqtt; };
    document.head.appendChild(s);
    return () => { s.remove(); };
  }, [needsMqttSync, mockMode]);

  // ?mock=1 — seed realistic fake topics so the UI can be iterated without
  // a broker, login, or relay. Publishes from inline controls update the
  // local mock state instead of going to MQTT.
  useEffect(() => {
    if (!mockMode) return;
    const now = Date.now();
    const mk = (payload: object, ageSec = 0): TopicMessage => ({ payload: JSON.stringify(payload), timestamp: now - ageSec * 1000, updates: 1 });
    setCookieUser({ id: 'mock-user', email: 'mock@homecast.cloud', name: 'Mock User' });
    const mockHomes: CookieHome[] = [
      { id: '11111111-1111-1111-1111-111111111111', name: 'Beach House', role: 'owner', mqttEnabled: true, serving: { state: 'served', by: 'mock-relay', kind: 'self_hosted', since: null, graceEndsAt: null }, ownerEmail: 'mock@homecast.cloud' },
      { id: '22222222-2222-2222-2222-222222222222', name: 'County Hall', role: 'owner', mqttEnabled: true, serving: { state: 'offline', by: null, kind: null, since: null, graceEndsAt: null }, ownerEmail: 'mock@homecast.cloud' },
      // MQTT off: publishes nothing, so it exists here only as a header.
      { id: '33333333-3333-3333-3333-333333333333', name: 'Lake Cabin', role: 'owner', mqttEnabled: false, serving: { state: 'served', by: 'mock-relay', kind: 'self_hosted', since: null, graceEndsAt: null }, ownerEmail: 'mock@homecast.cloud' },
    ];
    ingestHomesList(mockHomes);
    setCookieHomes(mockHomes);
    const topics: Record<string, TopicMessage> = {
      // --- Beach House, no room: a virtual accessory sits directly under the home ---
      'homecast/beach-house-1111/guest-mode-5e1f':              mk({ on: false }, 2000),
      // --- Beach House / kitchen ---
      'homecast/beach-house-1111/kitchen-aaaa/lamp-a1b2':       mk({ on: true,  brightness: 72, color_temp: 350, hue: 45, saturation: 80 }, 3),
      'homecast/beach-house-1111/kitchen-aaaa/fan-9c8d':        mk({ active: 1, speed: 30 }, 12),
      'homecast/beach-house-1111/kitchen-aaaa/outlet-77b1':     mk({ on: false }, 60),
      'homecast/beach-house-1111/kitchen-aaaa/sensor-44f1':     mk({ current_temp: 22.5, relative_humidity: 45, battery: 88 }, 8),
      'homecast/beach-house-1111/kitchen-aaaa/lights-group':    mk({ on: true, brightness: 40 }, 4),
      // --- Beach House / bedroom ---
      'homecast/beach-house-1111/bedroom-bbbb/lamp-77a2':       mk({ on: false, brightness: 0, color_temp: 270 }, 600),
      // An air conditioner is a heater/cooler with a fan speed — the payload
      // alone reads like a fan, which is what its /info below is for.
      'homecast/beach-house-1111/bedroom-bbbb/air-conditioner-22a3': mk({ active: 1, current_temp: 20, heat_target: 17, cool_target: 17, hvac_mode: 2, hvac_state: 3, speed: 100, swing_mode: 0 }, 30),
      'homecast/beach-house-1111/bedroom-bbbb/blinds-4216':     mk({ battery: 10, low_battery: 1, position: 0, target: 0, position_state: 2, obstruction: false }, 45),
      'homecast/beach-house-1111/bedroom-bbbb/lock-9911':       mk({ locked: 1 }, 3600),
      'homecast/beach-house-1111/garage-dddd/garage-door-51c7': mk({ door_state: 'closed', door_target: 'closed', obstruction: false }, 1200),
      'homecast/beach-house-1111/bedroom-bbbb/motion-12cd':     mk({ motion: false, battery: 72 }, 90),
      // --- County Hall (offline relay) ---
      'homecast/county-hall-2222/lounge-cccc/lamp-ff00':        mk({ on: true, brightness: 100 }, 5000),
      'homecast/county-hall-2222/lounge-cccc/speaker-3344':     mk({ volume: 35, mute: false }, 5000),
    };
    setMessages(topics);
    setAvailability({
      'homecast/beach-house-1111/guest-mode-5e1f':              'online',
      'homecast/beach-house-1111/kitchen-aaaa/lamp-a1b2':       'online',
      'homecast/beach-house-1111/kitchen-aaaa/fan-9c8d':        'online',
      'homecast/beach-house-1111/kitchen-aaaa/outlet-77b1':     'online',
      'homecast/beach-house-1111/kitchen-aaaa/sensor-44f1':     'online',
      'homecast/beach-house-1111/kitchen-aaaa/lights-group':    'online',
      'homecast/beach-house-1111/bedroom-bbbb/lamp-77a2':       'online',
      'homecast/beach-house-1111/bedroom-bbbb/air-conditioner-22a3': 'online',
      'homecast/beach-house-1111/bedroom-bbbb/blinds-4216':     'online',
      'homecast/beach-house-1111/bedroom-bbbb/lock-9911':       'online',
      'homecast/beach-house-1111/garage-dddd/garage-door-51c7': 'online',
      'homecast/beach-house-1111/bedroom-bbbb/motion-12cd':     'online',
      'homecast/county-hall-2222/lounge-cccc/lamp-ff00':        'offline',
      'homecast/county-hall-2222/lounge-cccc/speaker-3344':     'offline',
    });
    // Shaped exactly like what the bridges publish for these two (captured from
    // a live relay's accessories.list, 2026-09-29).
    const hc = (k: object) => ({ service: 'heater_cooler', writable: true, ...k });
    const wc = (k: object) => ({ service: 'window_covering', writable: false, ...k });
    setDeviceInfo({
      'homecast/beach-house-1111/bedroom-bbbb/air-conditioner-22a3': {
        category: 'Other', manufacturer: 'Powrmatic', model: 'Default-Model',
        keys: {
          active: hc({ valid: [0, 1] }), current_temp: hc({ writable: false }),
          heat_target: hc({ min: 16, max: 31, step: 1 }), cool_target: hc({ min: 16, max: 31, step: 1 }),
          hvac_mode: hc({ min: 0, max: 2, step: 1, valid: [0, 1, 2] }), hvac_state: hc({ writable: false, valid: [0, 1, 2, 3] }),
          speed: hc({ min: 0, max: 100, step: 1 }), swing_mode: hc({ valid: [0, 1] }),
        },
      },
      'homecast/beach-house-1111/bedroom-bbbb/blinds-4216': {
        category: 'Window Covering', manufacturer: 'Eve Systems', model: 'Eve MotionBlinds 20CAA9901',
        keys: {
          position: wc({ min: 0, max: 100, step: 1 }), target: wc({ writable: true, min: 0, max: 100, step: 1 }),
          position_state: wc({}), obstruction: wc({}),
          battery: { service: 'battery', writable: false, min: 0, max: 100 }, low_battery: { service: 'battery', writable: false },
        },
      },
    });
    setGroupMembers({
      'homecast/beach-house-1111/kitchen-aaaa/lights-group': [
        'homecast/beach-house-1111/kitchen-aaaa/lamp-a1b2',
        'homecast/beach-house-1111/bedroom-bbbb/lamp-77a2',
      ],
    });
    setConnStats({ connectedAt: now - 60_000, totalMessages: 13, clientId: 'mock-client-id' });
  }, [mockMode]);

  const connect = useCallback(async () => {
    if (!mqttLibRef.current) { setError('MQTT library not loaded yet'); return; }
    setConnecting(true); setError(null); userDisconnected.current = false;
    try {
      const result = await requestMqttToken();
      if (result.kind === 'signed-out') {
        // No usable session. The handshake on the main domain is the only way
        // to a login form from here, so take the user through it — once. Back
        // still signed out means the handshake isn't the answer, and looping
        // them between two domains would be worse than saying so.
        if (!syncAlreadyAttempted()) {
          markSyncAttempted();
          setConnecting(false);
          location.replace(mqttSyncUrl());
          return;
        }
        setAuthBlocked(true);
        setConnecting(false);
        setError('Your session has expired. Sign in again to see accessory state from your homes.');
        return;
      }
      if (result.kind === 'error') throw new Error(result.message);
      const token = result.token;
      // A working token means any future expiry deserves its own handshake.
      clearSyncAttempt();
      setAuthBlocked(false);
      const cid = 'browser_' + Math.random().toString(36).slice(2, 8);
      // reconnectPeriod: 0 disables mqtt.js' internal reconnect loop. We do
      // our own exponential backoff in the useEffect below; leaving both
      // enabled produced a 1Hz retry storm against a down broker.
      const client = mqttLibRef.current.connect(MQTT_BROKER_WS_URL, { username: '', password: token, clientId: cid, clean: true, reconnectPeriod: 0 });
      client.on('connect', () => {
        setConnected(true); setConnecting(false);
        failureCountRef.current = 0;
        setRetryDelay(0);
        setConnStats({ connectedAt: Date.now(), totalMessages: 0, clientId: cid });
        client.subscribe(MQTT_SUBSCRIPTION);
      });
      client.on('message', (topic: string, payload: Buffer, packet?: { retain?: boolean }) => {
        if (clientRef.current !== client) return;
        const text = payload.toString();
        msgTimestamps.current.push(Date.now());
        setConnStats(prev => ({ ...prev, totalMessages: prev.totalMessages + 1 }));
        // An empty retained payload is how MQTT says "this topic is gone" — it
        // is what the relay publishes when an accessory is renamed, removed, or
        // moved to a different room. Dropping the row is the whole point of
        // that publish; keeping it left the vacated topic on screen as a blank
        // row, indistinguishable from a live device reporting nothing.
        const isTombstone = text === '';
        // Track availability topics separately
        if (topic.endsWith('/availability')) {
          const baseTopic = topic.replace(/\/availability$/, '');
          setAvailability(prev => {
            if (!isTombstone) return { ...prev, [baseTopic]: text };
            if (!(baseTopic in prev)) return prev;
            const { [baseTopic]: _gone, ...rest } = prev;
            return rest;
          });
          return;
        }
        // What the accessory is — its services, bounds and maker — which the
        // state payload cannot say. Not a row of its own.
        if (topic.endsWith('/info')) {
          const baseTopic = topic.replace(/\/info$/, '');
          const info = isTombstone ? null : parseDeviceInfo(text);
          setDeviceInfo(prev => {
            if (info) return { ...prev, [baseTopic]: info };
            if (!(baseTopic in prev)) return prev;
            const { [baseTopic]: _gone, ...rest } = prev;
            return rest;
          });
          return;
        }
        // Track group membership topics
        if (topic.endsWith('/members')) {
          const baseTopic = topic.replace(/\/members$/, '');
          if (isTombstone) {
            setGroupMembers(prev => {
              if (!(baseTopic in prev)) return prev;
              const { [baseTopic]: _gone, ...rest } = prev;
              return rest;
            });
            return;
          }
          try {
            const members: string[] = JSON.parse(text);
            setGroupMembers(prev => ({ ...prev, [baseTopic]: members }));
            // Create a placeholder topic entry so the group appears in the list
            setMessages(prev => {
              if (prev[baseTopic]?.updates > 0) return prev;  // Already has real state from event
              return { ...prev, [baseTopic]: { payload: '{}', timestamp: Date.now(), updates: 0 } };
            });
          } catch {}
          return;
        }
        // Skip /set echo topics
        if (topic.endsWith('/set')) return;
        if (isTombstone) {
          forgetWrite(topic);
          setMessages(prev => {
            if (!(topic in prev)) return prev;
            const { [topic]: _gone, ...rest } = prev;
            return rest;
          });
          setSelectedTopic(prev => (prev === topic ? null : prev));
          return;
        }
        receiveState(topic, text, packet?.retain);
        setMessages(prev => ({ ...prev, [topic]: { payload: text, timestamp: Date.now(), updates: (prev[topic]?.updates ?? 0) + 1 } }));
      });
      client.on('error', (err: Error) => {
        if (clientRef.current !== client) return;
        disconnectWrites();
        setError(err.message); setConnecting(false); setConnected(false);
      });
      client.on('close', () => {
        if (clientRef.current !== client) return;
        disconnectWrites();
        setConnected(false);
        setConnecting(false);
        if (!userDisconnected.current) failureCountRef.current += 1;
      });
      clientRef.current = client;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Connection failed');
      setConnecting(false);
      failureCountRef.current += 1;
    }
  }, [receiveState, forgetWrite, disconnectWrites]);

  const disconnect = useCallback(() => {
    userDisconnected.current = true;
    disconnectWrites();
    clientRef.current?.end(); clientRef.current = null; setConnected(false);
  }, [disconnectWrites]);

  const addToHistory = useCallback((topic: string, payload: string) => {
    setPublishHistory(prev => [{ topic, payload, timestamp: Date.now() }, ...prev].slice(0, 20));
  }, []);

  // Map a topic's home-slug (parts[1]) back to the CookieHome record by
  // comparing against each home's derived slug — same format the server uses.
  const homeForSlug = useCallback((slug: string): CookieHome | undefined => {
    return homes.find(home => homeSlug(home) === slug);
  }, [homes]);

  // In mock mode, "publishes" just mutate local state so the UI reacts the
  // same way it would when a retained message comes back over MQTT. We mirror
  // the relay's behavior of translating /set write-keys to state-keys
  // (e.g. lock_target → locked, target → position) so widgets visually flip.
  const mockPublish = useCallback((topic: string, payload: string) => {
    const base = topic.replace(/\/set$/, '');
    const simulateRelay = (incoming: Record<string, unknown>) => {
      const out: Record<string, unknown> = { ...incoming };
      if ('lock_target' in out) {
        out.locked = (out.lock_target === true || out.lock_target === 1 || out.lock_target === 'true') ? 1 : 0;
        delete out.lock_target;
      }
      if ('door_target' in out) out.door_state = out.door_target;
      if ('target' in out) {
        out.position = Number(out.target);
        delete out.target;
      }
      return out;
    };
    setMessages(prev => {
      const prevMsg = prev[base];
      let nextPayload = payload;
      try {
        const incoming = JSON.parse(payload);
        const echoed = simulateRelay(incoming);
        const existing = prevMsg ? JSON.parse(prevMsg.payload) : {};
        nextPayload = JSON.stringify({ ...existing, ...echoed });
      } catch { /* keep raw */ }
      return { ...prev, [base]: { payload: nextPayload, timestamp: Date.now(), updates: (prevMsg?.updates || 0) + 1 } };
    });
    try { receiveState(base, JSON.stringify(simulateRelay(JSON.parse(payload)))); } catch { /* invalid JSON is rejected before publishing */ }
    addToHistory(topic.endsWith('/set') ? topic : topic + '/set', payload);
  }, [addToHistory, receiveState]);

  const publishToSet = useCallback((topic: string, payload: string) => {
    const base = topic.replace(/\/set$/, '');
    if (!mockMode && (!clientRef.current || !connected)) {
      failWrite(base, undefined, 'Not connected. Reconnect to send a change.');
      return;
    }
    const requestId = beginWrite(base, payload);
    if (requestId === null) return;
    if (mockMode) { mockPublish(base, payload); return; }
    const failed = () => failWrite(base, requestId, 'Could not send the change. Showing last reported state.');
    try {
      clientRef.current.publish(base + '/set', payload, { retain: false }, (err?: Error) => {
        if (err) failed();
        // Success only means sent to the broker. receiveState confirms it.
      });
      addToHistory(base + '/set', payload);
    } catch { failed(); }
  }, [connected, addToHistory, mockMode, mockPublish, beginWrite, failWrite]);

  const publishProp = useCallback((topic: string, key: string, value: unknown) => {
    publishToSet(topic, JSON.stringify({ [key]: value }));
  }, [publishToSet]);

  // Auto-connect with exponential backoff. On each consecutive failure we wait
  // longer (500ms, 1s, 2s, … capped at 10s) so a broken token or broker doesn't
  // peg the auth endpoint or the broker.
  useEffect(() => {
    // authBlocked: the server has refused our credential and refreshing it
    // failed. Retrying that forever is what put "Retrying in 8s" under an error
    // no retry could ever clear.
    if (needsMqttSync || authBlocked || connected || connecting || userDisconnected.current) { setRetryDelay(0); return; }
    const delay = Math.min(500 * 2 ** failureCountRef.current, 10_000);
    setRetryDelay(delay);
    const t = setTimeout(() => {
      if (mqttLibRef.current && !connected && !connecting && !userDisconnected.current) connect();
    }, delay);
    return () => clearTimeout(t);
  }, [connect, connected, connecting, needsMqttSync, authBlocked]);

  useEffect(() => { return () => { clientRef.current?.end(); }; }, []);

  // Message rate calculator (every 2s)
  useEffect(() => {
    if (!connected) return;
    const interval = setInterval(() => {
      const now = Date.now();
      msgTimestamps.current = msgTimestamps.current.filter(t => now - t < 10000);
      setMsgRate(Math.round(msgTimestamps.current.length / 10 * 10) / 10);
    }, 2000);
    return () => clearInterval(interval);
  }, [connected]);

  // With every grouping off the pane is a plain MQTT topic list of the
  // accessories: every topic its own row, fully qualified, nothing nested.
  const flatList = !groupByHome && !groupByRoom && !groupByGroup;

  // The top-level rows for the current search and grouping — see filterTopics
  // for what a search does to a group and its members.
  const filteredTopics = useMemo(
    () => filterTopics(messages, filter, groupMembers, slugToTopic, { groupByGroup }),
    [messages, filter, groupMembers, slugToTopic, groupByGroup],
  );

  const topicTree = useMemo(
    () => buildTopicTree(filteredTopics, groupMembers, slugToTopic, messages, { groupByHome, groupByRoom, groupByGroup }),
    [filteredTopics, groupMembers, slugToTopic, messages, groupByHome, groupByRoom, groupByGroup],
  );

  const open = useMemo(
    () => (filter ? expandAll(topicTree, filterClosed) : { homes: openHomes, rooms: openRooms, groups: openGroups }),
    [filter, topicTree, filterClosed, openHomes, openRooms, openGroups],
  );
  const flip = (set: Set<string>, key: string) => { const n = new Set(set); if (n.has(key)) n.delete(key); else n.add(key); return n; };
  const filtering = !!filter;
  const onToggleHome = useCallback((slug: string) => {
    if (filtering) setFilterClosed(prev => flip(prev, `home:${slug}`));
    else setOpenHomes(prev => flip(prev, slug));
  }, [filtering]);
  const onToggleRoom = useCallback((key: string) => {
    if (filtering) setFilterClosed(prev => flip(prev, `room:${key}`));
    else setOpenRooms(prev => flip(prev, key));
  }, [filtering]);
  const onToggleGroup = useCallback((topic: string) => {
    if (filtering) setFilterClosed(prev => flip(prev, `group:${topic}`));
    else setOpenGroups(prev => flip(prev, topic));
  }, [filtering]);

  if (needsMqttSync) return null;

  const totalTopics = Object.keys(messages).length;
  // How many topics the search matches — counted over every topic, not over
  // the rows drawn: a group's members are nested out of the top-level list,
  // and reading that as "11 of 13" with no search typed was simply wrong.
  const matchingTopics = filter
    ? Object.keys(messages).filter(topic => topic.toLowerCase().includes(filter.toLowerCase())).length
    : totalTopics;
  const statusLabel = connected ? 'Connected'
    : connecting ? 'Connecting...'
    : !userDisconnected.current && retryDelay >= 1000 ? `Retrying in ${Math.round(retryDelay / 1000)}s`
    : 'Disconnected';

  // Every home the account has, as its header in the tree and its line in the
  // session details need it. Read per render: useHomeServingVersion() above
  // re-renders this page on any home's serving push.
  const treeHomes: TreeHome[] = homes.map(home => ({
    id: home.id,
    name: home.name,
    slug: homeSlug(home),
    mqttEnabled: !!home.mqttEnabled,
    relay: homeRelayStatus(home.name, getHomeServing(home.id), managed),
  }));
  const hasRows = filteredTopics.length > 0 || (groupByHome && !filter && treeHomes.length > 0);

  const republish = (entry: PublishEntry) => publishToSet(entry.topic.replace(/\/set$/, ''), entry.payload);

  // The inspector's content is the same in the desktop pane and the mobile
  // drawer — only the variant (stacked vs tabbed) differs. A topic wins over a
  // home; with neither, it is the session.
  const selectedMessage = selectedTopic ? messages[selectedTopic] : undefined;
  const selectedEp = selectedTopic ? getEffectivePayloadFor(selectedTopic, selectedMessage?.payload || '{}') : '';
  const renderInspector = (variant: 'pane' | 'sheet') => {
    if (selectedTopic) {
      return (
        <InspectorPanel
          topic={selectedTopic}
          message={selectedMessage}
          effectivePayload={selectedEp}
          pending={!!pending[selectedTopic]}
          publishError={publishErrors[selectedTopic]}
          info={deviceInfo[selectedTopic]}
          rowType={rowTypeForTopic(selectedTopic, groupMembers)}
          availability={availability[selectedTopic]}
          memberCount={groupMembers[selectedTopic]?.length}
          groupTopic={groupByGroup ? findGroupForTopic(selectedTopic, groupMembers, slugToTopic) : undefined}
          onSelectTopic={selectTopic}
          home={homeForSlug(selectedTopic.split('/')[1] || '')}
          managed={managed}
          tab={tab}
          onTabChange={changeTab}
          publishValue={publishValues[selectedTopic] ?? selectedEp}
          onPublishValueChange={(v) => setPublishValues(prev => ({ ...prev, [selectedTopic]: v }))}
          onPublishToSet={publishToSet}
          onPublishProp={publishProp}
          history={publishHistory.filter(entry => entry.topic === `${selectedTopic}/set`)}
          historyTotal={publishHistory.length}
          onShowSession={showSession}
          onClose={clearSelection}
          variant={variant}
        />
      );
    }
    if (selectedHome) {
      return (
        <HomePanel
          home={selectedHome}
          managed={managed}
          slug={selectedHomeSlug}
          topicCount={topicCountByHome[selectedHomeSlug ?? ''] ?? 0}
          roomCount={roomsByHome[selectedHomeSlug ?? '']?.length ?? 0}
          onClose={clearSelection}
        />
      );
    }
    return (
      <SessionPanel
        connected={connected}
        connecting={connecting}
        statusLabel={statusLabel}
        onConnect={connect}
        onDisconnect={disconnect}
        onOpenConnectionDetails={() => setConnectDialogOpen(true)}
        clientId={connStats.clientId}
        connectedAt={connStats.connectedAt}
        totalMessages={connStats.totalMessages}
        msgRate={msgRate}
        topicCount={totalTopics}
        homes={treeHomes}
        onSelectHome={selectHome}
        history={publishHistory}
        onRepublish={republish}
        hint={variant === 'pane'}
        onClose={variant === 'sheet' ? clearSelection : undefined}
      />
    );
  };
  const drawerOpen = !isLgUp && (!!selectedTopic || !!selectedHome || sessionOpen);

  const groupToggle = (label: string, on: boolean, toggle: () => void) => (
    <button
      type="button"
      aria-pressed={on}
      onClick={toggle}
      className={cn('h-6 rounded-[5px] px-2.5 text-[12px] transition-colors', on ? 'bg-muted font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground')}
    >
      {label}
    </button>
  );

  return (
    // Padded by the status-bar and side insets so nothing is drawn under the
    // clock or a notch inside the apps; all 0 in a browser.
    <div className="safe-area-top safe-area-x flex h-[100dvh] flex-col overflow-hidden bg-background text-foreground">
      <style>{`
        @keyframes mqttFresh {
          0%, 80% { color: rgb(22 163 74); }
          100% { color: inherit; }
        }
        .animate-mqtt-fresh { animation: mqttFresh 8s ease-out forwards; }
      `}</style>

      {/* Top bar: what this is, the filter, and the connection */}
      <header data-testid="mqtt-header" className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b bg-muted/20 px-3 py-2 sm:px-4">
        <div className="flex shrink-0 items-center gap-2.5">
          <img src="/icon-192.png" alt="Homecast" className="h-6 w-6 rounded" />
          <h1 className="whitespace-nowrap text-[15px] font-semibold">MQTT Browser</h1>
        </div>
        <label className="relative order-last block basis-full sm:order-none sm:max-w-[520px] sm:flex-1 sm:basis-auto">
          <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={filterRef}
            type="search"
            aria-label="Filter topics"
            placeholder="Filter topics"
            value={filter}
            onChange={(e) => { setFilter(e.target.value); setFilterClosed(new Set()); debouncedUpdateFilter(e.target.value); }}
            className="h-[30px] w-full rounded-md border bg-background pl-8 pr-8 font-mono text-[12px] outline-none focus:border-primary"
          />
          <kbd aria-hidden="true" className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded border px-1.5 font-mono text-[10px] leading-4 text-muted-foreground sm:block">/</kbd>
        </label>
        <div className="ml-auto flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="flex h-[30px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-[12px] hover:bg-muted">
                <span aria-hidden="true" className={cn('h-1.5 w-1.5 shrink-0 rounded-full', connected ? 'bg-green-500' : 'bg-muted-foreground/50', connecting && 'animate-pulse')} />
                {statusLabel}
                <ChevronDown aria-hidden="true" className="h-3 w-3 text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={showSession}>Session details</DropdownMenuItem>
              {connected
                ? <DropdownMenuItem onSelect={disconnect}>Disconnect</DropdownMenuItem>
                : <DropdownMenuItem disabled={connecting} onSelect={() => { void connect(); }}>Connect</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
          {!connected && !connecting && (
            <button type="button" onClick={connect} className="h-[30px] shrink-0 rounded-md bg-primary px-2.5 text-[12px] font-medium text-primary-foreground hover:bg-primary/90">
              Connect
            </button>
          )}
          <button
            type="button"
            onClick={() => setConnectDialogOpen(true)}
            aria-label="Connection details"
            className="flex h-[30px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-[12px] hover:bg-muted"
          >
            <Key aria-hidden="true" className="h-3 w-3" /><span className="hidden md:inline">Connection details</span>
          </button>
          {user && <span className="hidden truncate text-[12px] text-muted-foreground xl:inline">{user.email}</span>}
        </div>
      </header>

      {error && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-400 sm:px-4">
          <span>{error}</span>
          {/* An auth error is the one the user can act on, and mqtt.* serves
              no login form of its own — so this is the way out of it. */}
          {authBlocked && (
            <a
              href={mqttSyncUrl()}
              onClick={clearSyncAttempt}
              className="shrink-0 rounded bg-primary px-2.5 py-1 text-[11px] text-primary-foreground no-underline hover:bg-primary/90"
            >
              Sign in
            </a>
          )}
        </div>
      )}

      {/* Topics on the left; on a wide screen, the inspector beside them. The
          pane is always there — with nothing selected it is the session. */}
      <div className={cn('grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)]', isLgUp ? 'grid-cols-[minmax(0,1fr)_420px]' : 'grid-cols-[minmax(0,1fr)]')}>
        <main className="flex min-h-0 min-w-0 flex-col">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b px-3 py-2 sm:px-4">
            <div className="flex items-baseline gap-2">
              <h2 className="text-[14px] font-semibold">Topics</h2>
              <span className="font-mono text-[12px] tabular-nums text-muted-foreground">
                {filter ? `${matchingTopics} of ${totalTopics}` : totalTopics} under {MQTT_SUBSCRIPTION}
              </span>
            </div>
            <div role="group" aria-label="Group by" className="flex items-center gap-2">
              <span className="text-[12px] text-muted-foreground">Group by</span>
              <div className="flex gap-0.5 rounded-[7px] border p-0.5">
                {groupToggle('Home', groupByHome, () => { const next = !groupByHome; setGroupByHome(next); setOpenHomes(new Set()); updateUrlParams({ groupByHome: next ? '1' : '0' }); })}
                {groupToggle('Room', groupByRoom, () => { const next = !groupByRoom; setGroupByRoom(next); setOpenRooms(new Set()); updateUrlParams({ groupByRoom: next ? '1' : '0' }); })}
                {groupToggle('Group', groupByGroup, () => { const next = !groupByGroup; setGroupByGroup(next); setOpenGroups(new Set()); if (!next && selectedTopic && groupMembers[selectedTopic]) clearSelection(); updateUrlParams({ groupByGroup: next ? '1' : '0' }); })}
              </div>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {hasRows && (
              <TreePane
                tree={topicTree}
                flatTopics={flatList ? filteredTopics : undefined}
                groupByHome={groupByHome}
                groupByRoom={groupByRoom}
                homes={treeHomes}
                filtering={!!filter}
                selectedHomeId={selectedTopic ? null : selectedHome?.id ?? null}
                onSelectHome={selectHome}
                openHomes={open.homes}
                openRooms={open.rooms}
                openGroups={open.groups}
                onToggleHome={onToggleHome}
                onToggleRoom={onToggleRoom}
                onToggleGroup={onToggleGroup}
                selectedTopic={selectedTopic}
                onSelect={selectTopic}
                availability={availability}
                deviceInfo={deviceInfo}
                groupMembers={groupMembers}
                getEffectivePayload={getEffectivePayloadFor}
              />
            )}
            {filteredTopics.length === 0 && (
              <p className="px-4 py-12 text-center text-sm text-muted-foreground">
                {filter && totalTopics > 0
                  ? `No topic matches “${filter}”`
                  : connected
                    ? 'Waiting for messages...'
                    : authBlocked
                      ? 'Sign in to see accessory state from your homes'
                      : 'Connect to see accessory state from your homes'}
              </p>
            )}
          </div>
        </main>
        {isLgUp && (
          <aside aria-label="Inspector" className="min-h-0 overflow-y-auto border-l bg-muted/20">
            {renderInspector('pane')}
          </aside>
        )}
      </div>

      <StatusBar
        connected={connected}
        connecting={connecting}
        statusLabel={statusLabel}
        clientId={connStats.clientId}
        connectedAt={connStats.connectedAt}
        totalMessages={connStats.totalMessages}
        msgRate={msgRate}
        topicCount={totalTopics}
        publishedCount={publishHistory.length}
        onShowSession={showSession}
      />

      {/* Below the lg breakpoint there is no pane: the inspector is a bottom drawer */}
      <Drawer open={drawerOpen} onOpenChange={(o) => { if (!o) clearSelection(); }}>
        <DrawerContent className="max-h-[85vh]" aria-describedby={undefined}>
          <DrawerTitle className="sr-only">{selectedTopic ? 'Topic inspector' : selectedHome ? 'Home details' : 'Session details'}</DrawerTitle>
          <div className="overflow-y-auto pb-6">
            {drawerOpen && renderInspector('sheet')}
          </div>
        </DrawerContent>
      </Drawer>

      <ConnectDialog
        open={connectDialogOpen}
        onOpenChange={setConnectDialogOpen}
        homes={homes}
      />
    </div>
  );
}
