/**
 * The one status bubble: does your home work, and if not, why.
 *
 * This replaces three separate pills that were all answering versions of the
 * same question, each with its own dot and its own popover —
 * `ConnectionBadge` (your link to the cloud), `RelayStatusBadge` (this Mac's
 * relay duty) and `LocalModeBadge` (this device serving Apple Home itself).
 *
 * They did not merely repeat each other, they disagreed. On a socket drop you
 * got a red "Offline" in the header's left cluster and a green "Local Mode" in
 * the right one, separated by the Guest pill, while the home was working
 * perfectly through the second of them. Which of the three facts is worth
 * saying is now decided in one place, `lib/status-badge.ts`.
 *
 * ── The popover is one answer, not four sections ───────────────────────────
 *
 * After the merge the popover still stacked four sections — the chain, a
 * Reliability preview, a Local Mode section and Relay Status — each an honest
 * rendering of its own source, and together three different tellings of who
 * was serving the home, with "Offline" printed over a home that worked
 * (parob/homecast-cloud#109 and the screenshots under it). It is now the
 * answer card from `lib/answer-card.ts` — verdict, because, the chain only when
 * a hop is not green, at most one action — and two rows linking to the pages
 * that hold the detail. Everything that left is still one tap away, on a page
 * that already showed it.
 *
 * ── Nothing to say, nothing drawn ────────────────────────────────────────
 *
 * When the home works the normal way there is no badge at all: no dot, no
 * circle, nothing beside the name. It used to stay as a muted dot in every
 * state, on the argument that an indicator which appears only when something
 * is wrong cannot be told apart from one that is broken. Rob chose otherwise on
 * 2026-12-03: the dot was the loudest thing beside the home's name and it said
 * that nothing was wrong. A badge appears only with words — "Offline",
 * "Standing in", "Relay reconnecting" — so its arrival is the news.
 *
 * The card is still one tap away while all is well, from **⋯ → Connection**
 * (`ConnectionDialog`, below), which is on every home and room page rather
 * than only beside the home's heading where the dot lived. The iOS native bar
 * follows: it is told `statusColor: null` and draws no dot.
 *
 * A badge that goes quiet while its card is open stays until the card is
 * closed, so "Reconnected" turning into "nothing to say" never pulls the card
 * out from under someone reading it.
 */

import { useStatusLog } from '@/hooks/useStatusLog';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { publishHeaderState, statusDotHex } from '@/native/native-header';
import { useNativeHeaderActive } from '@/hooks/useNativeHeader';
import { serverConnection } from '@/server/connection';
import type { ConnectionQuality } from '@/server/connection-quality';
import { SLOW_IN_FLIGHT_MS, SLOW_RTT_MS } from '@/server/connection-quality';
import { isCommunity } from '@/lib/config';
import { thisDeviceNoun } from '@/lib/platform';
import { isRelayCapable, isRelayEnabled } from '@/native/homekit-bridge';
import { useWebSocket } from '@/contexts/WebSocketContext';
import { useLocalMode } from '@/hooks/useLocalMode';
import { statusPresentation } from '@/lib/status-badge';
import { buildAnswerCard } from '@/lib/answer-card';
import { statusDotButtonClass, statusDotClass } from '@/lib/status-dot';
import { linkFine } from '@/lib/connection-chain';
import {
  composeServing,
  effectiveServing,
  getHomeServing,
  getThisDevice,
  subscribeHomeServing,
} from '@/server/home-serving';
import { warnsUser, RECONNECTED_VISIBLE_MS, rttForDisplay } from '@/lib/connection-presentation';
import { AnswerCardView, RelayRow, ReliabilityRow } from './status/AnswerCard';

