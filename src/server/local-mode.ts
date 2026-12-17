// When this device should answer from its own HomeKit instead of the relay.
//
// Every Homecast client is normally a viewer: control flows client → cloud →
// relay Mac → HomeKit. If the relay drops, that whole chain stops — even on an
// iPhone sitting on the same network, signed into the same Apple ID, with full
// Home access to the very accessories it has just stopped being able to reach.
// Local Mode is the answer to that, and to its mirror image: someone trying the
// app who has no relay set up yet.
//
// Pure by design, like relay-routing.ts: no `window`, no timers, no imports
// from anything stateful. All the clock-watching is expressed as inputs and a
// carried-forward memo, so every rule here is testable without faking a browser.
//
// Whether a home's relay is serving it is not decided here. It is the server's
// fact — `HomeServing`, one per home, from `server/home-serving.ts` — and this
// policy reads it. The three private derivations that used to live here (a
// cached `relayState`, a `NO_DEVICE` refusal, and a rule for which of the two
// was fresher) were three answers to a question the server now answers once,
// and their disagreements were homecast-cloud#99.

import type { HomeServing } from './home-serving';

/** What the user asked for in Settings. `auto` is the default. */
export type LocalModeOverride = 'auto' | 'on' | 'off';

/** Why Local Mode is on, for the badge to explain itself. */
export type LocalModeReason =
  | 'manual'          // switched on in Settings
  | 'no-relay-ever'   // no relay has ever been set up — the "just trying it" case
  | 'relay-offline'   // the relay for this home is not answering
  | 'socket-down';    // the cloud itself is unreachable

export interface LocalModeHome {
  id: string;
  isCloudManaged?: boolean;
}

export interface LocalModeInputs {
  /** Native HomeKit present, permission granted, and at least one home. */
  bridgeReady: boolean;
  /**
   * The server says this device is serving at least one home — it IS a relay
   * right now. Never serve locally if so: the relay already answers for every
   * client, and a second, private path would fight `startRelayDuties` for the
   * same write-publisher slot. Read from the server's fact (`by === me`), not
   * from the per-account `isActiveRelay` boolean, which is true of a cloud-plan
   * Mac standing by for a home it is not serving.
   */
  servesAnyHome: boolean;
  /** This device *could* be promoted to relay — affects how long we wait. */
  relayCapable: boolean;
  override: LocalModeOverride;
  socketState: 'connected' | 'connecting' | 'reconnecting' | 'disconnected';
  homes: ReadonlyArray<LocalModeHome>;
  /**
   * The server's fact for a home, as last heard — `getHomeServing`, NOT the
   * composed `effectiveServing`: the composition includes this device's own
   * Local Mode, and a policy that read its own output would never disengage.
   * `null` when nothing has been heard, which is not evidence of anything.
   */
  serving: (homeId: string) => HomeServing | null;
  /** Whether the account has any relay at all. False = never set one up. */
  anyRelayKnown: boolean;
  /**
   * Whether we have actually *looked* at the account's homes yet.
   *
   * Empty-and-unread is not the same as empty-and-confirmed, and conflating
   * them is what made a fresh cloud login announce "no relay has ever been set
   * up" — instantly, since that case deliberately skips the engage delay — when
   * the truth was only that the homes had not arrived yet.
   */
  homesLoaded: boolean;
  now: number;
}

/** Carried between ticks so the timers survive without living in this module. */
export interface LocalModeMemo {
  active: boolean;
  /** When the current engage-or-disengage candidacy started. */
  pendingSince: number | null;
  /** Why it engaged. Disengage treats one of the reasons differently. */
  reason?: LocalModeReason | null;
}

export interface LocalModeDecision {
  active: boolean;
  reason: LocalModeReason | null;
  memo: LocalModeMemo;
}

export const EMPTY_MEMO: LocalModeMemo = { active: false, pendingSince: null };

/** How much of this device's HomeKit lines up with the account's own layout. */
export type IdentityState = 'mapped' | 'partial' | 'unmapped';

/** What the last topology report matched, whenever it happened. */
export interface IdentityCounts {
  matched: number;
  reported: number;
}

/**
 * Summarise the identity map for the badge and the Settings screen.
 *
 * Deliberately takes the *cached* counts rather than a sync result. The two
 * used to be conflated, and the difference is the whole bug: a sync only
 * succeeds while the cloud is reachable, which is exactly what Local Mode is
 * for the absence of — so a device with a perfectly good map restored from
 * storage reported "not matched yet" for as long as it was needed.
 *
 * `matched: 0` with a non-zero `reported` stays 'unmapped', but keeps its
 * counts: it is a genuinely different situation (this device is looking at
 * another Apple Home) and the copy is allowed to say so.
 */
