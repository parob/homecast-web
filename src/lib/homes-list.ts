/**
 * What Settings → Homes lists, worked out from the two things it is told.
 *
 * The page has two sources that describe the same homes differently: the
 * relay's list of homes (what exists in Apple Home, and who may use it) and the
 * account's cloud relay enrolments (what Homecast has been asked to serve, and
 * how far that has got). The old page drew them as two piles of cards, so a
 * home on the cloud relay appeared only as its enrolment — with no status and
 * no people — and one on a Mac appeared only as itself.
 *
 * Here they are joined: every home is one row, a finished enrolment is a fact
 * about that row ("connected through the cloud relay"), and an unfinished one
 * is work to do, listed apart. A leaf on purpose — no React, no Apollo — so the
 * join is tested without either.
 */

import type { CustomerEnrollmentInfo, HomeKitHome } from '@/lib/graphql/types';

/** A home with no role is the signed-in user's own. */
export function isOwnedHome(home: Pick<HomeKitHome, 'role'>): boolean {
  return !home.role || home.role === 'owner';
}

/**
 * Whether an enrolment is this home's.
 *
 * By id when the enrolment has been bound to one, compared without regard to
 * case because the relay and the cloud disagree on it; by name otherwise, which
 * is all an enrolment carries before the relay has reported the home.
 */
export function enrollmentMatchesHome(
  enrollment: Pick<CustomerEnrollmentInfo, 'matchedHomeId' | 'matchedHomeName' | 'homeName'>,
  home: Pick<HomeKitHome, 'id' | 'name'>,
): boolean {
  if (enrollment.matchedHomeId && enrollment.matchedHomeId.toUpperCase() === home.id.toUpperCase()) return true;
  return (enrollment.matchedHomeName || enrollment.homeName).toLowerCase() === home.name.toLowerCase();
}

export interface HomeListEntry {
  key: string;
  /** Absent when the cloud has an active enrolment the relay is not reporting a home for. */
  home: HomeKitHome | null;
  /** The active enrolment serving this home, when the signed-in user holds one. */
  enrollment: CustomerEnrollmentInfo | null;
  name: string;
}

export interface HomesList {
  /** Enrolments still being set up (or expired), in the order the server gave. */
  setup: CustomerEnrollmentInfo[];
  owned: HomeListEntry[];
  shared: HomeListEntry[];
}

export function buildHomesList({ homes, enrollments }: {
  homes: HomeKitHome[];
  enrollments: CustomerEnrollmentInfo[];
}): HomesList {
  const live = enrollments.filter(e => e.status !== 'cancelled');
  const active = live.filter(e => e.status === 'active');
  const setup = live.filter(e => e.status !== 'active');

  // Bound ids are settled first, names second: two homes can share a name, and
  // an enrolment that knows which one it is must not be handed to the other
  // just because that one came first in the list.
  const claimed = new Set<string>();
  const assigned = new Map<string, CustomerEnrollmentInfo>();
  const sameId = (e: CustomerEnrollmentInfo, home: HomeKitHome) =>
    !!e.matchedHomeId && e.matchedHomeId.toUpperCase() === home.id.toUpperCase();
  for (const match of [sameId, enrollmentMatchesHome]) {
    for (const home of homes) {
      if (assigned.has(home.id)) continue;
      const enrollment = active.find(e => !claimed.has(e.id) && match(e, home));
      if (!enrollment) continue;
      claimed.add(enrollment.id);
      assigned.set(home.id, enrollment);
    }
  }
  const entryFor = (home: HomeKitHome): HomeListEntry => ({
    key: `home:${home.id}`, home, enrollment: assigned.get(home.id) ?? null, name: home.name,
  });

  const owned = homes.filter(isOwnedHome).map(entryFor);
  const shared = homes.filter(h => !isOwnedHome(h)).map(entryFor);

  // An active enrolment with no home behind it is still the customer's, and
  // still theirs to see: the relay may simply not have reported in yet.
  for (const enrollment of active) {
    if (claimed.has(enrollment.id)) continue;
    owned.push({
      key: `enrollment:${enrollment.id}`,
      home: null,
      enrollment,
      name: enrollment.matchedHomeName || enrollment.homeName,
    });
  }

  return { setup, owned, shared };
}

/** Whether Homecast's own relay serves the home, rather than a Mac. */
export function isOnCloudRelay(entry: Pick<HomeListEntry, 'home' | 'enrollment'>): boolean {
  return !!entry.enrollment || entry.home?.isCloudManaged === true;
}

/**
 * Before the relay has bound to a home the enrolment carries a placeholder
 * label; the real Apple Home name is adopted on verification.
 */
export function enrollmentDisplayName(enrollment: Pick<CustomerEnrollmentInfo, 'homeName' | 'status'>): string {
  if (enrollment.status === 'active') return enrollment.homeName;
  return enrollment.homeName && enrollment.homeName !== 'New home' ? enrollment.homeName : 'New cloud home';
}

export const ENROLLMENT_STEPS = ['Invite the relay', 'Relay accepts', 'Verify your home'] as const;

/**
 * Which of the three steps an enrolment is waiting on — the index into
 * `ENROLLMENT_STEPS` — or null when it is not on the path at all: queued for a
 * relay with room, expired, or in a state this build does not know.
 */
export function enrollmentStep(
  enrollment: Pick<CustomerEnrollmentInfo, 'status' | 'codeEntryAvailable'>,
): 0 | 1 | 2 | null {
  switch (enrollment.status) {
    case 'pending':
      return 0;
    case 'invite_sent':
      return enrollment.codeEntryAvailable ? 2 : 1;
    case 'needs_home_id':
      // The relay has joined and found the home — more than one of them.
      return 2;
    default:
      return null;
  }
}

/** One line on where an enrolment stands. */
export function enrollmentStatusLine(
  enrollment: Pick<CustomerEnrollmentInfo, 'status' | 'codeEntryAvailable' | 'inviteEmail'>,
): string {
  switch (enrollment.status) {
    case 'active':
      return enrollment.inviteEmail ? `Managed by Homecast Cloud · ${enrollment.inviteEmail}` : 'Managed by Homecast Cloud';
    case 'pending':
      return 'Setting up cloud relay…';
    case 'invite_sent':
      return enrollment.codeEntryAvailable ? 'Verify your home to finish setup' : 'Waiting for relay to accept';
    case 'needs_home_id':
      return 'Multiple homes found with this name';
    case 'awaiting_relay':
      return 'Waiting for a relay with room';
    case 'expired':
      return 'Setup expired';
    default:
      return `Cloud relay · ${enrollment.status}`;
  }
}