interface StatusBadgeProps {
  /**
   * Whether this badge's dot should be drawn in light ink. It is the page's own
   * ink — the same `isDarkBackground` the home title follows — so that the row
   * reads as one thing; see `lib/header-chrome.ts`, which is also what draws
   * the burger, search and ⋮ beside it.
   */
  inkIsLight?: boolean;
  /**
   * Whether that ink loses on contrast against the strip behind it, in which
   * case the halo works harder. Decided by the header, which is what holds the
   * band measurement.
   */
  haloStrong?: boolean;
  /** Beside the heading text rather than in the header's control cluster. */
  variant?: 'control' | 'inline';
  /**
   * This account has a home on the cloud relay. The fallback for "whose relay
   * is it?" when the server's own fact is missing — see lib/cloud-relay-homes.
   */
  hasCloudRelayHome?: boolean;
  /**
   * The home the card's verdict and the chain's last node are named for.
   * Absent falls back to "Your home" / "Home" — see `homeSubject` and rule 3
   * in `lib/connection-chain.ts`. Passed in rather than resolved here because
   * which home this is describing is a fact about what the user is looking
   * at, and the Dashboard is what knows that.
   */
  homeName?: string | null;
  /**
   * The home the dashboard is showing, whose reliability the popover's row
   * summarises. Absent (nothing selected, or Community mode, which has no
   * uptime record) and the row is not rendered.
   */
  homeId?: string | null;
  /** Opens Settings → that home → Reliability. */
  onOpenReliability?: () => void;
  /** Opens Settings → Relay. Absent hides the row's chevron. */
  onOpenRelaySettings?: () => void;
}

/** Seconds, for a duration someone is watching tick upward. */
function secs(ms: number): string {
  return ms >= 1000 ? `${Math.round(ms / 1000)}s` : `${Math.round(ms)}ms`;
}

/**
 * What the socket is waiting on, ranked exactly as `classifyQuality` reads it.
 *
 * Shown only while the link is the thing being complained about. The round
 * trip itself is not repeated here — it is on the chain's first hop, or in the
 * card's `via` line, and never in both places at once.
 */
function linkEvidence(): string | null {
  const inFlight = serverConnection.getOldestInFlightMs();
  if (inFlight !== null && inFlight >= SLOW_IN_FLIGHT_MS) return `A request has been waiting ${secs(inFlight)}.`;
  const pendingPing = serverConnection.getPendingPingMs();
  if (pendingPing !== null && pendingPing >= SLOW_RTT_MS) return 'No reply to the last connection check.';
  return null;
}

interface ConnectionStatusInputs {
  homeId?: string | null;
  homeName?: string | null;
  hasCloudRelayHome?: boolean;
  /** Re-render once a second, for the card's live figures. Only while it is on screen. */
  live: boolean;
}

/**
 * Everything the badge and the Connection dialog say about the home: the dot's
 * presentation, the card, and which of the two rows to offer. One hook so the
 * two can never describe the same moment differently.
 */
