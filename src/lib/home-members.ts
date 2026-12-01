import type { HomeMemberInfo, HomeMemberStatus } from '@/lib/graphql/types';

/**
 * A home invite is addressed to an email, not to an account, so a member who
 * isn't active yet is stuck in one of two different places — and the owner's
 * next move differs: chase them to create an account, or chase them to accept
 * the invitation that's already waiting. One "Pending" label hid the
 * difference (it only ever meant the first), so both are named here.
 */
export const MEMBER_STATUS_LABELS: Record<HomeMemberStatus, string> = {
  awaiting_signup: 'Awaiting sign-up',
  awaiting_acceptance: 'Awaiting acceptance',
  active: 'Active',
};

/** Servers older than the split sent only `isPending`, which meant "no account yet". */
export function memberStatus(member: Pick<HomeMemberInfo, 'status' | 'isPending'>): HomeMemberStatus {
  if (member.status) return member.status;
  return member.isPending ? 'awaiting_signup' : 'active';
}

/**
 * Shared-items rows have no schedule when they represent a member, so the
 * server sends the invite state in `accessSchedule` instead: null once active.
 * `'pending'` is what a pre-split server sent for "no account yet".
 */
export function entryMemberStatus(accessSchedule?: string | null): HomeMemberStatus {
  if (accessSchedule === 'pending' || accessSchedule === 'awaiting_signup') return 'awaiting_signup';
  if (accessSchedule === 'awaiting_acceptance') return 'awaiting_acceptance';
  return 'active';
}

/**
 * One badge for the summary row — the detail view names the states, this only
 * has to say how many are outstanding — with the breakdown on hover.
 */
export function summariseOutstandingInvites(
  entries: { accessSchedule?: string | null }[],
): { count: number; title: string } | null {
  const statuses = entries.map(e => entryMemberStatus(e.accessSchedule));
  const awaitingSignup = statuses.filter(s => s === 'awaiting_signup').length;
  const awaitingAcceptance = statuses.filter(s => s === 'awaiting_acceptance').length;
  const count = awaitingSignup + awaitingAcceptance;
  if (count === 0) return null;

  const parts: string[] = [];
  if (awaitingSignup > 0) parts.push(`${awaitingSignup} awaiting sign-up`);
  if (awaitingAcceptance > 0) parts.push(`${awaitingAcceptance} awaiting acceptance`);
  return { count, title: parts.join(', ') };
}

/**
 * One line of a home's people list. The owner is not a `home_members` row on
 * the server — a home has exactly one, held on the home itself — so the list
 * the UI shows is assembled here from two sources rather than read from one.
 */
export interface HomeMemberRow {
  key: string;
  email: string;
  name: string | null;
  role: string;
  status: HomeMemberStatus;
  isOwner: boolean;
  /** The signed-in user. Nobody edits their own access from this list. */
  isSelf: boolean;
  /** The server row, absent for the owner. */
  member: HomeMemberInfo | null;
}

const sameEmail = (a?: string | null, b?: string | null) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Owner first, then everyone the server lists.
 *
 * A member whose email is the owner's is dropped rather than shown twice: on a
 * Cloud Relay home the customer is the account owner the app shows *and* holds
 * a membership row, because the home itself belongs to the relay.
 */
export function buildMemberRows({
  members,
  ownerEmail,
  selfEmail,
}: {
  members: HomeMemberInfo[];
  ownerEmail?: string | null;
  selfEmail?: string | null;
}): HomeMemberRow[] {
  const rows: HomeMemberRow[] = [];
  if (ownerEmail) {
    const ownerRow = members.find(m => sameEmail(m.email, ownerEmail));
    rows.push({
      key: `owner:${ownerEmail.toLowerCase()}`,
      email: ownerEmail,
      name: ownerRow?.name ?? null,
      role: 'owner',
      status: 'active',
      isOwner: true,
      isSelf: sameEmail(ownerEmail, selfEmail),
      member: null,
    });
  }
  for (const member of members) {
    if (sameEmail(member.email, ownerEmail)) continue;
    rows.push({
      key: member.id,
      email: member.email,
      name: member.name,
      role: member.role,
      status: memberStatus(member),
      isOwner: false,
      isSelf: sameEmail(member.email, selfEmail),
      member,
    });
  }
  return rows;
}

/**
 * The one-line answer to "who else has this home?" for the homes list.
 * Null when nobody has been invited — a home only you can reach has nothing to
 * say. The owner is left out as well as you: the card names a shared home's
 * owner on a line of its own.
 */
export function summariseMembers(rows: HomeMemberRow[]): string | null {
  const others = rows.filter(r => !r.isSelf && !r.isOwner);
  if (others.length === 0) return null;

  const active = others.filter(r => r.status === 'active');
  const invited = others.length - active.length;

  const names = active.map(r => r.name?.trim() || r.email);
  const shown = names.slice(0, 2);
  const rest = names.length - shown.length;

  const parts: string[] = [];
  if (shown.length > 0) parts.push(rest > 0 ? `${shown.join(', ')} +${rest}` : shown.join(', '));
  if (invited > 0) parts.push(`${invited} invited`);
  return parts.join(' · ');
}
