import type { AccessSchedule } from '@/lib/graphql/types';

/**
 * Whether a passcode's schedule lets it work now. The same rules as the cloud's
 * `check_access_schedule`: a start, an end, and windows of days and hours in the
 * schedule's own time zone, both ends included.
 *
 * A schedule that cannot be read lets nobody in. It was set to limit access.
 */
export function scheduleAllows(json: string | null | undefined, now: Date = new Date()): boolean {
  if (!json) return true;
  try {
    const schedule = JSON.parse(json) as AccessSchedule | null;
    if (!schedule) return true;
    if (schedule.starts_at && !(now >= new Date(schedule.starts_at))) return false;
    if (schedule.expires_at && !(now <= new Date(schedule.expires_at))) return false;
    if (!schedule.time_windows?.length) return true;

    const parts = (timeZone: string) => Object.fromEntries(
      new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .formatToParts(now).map(part => [part.type, part.value]),
    );
    let local: Record<string, string>;
    try { local = parts(schedule.timezone || 'UTC'); } catch { local = parts('UTC'); }
    const day = local.weekday.toLowerCase();
    const time = `${local.hour}:${local.minute}`;
    return schedule.time_windows.some(window =>
      window.days.some(d => d.toLowerCase() === day) && window.start <= time && time <= window.end);
  } catch {
    return false;
  }
}