export function identityFrom(c: IdentityCounts | null): IdentityCounts & { identityState: IdentityState } {
  if (!c || c.matched === 0) {
    return { identityState: 'unmapped', matched: c?.matched ?? 0, reported: c?.reported ?? 0 };
  }
  return {
    identityState: c.matched < c.reported ? 'partial' : 'mapped',
    matched: c.matched,
    reported: c.reported,
  };
}

/**
 * Engage well inside Dashboard's 12s initial grace and far inside its 120s
 * confirmed grace, so Local Mode takes over *before* either offline screen
 * would appear. The user should never see "your relay is offline" on a device
 * that is about to serve them perfectly well.
 */
export const ENGAGE_AFTER_MS = 8_000;

/**
 * A relay-capable Mac waits much longer. The server may promote it to active
 * relay, and being the relay serves *everyone* — Local Mode serves only this
 * one machine. Give the better outcome time to happen first.
 */
export const ENGAGE_AFTER_MS_RELAY_CAPABLE = 30_000;

/**
 * Disengage is deliberately slower than engage. That asymmetry is the whole
 * point: it is what makes this hysteresis rather than a threshold, and it is
 * why a relay flapping every few seconds cannot make the badge blink.
 */
export const DISENGAGE_AFTER_MS = 20_000;

/**
 * Is there a home this device should be serving itself?
 *
 * A home whose fact is anything but `served` — `offline`, `reconnecting`, or
 * `waiting` — is one the cloud will refuse every request for. The server's
 * invariant is `served ⟺ routable`, so this is exactly the set of homes that
 * do not work, with no grace of our own layered on top: `reconnecting` is the
 * server saying "expected back", and that is what the engage delay below is
 * for. `waiting` is the five-minute takeover grace, during which nothing
 * serves the home — the case homecast-cloud#99 was filed from — and a phone
 * with its own Home access serves it in the meantime (decision 3 of the
 * design). A home nothing has been heard about is left alone: no fact is not
 * a fault.
 *
 * Cloud-managed homes get no special treatment any more. They used to be
 * excluded "unless their own relay is reported down", and that is now simply
 * what the fact says.
 */
function anyHomeNeedsLocal(
  homes: ReadonlyArray<LocalModeHome>,
  serving: (homeId: string) => HomeServing | null,
): boolean {
  if (homes.length === 0) return true;
  return homes.some((h) => {
    const s = serving(h.id);
    return s !== null && s.state !== 'served';
  });
}

/**
 * Decide whether Local Mode should be active right now.
 *
 * The ordering of the guards matters and is asserted in the tests: the
 * relay-Mac exclusion has to come before any timer, because everything the
 * controller does on engage (registering a write publisher, starting
 * observation) would fight the relay's own duties for the same globals.
 */
export function decideLocalMode(i: LocalModeInputs, prev: LocalModeMemo): LocalModeDecision {
  const off = (): LocalModeDecision => ({ active: false, reason: null, memo: EMPTY_MEMO });

  // 1. An explicit "off" wins over everything.
  if (i.override === 'off') return off();

  // 2. Nothing to serve from.
  if (!i.bridgeReady) return off();

  // 2b. We have not looked yet. Knowing nothing is not evidence of anything —
  //     and the "no relay ever" branch below engages with no delay at all, so
  //     without this a first login flips into Local Mode before the homes have
  //     had a chance to arrive. A dead socket is exempt: that is evidence.
  if (!i.homesLoaded && i.socketState !== 'disconnected') return off();

  // 3. The relay never serves itself locally. This device already answers for
  //    every client; a second, private path would only duplicate its writes.
  if (i.servesAnyHome) return off();

  // 4. An explicit "on" skips the waiting.
  if (i.override === 'on') {
    return { active: true, reason: 'manual', memo: { active: true, pendingSince: null, reason: 'manual' } };
  }

  // `reconnecting` counts, and leaving it out was a real hole.
  //
  // An ordinary network drop does NOT produce `disconnected`. `handleClose`
  // reserves that for terminal cases — a replaced session, an expired one, a
  // failed token refresh — and everything else, including every WiFi blip and
  // every mobile-data gap, goes to `reconnecting` and schedules a retry with
  // backoff of up to 30s.
  //
  // So testing only `disconnected` meant Local Mode fell back on
  // `anyHomeNeedsLocal`, which reads the *cached* homes list — where every
  // home still carries the `relayState: 'connected'` the server last told us.
  // The one situation Local Mode exists for, "this device cannot reach the
  // cloud", was gated on a field only the cloud can update. It engaged on a
  // logged-out session and a first run with no relay, and not on the outage.
  //
  // Safe against the affinity redirect, which puts the socket in
  // `reconnecting` for ~280ms on every launch: `wants` going false again
  // returns `off()`, which clears `pendingSince`, so the 8s/30s engage delay
  // below is the debounce. Nothing engages on a blip.
  const cloudDown = i.socketState === 'disconnected' || i.socketState === 'reconnecting';
  // Both facts, side by side: the link (this device's) and the home (the
  // server's). Either one failing is a home this device should serve.
  const wants = !i.anyRelayKnown || cloudDown || anyHomeNeedsLocal(i.homes, i.serving);

  const reason: LocalModeReason | null = !wants
    ? null
    : !i.anyRelayKnown ? 'no-relay-ever'
    : cloudDown ? 'socket-down'
    : 'relay-offline';

  // Nothing to set up yet means nothing to wait for — the trial case should
  // feel instant, not like an eight-second stall on first launch.
  const engageDelay = !i.anyRelayKnown
    ? 0
    : i.relayCapable ? ENGAGE_AFTER_MS_RELAY_CAPABLE : ENGAGE_AFTER_MS;

  if (prev.active) {
    if (wants) return { active: true, reason, memo: { active: true, pendingSince: null, reason } };
    // The slow disengage is anti-flap: it stops a relay dropping in and out
    // from making the badge blink. But a relay *appearing* where we thought
    // there was none is not a flap, it is the answer arriving — so stand down
    // at once rather than sitting in a state we now know to be wrong.
    if (prev.reason === 'no-relay-ever') return off();
    const since = prev.pendingSince ?? i.now;
    if (i.now - since >= DISENGAGE_AFTER_MS) return off();
    return { active: true, reason: null, memo: { active: true, pendingSince: since, reason: prev.reason } };
  }

  if (!wants) return off();
  const since = prev.pendingSince ?? i.now;
  if (i.now - since >= engageDelay) {
    return { active: true, reason, memo: { active: true, pendingSince: null, reason } };
  }
  return { active: false, reason: null, memo: { active: false, pendingSince: since } };
}