function useConnectionStatus({ homeId, homeName, hasCloudRelayHome = false, live }: ConnectionStatusInputs) {
  const { quality } = useWebSocket();
  const localMode = useLocalMode(homeId);

  // Everything about the *home* — whether a relay may serve it, which one,
  // whether that is this device — is one fact, read from one store. It used
  // to be four separate readings here (relay duty from the socket, cloud
  // standby from the roles map, a refusal from relay-reachability, Local Mode
  // from its controller), and the pairs that disagreed were homecast-cloud#99.
  // The store notifies on change; the fact itself is read at render time so
  // the Local Mode composition is never a frame stale.
  const [, bumpServing] = useState(0);
  useEffect(() => subscribeHomeServing(() => bumpServing(n => n + 1)), []);
  const thisDevice = getThisDevice();
  // With several homes and none selected there is no home to ask about, and
  // the only fact left is this device's own — which is still worth the label.
  const serving = homeId
    ? effectiveServing(homeId)
    : composeServing(null, { active: localMode.active }, thisDevice);
  const relayServing = homeId ? getHomeServing(homeId) : null;
  const unmapped = localMode.identityState === 'unmapped';

  // Re-render the card's live figures while it is open, and only then.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setTick(n => n + 1), 1000);
    return () => clearInterval(t);
  }, [live]);

  // The recovery confirmation, which used to be the "Reconnected" toast.
  //
  // It lives here rather than in the classifier because it is not a state of
  // the connection — it is a statement about one the connection just left, and
  // the classifier is deliberately memoryless. Same rule the toast used: only
  // confirm a recovery if we actually showed the user a warning to recover
  // from, so a blip nobody saw does not announce itself.
  const [reconnected, setReconnected] = useState(false);
  const prevQuality = useRef<ConnectionQuality>(quality);
  useEffect(() => {
    const was = prevQuality.current;
    prevQuality.current = quality;
    if (quality === 'good' && warnsUser(was)) {
      setReconnected(true);
      const t = setTimeout(() => setReconnected(false), RECONNECTED_VISIBLE_MS);
      return () => clearTimeout(t);
    }
    if (quality !== 'good') setReconnected(false);
  }, [quality]);

  const showRelay = isRelayEnabled();

  // Community mode on the relay Mac has no *socket* to describe: Apple Home is
  // served from this very process and none is ever opened, so `quality` sits on
  // `unknown` for ever. Pinning it to `good` is what keeps a dot from
  // permanently saying "checking" about a hop that does not exist.
  //
  // It does have a connection to describe, though, and the card describes it —
  // This Mac -> Local server -> Home, with no cloud node at all, and "Nothing is
  // going through the cloud."
  //
  // With the relay switched off, this machine is not serving the home and the
  // card would be claiming something false, so the bubble still goes.
  const communityRelayMac = isCommunity && isRelayCapable();
  const effectiveQuality: ConnectionQuality = communityRelayMac ? 'good' : quality;

  const managed = hasCloudRelayHome;
  const p = statusPresentation({
    homeSelected: !!homeId,
    quality: effectiveQuality,
    reconnected,
    serving,
    relayServing,
    thisDevice,
    unmapped,
    localReason: localMode.reason,
    relayEnabled: showRelay,
    managed,
    community: communityRelayMac,
  });

  // Keyed on the account's enrolments, never on a home's `isCloudManaged` — that flag
  // rides the WebSocket `homes.list` payload and the locally-answered one does
  // not carry it, so it goes missing during Local Mode and cloud outages,
  // which is exactly when this panel is being read. See lib/connection-chain.ts.
  //
  // The round trip is drawn only when the classifier would stand behind it: a
  // missed pong is recorded as a lower bound, and painting that green on the
  // first hop was parob/homecast-web#98.
  const card = buildAnswerCard({
    quality: effectiveQuality,
    reconnected,
    serving,
    relayServing,
    thisDevice,
    unmapped,
    localReason: localMode.reason,
    managed,
    community: communityRelayMac,
    rtt: rttForDisplay(
      serverConnection.getLastRttMs(),
      serverConnection.getPendingPingMs(),
      serverConnection.getOldestInFlightMs(),
      { slowRttMs: SLOW_RTT_MS, slowInFlightMs: SLOW_IN_FLIGHT_MS },
    ),
    homeName: homeName ?? null,
    deviceNoun: thisDeviceNoun(),
  });

  // The rows need the server: neither is worth a stale figure under a card
  // that has just said this device cannot reach Homecast.
  const linkUp = linkFine(effectiveQuality);
  return {
    p,
    card,
    linkUp,
    effectiveQuality,
    serving,
    relayServing,
    localReason: localMode.reason,
    /** A Community relay Mac with its relay off is not serving anything: say nothing at all. */
    hidden: communityRelayMac && !showRelay,
    showReliabilityRow: !!homeId && !isCommunity && linkUp,
    showRelayRow: showRelay && !communityRelayMac && linkUp,
  };
}

type ConnectionStatus = ReturnType<typeof useConnectionStatus>;

