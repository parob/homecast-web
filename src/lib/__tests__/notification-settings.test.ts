import { describe, expect, it } from 'vitest';
import {
  deliveryBadges, formatNotificationTime, homeNotificationSummary, notifyAutomations,
} from '../notification-settings';

const entity = (automation: unknown) => ({ entityId: 'ent', dataJson: JSON.stringify(automation) });

describe('notifyAutomations', () => {
  it('keeps only automations that can notify, by name', () => {
    const found = notifyAutomations([
      entity({ id: 'b', name: 'Washing finished', actions: [{ id: '1', type: 'notify' }] }),
      entity({ id: 'x', name: 'Lights at dusk', actions: [{ id: '1', type: 'set_characteristic' }] }),
      entity({ id: 'a', name: 'Front door left open', actions: [{ id: '1', type: 'notify' }] }),
    ]);
    expect(found).toEqual([
      { id: 'a', name: 'Front door left open' },
      { id: 'b', name: 'Washing finished' },
    ]);
  });

  it('finds a Notify action nested inside a branch', () => {
    const found = notifyAutomations([
      entity({
        id: 'n', name: 'Smoke alarm',
        actions: [{ id: '1', type: 'if_then_else', then: [{ id: '2', type: 'notify' }], else: [] }],
      }),
    ]);
    expect(found.map(a => a.id)).toEqual(['n']);
  });

  it('skips a definition that does not parse, and names an unnamed one', () => {
    const found = notifyAutomations([
      { entityId: 'bad', dataJson: '{not json' },
      entity({ id: 'u', actions: [{ id: '1', type: 'notify' }] }),
    ]);
    expect(found).toEqual([{ id: 'u', name: 'Unnamed automation' }]);
  });

  it('is empty for nothing', () => {
    expect(notifyAutomations(undefined)).toEqual([]);
    expect(notifyAutomations(null)).toEqual([]);
  });
});

describe('homeNotificationSummary', () => {
  it('says nothing before the automations have been read', () => {
    expect(homeNotificationSummary(null, 0)).toBeNull();
  });

  it('says so when no automation notifies', () => {
    expect(homeNotificationSummary(0, 0)).toBe('No automations in this home send notifications yet.');
  });

  it('counts the ones that can, and the ones silenced', () => {
    expect(homeNotificationSummary(1, 0)).toBe('1 automation can notify');
    expect(homeNotificationSummary(3, 0)).toBe('3 automations can notify');
    expect(homeNotificationSummary(3, 1)).toBe('3 automations can notify · 1 silenced');
  });
});

describe('deliveryBadges', () => {
  const log = (over: Partial<Parameters<typeof deliveryBadges>[0]>) =>
    deliveryBadges({ channelsSent: 'none', channelsFailed: null, rateLimited: false, ...over });

  it('names each channel a notification went out on', () => {
    expect(log({ channelsSent: 'push' })).toEqual([{ key: 'sent:push', label: 'push', tone: 'sent' }]);
  });

  it('says none were sent when none were', () => {
    expect(log({})).toEqual([{ key: 'none', label: 'none sent', tone: 'none' }]);
  });

  it('shows a rate-limited send once, though it is logged twice', () => {
    const badges = log({ rateLimited: true, channelsFailed: 'push_rate_limited' });
    expect(badges.map(b => b.label)).toEqual(['rate limited']);
  });

  it('shows a delivery that partly failed as both', () => {
    const badges = log({ channelsSent: 'push', channelsFailed: 'delivery_failed' });
    expect(badges.map(b => [b.label, b.tone])).toEqual([['push', 'sent'], ['push failed', 'failed']]);
  });

  it('shows a failure it has no words for rather than hiding it', () => {
    const badges = log({ channelsFailed: 'token_expired' });
    expect(badges.map(b => b.label)).toEqual(['token expired', 'none sent']);
  });
});

describe('formatNotificationTime', () => {
  const now = new Date(2026, 11, 2, 15, 0);
  const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m, d, h, min).toISOString();

  it('calls today today and yesterday yesterday', () => {
    expect(formatNotificationTime(at(2026, 11, 2, 14, 2), now, 'en-GB')).toBe('Today, 14:02');
    expect(formatNotificationTime(at(2026, 11, 1, 22, 10), now, 'en-GB')).toBe('Yesterday, 22:10');
  });

  it('goes by the calendar day, not by 24 hours', () => {
    // 23:50 the night before is yesterday, though it is only 15 hours ago.
    expect(formatNotificationTime(at(2026, 11, 1, 23, 50), now, 'en-GB')).toBe('Yesterday, 23:50');
  });

  it('gives the date for anything older, with the year once it differs', () => {
    expect(formatNotificationTime(at(2026, 10, 30, 7, 15), now, 'en-GB')).toBe('30 Nov, 07:15');
    expect(formatNotificationTime(at(2025, 10, 30, 7, 15), now, 'en-GB')).toBe('30 Nov 2025, 07:15');
  });

  it('is blank for a time it cannot read', () => {
    expect(formatNotificationTime('not a date', now)).toBe('');
  });
});
