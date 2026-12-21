import { describe, expect, it } from 'vitest';
import { scheduleAllows } from './access-schedule';

const at = (iso: string) => new Date(iso);
const allows = (schedule: unknown, iso: string) => scheduleAllows(JSON.stringify(schedule), at(iso));

describe('when a share works', () => {
  it('is always, with no schedule', () => {
    expect(scheduleAllows(null)).toBe(true);
    expect(scheduleAllows('')).toBe(true);
    expect(allows({}, '2026-12-21T12:00:00Z')).toBe(true);
  });

  it('is from its start until its end', () => {
    const stay = { starts_at: '2026-12-20T15:00:00Z', expires_at: '2026-12-22T10:00:00Z' };
    expect(allows(stay, '2026-12-20T14:59:59Z')).toBe(false);
    expect(allows(stay, '2026-12-21T12:00:00Z')).toBe(true);
    expect(allows(stay, '2026-12-22T10:00:01Z')).toBe(false);
  });

  it('is on its days and hours, in its own time zone', () => {
    // 21 December 2026 is a Monday. 14:30 UTC is 09:30 in New York.
    const cleaner = { timezone: 'America/New_York', time_windows: [{ days: ['mon'], start: '09:00', end: '12:00' }] };
    expect(allows(cleaner, '2026-12-21T14:30:00Z')).toBe(true);
    expect(allows(cleaner, '2026-12-21T09:30:00Z')).toBe(false);
    expect(allows(cleaner, '2026-12-22T14:30:00Z')).toBe(false);
  });

  it('is never, when its limits cannot be read', () => {
    expect(scheduleAllows('{not json')).toBe(false);
    expect(allows({ expires_at: 'soon' }, '2026-12-21T12:00:00Z')).toBe(false);
  });
});
