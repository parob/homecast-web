/**
 * A home's connection, in plain words: what it goes through, and whether that
 * is online.
 *
 * The home's page in Settings used to say this in the system's words — "Relay
 * operator", "Serving device: mac_7f3…", "via Cloud relay". A person asking
 * "is my home working?" wants two facts: *what is it connected through* (this
 * Mac, your Mac, Homecast Cloud) and *is that online*. This module turns the
 * same facts the status dot reads into those two answers, and one short line
 * when something is not right.
 *
 * It decides words only. The colour stays the answer card's
 * (`lib/answer-card.ts`), which is tested to agree with the dot, so the words
 * here cannot make a home look healthier or sicker than the dot says. The
 * branches follow the card's order for the same reason.
 *
 * "Relay" is not used: it is the word for the mechanism, and it stays on
 * Settings → Advanced, where the mechanism is configured.
 *
 * Nothing here is invented. The serving fact names a relay by its device id,
 * which is not a name a person gave anything, and the sessions list calls
 * every relay "Mac (Relay)" — so a Mac is "This Mac", "Your Mac" or the
 * owner's Mac, never a guessed computer name.
 *
 * Pure, so every sentence is a test rather than a screenshot.
 */

import type { ConnectionQuality } from '@/server/connection-quality';
import { isBackupServing, servedByThisDevice, type HomeServing } from '@/server/home-serving';
import { shouldLeadWithConnection } from './answer-card';
import { takeoverIn } from './connection-chain';

export interface ConnectionWordsInput {
  /** `effectiveServing(homeId)`: the server's fact with this device's Local Mode composed over it. */
  serving: HomeServing | null;
  /** This device's link to Homecast. */
  quality: ConnectionQuality;
  /** This device's id, so `serving.by` can be recognised as "me". */
  thisDevice: string | null;
  /** What this device calls itself: `iPhone`, `iPad`, `Mac`, or `device`. */
  deviceNoun: string;
  /** The account has a home on Homecast Cloud — the answer card's `managed`. */
  managed: boolean;
  /** This home is on Homecast Cloud (the per-home flag). */
  cloudHome: boolean;
  /** Whose Mac serves the home, when the server says. */
  relayOwnerEmail: string | null;
  /** The home's owner, when it is someone else's. */
  ownerEmail: string | null;
  /** Whoever is signed in. */
  selfEmail: string | null;
  /** The home is shared with you rather than yours. */
  shared: boolean;
  /** Community: this Mac is the server and nothing leaves the house. */
  community: boolean;
  /** For the takeover countdown. Defaults to `Date.now()`. */
  now?: number;
}

export interface ConnectionWords {
  /** What the home is connected through, or null when there is nothing to name. */
  through: string | null;
  /** One or two words for its standing: Online, Offline, Reconnecting… */
  status: string;
  /** One short line, only when something is not the usual way. */
  note: string | null;
}

const same = (a: string | null, b: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** A Mac, named by whose it is — the only name the data has for it. */
function macName(i: Pick<ConnectionWordsInput, 'relayOwnerEmail' | 'ownerEmail' | 'selfEmail' | 'shared'>): string {
  const owner = i.relayOwnerEmail ?? (i.shared ? i.ownerEmail : null);
  if (!owner || same(owner, i.selfEmail)) return i.shared && !owner ? "The owner's Mac" : 'Your Mac';
  return `${owner}'s Mac`;
}

/** What the home goes through, as best the facts say. */
export function connectedThrough(i: ConnectionWordsInput): string | null {
  const s = i.serving;
  if (i.community) return 'This Mac';
  if (s?.kind === 'local') return i.deviceNoun === 'device' ? 'This device' : `This ${i.deviceNoun}`;
  if (s?.state === 'served') {
    if (servedByThisDevice(s, i.thisDevice)) return 'This Mac';
    if (s.kind === 'cloud') return 'Homecast Cloud';
    return macName(i);
  }
  // Nothing is serving it right now: name the way it normally goes.
  if (i.cloudHome) return 'Homecast Cloud';
  return macName(i);
}

export function connectionWords(i: ConnectionWordsInput): ConnectionWords {
  const s = i.serving;
  const through = connectedThrough(i);
  const dev = i.deviceNoun === 'device' ? 'this device' : `this ${i.deviceNoun}`;
  const Dev = dev.charAt(0).toUpperCase() + dev.slice(1);
  const words = (status: string, note: string | null = null): ConnectionWords => ({ through, status, note });

  if (i.community) return words('Online');

  // This device is talking to Apple Home itself: the home works, whatever the
  // link to Homecast says.
  if (s?.kind === 'local') return words('Online', 'Talking to your home directly.');

  // This device cannot hear Homecast, so it cannot say how the home is.
  if (shouldLeadWithConnection(i.quality, s)) {
    switch (i.quality) {
      case 'offline':
        return words("Can't check", `${Dev} can't reach Homecast.`);
      case 'connecting':
        return words('Checking…', 'Reconnecting to Homecast…');
      case 'slow':
        return words(s?.state === 'served' ? 'Online' : 'Checking…', 'The connection to Homecast is slow.');
      case 'stalled':
        return words(s?.state === 'served' ? 'Online' : 'Checking…', 'Homecast is not answering right now.');
    }
  }

  if (s && s.state !== 'served') {
    switch (s.state) {
      case 'reconnecting':
        return words('Reconnecting', 'Dropped off a moment ago. It should be back shortly.');
      case 'waiting':
        return words('Not answering', i.managed
          ? `Your own Mac takes over ${takeoverIn(s.graceEndsAt, i.now ?? Date.now())}.`
          : `Another of your Macs takes over ${takeoverIn(s.graceEndsAt, i.now ?? Date.now())}.`);
      default:
        return words('Offline', i.managed
          ? 'Homecast will reconnect automatically.'
          : 'Check that the Mac is on and online.');
    }
  }

  // A Mac standing in for Homecast Cloud: it works, not the usual way.
  if (isBackupServing(s, i.managed)) return words('Online', 'Standing in until Homecast Cloud is back.');

  if (i.quality === 'unknown' || !s) return words('Checking…');
  return words('Online');
}

/** The question the "Can add and edit accessories" row answers, or null when the relay has not said. */
export function canEditAccessories(isAdmin: boolean | null | undefined): 'Yes' | 'No' | null {
  return typeof isAdmin === 'boolean' ? (isAdmin ? 'Yes' : 'No') : null;
}
