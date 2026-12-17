/**
 * Settings → Homes joins the relay's homes with the account's cloud relay
 * enrolments. The join is what decides whether a home appears once, twice or
 * not at all, so it is pinned here rather than left to the page.
 */

import { describe, it, expect } from 'vitest';
import {
  buildHomesList,
  enrollmentDisplayName,
  enrollmentMatchesHome,
  enrollmentStatusLine,
  enrollmentStep,
  isOnCloudRelay,
  isOwnedHome,
} from '@/lib/homes-list';
import type { CustomerEnrollmentInfo, HomeKitHome } from '@/lib/graphql/types';

const home = (over: Partial<HomeKitHome> = {}): HomeKitHome => ({
  id: 'HOME-A', name: 'County Hall', isPrimary: true, roomCount: 9, accessoryCount: 42, ...over,
});

const enrollment = (over: Partial<CustomerEnrollmentInfo> = {}): CustomerEnrollmentInfo => ({
  id: 'e1', homeName: 'County Hall', status: 'active', inviteEmail: 'relay@homecast.example',
  matchedHomeId: null, matchedHomeName: null, needsHomeId: false, createdAt: '', matchedAt: null,
  region: null, codeEntryAvailable: false, customerAppleId: null, ...over,
});

describe('buildHomesList', () => {
  it('lists a cloud relay home once, as the home with its enrolment attached', () => {
    const list = buildHomesList({ homes: [home()], enrollments: [enrollment()] });
    expect(list.owned).toHaveLength(1);
    expect(list.owned[0].home?.id).toBe('HOME-A');
    expect(list.owned[0].enrollment?.id).toBe('e1');
    expect(list.setup).toEqual([]);
    expect(isOnCloudRelay(list.owned[0])).toBe(true);
  });

  it('keeps an unfinished enrolment apart, and still lists the home it is for', () => {
    const list = buildHomesList({
      homes: [home()],
      enrollments: [enrollment({ status: 'pending' })],
    });
    expect(list.setup.map(e => e.id)).toEqual(['e1']);
    expect(list.owned).toHaveLength(1);
    expect(list.owned[0].enrollment).toBeNull();
    expect(isOnCloudRelay(list.owned[0])).toBe(false);
  });

  it('drops cancelled enrolments entirely', () => {
    const list = buildHomesList({ homes: [], enrollments: [enrollment({ status: 'cancelled' })] });
    expect(list).toEqual({ setup: [], owned: [], shared: [] });
  });

  it('still shows an active enrolment the relay reports no home for', () => {
    const list = buildHomesList({ homes: [], enrollments: [enrollment({ matchedHomeName: 'Beach House' })] });
    expect(list.owned).toHaveLength(1);
    expect(list.owned[0].home).toBeNull();
    expect(list.owned[0].name).toBe('Beach House');
  });

  it('separates homes shared with you from your own', () => {
    const list = buildHomesList({
      homes: [home(), home({ id: 'HOME-B', name: "Mum's Flat", role: 'control', isCloudManaged: true })],
      enrollments: [],
    });
    expect(list.owned.map(e => e.name)).toEqual(['County Hall']);
    expect(list.shared.map(e => e.name)).toEqual(["Mum's Flat"]);
    // A member has no enrolment of their own; the home says it for them.
    expect(isOnCloudRelay(list.shared[0])).toBe(true);
  });

  it('gives one enrolment to one home, even when two homes share a name', () => {
    const list = buildHomesList({
      homes: [home(), home({ id: 'HOME-B' })],
      enrollments: [enrollment({ matchedHomeId: 'home-b' })],
    });
    expect(list.owned.find(e => e.home?.id === 'HOME-B')?.enrollment?.id).toBe('e1');
    expect(list.owned.filter(e => e.enrollment)).toHaveLength(1);
  });
});

describe('enrollmentMatchesHome', () => {
  it('matches a bound id without regard to case', () => {
    expect(enrollmentMatchesHome(enrollment({ matchedHomeId: 'home-a', homeName: 'Other' }), home())).toBe(true);
  });

  it('falls back to the name, preferring the one the relay reported', () => {
    expect(enrollmentMatchesHome(enrollment({ homeName: 'New home', matchedHomeName: 'county hall' }), home())).toBe(true);
    expect(enrollmentMatchesHome(enrollment({ homeName: 'Beach House' }), home())).toBe(false);
  });
});

describe('isOwnedHome', () => {
  it('treats a home with no role as your own', () => {
    expect(isOwnedHome({})).toBe(true);
    expect(isOwnedHome({ role: 'owner' })).toBe(true);
    expect(isOwnedHome({ role: 'admin' })).toBe(false);
  });
});

describe('enrollmentStep', () => {
  it('walks the three steps in order', () => {
    expect(enrollmentStep({ status: 'pending', codeEntryAvailable: false })).toBe(0);
    expect(enrollmentStep({ status: 'invite_sent', codeEntryAvailable: false })).toBe(1);
    expect(enrollmentStep({ status: 'invite_sent', codeEntryAvailable: true })).toBe(2);
    expect(enrollmentStep({ status: 'needs_home_id', codeEntryAvailable: false })).toBe(2);
  });

  it('puts nothing on the path that is not on it', () => {
    expect(enrollmentStep({ status: 'awaiting_relay', codeEntryAvailable: false })).toBeNull();
    expect(enrollmentStep({ status: 'expired', codeEntryAvailable: false })).toBeNull();
    expect(enrollmentStep({ status: 'something_new', codeEntryAvailable: false })).toBeNull();
  });
});

describe('enrolment copy', () => {
  it('names an unbound enrolment as a new cloud home', () => {
    expect(enrollmentDisplayName({ homeName: 'New home', status: 'pending' })).toBe('New cloud home');
    expect(enrollmentDisplayName({ homeName: '', status: 'pending' })).toBe('New cloud home');
    expect(enrollmentDisplayName({ homeName: 'County Hall', status: 'invite_sent' })).toBe('County Hall');
  });

  it('says where each state stands, and shows an unknown one rather than hiding it', () => {
    expect(enrollmentStatusLine({ status: 'invite_sent', codeEntryAvailable: true, inviteEmail: null }))
      .toBe('Verify your home to finish setup');
    expect(enrollmentStatusLine({ status: 'expired', codeEntryAvailable: false, inviteEmail: null }))
      .toBe('Setup expired');
    expect(enrollmentStatusLine({ status: 'something_new', codeEntryAvailable: false, inviteEmail: null }))
      .toBe('Cloud relay · something_new');
  });
});
