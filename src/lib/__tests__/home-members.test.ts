import { describe, it, expect } from 'vitest';
import {
  memberStatus,
  entryMemberStatus,
  summariseOutstandingInvites,
  MEMBER_STATUS_LABELS,
  buildMemberRows,
  summariseMembers,
  type HomeMemberRow,
} from '@/lib/home-members';
import type { HomeMemberInfo } from '@/lib/graphql/types';

describe('memberStatus', () => {
  it('trusts the server status when it is sent', () => {
    expect(memberStatus({ status: 'awaiting_acceptance', isPending: false })).toBe('awaiting_acceptance');
    expect(memberStatus({ status: 'active', isPending: false })).toBe('active');
  });

  it('falls back to isPending for a pre-split server', () => {
    // isPending only ever meant "no account with this email yet".
    expect(memberStatus({ status: undefined as never, isPending: true })).toBe('awaiting_signup');
    expect(memberStatus({ status: undefined as never, isPending: false })).toBe('active');
  });
});

describe('entryMemberStatus', () => {
  it('reads the invite state a shared-items row carries in accessSchedule', () => {
    expect(entryMemberStatus('awaiting_signup')).toBe('awaiting_signup');
    expect(entryMemberStatus('awaiting_acceptance')).toBe('awaiting_acceptance');
    expect(entryMemberStatus(null)).toBe('active');
    expect(entryMemberStatus(undefined)).toBe('active');
  });

  it("treats a pre-split server's 'pending' as awaiting sign-up", () => {
    expect(entryMemberStatus('pending')).toBe('awaiting_signup');
  });
});

describe('summariseOutstandingInvites', () => {
  it('is null when everyone has accepted', () => {
    expect(summariseOutstandingInvites([{ accessSchedule: null }, { accessSchedule: null }])).toBeNull();
    expect(summariseOutstandingInvites([])).toBeNull();
  });

  it('counts someone who signed up but has not accepted', () => {
    // The bug this replaced: only missing accounts were counted, so an
    // unanswered invitation showed no badge at all.
    expect(summariseOutstandingInvites([{ accessSchedule: 'awaiting_acceptance' }])).toEqual({
      count: 1,
      title: '1 awaiting acceptance',
    });
  });

  it('breaks the count down on hover when both states are present', () => {
    expect(
      summariseOutstandingInvites([
        { accessSchedule: 'awaiting_signup' },
        { accessSchedule: 'awaiting_acceptance' },
        { accessSchedule: 'awaiting_acceptance' },
        { accessSchedule: null },
      ]),
    ).toEqual({ count: 3, title: '1 awaiting sign-up, 2 awaiting acceptance' });
  });
});

describe('MEMBER_STATUS_LABELS', () => {
  it('names both waiting states distinctly', () => {
    expect(MEMBER_STATUS_LABELS.awaiting_signup).not.toBe(MEMBER_STATUS_LABELS.awaiting_acceptance);
  });
});

describe('buildMemberRows', () => {
  const member = (over: Partial<HomeMemberInfo>): HomeMemberInfo => ({
    id: 'm1',
    homeId: 'H',
    email: 'jordan@example.com',
    name: 'Jordan',
    role: 'control',
    isPending: false,
    status: 'active',
    createdAt: '2026-01-01T00:00:00Z',
    ...over,
  });

  it('puts the owner first and marks the signed-in user', () => {
    const rows = buildMemberRows({
      members: [member({})],
      ownerEmail: 'alex@example.com',
      selfEmail: 'Alex@Example.com',
    });
    expect(rows.map(r => [r.email, r.role, r.isOwner, r.isSelf])).toEqual([
      ['alex@example.com', 'owner', true, true],
      ['jordan@example.com', 'control', false, false],
    ]);
  });

  it('shows an admin their own row, marked, instead of hiding them from the list', () => {
    const rows = buildMemberRows({
      members: [member({ id: 'me', email: 'me@example.com', role: 'admin' }), member({})],
      ownerEmail: 'alex@example.com',
      selfEmail: 'me@example.com',
    });
    expect(rows.find(r => r.isSelf)?.role).toBe('admin');
    expect(rows).toHaveLength(3);
  });

  it('does not list the owner twice when they also hold a membership row', () => {
    // A Cloud Relay home: the home belongs to the relay, the customer is shown
    // as its owner and is a member of it as well.
    const rows = buildMemberRows({
      members: [member({ id: 'cust', email: 'ALEX@example.com', name: 'Alex', role: 'admin' }), member({})],
      ownerEmail: 'alex@example.com',
      selfEmail: 'alex@example.com',
    });
    expect(rows.map(r => r.email)).toEqual(['alex@example.com', 'jordan@example.com']);
    // The membership row still lends the owner line its name.
    expect(rows[0].name).toBe('Alex');
  });

  it('leaves the owner out when it is not known rather than guessing', () => {
    const rows = buildMemberRows({ members: [member({})], selfEmail: 'x@example.com' });
    expect(rows.every(r => !r.isOwner)).toBe(true);
  });
});

describe('summariseMembers', () => {
  const row = (over: Partial<HomeMemberRow>): HomeMemberRow => ({
    key: 'k', email: 'e@example.com', name: null, role: 'control', status: 'active',
    isOwner: false, isSelf: false, member: null, ...over,
  });

  it('says nothing for a home only you can reach', () => {
    expect(summariseMembers([row({ isSelf: true, isOwner: true, role: 'owner' })])).toBeNull();
    expect(summariseMembers([])).toBeNull();
  });

  it('leaves out the owner — the card names them on their own line', () => {
    expect(summariseMembers([
      row({ isOwner: true, role: 'owner', email: 'alex@example.com' }),
      row({ isSelf: true, role: 'admin' }),
      row({ name: 'Jordan' }),
    ])).toBe('Jordan');
  });

  it('names people, preferring a name over an email', () => {
    expect(summariseMembers([
      row({ isSelf: true }),
      row({ name: 'Jordan' }),
      row({ email: 'sam@example.com' }),
    ])).toBe('Jordan, sam@example.com');
  });

  it('counts the rest past two, and outstanding invites separately', () => {
    expect(summariseMembers([
      row({ name: 'A' }), row({ name: 'B' }), row({ name: 'C' }), row({ name: 'D' }),
      row({ status: 'awaiting_signup' }), row({ status: 'awaiting_acceptance' }),
    ])).toBe('A, B +2 · 2 invited');
  });

  it('still answers when everyone is only invited', () => {
    expect(summariseMembers([row({ status: 'awaiting_signup' })])).toBe('1 invited');
  });
});