/** The card and its two rows: what the badge's popover and the Connection dialog both show. */
function ConnectionCardBody({
  status, homeId, onDone, onOpenReliability, onOpenRelaySettings,
}: {
  status: ConnectionStatus;
  homeId?: string | null;
  /** Close whatever the card is in, before a row or the reconnect button moves on. */
  onDone: () => void;
  onOpenReliability?: () => void;
  onOpenRelaySettings?: () => void;
}) {
  const { card, linkUp, showReliabilityRow, showRelayRow } = status;
  return (
    <div className="space-y-3">
      <AnswerCardView
        card={card}
        evidence={linkUp ? null : linkEvidence()}
        onReconnect={() => { serverConnection.reconnect(); onDone(); }}
      />

      {(showReliabilityRow || showRelayRow) && (
        <div className="divide-y border-t pt-1">
          {showReliabilityRow && (
            <ReliabilityRow
              homeId={homeId!}
              onOpen={onOpenReliability
                ? () => { onDone(); onOpenReliability(); }
                : undefined}
            />
          )}
          {showRelayRow && (
            <RelayRow
              onOpen={onOpenRelaySettings
                ? () => { onDone(); onOpenRelaySettings(); }
                : undefined}
            />
          )}
        </div>
      )}
    </div>
  );
}

export function StatusBadge({
  inkIsLight,
  hasCloudRelayHome = false,
  homeName,
  homeId,
  onOpenReliability,
  onOpenRelaySettings,
}: StatusBadgeProps) {
  const [open, setOpen] = useState(false);
  const openTimeRef = useRef(0);
  const status = useConnectionStatus({ homeId, homeName, hasCloudRelayHome, live: open });
  const { p } = status;

  // Nothing to say: no label means the home works the normal way, or nothing
  // has been heard yet. Either way there is no claim to draw.
  const quiet = p.label === null;

  // The iOS native header draws its own dot and cannot read a Tailwind class,
  // so publish the colour down. A partial merge, so this never disturbs the
  // title `AppHeader` publishes; a no-op on every other platform and on any
  // build without the preview.
  //
  // Above the early returns below, because hooks must not sit under one — and
  // those returns are exactly the cases that have to reach the bar as `null`,
  // since a hidden web badge must not leave a dot drawn natively.
  const nativeDotHidden = status.hidden || quiet;
  // Under the iOS native bar this button is hidden with the rest of the web
  // header row, but it is still what the native dot "clicks" and what the
  // popover anchors to. Park it, invisibly, on the native bar's large-title
  // line, so the popover opens under the title where the native dot is.
  const nativeHeaderActive = useNativeHeaderActive();
  // The line under the native large title says something only when there is
  // something to say — the Home app shows "Updating…" or "No Response" there
  // and nothing at all when the home is simply reachable.
  const nativeSubtitle = nativeDotHidden || statusDotHex(p.dotClass) === '#10b981' ? '' : p.label;
  useEffect(() => {
    publishHeaderState({
      statusColor: nativeDotHidden ? null : statusDotHex(p.dotClass),
      subtitle: nativeSubtitle,
    });
  }, [nativeDotHidden, p.dotClass, nativeSubtitle]);

  useStatusLog('home_badge', { homeId: homeId ?? null, quality: status.effectiveQuality,
    serving: status.serving, relayServing: status.relayServing, localReason: status.localReason,
    label: p.label, colour: statusDotHex(p.dotClass),
    verdict: status.card.verdict, because: status.card.because, nativeSubtitle, hidden: nativeDotHidden });

  if (status.hidden) return null;
  // Gone while quiet, unless its card is open: a "Reconnected" that settles
  // into nothing-to-say must not take the card someone is reading with it.
  if (quiet && !open) return null;

  return (
    <Popover open={open} onOpenChange={(o) => {
      if (o) openTimeRef.current = Date.now();
      setOpen(o);
    }}>
      <PopoverTrigger asChild>
        <button
          // What a tap on the iOS native bar's dot clicks, so the same popover
          // opens from the same trigger — see `native/native-header.ts`.
          data-native-header="status"
          aria-label={p.srLabel}
          style={nativeHeaderActive ? {
            position: 'fixed',
            top: 'calc(var(--native-header-inset, 0px) - 12px)',
            left: '16px',
            width: 32,
            height: 12,
            opacity: 0,
            pointerEvents: 'none',
            visibility: 'visible',
          } : undefined}
          className={statusDotButtonClass(p, !!inkIsLight)}
        >
          <span className={statusDotClass(p)} />
          {p.label}
        </button>
      </PopoverTrigger>

      <PopoverContent
        // Under the native bar the anchor is parked on the title line; the
        // card must open below it and never flip above, where the bar is.
        align={nativeHeaderActive ? 'start' : 'end'}
        side="bottom"
        avoidCollisions={!nativeHeaderActive}
        sideOffset={8}
        // The last row's `py-1.5` stacks on the card's own padding, so with the
        // rows present there was 5px more air under the bottom row than above
        // the first line and the card read as bottom-heavy. The row keeps its
        // padding — it is a tap target — and the card stops counting it twice.
        // Done here rather than as a `-mb-1` on the rows container, which
        // `space-y-3` overrides: it sets `margin-bottom` on every child after
        // the first, at a higher specificity.
        // Radix measures the room it has and publishes it as
        // `--radix-popover-content-available-height`; without a cap the card
        // simply runs off the bottom of a short viewport with nothing to
        // scroll, so the last thing it says is unreachable. A landscape phone
        // is the case that bites — iOS declares both landscape orientations,
        // and at 375pt tall six of the eleven states this card can be in are
        // taller than the room below the header.
        className={cn(
          'w-[280px] p-3 window-no-drag',
          'max-h-[var(--radix-popover-content-available-height)] overflow-y-auto overscroll-contain',
          (status.showReliabilityRow || status.showRelayRow) && 'pb-2',
        )}
        onPointerDownOutside={(e) => {
          // Radix closes on pointerdown, which on touch fires before the tap
          // that opened it has finished — without this the popover flickers
          // shut. The other two badges had this guard; the connection one did
          // not, and inherited a real touch bug along with the omission.
          if (Date.now() - openTimeRef.current < 300) e.preventDefault();
        }}
      >
        <ConnectionCardBody
          status={status}
          homeId={homeId}
          onDone={() => setOpen(false)}
          onOpenReliability={onOpenReliability}
          onOpenRelaySettings={onOpenRelaySettings}
        />
      </PopoverContent>
    </Popover>
  );
}