/**
 * Actions this device must never answer itself, whatever else is true.
 *
 * Deliberately NOT relay-routing.ts's SERVER_ONLY_ACTIONS. That set also
 * excludes `homes.list`, because the cloud deduplicates cloud-managed homes
 * across relays and a relay's local answer would omit them. That reasoning
 * holds while the cloud is reachable — and while it is, Local Mode keeps
 * sending homes.list to the cloud. It stops holding when the cloud is *not*
 * reachable, because then the alternative to a slightly incomplete list is no
 * list at all, and no list means no app.
 */
const NEVER_LOCAL = new Set([
  'subscribe',
  'unsubscribe',
  'subscriptions.list',
  'relay.probe',
  'app.reload',
  'camera.snapshot',
  'camera.capabilities',
  'camera.requestScreenRecording',
  'camera.live.start',
  'camera.live.keepalive',
  'camera.live.stop',
  // Hosting a home's Apple Home bridge is the relay's. A phone serving its own
  // HomeKit must never be a second copy of it.
  'appleHome.serveAll',
  'appleHome.serve',
  'appleHome.stop',
]);

/** Answered locally only when the cloud cannot answer at all. See above. */
const CLOUD_PREFERRED = new Set(['homes.list']);

export interface LocalServeState {
  active: boolean;
  cloudReachable: boolean;
  /** Homes this device's own HomeKit is currently reporting, uppercased. */
  liveHomeIds: ReadonlySet<string>;
  /** Stable hc_id → live UUID, from this device's own identity report. */
  hcToLive: ReadonlyMap<string, string>;
}

/**
 * Which live HomeKit id, if any, this device should use for a request.
 *
 * Same shape and same guarantee as relay-routing's `resolveLocalHomeId`: a
 * translation is only ever used when HomeKit is reporting that id *now*, so a
 * stale mapping resolves to null and the request goes to the cloud rather than
 * being answered wrongly. The cache is either right or absent; there is no
 * state in which it is confidently wrong.
 */
export function resolveLocalId(
  homeId: string,
  s: Pick<LocalServeState, 'liveHomeIds' | 'hcToLive'>,
): string | null {
  const key = homeId.toUpperCase();
  if (s.liveHomeIds.has(key)) return key;
  const live = s.hcToLive.get(key);
  return live && s.liveHomeIds.has(live) ? live : null;
}

/** Can Local Mode answer this request from this device's HomeKit? */
export function localModeCanServe(
  action: string,
  homeId: string | undefined,
  s: LocalServeState,
): boolean {
  if (!s.active) return false;
  if (NEVER_LOCAL.has(action)) return false;
  if (CLOUD_PREFERRED.has(action)) return !s.cloudReachable;
  // Not scoped to a home — nothing to resolve.
  if (!homeId) return true;
  return resolveLocalId(homeId, s) !== null;
}