interface ConnectionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hasCloudRelayHome?: boolean;
  homeName?: string | null;
  homeId?: string | null;
  onOpenReliability?: () => void;
  onOpenRelaySettings?: () => void;
}

/**
 * The badge's card, from ⋯ → Connection.
 *
 * The route to the card while the badge is quiet — which is most of the time,
 * now that a home that works shows nothing. Open on every home and room page,
 * where the badge only ever sat beside the home's own heading.
 */
export function ConnectionDialog({ open, onOpenChange, ...rest }: ConnectionDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Focus the dialog, not its first row: the card is read, not filled
          in, and a ring on "Reliability" the moment it opens reads as a
          selection. Same as SettingsDialog. */}
      <DialogContent
        className="sm:max-w-[340px]"
        onOpenAutoFocus={e => { e.preventDefault(); (e.currentTarget as HTMLElement | null)?.focus(); }}
      >
        <DialogHeader>
          <DialogTitle>Connection</DialogTitle>
        </DialogHeader>
        {/* Mounted only while open: the card ticks once a second, and its
            "Reconnected" memory is about what happened while it was watched. */}
        {open && <ConnectionDialogBody {...rest} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function ConnectionDialogBody({
  hasCloudRelayHome, homeName, homeId, onOpenReliability, onOpenRelaySettings, onDone,
}: Omit<ConnectionDialogProps, 'open' | 'onOpenChange'> & { onDone: () => void }) {
  const status = useConnectionStatus({ homeId, homeName, hasCloudRelayHome, live: true });
  return (
    <ConnectionCardBody
      status={status}
      homeId={homeId}
      onDone={onDone}
      onOpenReliability={onOpenReliability}
      onOpenRelaySettings={onOpenRelaySettings}
    />
  );
}
